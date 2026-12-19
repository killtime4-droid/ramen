"""라면 건강 분석 로직. Streamlit 없이 앱 서버가 그대로 씁니다."""
import difflib
import json
import os
import re
import sqlite3
import sys
from datetime import date, datetime

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if ROOT not in sys.path:
    sys.path.insert(0, ROOT)

import init_db
import scan_barcode
from init_db import COUNTRY_ORDER, DB_FILE, detect_country, ensure_country_tags, ensure_cup_catalog, ensure_primary_key

SCHEDULE_DB = os.path.join(ROOT, "schedule.db")
API_KEY_FILE = os.path.join(ROOT, "gemini_api_key.txt")
ANALYSIS_MODELS = ("gemini-2.5-flash", "gemini-flash-latest")
BRAND_PREFIXES = (
    "인도네시아", "싱가포르", "일본", "태국",
    "농심", "오뚜기", "풀무원", "팔도", "삼양",
    "닛신", "nissin", "인도미", "indomie", "마마",
)

REF_PROFILES = {
    ("남성", "성인 (19~64세)"):   dict(na=2000, sat_fat=15, kcal=2600, carbo=325, sugar=50, fat=65, fiber=25, chol=300),
    ("여성", "성인 (19~64세)"):   dict(na=2000, sat_fat=12, kcal=2000, carbo=260, sugar=40, fat=50, fiber=20, chol=300),
    ("남성", "노인 (65세 이상)"): dict(na=1700, sat_fat=12, kcal=2200, carbo=275, sugar=40, fat=55, fiber=25, chol=300),
    ("여성", "노인 (65세 이상)"): dict(na=1700, sat_fat=10, kcal=1800, carbo=225, sugar=35, fat=45, fiber=20, chol=300),
    ("남성", "청소년 (12~18세)"): dict(na=2000, sat_fat=15, kcal=2700, carbo=340, sugar=55, fat=65, fiber=25, chol=300),
    ("여성", "청소년 (12~18세)"): dict(na=2000, sat_fat=12, kcal=2200, carbo=275, sugar=45, fat=55, fiber=20, chol=300),
}

CONDITION_WARNINGS = {
    "고혈압": {
        "na": "고혈압 기준 나트륨은 1,500mg입니다. 국물을 남기세요.",
        "sat_fat": "포화지방이 많으면 혈관이 더 뻣뻣해질 수 있습니다.",
    },
    "당뇨": {
        "carbo": "라면 면발은 혈당지수(GI)가 높습니다. 먹은 뒤 혈당을 확인하세요.",
        "sugar": "당뇨 기준 당류는 25g입니다.",
    },
    "고지혈증": {
        "sat_fat": "고지혈증 기준 포화지방은 7g입니다.",
        "chol": "콜레스테롤은 하루 300mg을 넘기지 않는 편이 안전합니다.",
        "fat": "지방이 많으면 중성지방이 올라갈 수 있습니다.",
    },
    "간 질환": {
        "fat": "지방이 많은 면은 간에 부담이 됩니다.",
        "kcal": "열량이 남으면 간에 지방이 쌓이기 쉽습니다.",
        "sat_fat": "포화지방은 간세포 손상과 관련이 있습니다.",
    },
}

FIELD_LABELS = {
    "weight": "내용량", "kcal": "열량", "na": "나트륨", "carbo": "탄수화물",
    "sugar": "당류", "fat": "지방", "sat_fat": "포화지방", "trans": "트랜스지방",
    "chol": "콜레스테롤", "pro": "단백질", "fiber": "식이섬유",
}

DB = {}


def parse_str_list(raw):
    if raw is None:
        return []
    if isinstance(raw, list):
        return [str(item).strip() for item in raw if str(item).strip()]
    text = str(raw).strip()
    if not text:
        return []
    try:
        loaded = json.loads(text)
    except json.JSONDecodeError:
        loaded = None
    if isinstance(loaded, list):
        return [str(item).strip() for item in loaded if str(item).strip()]
    if isinstance(loaded, str) and loaded.strip():
        return [loaded.strip()]
    return [part.strip() for part in text.split(",") if part.strip()]


def as_float(value, default=0.0):
    if value is None:
        return default
    if isinstance(value, str):
        value = re.sub(r"[^0-9.\-]", "", value.replace(",", "").strip())
        if value in ("", "-", ".", "-."):
            return default
    try:
        return float(value)
    except (TypeError, ValueError):
        return default


def value_present(value):
    if value is None:
        return False
    if isinstance(value, str) and value.strip().lower() in ("", "null", "none"):
        return False
    return True


def fmt_num(value):
    number = float(value)
    if number.is_integer():
        return str(int(number))
    return f"{number:.2f}".rstrip("0").rstrip(".")


def ensure_update_log(conn):
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS ramen_updates (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            updated_at TEXT, name TEXT, action TEXT, source TEXT, summary TEXT
        )
        """
    )
    conn.commit()


def log_update(name, action, source, summary):
    conn = sqlite3.connect(DB_FILE)
    try:
        ensure_update_log(conn)
        conn.execute(
            "INSERT INTO ramen_updates (updated_at, name, action, source, summary) VALUES (?, ?, ?, ?, ?)",
            (datetime.now().strftime("%Y-%m-%d %H:%M:%S"), name, action, source, (summary or "")[:500]),
        )
        conn.commit()
    finally:
        conn.close()


def load_db():
    conn = sqlite3.connect(DB_FILE)
    try:
        ensure_primary_key(conn)
        ensure_update_log(conn)
        ensure_cup_catalog(conn)
        ensure_country_tags(conn)
        rows = conn.execute("SELECT * FROM ramen_nutrition").fetchall()
        cols = [desc[0] for desc in conn.execute("SELECT * FROM ramen_nutrition").description]
    finally:
        conn.close()
    db = {}
    for row in rows:
        item = dict(zip(cols, row))
        name = item.pop("name", None)
        if not name:
            continue
        item["cat"] = parse_str_list(item.get("cat"))
        item["allergy"] = parse_str_list(item.get("allergy"))
        for key in ("weight", "kcal", "na", "carbo", "sugar", "fat", "sat_fat", "trans", "chol", "pro", "fiber"):
            item[key] = as_float(item.get(key))
        item["note"] = item.get("note") or ""
        item["ingredients"] = item.get("ingredients") or ""
        item["brand"] = item.get("brand") or ""
        db[str(name)] = item
    return db


def reload_db():
    global DB
    DB = load_db()
    return DB


def save_ramen_record(name, data):
    conn = sqlite3.connect(DB_FILE)
    try:
        ensure_primary_key(conn)
        conn.execute(
            """
            INSERT OR REPLACE INTO ramen_nutrition (
                name, brand, cat, weight, kcal, na, carbo, sugar, fat, sat_fat, trans, chol, pro, fiber, note, ingredients, allergy
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                name, data.get("brand", ""), json.dumps(data.get("cat", []), ensure_ascii=False),
                as_float(data.get("weight")), as_float(data.get("kcal")), as_float(data.get("na")),
                as_float(data.get("carbo")), as_float(data.get("sugar")), as_float(data.get("fat")),
                as_float(data.get("sat_fat")), as_float(data.get("trans")), as_float(data.get("chol")),
                as_float(data.get("pro")), as_float(data.get("fiber")),
                data.get("note", "") or "", data.get("ingredients", "") or "",
                json.dumps(data.get("allergy", []), ensure_ascii=False),
            ),
        )
        conn.commit()
    finally:
        conn.close()


def adjusted_ref(sex, age, condition):
    ref = dict(REF_PROFILES.get((sex, age), REF_PROFILES[("남성", "성인 (19~64세)")]))
    if condition == "고혈압":
        ref["na"] = 1500
    elif condition == "고지혈증":
        ref["sat_fat"] = 7
    elif condition == "당뇨":
        ref["sugar"] = min(ref["sugar"], 25)
    return ref


def has_cup_marker(text):
    folded = text or ""
    return any(token in folded for token in ("컵", "사발", "용기"))


def product_country(name, data=None):
    cats = (data or {}).get("cat") or []
    if isinstance(cats, str):
        cats = parse_str_list(cats)
    for country in COUNTRY_ORDER:
        if country in cats:
            return country
    return detect_country(name, (data or {}).get("brand") or "", cats)


def product_form(name, data=None):
    cats = (data or {}).get("cat") or []
    if isinstance(cats, str):
        cats = parse_str_list(cats)
    if "봉지" in (name or ""):
        return "봉지"
    if "컵라면" in cats or has_cup_marker(name or ""):
        return "컵"
    if any("컵" in item for item in cats):
        return "컵"
    return "봉지"


def is_broth(name, data=None):
    cats = (data or {}).get("cat") or []
    if isinstance(cats, str):
        cats = parse_str_list(cats)
    text = f"{name or ''} {' '.join(cats)}"
    if "탕면" in text:
        return True
    if any(token in text for token in ("볶음", "비빔", "짜장", "짜파")):
        return False
    return True


def get_spiciness(name):
    if any(token in name for token in ("불닭", "틈새")):
        return "아주 매운맛"
    if any(token in name for token in ("매운맛", "짬뽕", "바담뽕", "신라면", "얼큰", "육개장", "쫄면", "비빔면", "김치", "삼양라면", "똠얌", "락사", "마살라", "칠리")):
        return "매운맛"
    if any(token in name for token in ("순한맛", "짜파게티", "멸치칼국수", "스낵면", "우동", "정면", "안성탕면", "꼬꼬면", "참깨", "컵누들", "짜장")):
        return "순한맛"
    return "보통맛"


def normalize_spiciness(text):
    text = text or ""
    if "아주" in text:
        return "아주 매운맛"
    if "순한" in text:
        return "순한맛"
    if "보통" in text or "약간" in text:
        return "보통맛"
    if "매운" in text or "매콤" in text:
        return "매운맛"
    return ""


def pct_of_ref(value, ref_val):
    if ref_val and ref_val > 0:
        return round((value / ref_val) * 100, 1)
    return 0.0


def risk_label(pct_val):
    if pct_val > 100:
        return "위험"
    if pct_val > 50:
        return "주의"
    return "양호"


def norm_name(value):
    text = re.sub(r"\([^)]*\)", "", value or "")
    text = re.sub(r"[\s_\-·]", "", text).lower()
    for _ in range(3):
        stripped = False
        for brand in BRAND_PREFIXES:
            if text.startswith(brand) and len(text) - len(brand) >= 2:
                nxt = text[len(brand):]
                if nxt in {"라면", "면", "컵", "국수", "맛"}:
                    continue
                text = nxt
                stripped = True
                if nxt.startswith(brand):
                    return text
                break
        if not stripped:
            break
    return text


def prefer_form(text):
    if has_cup_marker(text or ""):
        return "컵"
    if "봉지" in (text or ""):
        return "봉지"
    return ""


def match_ramen_name(recognized, prefer=""):
    names = list(DB.keys())
    needle = norm_name(recognized)
    if not needle:
        return None, []
    wanted = prefer or prefer_form(needle)

    def same_form(name):
        if not wanted:
            return True
        return product_form(name, DB.get(name)) == wanted

    exact = [name for name in names if norm_name(name) == needle and same_form(name)]
    if len(exact) == 1:
        return exact[0], []
    if len(exact) > 1:
        return None, exact[:4]

    def product_core(text):
        core = text
        for token in ("큰사발면", "사발면", "큰사발", "소컵", "컵면", "봉지", "용기", "사발", "컵"):
            core = core.replace(token, "")
        return core

    scored = []
    needle_cup = has_cup_marker(needle)
    needle_core = product_core(needle)
    for name in names:
        if not same_form(name):
            continue
        folded = norm_name(name)
        if not folded:
            continue
        same_container = needle_cup == has_cup_marker(folded)
        ratio = difflib.SequenceMatcher(None, needle, folded).ratio()
        generic = needle in {"라면", "면", "컵", "국수", "사발"} or not needle_core
        contained = same_container and (not generic) and (needle in folded or folded in needle)
        same_family = bool(needle_core) and needle_core == product_core(folded)
        score = 1.0 if same_family else ratio
        if same_family:
            for token in ("큰사발", "소컵", "사발면", "봉지"):
                if token in needle and token in folded:
                    score += 0.2
                elif token in needle and token not in folded:
                    score -= 0.2
        if contained or same_family or (same_container and ratio >= 0.72):
            scored.append((score, name))
    scored.sort(key=lambda item: item[0], reverse=True)
    if not scored:
        return None, []
    best_ratio = scored[0][0]
    close = [name for ratio, name in scored if best_ratio - ratio <= 0.08]
    if len(close) == 1 and best_ratio >= 0.5:
        return close[0], []
    if len(close) > 1:
        return None, close[:4]
    return None, []


def with_weight(name, weight):
    name = (name or "").strip() or "촬영 인식 라면"
    if weight and weight > 0 and not re.search(r"\(\s*\d", name):
        grams = int(weight) if float(weight).is_integer() else weight
        name = f"{name} ({grams}g)"
    return name


def card(name, data):
    return {
        "name": name,
        "brand": data.get("brand") or "",
        "country": product_country(name, data),
        "form": "컵라면" if product_form(name, data) == "컵" else "봉지라면",
        "cook": "국물" if is_broth(name, data) else "볶음",
        "spiciness": get_spiciness(name),
        "weight": data.get("weight") or 0,
        "kcal": data.get("kcal") or 0,
        "na": data.get("na") or 0,
        "sat_fat": data.get("sat_fat") or 0,
        "allergy": data.get("allergy") or [],
    }


def catalog():
    items = [card(name, data) for name, data in DB.items()]
    items.sort(key=lambda item: (COUNTRY_ORDER.index(item["country"]) if item["country"] in COUNTRY_ORDER else 99, item["name"]))
    counts = {}
    for item in items:
        counts[item["country"]] = counts.get(item["country"], 0) + 1
    return {
        "items": items,
        "countries": [country for country in COUNTRY_ORDER if counts.get(country)],
        "counts": counts,
        "ages": ["성인 (19~64세)", "노인 (65세 이상)", "청소년 (12~18세)"],
        "conditions": ["없음", "고혈압", "당뇨", "고지혈증", "간 질환"],
    }


def build_values(data, portion, ref):
    values = {
        "kcal": round(data["kcal"] * portion),
        "na": round(data["na"] * portion),
        "carbo": round(data["carbo"] * portion, 1),
        "sugar": round(data["sugar"] * portion, 1),
        "fat": round(data["fat"] * portion, 1),
        "sat_fat": round(data["sat_fat"] * portion, 1),
        "trans": round(data["trans"] * portion, 2),
        "chol": round(data["chol"] * portion),
        "pro": round(data["pro"] * portion, 1),
        "fiber": round(data["fiber"] * portion, 1),
    }
    percents = {
        "kcal": pct_of_ref(values["kcal"], ref["kcal"]),
        "na": pct_of_ref(values["na"], ref["na"]),
        "carbo": pct_of_ref(values["carbo"], ref["carbo"]),
        "sugar": pct_of_ref(values["sugar"], ref["sugar"]),
        "fat": pct_of_ref(values["fat"], ref["fat"]),
        "sat_fat": pct_of_ref(values["sat_fat"], ref["sat_fat"]),
        "chol": pct_of_ref(values["chol"], ref["chol"]),
        "fiber": pct_of_ref(values["fiber"], ref["fiber"]),
    }
    return values, percents


def build_tips(condition, name, data):
    form = product_form(name, data)
    broth = is_broth(name, data)
    if form == "컵" and broth:
        lead = "컵라면은 표시선까지 물을 넣고 국물은 절반만 드세요. 국물이 적어 짜고, 나트륨이 국물에 많이 남아 있습니다."
    elif form == "컵":
        lead = "볶음·비빔 컵은 물을 적게 넣고 소스를 남기면 나트륨과 당이 줄어듭니다."
    elif broth:
        lead = "국물을 절반 남기면 나트륨을 30~50% 줄일 수 있습니다."
    else:
        lead = "볶음·비빔은 국물 대신 소스에 나트륨이 몰려 있습니다. 소스를 남기세요."
    tips = [
        {"level": "ok", "text": lead},
        {"level": "ok", "text": "달걀, 두부, 닭가슴살을 더하면 포만감이 늘고 혈당이 덜 급하게 오릅니다."},
        {"level": "ok", "text": "먹은 뒤 물 300~500mL가 나트륨 배출에 도움이 됩니다."},
        {"level": "ok", "text": "주 1~2회, 야식보다 점심이 혈당 관리에 유리합니다."},
    ]
    extra = {
        "고혈압": "고혈압은 국물을 거의 남기고, 나트륨 1,500mg을 넘기지 않게 양을 줄이세요.",
        "당뇨": "당뇨는 면을 덜 넣고 채소를 늘린 뒤, 식후 혈당을 확인하세요.",
        "고지혈증": "고지혈증은 포화지방 7g을 넘기는 제품과 기름진 스프를 피하세요.",
        "간 질환": "간 질환은 튀긴 유탕면보다 건면이 부담이 적습니다.",
    }
    if condition in extra:
        tips.append({"level": "warn", "text": extra[condition]})
    return tips


def row(label, amount, reference, unit, desc):
    percent = pct_of_ref(amount, reference)
    return {
        "label": label,
        "amount": amount,
        "unit": unit,
        "percent": percent,
        "level": risk_label(percent),
        "desc": desc,
    }


def analyze(name, portion=1.0, sex="남성", age="성인 (19~64세)", condition="없음", spiciness=""):
    if name not in DB:
        raise KeyError(name)
    portion = min(1.5, max(0.3, float(portion or 1)))
    data = DB[name]
    ref = adjusted_ref(sex, age, condition)
    values, percents = build_values(data, portion, ref)
    spice = spiciness or get_spiciness(name)
    warnings = CONDITION_WARNINGS.get(condition, {})
    diseases = [
        ("간 건강", [
            row("포화지방", values["sat_fat"], ref["sat_fat"], "g", "간에 지방이 쌓이는 데 관여합니다."),
            row("총 지방", values["fat"], ref["fat"], "g", "지방이 많으면 간세포의 부담이 커집니다."),
            row("열량", values["kcal"], ref["kcal"], "kcal", "남는 열량은 간 지방으로 쌓일 수 있습니다."),
        ], ["fat", "kcal", "sat_fat"]),
        ("콜레스테롤", [
            row("포화지방", values["sat_fat"], ref["sat_fat"], "g", "LDL 콜레스테롤을 올리는 주요 요인입니다."),
            row("총 지방", values["fat"], ref["fat"], "g", "혈중 지질 농도를 올립니다."),
            row("콜레스테롤", values["chol"], ref["chol"], "mg", "식사로 들어온 콜레스테롤입니다."),
        ], ["sat_fat", "chol", "fat"]),
        ("당뇨 · 혈당", [
            row("탄수화물", values["carbo"], ref["carbo"], "g", "면발은 혈당을 빠르게 올립니다."),
            row("당류", values["sugar"], ref["sugar"], "g", "당류는 인슐린 부담으로 이어집니다."),
            row("열량", values["kcal"], ref["kcal"], "kcal", "남는 열량은 인슐린 저항과 연결됩니다."),
        ], ["carbo", "sugar"]),
        ("심혈관", [
            row("나트륨", values["na"], ref["na"], "mg", "나트륨은 혈압과 심장 부담을 올립니다."),
            row("포화지방", values["sat_fat"], ref["sat_fat"], "g", "동맥을 좁히는 방향의 지방입니다."),
            {
                "label": "트랜스지방",
                "amount": values["trans"],
                "unit": "g",
                "percent": 100 if values["trans"] > 0 else 0,
                "level": "위험" if values["trans"] > 0 else "양호",
                "text": "검출" if values["trans"] > 0 else "없음",
                "desc": "트랜스지방은 있는 것 자체가 불리합니다.",
            },
        ], ["na", "sat_fat"]),
    ]
    disease_payload = []
    for title, rows, keys in diseases:
        notes = []
        seen = set()
        for key in keys:
            if key in warnings and key not in seen:
                notes.append(warnings[key])
                seen.add(key)
        disease_payload.append({"title": title, "rows": rows, "warnings": notes})
    macros = [
        {"name": "탄수화물", "kcal": round(values["carbo"] * 4, 1)},
        {"name": "단백질", "kcal": round(values["pro"] * 4, 1)},
        {"name": "지방", "kcal": round(values["fat"] * 9, 1)},
    ]
    form_label = "컵라면" if product_form(name, data) == "컵" else "봉지라면"
    share = (
        f"[{name}] 건강 분석\n"
        f"섭취량 x{portion:.1f}배 · {spice}\n"
        f"열량 {values['kcal']}kcal ({percents['kcal']}%)\n"
        f"나트륨 {values['na']}mg ({percents['na']}%)\n"
        f"포화지방 {values['sat_fat']}g ({percents['sat_fat']}%)"
    )
    return {
        "name": name,
        "brand": data.get("brand") or "",
        "country": product_country(name, data),
        "form": form_label,
        "cook": "국물" if is_broth(name, data) else "볶음·비빔",
        "spiciness": spice,
        "portion": portion,
        "grams": round(data["weight"] * portion),
        "note": data.get("note") or "",
        "ingredients": data.get("ingredients") or "",
        "allergy": data.get("allergy") or [],
        "profile": {"sex": sex, "age": age, "condition": condition, "na_limit": ref["na"], "kcal_limit": ref["kcal"], "sat_limit": ref["sat_fat"]},
        "values": values,
        "percents": percents,
        "levels": {key: risk_label(val) for key, val in percents.items()},
        "macros": macros,
        "diseases": disease_payload,
        "tips": build_tips(condition, name, data),
        "share": share,
        "caption": {
            "고혈압": "고혈압이라 나트륨 100% 기준을 1,500mg으로 계산합니다.",
            "고지혈증": "고지혈증이라 포화지방 100% 기준을 7g으로 계산합니다.",
            "당뇨": "당뇨라 당류 100% 기준을 25g으로 계산합니다.",
        }.get(condition, ""),
    }


def ensure_schedule():
    conn = sqlite3.connect(SCHEDULE_DB)
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS tasks (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            title TEXT, task_date DATE, task_time TEXT, description TEXT, status TEXT
        )
        """
    )
    conn.commit()
    conn.close()


def extract_nutrient(desc, keyword, unit):
    if not desc:
        return 0
    found = re.search(rf"{keyword}:\s*([0-9.,]+)\s*{unit}", str(desc))
    return float(found.group(1).replace(",", "")) if found else 0


def meal_row(row):
    title = row[1] or ""
    desc = row[4] or ""
    category = ""
    matched = re.search(r"\[(.*?)\]", title)
    if matched:
        category = matched.group(1)
    ramen = ""
    ramen_match = re.search(r"식단 기록:\s*(.*?)\s*\(x", title)
    if ramen_match:
        ramen = ramen_match.group(1).strip()
    return {
        "id": row[0],
        "title": title,
        "date": row[2],
        "time": row[3],
        "description": desc,
        "status": row[5],
        "category": category or "미분류",
        "ramen": ramen,
        "kcal": extract_nutrient(desc, "열량", "kcal"),
        "na": extract_nutrient(desc, "나트륨", "mg"),
        "carbo": extract_nutrient(desc, "탄수화물", "g"),
        "pro": extract_nutrient(desc, "단백질", "g"),
        "sat_fat": extract_nutrient(desc, "포화지방", "g"),
    }


def list_meals():
    ensure_schedule()
    conn = sqlite3.connect(SCHEDULE_DB)
    try:
        rows = conn.execute("SELECT * FROM tasks ORDER BY task_date ASC, task_time ASC").fetchall()
    finally:
        conn.close()
    return [meal_row(row) for row in rows]


def add_meal(title, task_date, task_time, desc, status="완료"):
    ensure_schedule()
    conn = sqlite3.connect(SCHEDULE_DB)
    try:
        conn.execute(
            "INSERT INTO tasks (title, task_date, task_time, description, status) VALUES (?,?,?,?,?)",
            (title, task_date, task_time, desc, status),
        )
        conn.commit()
        meal_id = conn.execute("SELECT last_insert_rowid()").fetchone()[0]
    finally:
        conn.close()
    return meal_id


def save_analyzed_meal(report, meal="점심"):
    now = datetime.now()
    values = report["values"]
    percents = report["percents"]
    title = f"[{meal}] 🍜 식단 기록: {report['name']} (x{report['portion']:.1f}배)"
    desc = (
        f"【 섭취 영양 정보 】\n"
        f"✔️ 열량: {values['kcal']} kcal (일일 권장량의 {percents['kcal']}%)\n"
        f"✔️ 나트륨: {values['na']} mg (일일 권장량의 {percents['na']}%)\n"
        f"✔️ 포화지방: {values['sat_fat']} g (일일 권장량의 {percents['sat_fat']}%)\n"
        f"✔️ 탄수화물: {values['carbo']} g (일일 권장량의 {percents['carbo']}%)\n"
        f"✔️ 단백질: {values['pro']} g"
    )
    add_meal(title, now.strftime("%Y-%m-%d"), now.strftime("%H:%M"), desc, "완료")
    return {"ok": True, "when": now.strftime("%Y-%m-%d %H:%M")}


def set_meal_status(meal_id, status):
    ensure_schedule()
    conn = sqlite3.connect(SCHEDULE_DB)
    try:
        conn.execute("UPDATE tasks SET status = ? WHERE id = ?", (status, meal_id))
        conn.commit()
    finally:
        conn.close()


def delete_meal(meal_id):
    ensure_schedule()
    conn = sqlite3.connect(SCHEDULE_DB)
    try:
        conn.execute("DELETE FROM tasks WHERE id = ?", (meal_id,))
        conn.commit()
    finally:
        conn.close()


def load_api_key():
    if os.path.exists(API_KEY_FILE):
        with open(API_KEY_FILE, encoding="utf-8-sig") as handle:
            key = handle.read().strip()
            if key:
                return key
    return os.environ.get("GEMINI_API_KEY", "").strip()


def hide_secret(message, secret):
    text = str(message)
    if secret:
        text = text.replace(secret, "***")
    return text[:400]


def nutrition_from_result(result):
    raw = result.get("nutrition") or {}
    if not isinstance(raw, dict):
        raw = {}
    allergy = raw.get("allergy")
    if allergy is None:
        allergy = result.get("allergy") or []
    ingredients = raw.get("ingredients") or result.get("ingredients") or ""
    recognized = (result.get("recognized_name") or "").strip()
    form = (result.get("form") or "") + recognized
    style = result.get("style") or ""
    cat = ["촬영인식"]
    country = (result.get("country") or "").strip()
    if country not in COUNTRY_ORDER:
        country = detect_country(recognized, result.get("brand") or "", [])
    cat.append(country)
    cat.append("컵라면" if has_cup_marker(form) else "봉지라면")
    if "볶음" in style or "비빔" in style:
        cat.append("비빔/볶음")
    return {
        "brand": (result.get("brand") or "촬영인식").strip(),
        "cat": cat,
        "weight": as_float(raw.get("weight")),
        "kcal": as_float(raw.get("kcal")),
        "na": as_float(raw.get("na")),
        "carbo": as_float(raw.get("carbo")),
        "sugar": as_float(raw.get("sugar")),
        "fat": as_float(raw.get("fat")),
        "sat_fat": as_float(raw.get("sat_fat")),
        "trans": as_float(raw.get("trans")),
        "chol": as_float(raw.get("chol")),
        "pro": as_float(raw.get("pro")),
        "fiber": as_float(raw.get("fiber")),
        "ingredients": ingredients if isinstance(ingredients, str) else "",
        "allergy": parse_str_list(allergy),
        "note": "",
    }


def resolve_product(result):
    raw_name = (result.get("recognized_name") or "").strip()
    nutrition = nutrition_from_result(result)
    named = with_weight(raw_name, nutrition["weight"])
    prefer = prefer_form(f"{result.get('form') or ''} {raw_name}")
    for candidate in (raw_name, named):
        if not candidate:
            continue
        if candidate in DB and (not prefer or product_form(candidate, DB[candidate]) == prefer):
            return "db", candidate, []
        matched, options = match_ramen_name(candidate, prefer)
        if matched:
            return "db", matched, []
        if options:
            return "choose", None, options
    return "new", named, []


def photo_product_name(result):
    nutrition = nutrition_from_result(result)
    return with_weight((result.get("recognized_name") or "").strip(), nutrition["weight"])


def sync_photo_to_db(name, result, create=False):
    raw = result.get("nutrition") or {}
    if not isinstance(raw, dict) or not (value_present(raw.get("kcal")) or value_present(raw.get("na"))):
        return None
    if name not in DB:
        if not create:
            return None
        data = nutrition_from_result(result)
        barcode = result.get("barcode") or ""
        data["note"] = "촬영으로 자동 등록한 영양성분입니다."
        if barcode:
            data["note"] += f" 바코드 {barcode}."
        save_ramen_record(name, data)
        DB[name] = data
        log_update(name, "추가", "촬영", "포장에서 새 제품 등록")
        return ["신규 등록"]
    current = DB[name]
    updated = dict(current)
    changes = []
    for key, label in FIELD_LABELS.items():
        if not value_present(raw.get(key)):
            continue
        new_val = round(as_float(raw.get(key)), 2)
        old_val = round(as_float(current.get(key)), 2)
        if abs(new_val - old_val) > 0.05:
            updated[key] = new_val
            changes.append(f"{label} {fmt_num(old_val)}→{fmt_num(new_val)}")
    ingredients = raw.get("ingredients") or ""
    if isinstance(ingredients, str) and ingredients.strip() and ingredients.strip() != (current.get("ingredients") or ""):
        updated["ingredients"] = ingredients.strip()
        changes.append("원재료")
    if value_present(raw.get("allergy")):
        allergy = parse_str_list(raw.get("allergy"))
        if allergy and allergy != (current.get("allergy") or []):
            updated["allergy"] = allergy
            changes.append("알레르기")
    brand = (result.get("brand") or "").strip()
    if brand and brand not in ("촬영인식", "AI판독") and brand != (current.get("brand") or ""):
        updated["brand"] = brand
        changes.append("제조사")
    if not changes:
        log_update(name, "확인", "촬영", "포장 숫자와 DB가 같습니다")
        return []
    stamp = datetime.now().strftime("%Y-%m-%d %H:%M")
    updated["note"] = f"{stamp} 촬영 자동 갱신: {', '.join(changes)}"
    save_ramen_record(name, updated)
    DB[name] = updated
    log_update(name, "수정", "촬영", ", ".join(changes))
    return changes


def read_barcode(image):
    try:
        return scan_barcode.read_barcode(image)
    except Exception:
        return None


def clean_barcode(code):
    digits = re.sub(r"\D", "", str(code or ""))
    return digits if len(digits) in (8, 12, 13) else ""


def ensure_barcodes(conn):
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS ramen_barcodes (
            barcode TEXT PRIMARY KEY, name TEXT NOT NULL, added_at TEXT
        )
        """
    )
    conn.commit()


def find_by_barcode(code):
    """바코드에 연결된 라면 이름. 연결이 없거나 라면이 지워졌으면 None."""
    code = clean_barcode(code)
    if not code:
        return None
    conn = sqlite3.connect(DB_FILE)
    try:
        ensure_barcodes(conn)
        row = conn.execute("SELECT name FROM ramen_barcodes WHERE barcode = ?", (code,)).fetchone()
    finally:
        conn.close()
    if row and row[0] in DB:
        return row[0]
    return None


def link_barcode(code, name):
    code = clean_barcode(code)
    if not code or name not in DB:
        return False
    conn = sqlite3.connect(DB_FILE)
    try:
        ensure_barcodes(conn)
        conn.execute(
            "INSERT OR REPLACE INTO ramen_barcodes (barcode, name, added_at) VALUES (?, ?, ?)",
            (code, name, datetime.now().strftime("%Y-%m-%d %H:%M:%S")),
        )
        conn.commit()
    finally:
        conn.close()
    log_update(name, "바코드", "스캔", code)
    return True


def scan_outcome(image):
    """바코드만 읽는다. Gemini 키가 없어도 된다."""
    code = read_barcode(image)
    if not code:
        return {"status": "none"}
    name = find_by_barcode(code)
    if name:
        return {"status": "ok", "name": name, "barcode": code, "source": "barcode", "changes": []}
    return {"status": "unknown", "barcode": code}


def friendly_ai_error(exc, api_key):
    text = str(exc)
    if "API key not valid" in text or "API_KEY_INVALID" in text or "ACCESS_TOKEN_TYPE_UNSUPPORTED" in text:
        return ("Gemini API 키가 거부되었습니다. Google(aistudio.google.com)에서 'AIza'로 시작하는 키를 새로 받아 "
                "gemini_api_key.txt 에 넣어 주세요. 바코드 스캔과 목록 선택은 키 없이 됩니다.")
    if "quota" in text.lower() or "429" in text:
        return "Gemini 사용량 한도를 넘었습니다. 잠시 뒤 다시 찍어 주세요."
    return hide_secret(text, api_key)


def analyze_package_image(image):
    import google.generativeai as genai

    api_key = load_api_key()
    if not api_key:
        raise RuntimeError("gemini_api_key.txt 에 API 키가 없습니다. 목록에서 제품을 고르면 분석은 됩니다.")
    barcode = read_barcode(image)
    names = list(DB.keys())
    prompt = f"""
당신은 라면 포장 판독기다. 사진 속 제품명, 영양성분표, 원재료, 알레르기 표시를 읽고 JSON만 출력한다.

규칙:
- 아래 목록과 같은 제품이면 match_type은 EXISTING, recognized_name은 목록 문장을 한 글자도 바꾸지 않고 복사한다.
- 목록에 없으면 match_type은 NEW이고, 포장에 적힌 제품명을 recognized_name에 적는다.
- nutrition 숫자는 1봉지 또는 1컵 전체 기준이다. 100g당 숫자만 있으면 내용량으로 환산한다.
- 컵, 사발, 용기, 큰사발이면 form은 컵이다. 봉지면 form은 봉지다.
- country는 제조국이다. 농심·오뚜기·삼양·팔도·풀무원은 한국이다.
- 국물이 있으면 style은 국물, 볶음·비빔·짜장이면 style은 볶음이다.
- 나트륨 단위는 mg, 열량은 kcal이다.
- 읽을 수 없는 숫자는 null로 둔다. 추측으로 채우지 않는다.
- allergy는 한글 배열이다.

등록 목록:
{chr(10).join(names)}

JSON 형식:
{{
  "match_type": "EXISTING 또는 NEW",
  "recognized_name": "제품명",
  "form": "컵 또는 봉지",
  "style": "국물 또는 볶음",
  "country": "한국",
  "brand": "제조사",
  "spiciness": "아주 매운맛 또는 매운맛 또는 보통맛 또는 순한맛",
  "recipe": "같이 넣으면 좋은 재료 한 문장",
  "barcode": null,
  "nutrition": {{
    "weight": 120, "kcal": 500, "na": 1790, "carbo": 80, "sugar": 4,
    "fat": 16, "sat_fat": 8, "trans": 0, "chol": 0, "pro": 10, "fiber": 2,
    "ingredients": "원재료 문장",
    "allergy": ["밀", "대두"]
  }}
}}
"""
    genai.configure(api_key=api_key)
    last_error = None
    for model_name in ANALYSIS_MODELS:
        try:
            model = genai.GenerativeModel(model_name)
            response = model.generate_content(
                [prompt, image],
                generation_config={"temperature": 0.0, "response_mime_type": "application/json"},
                request_options={"timeout": 60},
            )
            text = (getattr(response, "text", None) or "").strip()
            if not text:
                raise RuntimeError("사진에서 글자를 읽지 못했습니다.")
            text = re.sub(r"^```(?:json)?\s*|\s*```$", "", text)
            result = json.loads(text)
            if barcode and not result.get("barcode"):
                result["barcode"] = barcode
            return result
        except Exception as exc:
            last_error = exc
            if "API key not valid" in str(exc):
                break
    raise RuntimeError(friendly_ai_error(last_error, api_key))


def photo_outcome(result, choice=None, create=False):
    kind, name, options = resolve_product(result)
    if choice:
        kind, name = ("new", photo_product_name(result)) if create else ("db", choice)
    if kind == "choose" and not choice:
        return {
            "status": "choose",
            "recognized_name": (result.get("recognized_name") or "").strip(),
            "options": options,
            "recipe": (result.get("recipe") or "").strip(),
        }
    if kind == "new":
        saved = name or photo_product_name(result)
        changes = sync_photo_to_db(saved, result, create=True)
        if changes is None:
            return {"status": "no_nutrition", "recognized_name": saved}
        name = saved
        source = "label"
    else:
        changes = sync_photo_to_db(name, result, create=False)
        source = "db"
    if name in DB:
        link_barcode(result.get("barcode"), name)
    spice = normalize_spiciness(result.get("spiciness"))
    return {
        "status": "ok",
        "name": name,
        "source": source,
        "changes": changes or [],
        "recipe": (result.get("recipe") or "").strip(),
        "spiciness": spice,
        "barcode": result.get("barcode") or "",
        "read_name": (result.get("recognized_name") or "").strip(),
    }


reload_db()
ensure_schedule()

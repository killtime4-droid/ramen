"""식약처 식품영양성분DB(CSV/XLSX)에서 라면류만 뽑아 앱 DB에 합친다.

    venv\\Scripts\\python.exe mobile\\merge_mfds_ramen.py                  # 프로젝트의 mfds 폴더·최상위의 파일 자동 탐색
    venv\\Scripts\\python.exe mobile\\merge_mfds_ramen.py 파일1.csv 파일2.xlsx

병합 우선순위
  1) 수동 검증 데이터(source 없음) — 절대 덮어쓰지 않는다.
  2) 식약처 공식 데이터(source="mfds") — 영양성분은 식약처 값을 쓴다.
  3) Open Food Facts(source="off", build_ramen_db.py 가 만든 mobile/off_items.json)
     · 수동·식약처 제품과 같은 제품이면 바코드만 가져와 그 항목에 붙인다.
     · 짝이 없는 해외·신상 라면만 새로 추가한다.

주의: off·mfds 항목을 다시 만든다. 누락 값만 보강할 때는 docs/merge_guide.md 를 먼저 읽는다.

표준 라이브러리만 쓴다. XLSX 는 zip+xml 로 직접 읽는다(openpyxl 불필요).
"""
import csv
import glob
import io
import json
import os
import re
import sys
import zipfile
import xml.etree.ElementTree as ET
from collections import Counter

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(errors="replace")

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, HERE)

import build_ramen_db as off  # noqa: E402  (squash, BRANDS, ALIASES, 매칭 도구 공유)

OUT = off.OUT
MFDS_ITEMS = os.path.join(HERE, "mfds_items.json")
SEARCH_DIRS = [os.path.join(ROOT, "mfds"), os.path.join(ROOT, "data"), ROOT]
NUTRIENTS = off.NUTRIENTS

# ---------------------------------------------------------------- 컬럼 이름 유연 매핑
# 각 항목에 대해 '정규화된 컬럼명'에 들어 있으면 되는 후보 말. 앞에 있을수록 우선.
COLUMNS = {
    "name": ["식품명", "제품명", "품목명", "상품명", "foodname"],
    "maker": ["제조사명", "제조사", "업체명", "제조업체", "제조원", "수입업체명", "유통업체명", "maker"],
    "class1": ["식품대분류명", "대분류명", "식품대분류", "대분류", "식품군"],
    "class2": ["대표식품명", "식품중분류명", "중분류명", "식품소분류명", "소분류명", "식품세분류명", "식품유형", "품목유형", "식품분류"],
    "kind": ["데이터구분명", "데이터구분", "db구분"],
    "basis": ["영양성분함량기준량", "영양성분기준량", "기준량", "함량기준"],
    "weight": ["식품중량", "총내용량", "내용량", "중량", "1회제공량", "1회섭취참고량"],
    "serving": ["1회제공량", "1회섭취참고량"],
    "kcal": ["에너지(kcal)", "에너지", "열량(kcal)", "열량", "energy"],
    "na": ["나트륨(mg)", "나트륨", "sodium"],
    "carbo": ["탄수화물(g)", "탄수화물", "carbohydrate"],
    "sugar": ["당류(g)", "총당류(g)", "당류", "총당류", "sugar"],
    "fat": ["지방(g)", "지방", "fat"],
    "sat_fat": ["포화지방산(g)", "포화지방(g)", "포화지방산", "포화지방"],
    "trans": ["트랜스지방산(g)", "트랜스지방(g)", "트랜스지방산", "트랜스지방"],
    "chol": ["콜레스테롤(mg)", "콜레스테롤"],
    "pro": ["단백질(g)", "단백질", "protein"],
    "fiber": ["식이섬유(g)", "총식이섬유(g)", "식이섬유", "총식이섬유"],
    "code": ["식품코드", "품목제조보고번호", "품목보고번호"],
    "barcode": ["바코드", "유통바코드", "gtin", "barcode"],
}
# '지방'이 '포화지방'·'트랜스지방' 컬럼에 잘못 붙지 않게, 이 말이 들어간 컬럼은 해당 항목에서 뺀다.
EXCLUDE = {
    "fat": ["포화", "트랜스", "불포화", "지방산"], "sugar": ["알코올", "당알"], "kcal": ["kj"],
    "weight": ["기준량"], "name": ["대표", "분류"], "na": [], "carbo": [],
}

# ---------------------------------------------------------------- 라면류 판별
INCLUDE_RE = re.compile(r"라면|라멘|우동|짜장|짜파|짬뽕|컵면|사발면|국수|칼국수|쌀국수|탕면|볶음면|비빔면|냉면|쫄면|"
                        r"유탕면|건면|숙면|생면|면류|누들|noodle|ramen|ramyun|udon", re.I)
# 면이 들어가도 라면 제품이 아닌 것: 소스·과자·만두·떡볶이 등
EXCLUDE_RE = re.compile(r"소스|양념|분말스프|스프만|과자|스낵|뿌셔|만두|떡볶이|어묵|김밥|빵|쿠키|사리$|라면사리|"
                        r"음료|드레싱|볶음밥|우동국물|육수", re.I)
FOOD_KINDS_SKIP = re.compile(r"음식|외식|원재료|농축수산", re.I)  # 가공식품만 남긴다


def norm_col(text):
    return re.sub(r"[\s_]+", "", str(text or "")).lower().replace("（", "(").replace("）", ")")


def map_columns(header):
    """{항목: 컬럼 인덱스}. 정확히 같은 이름 → 포함 관계 순으로 찾는다."""
    cols = [norm_col(h) for h in header]
    found = {}
    for key, candidates in COLUMNS.items():
        bad = EXCLUDE.get(key, [])
        for cand in candidates:
            c = norm_col(cand)
            exact = [i for i, col in enumerate(cols) if col == c and i not in found.values()]
            loose = [i for i, col in enumerate(cols) if c in col and not any(b in col for b in bad) and i not in found.values()]
            hit = exact or loose
            if hit:
                found[key] = hit[0]
                break
    return found


# ---------------------------------------------------------------- 파일 읽기
def decode(raw):
    """utf-8-sig → utf-8 → cp949 → euc-kr 순으로 시도. 한글이 깨지지 않는 쪽을 고른다."""
    for enc in ("utf-8-sig", "utf-8", "cp949", "euc-kr"):
        try:
            text = raw.decode(enc)
        except UnicodeDecodeError:
            continue
        if "�" not in text[:5000]:
            return text, enc
    return raw.decode("cp949", errors="replace"), "cp949(일부 깨짐)"


def read_csv(path):
    with open(path, "rb") as handle:
        text, enc = decode(handle.read())
    sample = text[:4000]
    try:
        dialect = csv.Sniffer().sniff(sample, delimiters=",\t;|")
    except csv.Error:
        dialect = csv.excel
    rows = list(csv.reader(io.StringIO(text), dialect))
    return rows, enc


def read_xlsx(path):
    """모든 시트를 이어서 돌려준다(첫 시트의 머리글 줄 기준)."""
    ns = {"m": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}
    rel_ns = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id"
    with zipfile.ZipFile(path) as z:
        shared = []
        if "xl/sharedStrings.xml" in z.namelist():
            root = ET.fromstring(z.read("xl/sharedStrings.xml"))
            for si in root.findall("m:si", ns):
                shared.append("".join(t.text or "" for t in si.iter(f"{{{ns['m']}}}t")))
        rels = ET.fromstring(z.read("xl/_rels/workbook.xml.rels"))
        targets = {r.get("Id"): r.get("Target") for r in rels}
        book = ET.fromstring(z.read("xl/workbook.xml"))
        sheets = []
        for sheet in book.find("m:sheets", ns):
            target = targets.get(sheet.get(rel_ns), "")
            target = target.lstrip("/")
            sheets.append(target if target.startswith("xl/") else f"xl/{target}")
        all_rows = []
        for sheet_path in sheets:
            root = ET.fromstring(z.read(sheet_path))
            for row in root.iter(f"{{{ns['m']}}}row"):
                values = {}
                for cell in row.findall("m:c", ns):
                    ref = cell.get("r", "")
                    letters = re.match(r"[A-Z]+", ref)
                    col = 0
                    for ch in letters.group(0) if letters else "":
                        col = col * 26 + ord(ch) - 64
                    kind = cell.get("t")
                    v = cell.find("m:v", ns)
                    if kind == "s" and v is not None:
                        text = shared[int(v.text)]
                    elif kind == "inlineStr":
                        text = "".join(t.text or "" for t in cell.iter(f"{{{ns['m']}}}t"))
                    else:
                        text = v.text if v is not None else ""
                    values[col - 1] = text
                if values:
                    width = max(values) + 1
                    all_rows.append([values.get(i, "") for i in range(width)])
        return all_rows, "xlsx"


def read_table(path):
    rows, enc = read_xlsx(path) if path.lower().endswith((".xlsx", ".xlsm")) else read_csv(path)
    # 머리글 줄: '식품명/제품명'과 '나트륨'이 함께 있는 첫 줄(파일 위쪽 안내 문구를 건너뛴다)
    for i, row in enumerate(rows[:30]):
        cols = map_columns(row)
        if "name" in cols and ("na" in cols or "kcal" in cols):
            return row, rows[i + 1:], enc
    raise ValueError("머리글(식품명·나트륨)을 찾지 못했습니다")


# ---------------------------------------------------------------- 정제
def number(text):
    """'1,790', '1790mg', '-', '' , 'tr' → 숫자 또는 None."""
    s = str(text or "").strip().replace(",", "")
    if not s or s in ("-", "—", "N/A", "NA") or s.lower() in ("tr", "trace", "미량"):
        return 0.0 if s.lower() in ("tr", "trace", "미량") else None
    m = re.search(r"-?\d+(?:\.\d+)?", s)
    return float(m.group(0)) if m else None


def grams(text):
    """'120g', '120 g', '1봉(120g)', '5개입(600g)' → 1개 무게(g)."""
    s = str(text or "")
    multi = re.search(r"(\d+(?:\.\d+)?)\s*g\s*[x×*]\s*(\d+)", s, re.I) or re.search(r"(\d+)\s*[x×*]\s*(\d+(?:\.\d+)?)\s*g", s, re.I)
    if multi:
        a, b = (float(v) for v in multi.groups())
        return min(a, b) if min(a, b) >= 30 else max(a, b)
    m = re.search(r"(\d+(?:\.\d+)?)\s*(g|그램|ml)", s, re.I) or re.fullmatch(r"\s*(\d+(?:\.\d+)?)\s*", s)
    return float(m.group(1)) if m else None


def clean_maker(text):
    s = re.sub(r"\(주\)|㈜|주식회사|\(유\)|유한회사|\(株\)|co\.?,?\s*ltd\.?|inc\.?|corp\.?", "", str(text or ""), flags=re.I)
    s = re.sub(r"\s+", " ", s).strip(" ,·")
    key = off.squash(s)
    for alias in sorted(off.BRANDS, key=len, reverse=True):
        if key.startswith(off.squash(alias)):
            return off.BRANDS[alias][0], off.BRANDS[alias][1]
    return s, None


def is_ramen(fields):
    name = fields.get("name", "")
    classes = " ".join(fields.get(k, "") for k in ("class1", "class2"))
    if FOOD_KINDS_SKIP.search(fields.get("kind", "")):
        return False
    if EXCLUDE_RE.search(name):
        return False
    if fields.get("class1") and not re.search(r"면|국수|즉석", fields["class1"]):
        return False  # 대분류가 있으면 면류여야 한다(과자류의 '라면땅' 등 제외)
    return bool(INCLUDE_RE.search(f"{name} {classes}"))


def row_to_item(fields):
    """식약처 한 줄 → (앱 항목, 버린 이유). 값은 1개(봉지·컵) 기준."""
    name = re.sub(r"\s+", " ", fields.get("name", "")).strip()
    maker, maker_country = clean_maker(fields.get("maker", ""))
    weight = grams(fields.get("weight")) or grams(fields.get("serving"))
    # 기준량 컬럼이 있으면 그 값(보통 100g). 없으면: 열량 컬럼 이름에 '100g'이 있을 때만 100g당, 아니면 1개(총량) 기준으로 본다.
    basis_text = fields.get("basis", "")
    if basis_text:
        basis = grams(basis_text) or 100.0
    else:
        basis = 100.0 if fields.get("_per100") else weight
    if not weight or not 30 <= weight <= 400:
        return None, "무게 없음"
    scale = weight / basis
    v = {key: number(fields.get(key)) for key in ("kcal", "na", "carbo", "sugar", "fat", "sat_fat", "trans", "chol", "pro", "fiber")}
    if v["kcal"] is None or not v["kcal"]:
        return None, "열량 없음"
    if v["na"] is None or not v["na"]:
        return None, "나트륨 없음"
    # 단위가 g 로 적힌 나트륨(예: 1.79) → mg
    if v["na"] < 20:
        v["na"] *= 1000
    item = {
        "name": "", "brand": maker or "-", "country": maker_country or "한국",
        "form": "컵라면" if off.CUP_RE.search(f"{name} {fields.get('class2', '')}") or "컵면" in fields.get("class2", "") else "봉지라면",
        "broth": not off.NO_BROTH_RE.search(name),
        "spiciness": "매운맛" if off.SPICY_RE.search(name) else "순한맛" if off.MILD_RE.search(name) else "보통맛",
        "note": f"식약처 식품영양성분DB · {basis:g}g당 값을 {weight:g}g으로 환산" if basis != weight else "식약처 식품영양성분DB · 1개 기준",
        "ingredients": "", "allergy": [],
        "weight": round(weight, 1),
        "kcal": round(v["kcal"] * scale), "na": round(v["na"] * scale),
        "carbo": off.r1((v["carbo"] or 0) * scale), "sugar": off.r1((v["sugar"] or 0) * scale),
        "fat": off.r1((v["fat"] or 0) * scale), "sat_fat": off.r1((v["sat_fat"] or 0) * scale),
        "trans": off.r1((v["trans"] or 0) * scale), "chol": round((v["chol"] or 0) * scale),
        "pro": off.r1((v["pro"] or 0) * scale), "fiber": off.r1((v["fiber"] or 0) * scale),
        "barcode": off.norm_code(fields.get("barcode", "")),
        "mfds_code": fields.get("code", ""),
        "source": "mfds",
    }
    k100 = item["kcal"] / weight * 100
    na100 = item["na"] / weight * 100
    if not 100 <= k100 <= 650:
        return None, "열량 비정상"
    if not 100 <= na100 <= 4000:
        return None, "나트륨 비정상"
    shown = name if not maker or off.squash(name).startswith(off.squash(maker)) else f"{maker} {name}"
    item["name"] = f"{shown} ({weight:g}g)"
    return item, ""


def find_files(paths):
    if paths:
        return paths
    found = []
    for folder in SEARCH_DIRS:
        for pattern in ("*.csv", "*.xlsx", "*.xlsm"):
            for path in glob.glob(os.path.join(folder, pattern)):
                base = os.path.basename(path)
                if base.startswith("~$"):
                    continue
                # 식약처 파일로 보이는 것만(이름 또는 머리글로 확인)
                try:
                    header, _, _ = read_table(path)
                except Exception:  # noqa: BLE001
                    continue
                if path not in found and "name" in map_columns(header):
                    found.append(path)
    return found


def extract(paths):
    items, reasons, files = [], Counter(), []
    for path in paths:
        try:
            header, rows, enc = read_table(path)
        except Exception as error:  # noqa: BLE001
            print(f"  건너뜀 {os.path.basename(path)}: {error}")
            continue
        cols = map_columns(header)
        files.append({"file": os.path.basename(path), "encoding": enc, "rows": len(rows),
                      "columns": {k: header[i] for k, i in cols.items()}})
        per100 = "kcal" in cols and "100" in str(header[cols["kcal"]])
        for row in rows:
            fields = {k: (row[i] if i < len(row) else "") for k, i in cols.items()}
            fields["_per100"] = per100
            if not fields.get("name"):
                continue
            if not is_ramen(fields):
                reasons["라면류 아님"] += 1
                continue
            item, reason = row_to_item(fields)
            if reason:
                reasons[reason] += 1
            else:
                items.append(item)
    return items, reasons, files


# ---------------------------------------------------------------- 3단 병합
def core(name, brand):
    """비교용 이름: 무게·브랜드·흔한 꾸밈말을 뺀 핵심."""
    s = re.sub(r"\(\s*[\d.]+\s*g\)\s*$", "", name)
    s = off.squash(s)
    b = off.squash(brand)
    if b and s.startswith(b):
        s = s[len(b):]
    # 같은 제품의 포장 표기 차이(사발면·큰컵·봉지 등)는 무시한다. 봉지/컵 구분과 무게로 따로 가른다.
    for word in ("큰사발면", "큰사발", "사발면", "사발", "소컵", "큰컵", "용기면", "컵", "봉지", "멀티", "번들", "5입", "4입",
                 "일본", "태국", "대만", "베트남", "인도네시아"):
        s = s.replace(word, "")
    return s


def same_weight(a, b, tol=0.2):
    return not a or not b or abs(a - b) / max(a, b) <= tol


def bigrams(text):
    return {text[i:i + 2] for i in range(len(text) - 1)} if len(text) > 1 else {text}


def similarity(a, b):
    """글자 2-gram 다이스 계수(0~1). 한쪽이 다른 쪽을 통째로 품으면 길이 비율을 반영해 가산."""
    if not a or not b:
        return 0.0
    x, y = bigrams(a), bigrams(b)
    dice = 2 * len(x & y) / (len(x) + len(y))
    if a in b or b in a:
        dice = max(dice, min(len(a), len(b)) / max(len(a), len(b)) + 0.25)
    return min(dice, 1.0)


LINK_MIN = 0.72      # 이름 유사도 하한
LINK_MARGIN = 0.08   # 1등과 2등 후보 차이가 이보다 작으면 애매하므로 연결하지 않는다
LINK_WEIGHT = 0.10   # 용량(g) 허용 오차 ±10%


def merge_all(base, mfds_items, off_items):
    manual = [item for item in base["items"] if item.get("source") not in ("off", "mfds")]
    manual_by_name = {item["name"]: item for item in manual}
    barcodes = {code: name for code, name in (base.get("barcodes") or {}).items() if name in manual_by_name}
    stats = Counter()
    links = []

    # 2순위 식약처: 수동과 겹치면 버린다(수동 우선), 식약처끼리 중복도 정리
    manual_keys = [(off.squash(m["brand"]), core(m["name"], m["brand"]), m) for m in manual]
    mfds_kept, seen = [], {}
    for item in sorted(mfds_items, key=off.filled, reverse=True):
        key = core(item["name"], item["brand"])
        brand = off.squash(item["brand"])
        dup = next((m for b, c, m in manual_keys if b == brand and c and c == key and m["form"] == item["form"]
                    and same_weight(m.get("weight"), item["weight"])), None)
        if dup:
            stats["식약처→수동 중복"] += 1
            if item.get("barcode"):
                barcodes.setdefault(item["barcode"], dup["name"])
            continue
        sig = (brand, key, round(item["weight"] / 5))
        if sig in seen:
            stats["식약처 내부 중복"] += 1
            continue
        seen[sig] = item
        mfds_kept.append(item)
    names = set(manual_by_name)
    for item in mfds_kept:
        if item["name"] in names:
            item["name"] = f"{item['name'][:-1]} · 식약처)"
        names.add(item["name"])
        if item.get("barcode"):
            barcodes.setdefault(item["barcode"], item["name"])

    # 3순위 OFF: 수동(별칭) → 식약처(이름·제조사) 순으로 짝을 찾고, 짝이 있으면 바코드만 붙인다.
    mfds_index = [(off.squash(m["brand"]), core(m["name"], m["brand"]), m) for m in mfds_kept]
    off_new = []
    for item in sorted(off_items, key=off.filled, reverse=True):
        item = dict(item)
        code = item["barcode"]
        hay = item.get("_hay") or off.squash(item["name"])
        if code in barcodes:
            stats["OFF 바코드 중복"] += 1
            continue
        manual_name = off.match_manual(dict(item, _hay=hay), manual_by_name)
        if manual_name:
            barcodes[code] = manual_name
            links.append({"barcode": code, "to": manual_name, "from": item["name"], "tier": "수동"})
            continue
        # 식약처 연결 조건(모두 만족): 제조사 동일 · 봉지/컵 동일 · 용량 ±10%(둘 다 알 때만) · 이름 유사도 0.72 이상 · 2등과 0.08 이상 차이
        brand = off.squash(item["brand"])
        off_core = core(item["name"], item["brand"])
        per100 = item["name"].endswith("(100g당)")
        scored = []
        for b, c, m in mfds_index:
            if b != brand or len(c) < 2 or m["form"] != item["form"] or per100:
                continue
            if not (m.get("weight") and item.get("weight")) or not same_weight(m["weight"], item["weight"], LINK_WEIGHT):
                continue
            score = max(similarity(c, off_core), similarity(c, hay) if c in hay and len(c) >= 3 else 0)
            if score >= LINK_MIN:
                scored.append((score, m))
        scored.sort(key=lambda s: -s[0])
        best = None
        if scored and (len(scored) == 1 or scored[0][0] - scored[1][0] >= LINK_MARGIN):
            best = (None, scored[0][1])
        elif scored:
            stats["애매해서 연결 안 함"] += 1
        if best:
            target = best[1]
            target.setdefault("barcodes", [])
            if not target.get("barcode"):
                target["barcode"] = code
            target["barcodes"].append(code)
            barcodes[code] = target["name"]
            links.append({"barcode": code, "to": target["name"], "from": item["name"], "tier": "식약처"})
            continue
        off_new.append(item)

    # 남은 OFF 끼리 중복 제거(기존 build_ramen_db 규칙 재사용)
    shell = dict(base, items=manual + mfds_kept, barcodes=barcodes)
    for m in mfds_kept:
        m["source"] = "manual-tmp"  # off.merge 가 수동으로 보도록 잠시 표시
    merged, off_report = off.merge(shell, off_new)
    for m in mfds_kept:
        m["source"] = "mfds"
        m.pop("barcodes", None) if not m.get("barcodes") else None
    off_added = [i for i in merged["items"] if i.get("source") == "off"]
    order = base.get("countries") or []
    mfds_sorted = sorted(mfds_kept, key=lambda it: (order.index(it["country"]) if it["country"] in order else 99, it["name"]))
    payload = dict(base, items=manual + mfds_sorted + off_added, barcodes=merged["barcodes"],
                   version=int(base.get("version") or 1) + 1, off_items=len(off_added), mfds_items=len(mfds_sorted))
    summary = {
        "manual": len(manual),
        "mfds_added": len(mfds_sorted),
        "barcode_links": len(links) + len(off_report["manual_links"]),
        "barcode_links_mfds": sum(1 for l in links if l["tier"] == "식약처"),
        "barcode_links_manual": sum(1 for l in links if l["tier"] == "수동") + len(off_report["manual_links"]),
        "off_added": len(off_added),
        "off_overseas": sum(1 for i in off_added if i["country"] != "한국"),
        "off_korea_new": sum(1 for i in off_added if i["country"] == "한국"),
        "barcodes_total": len(merged["barcodes"]),
        "notes": dict(stats),
        "links": links[:300],
    }
    return payload, summary


def build(paths=None, write=True, quiet=False):
    base = off.load_current()
    files = find_files(paths or [])
    if paths is None and not files:
        files = []
    mfds_items, reasons, info = extract(files)
    if files or not os.path.exists(MFDS_ITEMS):
        with open(MFDS_ITEMS, "w", encoding="utf-8") as handle:
            json.dump(mfds_items, handle, ensure_ascii=False)
    else:  # 이번에 파일이 없으면 지난번에 뽑아 둔 결과를 쓴다
        with open(MFDS_ITEMS, encoding="utf-8") as handle:
            mfds_items = json.load(handle)
    off_items = []
    if os.path.exists(off.ITEMS_FILE):
        with open(off.ITEMS_FILE, encoding="utf-8") as handle:
            off_items = json.load(handle)
    payload, summary = merge_all(base, mfds_items, off_items)
    if write:
        off.write_db(payload)
    if not quiet:
        for f in info:
            print(f"읽음 {f['file']} ({f['encoding']}, {f['rows']}줄) · 컬럼 {f['columns']}")
        if not files:
            print(f"식약처 파일 없음 · {os.path.join(ROOT, 'mfds')} 에 CSV/XLSX 를 넣으세요"
                  f"{' (지난번 추출본 ' + str(len(mfds_items)) + '개 사용)' if mfds_items else ''}")
        if reasons:
            print("식약처 제외:", ", ".join(f"{k} {v}" for k, v in reasons.most_common()))
        print("\n===== 병합 결과 =====")
        print(f"수동 {summary['manual']}개 / 식약처 추가 {summary['mfds_added']}개 / "
              f"바코드 매칭 완료 {summary['barcode_links']}개 (식약처 {summary['barcode_links_mfds']} · 수동 {summary['barcode_links_manual']}) / "
              f"Open Food Facts 해외 라면 {summary['off_overseas']}개 (+국내 신규 {summary['off_korea_new']}개)")
        print(f"총 {len(payload['items'])}개 · 바코드 {summary['barcodes_total']}개 -> {OUT}")
        if summary["notes"]:
            print("참고:", ", ".join(f"{k} {v}" for k, v in summary["notes"].items()))
    with open(os.path.join(HERE, "merge_report.json"), "w", encoding="utf-8") as handle:
        json.dump(summary, handle, ensure_ascii=False, indent=1)
    return payload, summary


if __name__ == "__main__":
    build(sys.argv[1:])

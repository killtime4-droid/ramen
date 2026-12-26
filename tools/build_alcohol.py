# 주류 목록 만들기: tools/data/alcohol_kr.csv(국내 주요 술) + tools/data/off_alcohol.jsonl(오픈푸드DB에서 뽑은 술) → web/data/alcohol.json
# 술은 영양표시 의무가 없어 식약처 영양 DB에 거의 없다. 앱은 도수·용량으로 알코올 열량을 계산하므로 이름·도수·용량만 있으면 된다.
# 사용: python tools/build_alcohol.py [--world 2500]
import csv, json, re, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
KR_CSV = ROOT / "tools" / "data" / "alcohol_kr.csv"
OFF = ROOT / "tools" / "data" / "off_alcohol.jsonl"
OUT = ROOT / "web" / "data" / "alcohol.json"
WORLD = int(sys.argv[sys.argv.index("--world") + 1]) if "--world" in sys.argv else 2500

# 종류: 알코올 말고 100ml당 더해지는 탄수화물 열량(대략) — 표시 열량이 없을 때만 쓴다
KIND = {"소주": ("soju", 2), "맥주": ("beer", 13), "막걸리": ("makgeolli", 13), "청주·약주": ("cheongju", 10), "과실주·리큐르": ("liqueur", 25),
        "와인": ("wine", 3), "사케": ("sake", 8), "위스키·증류주": ("spirit", 0), "사이다·기타": ("other", 10),
        "수입맥주": ("beer", 13), "양주": ("spirit", 0), "리큐르": ("liqueur", 25)}
COUNTRY = {"en:south-korea": "한국", "en:japan": "일본", "en:united-states": "미국", "en:france": "프랑스", "en:germany": "독일", "en:united-kingdom": "영국",
           "en:china": "중국", "en:vietnam": "베트남", "en:thailand": "태국", "en:taiwan": "대만", "en:belgium": "벨기에", "en:netherlands": "네덜란드",
           "en:italy": "이탈리아", "en:spain": "스페인", "en:mexico": "멕시코", "en:ireland": "아일랜드", "en:chile": "칠레", "en:australia": "호주",
           "en:czech-republic": "체코", "en:new-zealand": "뉴질랜드", "en:canada": "캐나다", "en:argentina": "아르헨티나", "en:portugal": "포르투갈"}

def kcal_of(abv, vol, extra):
    return round(vol * abv / 100 * 0.789 * 7 + vol / 100 * extra)

def kind_of(cats, name):
    s = " ".join(cats) + " " + name.lower()
    if re.search(r"soju|소주", s): return "소주"
    if re.search(r"makgeolli|막걸리|rice-wines", s): return "막걸리"
    if re.search(r"sake|사케|清酒|日本酒", s): return "사케"
    if re.search(r"beer|ale|lager|stout|pilsner|맥주|ビール|啤酒", s): return "맥주"
    if re.search(r"wine|champagne|cava|prosecco|와인|ワイン", s): return "와인"
    if re.search(r"cider|cidre|sidra|perry|poir[ée]", s): return "사이다·기타"
    if re.search(r"whisk|vodka|\brum\b|rhum|\bgin\b|brandy|brandies|cognac|armagnac|calvados|tequila|mezcal|grappa|pastis|ricard|ouzo|schnaps|aquavit|spirits|위스키|보드카", s): return "위스키·증류주"
    if re.search(r"liqueur|cocktail|seltzer|mead", s): return "과실주·리큐르"
    return None   # 분류가 안 되는 것은 넣지 않는다

def vol_of(r):
    pq, pu = r.get("pq"), (r.get("pu") or "").lower()
    try:
        v = float(pq)
        if pu in ("ml",): return v
        if pu == "cl": return v * 10
        if pu == "l": return v * 1000
    except (TypeError, ValueError):
        pass
    m = re.search(r"(\d+(?:[.,]\d+)?)\s*(ml|cl|l)\b", r.get("q") or "", re.I)
    if not m: return None
    x = float(m.group(1).replace(",", ".")); u = m.group(2).lower()
    return x * 10 if u == "cl" else x * 1000 if u == "l" else x

ABV_RANGE = {"맥주": (2, 15), "와인": (5, 22), "사케": (8, 22), "소주": (10, 45), "막걸리": (3, 15), "위스키·증류주": (30, 70), "과실주·리큐르": (3, 40), "사이다·기타": (2, 9), "청주·약주": (8, 20)}
KCAL100 = {"맥주": (15, 110), "와인": (40, 180), "사케": (60, 160), "소주": (60, 330), "막걸리": (25, 110), "위스키·증류주": (140, 400), "과실주·리큐르": (20, 380), "사이다·기타": (20, 120), "청주·약주": (60, 160)}

items, names = [], set()
def add(name, brand, country, abv, vol, kcal, kind, src, barcode="", note=""):
    nm = f"{name} ({int(round(vol))}ml)"
    if nm in names: return
    names.add(nm)
    items.append([nm, brand, country, abv, int(round(vol)), kcal, KIND[kind][0], src, barcode, note])

# ① 국내 주요 술(손으로 정리, 라벨 대표값)
with open(KR_CSV, encoding="utf-8") as h:
    for r in csv.DictReader(h):
        k = r["종류"]; abv = float(r["도수"])
        for v in r["용량ml"].split("/"):
            add(r["제품명"], r["제조사"], "한국", abv, float(v), kcal_of(abv, float(v), KIND[k][1]), k, "kr", "", r["근거"])
# 오픈푸드DB에서 이름·용량이 확실히 맞는 국내 제품 바코드(수출용·묶음 상자 바코드는 넣지 않는다)
BARCODE = {"테라 (355ml)": "8801119740038", "하이트 엑스트라 콜드 (355ml)": "8801119854407", "안동소주 (400ml)": "8809317431024", "자몽에이슬 (360ml)": "8801048921010"}
for it in items:
    if it[0] in BARCODE: it[8] = BARCODE[it[0]]
n_kr = len(items)
# 손으로 정리한 수입 술(영문 이름)과 같은 오픈푸드DB 제품은 뺀다(도수가 틀리게 적힌 경우가 있다: Asahi Super Dry 3.5% 등)
CURATED_EN = {re.sub(r"[^a-z0-9 ]", "", m.group(0).lower()).strip() for it in items for m in [re.search(r"[A-Za-z][A-Za-z0-9 .'&-]+$", it[0].rsplit(" (", 1)[0])] if m}
CURATED_EN = {c for c in CURATED_EN if len(c) >= 5}

# ② 오픈푸드DB: 한국 관련은 모두, 그 밖은 스캔 수 상위
recs = [json.loads(l) for l in open(OFF, encoding="utf-8")] if OFF.exists() else []
good = []
for r in recs:
    name = (r.get("ko") or r.get("n") or "").strip()
    name = re.sub(r"\s+", " ", name)
    if len(name) < 2 or len(name) > 70: continue
    try: abv = float(r.get("abv"))
    except (TypeError, ValueError):
        # 도수 칸이 비면 제품명의 '40%'·'16도', 또는 다른 글의 '5% vol'·'alc. 4.5%'만 믿는다(원재료 '맥아 2%' 같은 숫자는 버린다)
        m = re.search(r"(\d{1,2}(?:[.,]\d{1,2})?)\s*(?:%|도|度)", name) or \
            re.search(r"(?i)(?:alc\.?|alcohol|alkohol|alcool|abv)[^\d]{0,8}(\d{1,2}(?:[.,]\d{1,2})?)\s*%|(\d{1,2}(?:[.,]\d{1,2})?)\s*%\s*(?:vol|alc|abv|v/v)", r.get("txt") or "")
        if not m: continue
        abv = float(next(g for g in m.groups() if g).replace(",", "."))
    vol = vol_of(r)
    if not vol or not (100 <= vol <= 3000): continue
    k = kind_of(r.get("cat") or [], name)
    if not k: continue
    lo, hi = ABV_RANGE[k]
    if not (lo <= abv <= hi): continue
    kc = r.get("kcal")
    try: kc = float(kc)
    except (TypeError, ValueError): kc = None
    lo2, hi2 = KCAL100[k]
    kcal = round(kc * vol / 100) if kc is not None and lo2 <= kc <= hi2 else kcal_of(abv, vol, KIND[k][1])
    co = r.get("co") or []
    korea = "en:south-korea" in co or bool(re.search(r"[가-힣]", name)) or str(r.get("c", "")).startswith("880")
    origin = next((COUNTRY[c] for c in (r.get("or") or []) if c in COUNTRY), None)
    country = "한국" if korea and not origin else origin or next((COUNTRY[c] for c in co if c in COUNTRY), None)
    if not country: continue
    code = re.sub(r"\D", "", str(r.get("c") or ""))
    if code.startswith(("2", "02", "04")) or len(code) not in (8, 12, 13): code = ""
    brand = (r.get("b") or "").split(",")[0].strip()[:40]
    # 표시 이름: 이름에 섞인 도수·용량 글자는 지운다(용량은 뒤에 '(330ml)'로 붙는다)
    disp = re.sub(r"(?i)\(?\s*\d+(?:[.,]\d+)?\s*%\s*(?:vol\.?|alc\.?|abv)?\s*\)?|\b\d+(?:[.,]\d+)?\s*(?:ml|cl|l|litres?|liters?)\b\.?|\(\s*\)", " ", name)
    name = re.sub(r"\s+", " ", disp).strip(" -·,/") or name
    b0 = (r.get("b") or "").split(",")[0].strip()
    if b0 and len(b0) <= 25 and b0.lower() not in name.lower(): name = f"{b0} {name}"   # 'Super Dry' → 'Asahi Super Dry'
    if len(name) > 60: name = name[:60].rsplit(" ", 1)[0]
    low = re.sub(r"[^a-z0-9 ]", "", name.lower())
    if any(c in low for c in CURATED_EN): continue
    good.append((korea, r.get("sc") or 0, name, brand, country, round(abv, 1), vol, kcal, k, code))
good.sort(key=lambda x: (not x[0], -x[1]))
seen_bc = set(); n_off_kr = n_world = 0
for korea, sc, name, brand, country, abv, vol, kcal, k, code in good:
    if code and code in seen_bc: continue
    if not korea and n_world >= WORLD: continue
    before = len(items)
    add(name, brand, country, abv, vol, kcal, k, "off", code, "")
    if len(items) > before:
        if code: seen_bc.add(code)
        if korea: n_off_kr += 1
        else: n_world += 1

OUT.write_text(json.dumps({"v": 1, "fields": ["name", "brand", "country", "abv", "vol", "kcal", "kind", "src", "barcode", "note"], "items": items}, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
print(f"국내 주요 {n_kr} · 오픈푸드DB 한국 {n_off_kr} · 세계 {n_world} · 합계 {len(items)} · {OUT.stat().st_size // 1024}KB")

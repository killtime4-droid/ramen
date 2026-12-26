# 주류 목록 만들기: tools/data/alcohol_kr.csv(국내 주요 술) + off_kr_barcodes.jsonl(한국 제품) + off_alcohol_all.jsonl.gz(오픈푸드DB 술)
# 술은 영양표시 의무가 없어 식약처 영양 DB에 거의 없다. 앱은 도수·용량으로 알코올 열량을 계산하므로 이름·도수·용량만 있으면 된다.
# 사용: python tools/build_alcohol.py   (출력: web/data/alcohol.json 기본 · web/data/alcohol_more.json 도수 추정)
import csv, gzip, json, re, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
KR_CSV = ROOT / "tools" / "data" / "alcohol_kr.csv"
OUT = ROOT / "web" / "data" / "alcohol.json"
MORE = ROOT / "web" / "data" / "alcohol_more.json"   # 도수 추정 해외 술(앱이 필요할 때만 받는다)

# 종류: 알코올 말고 100ml당 더해지는 탄수화물 열량(대략) — 표시 열량이 없을 때만 쓴다
KIND = {"소주": ("soju", 2), "맥주": ("beer", 13), "막걸리": ("makgeolli", 13), "청주·약주": ("cheongju", 10), "과실주·리큐르": ("liqueur", 25),
        "와인": ("wine", 3), "사케": ("sake", 8), "위스키·증류주": ("spirit", 0), "사이다·기타": ("other", 10),
        "수입맥주": ("beer", 13), "양주": ("spirit", 0), "리큐르": ("liqueur", 25)}
COUNTRY = {"en:south-korea": "한국", "en:japan": "일본", "en:united-states": "미국", "en:france": "프랑스", "en:germany": "독일", "en:united-kingdom": "영국",
           "en:china": "중국", "en:vietnam": "베트남", "en:thailand": "태국", "en:taiwan": "대만", "en:belgium": "벨기에", "en:netherlands": "네덜란드",
           "en:italy": "이탈리아", "en:spain": "스페인", "en:mexico": "멕시코", "en:ireland": "아일랜드", "en:chile": "칠레", "en:australia": "호주",
           "en:czech-republic": "체코", "en:new-zealand": "뉴질랜드", "en:canada": "캐나다", "en:argentina": "아르헨티나", "en:portugal": "포르투갈",
           "en:switzerland": "스위스", "en:lithuania": "리투아니아", "en:poland": "폴란드", "en:norway": "노르웨이", "en:croatia": "크로아티아", "en:romania": "루마니아",
           "en:russia": "러시아", "en:austria": "오스트리아", "en:brazil": "브라질", "en:bulgaria": "불가리아", "en:finland": "핀란드", "en:sweden": "스웨덴",
           "en:denmark": "덴마크", "en:hungary": "헝가리", "en:greece": "그리스", "en:luxembourg": "룩셈부르크", "en:slovakia": "슬로바키아", "en:slovenia": "슬로베니아",
           "en:serbia": "세르비아", "en:south-africa": "남아프리카공화국", "en:ukraine": "우크라이나", "en:latvia": "라트비아", "en:estonia": "에스토니아", "en:philippines": "필리핀", "en:india": "인도"}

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
def add(name, brand, country, abv, vol, kcal, kind, src, barcode="", note="", alias=""):
    nm = f"{name} ({int(round(vol))}ml)"
    if nm in names: return
    names.add(nm)
    items.append([nm, brand, country, abv, int(round(vol)), kcal, KIND[kind][0], src, barcode, note] + ([alias] if alias else []))

# ① 국내 주요 술(손으로 정리, 라벨 대표값)
with open(KR_CSV, encoding="utf-8") as h:
    for r in csv.DictReader(h):
        k = r["종류"]; abv = float(r["도수"])
        for v in r["용량ml"].split("/"):
            add(r["제품명"], r["제조사"], "한국", abv, float(v), kcal_of(abv, float(v), KIND[k][1]), k, "kr", "", r["근거"], (r.get("별칭") or "").strip())
# 오픈푸드DB에서 이름·용량이 확실히 맞는 국내 제품 바코드(수출용·묶음 상자 바코드는 넣지 않는다)
BARCODE = {"테라 (355ml)": "8801119740038", "하이트 엑스트라 콜드 (355ml)": "8801119854407", "안동소주 (400ml)": "8809317431024", "자몽에이슬 (360ml)": "8801048921010"}
for it in items:
    if it[0] in BARCODE: it[8] = BARCODE[it[0]]
n_kr = len(items)
# 손으로 정리한 수입 술(영문 이름)과 같은 오픈푸드DB 제품은 뺀다(도수가 틀리게 적힌 경우가 있다: Asahi Super Dry 3.5% 등)
CURATED_EN = {re.sub(r"[^a-z0-9 ]", "", m.group(0).lower()).strip() for it in items for m in [re.search(r"[A-Za-z][A-Za-z0-9 .'&-]+$", it[0].rsplit(" (", 1)[0])] if m}
CURATED_EN = {c for c in CURATED_EN if len(c) >= 5}

# 도수가 적혀 있지 않을 때 쓰는 종류별 평균 도수(추정 표시)
EST_VOL = {"맥주": 330, "와인": 750, "사케": 720, "소주": 360, "막걸리": 750, "위스키·증류주": 700, "과실주·리큐르": 700, "사이다·기타": 750, "청주·약주": 375}
EST_ABV = {"맥주": 5.0, "와인": 12.5, "사케": 15.0, "소주": 15.7, "막걸리": 6.0, "위스키·증류주": 40.0, "과실주·리큐르": 20.0, "사이다·기타": 5.0, "청주·약주": 13.0}
FRUIT = re.compile(r"(?i)strawberr|peach|p[eê]che|grape|plum|prune|apple|mango|mangue|lychee|watermelon|pineapple|pomegranate|melon|citron|yogh?urt|raspberr|framboise|blueberr|raisin|fraise|muscat|kiwi|apricot|자몽|청포도|복숭아|딸기|자두|사과|망고|리치|수박|파인애플|석류|메론|유자|요구르트|블루베리|머스캣|키위|살구")

def clean_name(name, brand):
    disp = re.sub(r"(?i)\(?\s*\d+(?:[.,]\d+)?\s*%\s*(?:vol\.?|alc\.?|abv)?\s*\)?|\b\d+\s*[x×]\s*|\b\d+s\b|\b\d{8,14}\b|\bcan\b|\bpack\d*\b|\b\d+(?:[.,]\d+)?\s*(?:ml|cl|l|litres?|liters?)\b\.?|\(\s*\)|[\U0001F300-\U0001FAFF\u2600-\u27BF]", " ", name)
    name2 = re.sub(r"\s+", " ", disp).strip(" -·,/") or name
    if brand and len(brand) <= 25 and brand.lower() not in name2.lower(): name2 = f"{brand} {name2}"   # 'Super Dry' → 'Asahi Super Dry'
    if len(name2) > 60: name2 = name2[:60].rsplit(" ", 1)[0]
    return name2

def abv_from(name, txt):
    # 제품명의 '40%'·'16도', 또는 다른 글의 '5% vol'·'alc. 4.5%'만 믿는다(원재료 '맥아 2%' 같은 숫자는 버린다)
    m = re.search(r"(\d{1,2}(?:[.,]\d{1,2})?)\s*(?:%|도|度)", name) or \
        re.search(r"(?i)(?:alc\.?|alcohol|alkohol|alcool|abv)[^\d]{0,8}(\d{1,2}(?:[.,]\d{1,2})?)\s*%|(\d{1,2}(?:[.,]\d{1,2})?)\s*%\s*(?:vol|alc|abv|v/v)", txt or "")
    return float(next(g for g in m.groups() if g).replace(",", ".")) if m else None

def barcode_of(c):
    code = re.sub(r"\D", "", str(c or ""))
    return "" if code.startswith(("2", "02", "04")) or len(code) not in (8, 12, 13) else code

seen_bc = set(BARCODE.values())
# ② 오픈푸드DB 한국 제품 목록(tools/data/off_kr_barcodes.jsonl): 한국 술은 '주류' 분류 없이 이름만 있는 경우가 많아 이름으로 찾는다
KR_OFF = ROOT / "tools" / "data" / "off_kr_barcodes.jsonl"
KR_ALC = re.compile(r"(?i)소주|soju|참이슬|chamisul|처음처럼|chum ?chu ?rum|진로|jinro|좋은데이|good ?day|새로|saero|순하리|soonhari|에이슬|7 ?drops|chuga soju|맥주|\bbeer\b|\bcass\b|\bterra\b|\bhite\b|kelly|켈리|클라우드|kloud|필라이트|막걸리|makgeolli|makkoli|생탁|walmae|rice wine|청하|백세주|매화수|복분자")
KR_NOT = re.compile(r"(?i)gochugaru|pepper|고춧가루|고추장|gochujang|gochugang|non.?alcohol|ganoderma|paektusan|vinegar|식초|0\.0|zero(?! ?sugar)|제로(?! ?슈거)|무알콜|non-?alcohol|카스테라|castella|cassia|카스타드|bacchus|박카스|어포|ski ?bar|스키바|white rice|cooked|햇반|jelly|젤리|\btea\b|toothpaste|serum|cream|cookie|bread|빵|과자|snack|ice ?cream|syrup|물엿|ramen|라면|noodle|sauce|소스|kimchi|candy|사탕|chocolate|wafer|pepero")
n_kr_off = n_kr_est = 0
if KR_OFF.exists():
    for line in open(KR_OFF, encoding="utf-8"):
        r = json.loads(line)
        raw = (r.get("ko") or r.get("n") or "").strip()
        both = f"{r.get('ko') or ''} {r.get('n') or ''}"
        if not KR_ALC.search(both) or KR_NOT.search(both): continue
        code = barcode_of(r.get("c"))
        if not code or code in seen_bc: continue
        low = both.lower()
        k = "막걸리" if re.search(r"막걸리|makgeolli|makkoli|생탁|walmae|rice wine", low) else \
            "맥주" if re.search(r"맥주|\bbeer|bi[eè]re|cass|terra|hite|kelly|켈리|클라우드|kloud|필라이트", low) else \
            "청주·약주" if re.search(r"청하|백세주|매화수", low) else "과실주·리큐르" if "복분자" in low else "소주"
        vol = vol_of(r) or (lambda m: float(m.group(1)) * (1000 if m.group(2).lower() == "l" else 1) if m else None)(re.search(r"(\d+(?:\.\d+)?)\s*(ml|l)\b", both, re.I))
        vest = not vol
        if vest: vol = {"소주": 360, "맥주": 355, "막걸리": 750, "청주·약주": 300, "과실주·리큐르": 375}[k]
        if not (100 <= vol <= 2000): continue
        abv = abv_from(both, "")
        fruit = bool(FRUIT.search(both))
        if abv is not None and not (ABV_RANGE[k][0] <= abv <= ABV_RANGE[k][1]): abv = None
        est = abv is None
        if est: abv = 13.0 if k == "소주" and fruit else 5.0 if k == "막걸리" and fruit else {"소주": 15.7, "맥주": 4.5, "막걸리": 6.0, "청주·약주": 13.0, "과실주·리큐르": 15.0}[k]
        brand = (r.get("b") or "").split(",")[0].strip()[:30]
        name = clean_name(raw, brand)
        # 이름이 'Soju'·'Makgeolli'처럼 종류만이면 바코드는 있어도 고를 수 없으니 뺀다
        if len(re.sub(r"(?i)soju|makgeolli|beer|소주|막걸리|맥주|[^a-z가-힣]", "", name)) < 2: continue
        before = len(items)
        note = " · ".join(x for x, on in (("추정: 도수", est), ("추정: 용량" if not est else "용량", vest)) if on)
        add(name, brand, "한국", abv, vol, kcal_of(abv, vol, KIND[k][1]), k, "est" if est or vest else "off", code, note)
        if len(items) > before:
            seen_bc.add(code)
            if est or vest: n_kr_est += 1
            else: n_kr_off += 1

# ③ 오픈푸드DB 전체 덤프에서 뽑은 술(tools/data/off_alcohol_all.jsonl.gz): 도수가 적힌 것은 기본 목록, 없는 것은 종류별 평균 도수로 '추정' 목록(따로 받는 파일)
OFF_ALL = ROOT / "tools" / "data" / "off_alcohol_all.jsonl.gz"
recs = [json.loads(l) for l in gzip.open(OFF_ALL, "rt", encoding="utf-8")] if OFF_ALL.exists() else []
good = []
for r in recs:
    name = re.sub(r"\s+", " ", (r.get("ko") or r.get("n") or "").strip())
    if len(name) < 2 or len(name) > 70: continue
    k = kind_of(r.get("cat") or [], name)
    if not k: continue
    vol = vol_of(r)
    vest = not vol
    if vest: vol = EST_VOL[k]   # 용량이 안 적힌 술은 종류별 흔한 병·캔 크기(추정)
    if not (100 <= vol <= 3000): continue
    try: abv = float(r.get("abv"))
    except (TypeError, ValueError): abv = abv_from(name, r.get("txt"))
    est = abv is None
    if est: abv = EST_ABV[k]
    elif not (ABV_RANGE[k][0] <= abv <= ABV_RANGE[k][1]): continue   # 적힌 도수가 종류에 맞지 않으면(오기) 버린다
    kc = r.get("kcal")
    try: kc = float(kc)
    except (TypeError, ValueError): kc = None
    lo2, hi2 = KCAL100[k]
    kcal = round(kc * vol / 100) if kc is not None and lo2 <= kc <= hi2 and not est else kcal_of(abv, vol, KIND[k][1])
    co = r.get("co") or []
    korea = "en:south-korea" in co or bool(re.search(r"[가-힣]", name)) or str(r.get("c", "")).startswith("880")
    origin = next((COUNTRY[c] for c in (r.get("or") or []) if c in COUNTRY), None)
    country = "한국" if korea and not origin else origin or next((COUNTRY[c] for c in co if c in COUNTRY), None)
    if not country: continue
    brand = (r.get("b") or "").split(",")[0].strip()[:40]
    name = clean_name(name, (r.get("b") or "").split(",")[0].strip())
    if len(re.sub(r"(?i)beer|bi[eè]re|bier|wine|vin|wein|cidre|cider|[^a-z가-힣]", "", name)) < 3: continue   # 'Bière'·'Vin rouge' 같은 이름만 있는 것
    low = re.sub(r"[^a-z0-9 ]", "", name.lower())
    if any(c in low for c in CURATED_EN): continue
    good.append((not est and not vest, korea, r.get("sc") or 0, name, brand, country, round(abv, 1), vol, kcal, k, barcode_of(r.get("c")), est, vest))
good.sort(key=lambda x: (not x[0], not x[1], -x[2]))
more = []
n_off = n_est = 0
for real, korea, sc, name, brand, country, abv, vol, kcal, k, code, est, vest in good:
    note = " · ".join(x for x, on in (("추정: 도수", est), ("추정: 용량" if not est else "용량", vest)) if on)
    if code and code in seen_bc: continue
    if not real and not korea:   # 추정 도수 해외 술은 따로 받는 파일로
        nm = f"{name} ({int(round(vol))}ml)"
        if nm in names: continue
        names.add(nm)
        more.append([nm, brand, country, abv, int(round(vol)), kcal, KIND[k][0], "est", code, note])
        if code: seen_bc.add(code)
        n_est += 1
        continue
    before = len(items)
    add(name, brand, country, abv, vol, kcal, k, "off" if real else "est", code, note)
    if len(items) > before:
        if code: seen_bc.add(code)
        n_off += 1

FIELDS = ["name", "brand", "country", "abv", "vol", "kcal", "kind", "src", "barcode", "note", "alias"]   # alias: 사진 글자(영문·로마자)로 찾는 별칭, '|'로 구분
OUT.write_text(json.dumps({"v": 2, "fields": FIELDS, "items": items}, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
MORE.write_text(json.dumps({"v": 2, "fields": FIELDS, "items": more}, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
print(f"국내 주요 {n_kr} · 한국 바코드 술 {n_kr_off}(+추정 {n_kr_est}) · 오픈푸드DB 도수 있음 {n_off} · 기본 합계 {len(items)} ({OUT.stat().st_size // 1024}KB)"
      f" · 추정 목록 {n_est} ({MORE.stat().st_size // 1024}KB)")

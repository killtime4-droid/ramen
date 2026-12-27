# 사진 글자 영문→한글 이름표 만들기: 해외 판매·수출용 포장은 영문이 많다(Shin Ramyun → 신라면).
# 앱은 사진에서 읽은 글자에 이 표의 영문이 있으면 한글 이름을 덧붙여, 기기 안 제품 목록(식약처 전체 포함)에서 찾는다(API 아님).
# 재료: tools/data/off_kr_barcodes.jsonl(오픈푸드DB 한국 제품의 한글·영문 이름 짝) + web/data/foods_kr.json('Shin Ramyun (신라면)') + 아래 제조사 표
# 사용: python tools/build_aliases.py  → web/data/aliases_en.json  {"v":1,"pairs":[[영문(정규화), 한글], ...]}
import json, re, collections
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "web" / "data" / "aliases_en.json"
norm = lambda s: re.sub(r"[^0-9a-z가-힣]", "", (s or "").lower())

# 주요 제조사·브랜드 영문 이름(포장 영문 표기)
BRANDS = {"nongshim": "농심", "ottogi": "오뚜기", "samyang": "삼양", "paldo": "팔도", "lotte": "롯데", "orion": "오리온", "haitai": "해태",
          "crown": "크라운", "bibigo": "비비고", "cjcheiljedang": "CJ제일제당", "pulmuone": "풀무원", "binggrae": "빙그레", "maeil": "매일",
          "namyang": "남양", "dongwon": "동원", "sempio": "샘표", "chungjungone": "청정원", "daesang": "대상", "ourhome": "아워홈",
          "seoulmilk": "서울우유", "hetbahn": "햇반", "beksul": "백설", "jongga": "종가", "woongjin": "웅진", "yakult": "야쿠르트",
          "kwangdong": "광동", "dongasuntory": "동아", "binggraebanana": "바나나맛우유", "chilsung": "칠성", "pepero": "빼빼로",
          "choco pie": "초코파이", "chocopie": "초코파이", "honeybutter": "허니버터", "turtlechips": "꼬북칩", "kkobukchip": "꼬북칩",
          "shrimpcracker": "새우깡", "saewookkang": "새우깡", "shinramyun": "신라면", "shinramen": "신라면", "jinramen": "진라면", "jinramyun": "진라면",
          "buldak": "불닭", "chapagetti": "짜파게티", "neoguri": "너구리", "ansungtangmyun": "안성탕면", "samyangramen": "삼양라면",
          "jjajangmen": "짜장면", "jjapaguri": "짜파구리", "yukgaejang": "육개장", "kimchi": "김치", "gochujang": "고추장", "doenjang": "된장",
          "ssamjang": "쌈장", "tteokbokki": "떡볶이", "topokki": "떡볶이", "bulgogi": "불고기", "japchae": "잡채", "mandu": "만두",
          "kimbap": "김밥", "gimbap": "김밥", "milkis": "밀키스", "bacchus": "박카스",
          "vitamin500": "비타500", "pocari": "포카리", "sikhye": "식혜", "sujeonggwa": "수정과", "yuja": "유자",
          "makgeolli": "막걸리", "hotchickenflavorramen": "불닭볶음면", "hotchickenramen": "불닭볶음면", "chajangnoodle": "짜장", "blackbeannoodle": "짜장",
          "jjajangmyeon": "짜장면", "jjamppong": "짬뽕", "champong": "짬뽕", "spicyricecake": "떡볶이", "naengmyeon": "냉면", "naengmyun": "냉면",
          "bibimmyeon": "비빔면", "bibimmyun": "비빔면", "kalguksu": "칼국수", "udon": "우동", "sundubu": "순두부", "samgyetang": "삼계탕", "galbi": "갈비",
          "hotteok": "호떡", "bungeoppang": "붕어빵", "yakgwa": "약과", "injeolmi": "인절미", "misutgaru": "미숫가루", "banana milk": "바나나맛우유",
          "bananamilk": "바나나맛우유", "melona": "메로나", "bbbig": "빵빠레", "jolly pong": "죠리퐁", "jollypong": "죠리퐁", "homerunball": "홈런볼",
          "binggrae banana": "바나나맛우유", "margaret": "마가렛트", "custard": "카스타드", "osatsu": "오사쯔", "corncho": "콘초", "kokkalcorn": "꼬깔콘",
          # 죽·즉석식(포장 영문 'Porridge with ABALONE' 등) · 브랜드
          "yangban": "양반", "abalone": "전복", "abaloneporridge": "전복죽", "porridgewithabalone": "전복죽", "abalonericeporridge": "전복죽",
          "pumpkinporridge": "호박죽", "sweetpumpkinporridge": "단호박죽", "redbeanporridge": "팥죽", "chickenporridge": "닭죽", "porridgewithchicken": "닭죽",
          "vegetableporridge": "야채죽", "porridgewithvegetable": "야채죽", "beefporridge": "쇠고기죽", "porridgewithbeef": "쇠고기죽",
          "mushroomporridge": "버섯죽", "pinenutporridge": "잣죽", "blacksesameporridge": "흑임자죽", "tunaporridge": "참치죽", "porridgewithtuna": "참치죽",
          "seaweedporridge": "미역죽", "octopusporridge": "낙지죽", "shrimpporridge": "새우죽", "ginsengchickenporridge": "삼계죽",
          "cooked rice": "햇반", "dongwonyangban": "동원 양반",
          # 인기 라면의 맛 이름(영문 포장: 'Jin Ramen Hot' = 진라면 매운맛)
          "jinramenhot": "진라면 매운맛", "jinramenspicy": "진라면 매운맛", "jinramyunhot": "진라면 매운맛", "jinramyunspicy": "진라면 매운맛",
          "jinramenmild": "진라면 순한맛", "jinramyunmild": "진라면 순한맛", "neogurimild": "순한너구리", "mildneoguri": "순한너구리", "neogurispicyseafood": "너구리 얼큰한맛",
          "buldakcarbonara": "까르보불닭볶음면", "carbonarabuldak": "까르보불닭볶음면", "carbobuldak": "까르보불닭볶음면",
          "2xspicybuldak": "핵불닭볶음면", "2xspicy": "핵불닭", "buldakcheese": "치즈불닭볶음면", "cheesebuldak": "치즈불닭볶음면",
          "buldakjjajang": "짜장불닭볶음면", "buldakquattrocheese": "쿼트로치즈불닭볶음면", "buldakrose": "로제불닭볶음면", "rosebuldak": "로제불닭볶음면",
          "buldakhotchicken": "불닭볶음면", "hotchickenflavorramen": "불닭볶음면", "hotchickenramen": "불닭볶음면", "buldakbokkeummyun": "불닭볶음면",
          "shinramyuntoomba": "신라면 툼바", "shinramyunred": "신라면 더레드", "shinramyunlight": "신라면 라이트", "shinramyungold": "신라면 골드",
          "sesameramen": "참깨라면", "chamggaeramen": "참깨라면", "jinjjamppong": "진짬뽕", "jinjjambbong": "진짬뽕", "snackmyun": "스낵면",
          "paldobibimmyun": "팔도 비빔면", "paldobibimmen": "팔도 비빔면", "kokomyun": "꼬꼬면", "teumsaeramyun": "틈새라면", "wangttukkeong": "왕뚜껑",
          "doshirak": "도시락", "dosirak": "도시락", "nagasakijjamppong": "나가사끼 짬뽕", "saeutang": "새우탕", "shrimpbowlnoodle": "새우탕",
          "ojingeojjamppong": "오징어짬뽕", "squidjjamppong": "오징어짬뽕", "squidchampong": "오징어짬뽕", "chapaguri": "짜파구리", "jjapaghetti": "짜파게티",
          # 과자·캔디(영문 포장 글자)
          "scotchcandy": "스카치캔디", "butterscotchcandy": "스카치캔디", "lottescotch": "스카치캔디"}
STOP = {"korea", "korean", "product", "food", "foods", "flavor", "flavour", "original", "premium", "spicy", "taste", "style", "brand", "fresh",
        "classic", "sauce", "snack", "drink", "water", "with", "and", "the", "for", "made", "from", "pack", "family", "mini", "super", "best"}

pairs = collections.defaultdict(collections.Counter)
def en_is_brand(en): return norm(en) in {norm(x) for x in BRANDS}
def add(en, ko, strict=False):
    if len((en or "").split()) < 2: return   # 한 단어('Gourmet')는 여러 제품에 흔해 뜻이 흐리다(브랜드 표는 따로)
    k = norm(en); v = re.sub(r"\s+", " ", ko or "").strip()
    if strict and " " not in v and len(v) <= 4 and not en_is_brand(en): return   # '매기'·'닛신'처럼 브랜드 한 단어만 남은 한글은 제품을 가리키지 못한다
    if len(k) < 5 or len(k) > 32 or k in STOP or not re.search(r"[a-z]{4}", k) or not re.search(r"[가-힣]{2}", v): return
    if re.fullmatch(r"[0-9a-z]*\d{4,}[0-9a-z]*", k): return
    pairs[k][v[:30]] += 1

def latin(s):   # 영문 부분만(무게·용량·괄호 속 한글 등은 뺀다)
    s = re.sub(r"\d+(?:[.,]\d+)?\s*(?:g|kg|ml|l|oz|pcs?|ea|개|입)\b", " ", s or "", flags=re.I)
    s = re.sub(r"[가-힣ㄱ-ㅎ]+", " ", s)
    return re.sub(r"\s+", " ", re.sub(r"[^A-Za-z0-9 '&-]", " ", s)).strip()
def hangul(s):
    s = re.sub(r"\d+(?:[.,]\d+)?\s*(?:g|kg|ml|l|개|입)\b", " ", s or "", flags=re.I)
    return " ".join(re.findall(r"[가-힣]+(?:\s+[가-힣]+)*", s)).strip()

n = 0
for line in open(ROOT / "tools" / "data" / "off_kr_barcodes.jsonl", encoding="utf-8"):
    r = json.loads(line); ko, en = r.get("ko") or "", r.get("n") or ""
    k_ko = hangul(ko) or hangul(en)
    k_en = latin(en) if latin(en) else latin(ko)
    if k_ko and k_en and len(k_en.split()) <= 8:
        add(k_en, k_ko); n += 1
for it in json.load(open(ROOT / "web" / "data" / "foods_kr.json", encoding="utf-8")):
    for f in ("name", "brand"):
        m = re.match(r"^\s*([A-Za-z][^()가-힣]{3,60}?)\s*\(([^)]*[가-힣][^)]*)\)\s*$", it.get(f) or "")
        if m: add(latin(m.group(1)), hangul(m.group(2)))
# 영문 이름만 있는 오픈푸드DB 제품은 바코드로 앱의 한글 제품(내장 DB·식약처 연결표)과 이어 짝을 만든다
bc_ko = {}
for code, name in json.load(open(ROOT / "web" / "data" / "ramen.json", encoding="utf-8"))["barcodes"].items():
    h = hangul(re.sub(r"\s*\(.*?\)\s*$", "", name))
    if h: bc_ko[code.lstrip("0")] = h
code_bc = {}
for line in open(ROOT / "web" / "data" / "mfds" / "barcodes.txt", encoding="utf-8").read().splitlines()[1:]:
    f = line.split(",")
    if len(f) >= 2 and f[1]: code_bc.setdefault(f[1], []).append(f[0].lstrip("0"))
for ch in sorted((ROOT / "web" / "data" / "mfds" / "c").glob("*.json")):
    for row in json.load(open(ch, encoding="utf-8"))["r"]:
        if row[0] in code_bc:
            nm = row[1].split("_", 1)[-1]   # '과ㆍ채주스_골드키위주스' → '골드키위주스'
            h = hangul(nm)
            if h:
                for b in code_bc[row[0]]: bc_ko.setdefault(b, h)
nb = 0
def by_bc(code, en):
    global nb
    h = bc_ko.get(str(code or "").lstrip("0"))
    e = latin(en)
    if h and e and len(e.split()) <= 6: add(e, h, True); nb += 1
for line in open(ROOT / "tools" / "data" / "off_kr_barcodes.jsonl", encoding="utf-8"):
    r = json.loads(line); by_bc(r.get("c"), r.get("n"))
for it in json.load(open(ROOT / "web" / "data" / "foods_kr.json", encoding="utf-8")):
    by_bc(it.get("barcode"), re.sub(r"\(.*?\)", "", it.get("name") or ""))
# 오픈푸드DB 원본의 언어별 이름(tools/data/off_kr_names.jsonl: 영문 product_name_en·한글 product_name_ko·기본 이름)
NAMES = ROOT / "tools" / "data" / "off_kr_names.jsonl"
if NAMES.exists():
    for line in open(NAMES, encoding="utf-8"):
        r = json.loads(line)
        own = hangul(r.get("ko")) or hangul(r.get("n"))
        ko = own or bc_ko.get(str(r.get("c") or "").lstrip("0"), "")
        if not ko: continue
        for en in (r.get("en"), r.get("n"), r.get("gen")):
            e = latin(en)
            if e and len(e.split()) <= 6 and not re.search(r"[가-힣]", en or "") or (e and r.get("n") == en and len(e.split()) <= 6):
                add(e, ko, not own); nb += 1
            # 브랜드를 앞에 붙인 형태(포장 영문은 'NONGSHIM Shin Ramyun'처럼 함께 쓰인다)는 이름만으로도 맞으니 따로 넣지 않는다
print(f"바코드·언어별 이름으로 이은 짝 {nb} (바코드→한글 {len(bc_ko)})")
for k, v in BRANDS.items(): pairs[norm(k)][v] += 100

# 잘못 이어진 짝(바코드로 얻은 한글이 다른 맛·다른 제품이거나 뜻 없는 말): 앱 검색에 엉뚱한 한글을 붙이므로 뺀다
BAD = set("""daypurpleredgrapeblueberryaronia dayredtomatoappleredbeet kpopdemonhunter instantnoodles instantnoodlesoriginalflavor
ramennoodleschickenflavor noodleschiken kyushuramentonkotsu yuzushioramen yuzuchickenramen srirachayakisoba beefflavororientalnoodlesoup
instantnoodlesbeefflavour stringlightswith20ledlights medihealteatreeessencemask cocopalm specialk momoslab thalorge currentnoodles5pack
deeperorangebits lightgreenbits lighttanbits darkredbits purplebits orangebits pooporangebit greenchunk orangechunk greenchicken bombburrito
balancemeal fruitsbowls orangesnack sweetpeach proteinshake proteindrink blueberrysmoothie 3berries3nuts chocolateproteindrink proteinbar
vicpiestrawberry whitechocoorange delightproject cookieandcream edwardlees jejumatcha crackercoreen bigchewinggum fullgrainrice koreansoupbags
koreantunacan softbarricesnack sugarfreepiezero premiumgrapejuice abcjuice matchapowder hnbmacadamianut gtgreattaste sweetredbean peanutbutter
kitchenstory koreancookie koreanpotatobiscuit mochapresso chipsonion nccheesyseafood ncseafoodcheesy pazztamasalapenne melissalimoncella 160kcal
bapclub teazenzerosugar seoulmilkcarton damizleadlaytea tastyteablend ospicyroyalramen ramencorenpice slimfit chocolatemilk
cupnoodlesstirfryteriyakichicken nissincupnoodlesgalinhacaipira campfiresmorescupnoodlesramen cupnoodleskyushuwhiteflavour nissincupnoodlestomyumshrimp
cupnoodlesextramysterymeat cupnoodlesteriyakichicken cupnoodlesgalinhacaipira beefflavorcupnoodles cupnoodlebeefflavour cupnoodlecrabflavour
cupnoodlesbeefflavor cupnoodlescheddar gamingcupnoodle cupnoodlescrab koreansojuzerosugarapricotflavor koreansojuzerosugarkiwiflavor
gooddaystrawberrysoju gooddaypeachsoju cookiecreamicecreamsandwich chickenbreastcubescharcoalgalbi lemondressingmadewithlemonjuice""".split())
BRAND_FIX = {norm(k): v for k, v in BRANDS.items()}
out = []
for k, c in pairs.items():
    if k in BAD: continue
    best = [v for v, _ in c.most_common(2)]
    if k in BRAND_FIX: best = [BRAND_FIX[k]]   # 직접 적은 짝은 그것만(둘째 후보 '농심 신라면 소컵'처럼 한 가지 제품으로 쏠리지 않게)
    if len(c) > 4 and c.most_common(1)[0][1] < 3 and k not in {norm(x) for x in BRANDS}: continue   # 같은 영문이 여러 제품에 흩어져 있으면 뜻이 흐리다
    out.append([k, " ".join(dict.fromkeys(best))])
out.sort(key=lambda x: (-len(x[0]), x[0]))   # 긴 영문부터(앱에서 먼저 맞춘다)
OUT.write_text(json.dumps({"v": 1, "pairs": out}, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
print(f"짝 읽음 {n} · 영문 이름표 {len(out)} · {OUT.stat().st_size // 1024}KB")

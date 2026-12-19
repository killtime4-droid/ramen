"""Open Food Facts(무료, 키 없음)에서 즉석면 데이터를 모아 앱 DB(web/data/ramen.json)에 합친다.

    venv\\Scripts\\python.exe mobile\\build_ramen_db.py            # 수집 + 정제 + 합치기
    venv\\Scripts\\python.exe mobile\\build_ramen_db.py --offline  # 받아 둔 캐시로 정제·합치기만
    venv\\Scripts\\python.exe mobile\\build_ramen_db.py --refresh  # 캐시를 버리고 새로 받기

- 표준 라이브러리만 쓴다(pip 설치 없음).
- 원본 페이지는 mobile/off_cache/ 에 저장해 두고 다시 받지 않는다.
- 정제된 OFF 제품은 mobile/off_items.json, 버린 이유·수동 DB 매칭 결과는 mobile/off_report.json.
- 기존 수동 데이터(source 가 "off" 가 아닌 항목)는 그대로 두고 가장 앞에 둔다.
"""
import argparse
import json
import os
import re
import sys
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
from collections import Counter

# 콘솔이 cp949 여도 중국어·일본어 제품명 출력에서 멈추지 않게 한다.
if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(errors="replace")

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
OUT = os.path.join(ROOT, "web", "data", "ramen.json")
CACHE_DIR = os.path.join(HERE, "off_cache")
ITEMS_FILE = os.path.join(HERE, "off_items.json")
REPORT_FILE = os.path.join(HERE, "off_report.json")

API = "https://world.openfoodfacts.org/api/v2/search"
# OFF 는 자동 수집 프로그램에 이름을 밝히라고 한다. 개인 정보는 넣지 않는다.
USER_AGENT = "RamenHealthDB/1.0 (personal non-commercial project; stdlib urllib)"
CATEGORIES = ["en:instant-noodles"]
PAGE_SIZE = 100
SEARCH_DELAY = 6.5  # OFF 검색 API 공개 한도: 분당 10회(이보다 빠르면 429·차단 위험)
FIELDS = ",".join([
    "code", "product_name", "product_name_ko", "product_name_en", "generic_name", "brands",
    "quantity", "product_quantity", "serving_size", "serving_quantity", "nutriments",
    "ingredients_text", "ingredients_text_ko", "ingredients_text_en", "allergens_tags",
    "categories_tags", "origins_tags", "countries_tags",
    "image_front_small_url", "image_front_url",
])
IMAGES_FILE = os.path.join(CACHE_DIR, "images.json")   # {바코드: 앞면 이미지 URL 또는 ""}
PRODUCT_API = "https://world.openfoodfacts.org/api/v2/product/{code}.json?fields=code,image_front_small_url,image_front_url"
PRODUCT_DELAY = 0.7  # OFF 제품 조회 공개 한도: 분당 100회
NUTRIENTS = ("weight", "kcal", "na", "carbo", "sugar", "fat", "sat_fat", "trans", "chol", "pro", "fiber")

# ---------------------------------------------------------------- 매핑 표
OFF_ALLERGY = {
    "en:gluten": "밀", "en:wheat": "밀", "en:soybeans": "대두", "en:milk": "우유", "en:eggs": "계란",
    "en:crustaceans": "갑각류", "en:molluscs": "연체동물류", "en:fish": "어류", "en:sesame-seeds": "참깨",
    "en:peanuts": "땅콩", "en:nuts": "견과류", "en:pork": "돼지고기", "en:beef": "쇠고기", "en:chicken": "닭고기",
    "en:shrimp": "새우", "en:squid": "오징어", "en:shellfish": "조개류",
}

# 브랜드 → (표시 이름, 제조국). 소문자·공백 제거한 이름의 앞부분으로 찾는다.
BRANDS = {
    "nongshim": ("농심", "한국"), "농심": ("농심", "한국"),
    "ottogi": ("오뚜기", "한국"), "오뚜기": ("오뚜기", "한국"),
    "samyang": ("삼양", "한국"), "삼양": ("삼양", "한국"),
    "paldo": ("팔도", "한국"), "팔도": ("팔도", "한국"),
    "pulmuone": ("풀무원", "한국"), "풀무원": ("풀무원", "한국"),
    "nissin": ("닛신", "일본"), "日清": ("닛신", "일본"),
    "maruchan": ("마루짱", "일본"), "toyosuisan": ("마루짱", "일본"), "東洋水産": ("마루짱", "일본"),
    "acecook": ("에이스쿡", "일본"), "myojo": ("묘조", "일본"), "明星": ("묘조", "일본"),
    "sapporoichiban": ("삿포로이치방", "일본"), "sanyofoods": ("산요식품", "일본"), "ichiran": ("이치란", "일본"),
    "itomen": ("이토멘", "일본"), "marutai": ("마루타이", "일본"),
    "weilih": ("웨이리", "대만"), "維力": ("웨이리", "대만"), "kiki": ("키키", "대만"),
    "uni-president": ("통일", "대만"), "unipresident": ("통일", "대만"), "統一": ("통일", "대만"),
    "vewong": ("웨이왕", "대만"), "味王": ("웨이왕", "대만"), "mamamy": ("마마미", "대만"),
    "mama": ("마마", "태국"), "wai wai": ("와이와이", "태국"), "waiwai": ("와이와이", "태국"),
    "yumyum": ("얌얌", "태국"), "nissinthailand": ("닛신", "태국"),
    "vinaacecook": ("하오하오", "베트남"), "acecookvietnam": ("하오하오", "베트남"), "haohao": ("하오하오", "베트남"),
    "vifon": ("비폰", "베트남"), "masan": ("마산", "베트남"), "omachi": ("오마치", "베트남"),
    "primataste": ("프리마 테이스트", "싱가포르"), "prima": ("프리마 테이스트", "싱가포르"),
    "mykuali": ("마이쿠알리", "말레이시아"), "mamee": ("마미", "말레이시아"), "cintan": ("친탄", "인도네시아"),
    "indomie": ("인도미", "인도네시아"), "supermi": ("인도미", "인도네시아"), "sedaap": ("세다프", "인도네시아"),
    "mie sedaap": ("세다프", "인도네시아"), "sarimi": ("사리미", "인도네시아"),
    "masterkong": ("캉스푸", "중국"), "康师傅": ("캉스푸", "중국"), "baixiang": ("바이샹", "중국"),
    "白象": ("바이샹", "중국"), "jinmailang": ("진마이랑", "중국"), "今麦郎": ("진마이랑", "중국"),
    "maggi": ("매기", "인도"), "yippee": ("이피", "인도"), "topramen": ("탑라멘", "인도"),
}

# GS1 바코드 앞자리(상품을 등록한 회사의 나라). 브랜드로 못 정할 때 쓴다.
GS1 = [
    ("880", "한국"), ("45", "일본"), ("49", "일본"), ("471", "대만"), ("885", "태국"), ("893", "베트남"),
    ("888", "싱가포르"), ("955", "말레이시아"), ("899", "인도네시아"), ("890", "인도"),
] + [(str(p), "중국") for p in range(690, 700)]

# ---------------------------------------------------------------- 수동 DB 별칭(다른 언어 이름 → 수동 제품)
# 수동 제품 이름: (같아야 할 브랜드, 이름에 하나라도 있어야 할 말, 있으면 안 되는 말)
_NOT_PLAIN = ["black", "블랙", "gold", "toomba", "툼바", "light", "라이트", "2x", "핵", "carbonara", "까르보",
              "cheese", "치즈", "jjajang", "짜장", "curry", "커리", "카레", "mala", "마라", "rose", "로제",
              "quattro", "콰트로", "cream", "크림", "habanero", "하바네로", "kimchi", "김치", "cool", "쿨",
              "stew", "볶음탕", "seafood", "해물", "zero", "제로", "mild", "순한", "spicy", "매운"]
ALIASES = {
    "농심 신라면 (120g)": ("농심", ["shinramyun", "shinramen", "신라면", "shinnoodle"], _NOT_PLAIN),
    "농심 신라면 블랙 (130g)": ("농심", ["shinramyunblack", "신라면블랙", "shinblack"], ["cup", "컵", "사발", "bowl"]),
    "농심 신라면컵 (75g)": ("농심", ["shinramyun", "신라면", "shincup"], _NOT_PLAIN),
    "농심 신라면 소컵 (65g)": ("농심", ["shinramyun", "신라면"], _NOT_PLAIN),
    "농심 신라면 큰사발면 (114g)": ("농심", ["shinramyun", "신라면"], _NOT_PLAIN),
    "농심 너구리 얼큰한맛 (120g)": ("농심", ["neoguri", "너구리"], ["mild", "순한"]),
    "농심 안성탕면 (125g)": ("농심", ["ansungtangmyun", "ansung", "안성탕면"], []),
    "농심 짜파게티 (140g)": ("농심", ["chapagetti", "짜파게티"], ["cup", "컵", "사발", "bowl", "truffle", "트러플"]),
    "농심 나가사끼 짬뽕 (120g)": ("농심", ["nagasaki", "나가사끼"], []),
    "농심 멸치칼국수 (100g)": ("농심", ["멸치칼국수", "anchovykalguksu"], []),
    "농심 새우탕 큰사발면 (115g)": ("농심", ["새우탕", "saeutang", "shrimpnoodlesoup"], []),
    "농심 오징어짬뽕 큰사발면 (115g)": ("농심", ["오징어짬뽕", "squidjjamppong", "ojingeo"], []),
    "농심 육개장 사발면 (86g)": ("농심", ["육개장", "yukgaejang"], []),
    "농심 육개장 큰사발면 (110g)": ("농심", ["육개장", "yukgaejang"], []),
    "삼양 불닭볶음면 (140g)": ("삼양", ["buldak", "불닭", "hotchickenflavorramen", "hotchickenramen"], _NOT_PLAIN),
    "삼양 불닭볶음면 컵 (70g)": ("삼양", ["buldak", "불닭", "hotchicken"], _NOT_PLAIN),
    "삼양 까르보불닭볶음면 (130g)": ("삼양", ["carbo", "까르보"], ["cup", "컵", "bowl"]),
    "삼양 치즈불닭볶음면 (140g)": ("삼양", ["cheesebuldak", "치즈불닭", "cheesehotchicken", "buldakcheese"], ["cup", "컵", "bowl", "quattro", "콰트로", "4cheese"]),
    "삼양 불닭볶음탕면 (140g)": ("삼양", ["볶음탕", "buldakstew", "stewtype"], []),
    "삼양 삼양라면 오리지널 (120g)": ("삼양", ["samyangramen", "samyangramyun", "삼양라면"], ["spicy", "매운", "cup", "컵"]),
    "삼양 바담뽕 (120g)": ("삼양", ["바담뽕", "badambbong"], []),
    "오뚜기 진라면 매운맛 (120g)": ("오뚜기", ["jinramen+hot", "jinramen+spicy", "jinramyun+hot", "jinramyun+spicy", "진라면+매운"], ["mild", "순한", "cup", "컵"]),
    "오뚜기 진라면 순한맛 (120g)": ("오뚜기", ["jinramen+mild", "jinramyun+mild", "진라면+순한"], ["hot", "spicy", "매운", "cup", "컵"]),
    "오뚜기 진라면 매운맛 컵 (65g)": ("오뚜기", ["jinramen+hot", "jinramen+spicy", "jinramyun+hot", "진라면+매운"], ["mild", "순한"]),
    "오뚜기 진라면 순한맛 컵 (65g)": ("오뚜기", ["jinramen+mild", "jinramyun+mild", "진라면+순한"], ["hot", "spicy", "매운"]),
    "오뚜기 진짬뽕 (130g)": ("오뚜기", ["jinjjambbong", "jinjjamppong", "진짬뽕"], []),
    "오뚜기 참깨라면 (120g)": ("오뚜기", ["sesameramen", "참깨라면"], []),
    "오뚜기 김치라면 (120g)": ("오뚜기", ["kimchiramen", "kimchiramyun", "김치라면"], []),
    "오뚜기 스낵면 (100g)": ("오뚜기", ["snackramen", "스낵면"], []),
    "오뚜기 오징어짬뽕 (120g)": ("오뚜기", ["오징어짬뽕", "squidjjamppong", "ojingeo"], []),
    "오뚜기 진짜쫄면 (130g)": ("오뚜기", ["쫄면", "jjolmyeon"], []),
    "팔도 비빔면 (130g)": ("팔도", ["bibimmen", "bibimmyun", "비빔면"], ["cup", "컵", "jjajang", "짜장"]),
    "팔도 도시락 컵 (86g)": ("팔도", ["dosirac", "dosirak", "도시락"], []),
    "팔도 왕뚜껑 컵 (86g)": ("팔도", ["kingcup", "왕뚜껑"], ["kimchi", "김치"]),
    "팔도 왕뚜껑 봉지 (120g)": ("팔도", ["왕뚜껑"], ["kimchi", "김치"]),
    "팔도 김치 왕뚜껑 (120g)": ("팔도", ["김치왕뚜껑", "kimchikingcup"], []),
    "팔도 꼬꼬면 (120g)": ("팔도", ["kokomen", "꼬꼬면"], []),
    "팔도 틈새라면 (120g)": ("팔도", ["teumsae", "틈새라면"], []),
    "일본 닛신 컵누들 오리지널 (78g)": ("닛신", ["cupnoodle", "カップヌードル"], ["seafood", "シーフード", "curry", "カレー", "chili", "チリ", "big", "ビッグ", "light", "ライト", "pro", "プロ"]),
    "닛신 라오 돈코츠 (100g)": ("닛신", ["raoh", "ラ王"], []),
    "일본 이치란 돈코츠 라멘 (129g)": ("이치란", ["ichiran", "一蘭"], []),
    "태국 마마 똠얌꿍 라면 (55g)": ("마마", ["tomyum", "ต้มยำ"], ["creamy", "น้ำข้น", "cup", "bowl", "pork", "หมู"]),
    "하오하오 새우 칠리 (75g)": ("하오하오", ["tomchuacay", "chuacay", "hotsourshrimp", "shrimphotsour"], []),
    "프리마 테이스트 싱가포르 락사 라미엔 (185g)": ("프리마 테이스트", ["laksa"], []),
    "마이쿠알리 페낭 화이트 카레면 (110g)": ("마이쿠알리", ["whitecurry"], []),
    "인도네시아 인도미 미고렝 (85g)": ("인도미", ["migoreng"], ["bbq", "barbecue", "panggang", "rendang", "pedas", "hotspicy", "jumbo", "aceh", "geprek", "korean", "cup", "iga", "cabe"]),
    "인도미 미고렝 바베큐 치킨맛 (85g)": ("인도미", ["bbq", "barbecue", "panggang"], []),
    "매기 마살라 누들 (70g)": ("매기", ["masala"], ["atta", "oats", "cuppa", "cup"]),
    "웨이리 짜장면 (90g)": ("웨이리", ["炸醬", "炸酱", "zhajiang", "jahjan", "jajang"], []),
    "키키 레스토랑 파기름 비빔면 (90g)": ("키키", ["scallion", "蔥油", "葱油", "greenonion"], []),
    "풀무원 생면식감 우동 (210g)": ("풀무원", ["우동", "udon"], []),
    "풀무원 자연은맛있다 정면 (100g)": ("풀무원", ["정면", "jungmyun"], []),
}

CUP_RE = re.compile(r"컵|사발|용기|큰컵|범벅|cup|bowl|カップ|杯|碗|どんぶり", re.I)
NO_BROTH_RE = re.compile(r"볶음|비빔|짜장|짜파|쫄면|fried|goreng|yakisoba|焼そば|焼きそば|まぜそば|油そば|拌|炒|乾麵|干面|"
                         r"jjajang|chapagetti|buldak|bibim|mixao|xào|dry|mazemen|mi goreng", re.I)
SPICY_RE = re.compile(r"불닭|핵|매운|얼큰|hot|spicy|辛|辣|pedas|tomyum|tom yum|ต้มยำ|chua cay|habanero|fire", re.I)
MILD_RE = re.compile(r"순한|mild|あっさり", re.I)


# ---------------------------------------------------------------- 공통 도구
def squash(text):
    """비교용: 소문자, 라틴 문자 악센트 제거(한글은 그대로), 공백·기호 제거."""
    text = unicodedata.normalize("NFD", str(text or "").lower())
    text = "".join(ch for ch in text if unicodedata.category(ch) != "Mn")
    text = unicodedata.normalize("NFC", text)
    return re.sub(r"[\s\-_.,'’·:;!?()\[\]/&+®™]+", "", text)


def to_num(value):
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    return number if number == number and number not in (float("inf"), float("-inf")) else None


def norm_code(code):
    digits = re.sub(r"\D", "", str(code or ""))
    if len(digits) in (12, 13):
        return digits.zfill(13)
    if len(digits) == 8:
        return digits
    return ""


def r1(value):
    return round(value * 10) / 10


# ---------------------------------------------------------------- 수집
# (이름, 검색 조건). 브랜드는 OFF brands_tags(소문자-하이픈), 키워드는 전문 검색. 각 최대 MAX_PAGES 쪽.
NOODLE_CATS = "en:instant-noodles"
QUERIES = [("cat:instant-noodles", {"categories_tags": NOODLE_CATS})]
QUERIES += [(f"brand:{b}", {"brands_tags": b}) for b in [
    # 일본
    "nissin", "maruchan", "myojo", "sapporo-ichiban", "acecook", "nissin-cup-noodles", "itsuki", "marutai",
    # 대만
    "uni-president", "president", "統一", "wei-lih", "維力", "vedan", "味丹", "ttl", "taiwan-tobacco-liquor", "a-sha", "mom-s-dry-noodle",
    # 태국
    "mama", "wai-wai", "waiwai", "yum-yum", "yumyum", "nissin-thailand",
    # 베트남
    "hao-hao", "vina-acecook", "acecook-vietnam", "vifon", "omachi", "masan", "kokomi",
    # 인도네시아
    "indomie", "mie-sedaap", "sedaap", "pop-mie", "supermi", "sarimi", "sakura",
    # 중국·싱가포르·말레이시아·인도
    "master-kong", "kangshifu", "康师傅", "baixiang", "白象", "jinmailang", "今麦郎",
    "prima-taste", "prima", "mykuali", "mamee", "maggi", "cintan", "koka", "nongshim-china",
]]
QUERIES += [(f"q:{k}", {"search_terms": k}) for k in [
    "cup noodles", "yakisoba", "laksa", "kangshifu", "tom yum noodles", "mi goreng", "pho instant", "ramen", "udon instant",
]]
MAX_PAGES = 5
LEGACY_API = "https://world.openfoodfacts.org/cgi/search.pl"


def cache_path(label, page):
    safe = re.sub(r"[^0-9A-Za-z가-힣一-鿿_-]+", "_", label)
    return os.path.join(CACHE_DIR, f"{safe}_{page:03d}.json")


def request_json(url):
    """요청 1회. 429/503 은 Retry-After 를 따르거나 점점 길게 기다렸다가 최대 4번 다시 한다."""
    wait = 15
    for attempt in range(4):
        try:
            request = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
            with urllib.request.urlopen(request, timeout=90) as response:
                return json.load(response)
        except urllib.error.HTTPError as error:
            if error.code not in (429, 500, 502, 503, 504):
                raise RuntimeError(f"HTTP {error.code}") from error
            retry = error.headers.get("Retry-After") if error.headers else None
            delay = int(retry) if retry and retry.isdigit() else wait
            print(f"    {error.code} · {delay}초 뒤 다시 ({attempt + 1}/4)", flush=True)
            time.sleep(delay)
            wait = min(wait * 2, 120)
        except (urllib.error.URLError, TimeoutError, json.JSONDecodeError) as error:
            print(f"    {error} · {wait}초 뒤 다시 ({attempt + 1}/4)", flush=True)
            time.sleep(wait)
            wait = min(wait * 2, 120)
    raise RuntimeError("서버 혼잡으로 건너뜀")


def fetch(label, params, page, refresh):
    path = cache_path(label, page)
    if not refresh and os.path.exists(path):
        with open(path, encoding="utf-8") as handle:
            return json.load(handle), True
    if "search_terms" in params:  # 전문 검색은 예전 검색 주소만 지원한다
        query = dict(params, action="process", json=1, page=page, page_size=PAGE_SIZE, fields=FIELDS)
        url = f"{LEGACY_API}?{urllib.parse.urlencode(query)}"
    else:
        url = f"{API}?{urllib.parse.urlencode(dict(params, page=page, page_size=PAGE_SIZE, fields=FIELDS))}"
    data = request_json(url)
    os.makedirs(CACHE_DIR, exist_ok=True)
    with open(path, "w", encoding="utf-8") as handle:
        json.dump(data, handle, ensure_ascii=False)
    return data, False


def collect(refresh, offline):
    products = []
    per_query = {}
    last_call = 0.0
    for label, params in QUERIES:
        got_total = 0
        for page in range(1, MAX_PAGES + 1):
            if offline and not os.path.exists(cache_path(label, page)):
                break
            # 검색 API 한도(분당 10회)를 지킨다. 캐시에서 읽을 때는 기다리지 않는다.
            if not os.path.exists(cache_path(label, page)) or refresh:
                gap = SEARCH_DELAY - (time.time() - last_call)
                if gap > 0:
                    time.sleep(gap)
            try:
                data, cached = fetch(label, params, page, refresh)
            except RuntimeError as error:
                print(f"  {label} {page}쪽: {error} (다시 실행하면 이 쪽만 다시 받음)", flush=True)
                MISSING.append(f"{label} {page}")
                last_call = time.time()
                break
            if not cached:
                last_call = time.time()
            got = data.get("products") or []
            products.extend(got)
            got_total += len(got)
            count = int(data.get("count") or 0)
            if len(got) < PAGE_SIZE or page * PAGE_SIZE >= count:
                break
        per_query[label] = got_total
        print(f"{label}: {got_total}개", flush=True)
    return products, per_query


MISSING = []


# ---------------------------------------------------------------- 정제
def brand_of(product):
    raw = str(product.get("brands") or "").split(",")[0].strip()
    key = squash(raw)
    for alias in sorted(BRANDS, key=len, reverse=True):
        if key.startswith(squash(alias)):
            return BRANDS[alias][0], BRANDS[alias][1], raw
    return raw, None, raw


TAG_COUNTRY = {
    "en:south-korea": "한국", "en:korea": "한국", "en:japan": "일본", "en:taiwan": "대만", "en:thailand": "태국",
    "en:vietnam": "베트남", "en:singapore": "싱가포르", "en:malaysia": "말레이시아", "en:indonesia": "인도네시아",
    "en:china": "중국", "en:india": "인도", "en:united-states": "미국",
}


def gs1_country(code):
    """EAN-13 앞자리 → 나라. 앱 대상 나라가 아니면 '기타', 알 수 없으면 None."""
    if not code or len(code) != 13:
        return None
    if int(code[:3]) <= 139:  # 000~139 = 미국·캐나다(UPC-A)
        return "미국"
    for prefix, country in GS1:
        if code.startswith(prefix):
            return country
    if code[:3] in ("200", "201", "202", "203", "204", "205", "206", "207", "208", "209") or code.startswith("2"):
        return None  # 매장 내부 코드
    return "기타"


def country_of(product, code, brand_country):
    """원산지 태그 > 바코드 앞자리 > 브랜드 > 판매국 태그(하나뿐일 때). (나라, 근거)."""
    for tag in (product.get("origins_tags") or []):
        if tag in TAG_COUNTRY:
            return TAG_COUNTRY[tag], "원산지"
    gs1 = gs1_country(code)
    if gs1 and gs1 != "기타":
        # 수입사가 자기 나라 바코드를 다시 붙인 경우: 미국 바코드인데 아시아 브랜드면 브랜드 나라로 본다
        if gs1 == "미국" and brand_country and brand_country != "미국" and brand_country != "일본":
            return brand_country, "브랜드"
        return gs1, "바코드"
    if brand_country:
        return brand_country, "브랜드"
    sold = {TAG_COUNTRY[t] for t in (product.get("countries_tags") or []) if t in TAG_COUNTRY} - {"미국"}
    if len(sold) == 1:
        return sold.pop(), "판매국"
    return None, ""


NOODLE_RE = re.compile(r"noodle|ramen|ramyun|ramyeon|udon|soba|yakisoba|laksa|pho|phở|bihun|bee ?hoon|vermicelli|mi goreng|"
                       r"\bmi\b|\bmie\b|\bmì\b|mì|miến|hủ tiếu|kuy ?teav|tom ?yum|라면|면|국수|우동|짬뽕|짜장|麺|麵|面|ラーメン|"
                       r"ヌードル|そば|うどん|焼そば|やきそば|บะหมี่|มาม่า", re.I)
NOT_NOODLE_RE = re.compile(r"sauce|seasoning|소스|양념|dressing|ketchup|mayo|sambal|kecap|chips|snack|cracker|biscuit|"
                           r"drink|tea|coffee|milk|juice|soy sauce|oyster|curry paste|bouillon|stock cube|cube|"
                           r"rice\b|cooking oil|vinegar|ソース|醤油|ドレッシング", re.I)


def is_noodle(product):
    cats = " ".join(product.get("categories_tags") or [])
    if re.search(r"noodle|ramen|pasta-dishes|instant-soups", cats):
        return True
    hay = " ".join(str(product.get(k) or "") for k in ("product_name_ko", "product_name_en", "product_name", "generic_name"))
    return bool(NOODLE_RE.search(hay)) and not NOT_NOODLE_RE.search(hay)


def single_weight(product):
    """한 봉지(1개) 무게. 묶음('5 x 120 g')이면 1개 무게를 뽑는다."""
    serving = to_num(product.get("serving_quantity"))
    quantity = to_num(product.get("product_quantity"))
    text = str(product.get("quantity") or "")
    multi = re.search(r"(\d+)\s*[x×*]\s*(\d+(?:[.,]\d+)?)\s*g", text, re.I) or re.search(r"(\d+(?:[.,]\d+)?)\s*g\s*[x×*]\s*(\d+)", text, re.I)
    each = None
    if multi:
        a, b = (float(v.replace(",", ".")) for v in multi.groups())
        each = b if a < b else a
    if quantity and 30 <= quantity <= 300:
        return quantity, serving
    if each and 30 <= each <= 300:
        return each, serving
    if serving and 30 <= serving <= 300:
        return serving, serving
    return None, serving


def nutrition_of(product, strict):
    """(값 사전, 기준 설명, 버린 이유). 값은 1개 기준이고, 없는 값은 None.
    strict(한국): 열량·나트륨·무게 모두 있고 그럴듯해야 한다.
    해외: 열량이나 나트륨 중 하나라도 그럴듯하면 남기고, 무게를 모르면 100g 기준으로 둔다."""
    n = product.get("nutriments") or {}
    weight, serving = single_weight(product)

    def per100(key):
        return to_num(n.get(f"{key}_100g"))

    def per_serv(key):
        return to_num(n.get(f"{key}_serving"))

    use_serving = bool(serving and weight and abs(serving - weight) / weight <= 0.1
                       and (per_serv("energy-kcal") is not None or per_serv("sodium") is not None))
    per100_only = False
    if not weight and not use_serving:
        if strict:
            return None, "", "무게 없음(1개 기준 환산 불가)"
        weight, per100_only = 100.0, True
    if use_serving:
        weight = serving
    scale = weight / 100

    def value(key):
        if use_serving and per_serv(key) is not None:
            return per_serv(key)
        v = per100(key)
        return None if v is None else v * scale

    kcal100 = per100("energy-kcal")
    if kcal100 is None and per100("energy") is not None:
        kcal100 = per100("energy") / 4.184  # kJ 만 있음
    elif kcal100 is not None and kcal100 > 900:
        kcal100 = kcal100 / 4.184  # kcal 칸에 kJ 를 넣은 경우
    kcal = value("energy-kcal")
    if kcal is None and kcal100 is not None:
        kcal = kcal100 * scale
    elif kcal is not None and kcal100 is not None and kcal > kcal100 * scale * 1.8:
        kcal = kcal100 * scale

    sodium100 = per100("sodium")  # OFF 는 g 단위로 맞춰 둔다
    if sodium100 is None and per100("salt") is not None:
        sodium100 = per100("salt") / 2.5
    if sodium100 is not None and sodium100 > 10:  # 100g 에 10g 넘는 나트륨은 없다 → mg 를 g 칸에 넣은 것
        sodium100 /= 1000
    na = None
    if use_serving and per_serv("sodium") is not None:
        na = per_serv("sodium") * 1000
        if na > 20000:
            na /= 1000
    elif use_serving and per_serv("salt") is not None:
        na = per_serv("salt") / 2.5 * 1000
    elif sodium100 is not None:
        na = sodium100 * 1000 * scale

    # 그럴듯하지 않은 값은 지운다(해외) 또는 버린다(한국)
    problems = []
    if kcal is not None and not (150 <= kcal / scale <= 650 and 40 <= kcal <= 1200):
        problems.append(f"열량 비정상({round(kcal / scale)}kcal/100g)")
        kcal = None
    if na is not None and not 100 <= na / scale <= 4000:
        problems.append(f"나트륨 비정상({round(na / scale)}mg/100g)")
        na = None

    out = {"weight": r1(weight), "kcal": None if kcal is None else round(kcal), "na": None if na is None else round(na)}
    for key, off_key in (("carbo", "carbohydrates"), ("sugar", "sugars"), ("fat", "fat"), ("sat_fat", "saturated-fat"),
                         ("trans", "trans-fat"), ("pro", "proteins"), ("fiber", "fiber")):
        v = value(off_key)
        out[key] = r1(v) if v is not None and v >= 0 else None
    chol = value("cholesterol")
    out["chol"] = round(chol * 1000) if chol is not None and chol >= 0 else None
    if out["kcal"] and out["carbo"] and out["pro"] and out["fat"]:
        estimate = 4 * out["carbo"] + 4 * out["pro"] + 9 * out["fat"]
        if estimate and not 0.6 <= out["kcal"] / estimate <= 1.5:
            problems.append("열량과 탄단지가 맞지 않음")
            if strict:
                return None, "", problems[-1]
            out["kcal"] = None

    if strict:
        if out["kcal"] is None:
            return None, "", problems[0] if problems else "열량 없음"
        if out["na"] is None:
            return None, "", problems[0] if problems else "나트륨 없음"
    elif out["kcal"] is None and out["na"] is None:
        return None, "", problems[0] if problems else "열량·나트륨 모두 없음"

    basis = ("100g 기준(포장 무게 모름)" if per100_only
             else f"1회 제공량 {r1(weight)}g" if use_serving else f"100g당 값을 {r1(weight)}g으로 환산")
    missing = [label for key, label in (("kcal", "열량"), ("na", "나트륨")) if out[key] is None]
    if missing:
        basis += f" · {'·'.join(missing)} 정보 없음"
    out["_per100"] = per100_only
    return out, basis, ""


def name_of(product):
    for key in ("product_name_ko", "product_name_en", "product_name", "generic_name"):
        text = re.sub(r"\s+", " ", str(product.get(key) or "")).strip()
        if text:
            return text[:60]
    return ""


def clean(product):
    """OFF 제품 1개 → (앱 항목, 버린 이유)."""
    code = norm_code(product.get("code"))
    if not code:
        return None, "바코드 없음"
    name = name_of(product)
    if not name:
        return None, "이름 없음"
    if not is_noodle(product):
        return None, "면 제품 아님"
    brand, brand_country, raw_brand = brand_of(product)
    country, why = country_of(product, code, brand_country)
    if not country:
        return None, "대상 국가 아님"
    values, basis, reason = nutrition_of(product, strict=(country == "한국"))
    if reason:
        return None, reason
    per100 = values.pop("_per100")
    hay = " ".join(str(product.get(k) or "") for k in ("product_name_ko", "product_name_en", "product_name", "generic_name", "quantity"))
    cats = product.get("categories_tags") or []
    is_cup = bool(CUP_RE.search(hay)) or any("cup-noodle" in c for c in cats)
    display_brand = brand or raw_brand
    title = name if not display_brand or squash(name).startswith(squash(display_brand)) else f"{display_brand} {name}"
    title = f"{title} ({'100g당' if per100 else format(values['weight'], 'g') + 'g'})"
    ingredients = re.sub(r"\s+", " ", str(product.get("ingredients_text_ko") or product.get("ingredients_text_en") or product.get("ingredients_text") or "")).strip()
    item = {
        "name": title,
        "brand": display_brand or "-",
        "country": country,
        "form": "컵라면" if is_cup else "봉지라면",
        "broth": not NO_BROTH_RE.search(hay),
        "spiciness": "매운맛" if SPICY_RE.search(hay) else "순한맛" if MILD_RE.search(hay) else "보통맛",
        "note": f"Open Food Facts · {basis} · 국가 근거: {why}",
        "ingredients": ingredients[:300],
        "allergy": sorted({OFF_ALLERGY[t] for t in product.get("allergens_tags") or [] if t in OFF_ALLERGY}),
        **{key: values.get(key) for key in NUTRIENTS},
        "barcode": code,
        "source": "off",
        **({"image": image_of(product)} if image_of(product) else {}),
        "_hay": squash(hay + " " + raw_brand),
    }
    return item, ""


def image_of(product):
    """앞면 이미지 URL(작은 것 우선). https 만 쓴다."""
    for key in ("image_front_small_url", "image_front_url"):
        url = str(product.get(key) or "").strip()
        if url.startswith("https://"):
            return url
    return ""


def load_images():
    if os.path.exists(IMAGES_FILE):
        with open(IMAGES_FILE, encoding="utf-8") as handle:
            return json.load(handle)
    return {}


def save_images(cache):
    os.makedirs(CACHE_DIR, exist_ok=True)
    with open(IMAGES_FILE, "w", encoding="utf-8") as handle:
        json.dump(cache, handle, ensure_ascii=False)


def codes_by_name(payload):
    out = {}
    for item in payload["items"]:
        if item.get("barcode"):
            out.setdefault(item["name"], []).append(item["barcode"])
    for code, name in (payload.get("barcodes") or {}).items():
        out.setdefault(name, []).append(code)
    return out


def fetch_images(payload):
    """이미지 URL이 없는 제품만 바코드로 하나씩 조회해 캐시에 쌓는다. 이미 조회한 바코드는 다시 부르지 않는다."""
    cache = load_images()
    todo = []
    for name, codes in codes_by_name(payload).items():
        if not any(cache.get(c) for c in codes):
            todo += [c for c in dict.fromkeys(codes) if c not in cache]
    print(f"이미지 조회 대상 바코드 {len(todo)}개 (캐시 {len(cache)}개)", flush=True)
    for i, code in enumerate(todo, 1):
        try:
            data = request_json(PRODUCT_API.format(code=urllib.parse.quote(code)))
            cache[code] = image_of(data.get("product") or {}) if data and data.get("status") == 1 else ""
        except Exception as error:  # noqa: BLE001  네트워크 오류는 다음 실행에서 다시
            print(f"  {code}: {error}", flush=True)
        if i % 25 == 0:
            save_images(cache)
            print(f"  {i}/{len(todo)}", flush=True)
        time.sleep(PRODUCT_DELAY)
    save_images(cache)
    return cache


def attach_images(payload, cache=None):
    """캐시의 이미지 URL을 DB 항목의 image 필드로 붙인다(네트워크 없음)."""
    cache = load_images() if cache is None else cache
    added = 0
    for item in payload["items"]:
        if item.get("image"):
            continue
        for code in codes_by_name(payload).get(item["name"], []):
            if cache.get(code):
                item["image"] = cache[code]
                added += 1
                break
    return added


def localize_payload(payload):
    sys.path.insert(0, HERE)
    import localize_ko  # noqa: E402
    return localize_ko.localize(payload)


def filled(item):
    return sum(1 for key in NUTRIENTS if item.get(key))


def match_manual(item, manual_by_name):
    """수동 제품과 같은 제품이면 그 이름. 브랜드·별칭·봉지/컵·무게(±20%)가 모두 맞아야 한다."""
    best = None
    for name, (brand, any_of, none_of) in ALIASES.items():
        manual = manual_by_name.get(name)
        if not manual or brand != item["brand"] or manual["form"] != item["form"]:
            continue
        hay = item["_hay"]
        # "a+b" 는 a 와 b 가 모두 있어야 한다(맛 구분이 필요한 제품)
        if not any(all(squash(part) in hay for part in word.split("+")) for word in any_of):
            continue
        if any(squash(word) in hay for word in none_of):
            continue
        if item["name"].endswith("(100g당)") or not manual.get("weight") or abs(item["weight"] - manual["weight"]) / manual["weight"] > 0.12:
            continue
        gap = abs(item["weight"] - (manual.get("weight") or item["weight"]))
        if best is None or gap < best[0]:
            best = (gap, name)
    return best[1] if best else None


# ---------------------------------------------------------------- 합치기
def load_current():
    with open(OUT, encoding="utf-8") as handle:
        return json.load(handle)


def merge(base, off_items):
    """수동 항목을 앞에 그대로 두고, OFF 항목을 바코드·이름으로 중복 제거해 붙인다."""
    manual = [item for item in base["items"] if item.get("source") != "off"]
    manual_names = {item["name"] for item in manual}
    manual_by_name = {item["name"]: item for item in manual}
    barcodes = {code: name for code, name in (base.get("barcodes") or {}).items() if name in manual_names}
    report = {"manual_links": [], "dup_barcode": 0, "dup_name": 0}

    kept = {}
    by_key = {}
    for item in sorted(off_items, key=filled, reverse=True):
        code = item["barcode"]
        if code in barcodes or code in kept:
            report["dup_barcode"] += 1
            continue
        linked = match_manual(item, manual_by_name)
        if linked:
            barcodes[code] = linked
            report["manual_links"].append({"barcode": code, "off": item["name"], "manual": linked})
            continue
        key = (squash(item["brand"]), squash(re.sub(r"\(\s*[\d.]+g\)$", "", item["name"])), round(item["weight"] / 5))
        if key in by_key:  # 같은 제품, 다른 바코드(묶음·재출시) → 바코드만 연결
            barcodes[code] = by_key[key]["name"]
            report["dup_name"] += 1
            continue
        if item["name"] in manual_names or any(i["name"] == item["name"] for i in kept.values()):
            item["name"] = f"{item['name'][:-1]} · {code[-4:]})"
        kept[code] = item
        by_key[key] = item
        barcodes[code] = item["name"]

    order = base.get("countries") or []
    added = sorted(kept.values(), key=lambda it: (order.index(it["country"]) if it["country"] in order else 99, it["name"]))
    for item in added:
        item.pop("_hay", None)
    payload = dict(base, version=int(base.get("version") or 1) + (0 if base.get("off_items") == len(added) else 1),
                   items=manual + added, barcodes=barcodes, off_items=len(added))
    return payload, report


def write_db(payload):
    with open(OUT, "w", encoding="utf-8") as handle:
        json.dump(payload, handle, ensure_ascii=False, separators=(",", ":"))


def merge_saved_off(base):
    """build_web.py 가 수동 DB를 다시 만든 뒤 불러 쓴다: 저장해 둔 OFF 정제본을 다시 붙인다."""
    if not os.path.exists(ITEMS_FILE):
        return base, None
    with open(ITEMS_FILE, encoding="utf-8") as handle:
        off_items = json.load(handle)
    return merge(base, off_items)


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--offline", action="store_true", help="네트워크 없이 캐시만 사용")
    parser.add_argument("--refresh", action="store_true", help="캐시를 무시하고 다시 받기")
    parser.add_argument("--images", action="store_true", help="수집은 건너뛰고, 지금 DB 제품의 앞면 이미지 URL만 바코드로 조회해 붙인다")
    args = parser.parse_args()

    if args.images:
        payload = load_current()
        cache = fetch_images(payload)
        added = attach_images(payload, cache)
        localize_payload(payload)
        write_db(payload)
        have = sum(1 for item in payload["items"] if item.get("image"))
        total = len(payload["items"])
        print(f"이미지 새로 연결 {added}개 · 이미지 있는 제품 {have}/{total}개 -> {OUT}")
        return

    products, per_query = collect(args.refresh, args.offline)
    reasons = Counter()
    seen = set()
    off_items = []
    for product in products:
        code = norm_code(product.get("code"))
        if code in seen:
            reasons["수집 중복"] += 1
            continue
        seen.add(code)
        item, reason = clean(product)
        if reason:
            reasons[reason.split("(")[0]] += 1
        else:
            off_items.append(item)
    with open(ITEMS_FILE, "w", encoding="utf-8") as handle:
        json.dump(off_items, handle, ensure_ascii=False)

    # 최종 병합은 merge_mfds_ramen 이 맡는다: 수동 > 식약처 > OFF(바코드 연결·신규 추가)
    sys.path.insert(0, HERE)
    import merge_mfds_ramen  # noqa: E402
    payload, merged = merge_mfds_ramen.build(write=True, quiet=True)
    attach_images(payload)   # 예전에 조회해 둔 이미지 URL을 다시 붙인다
    localize_payload(payload)   # 한국어 화면용 한글명·제조사·원재료
    write_db(payload)
    report = {"manual_links": [l for l in merged["links"] if l["tier"] == "수동"]}

    manual = sum(1 for item in payload["items"] if item.get("source") != "off")
    by_country = Counter(item["country"] for item in payload["items"] if item.get("source") == "off")
    summary = {
        "collected": len(products), "valid": len(off_items), "dropped": dict(reasons.most_common()),
        "manual_kept": manual, "off_added": payload["off_items"], "barcodes": len(payload["barcodes"]),
        "by_country": dict(by_country.most_common()), **report,
    }
    with open(REPORT_FILE, "w", encoding="utf-8") as handle:
        json.dump(summary, handle, ensure_ascii=False, indent=1)
    size = os.path.getsize(OUT) / 1024
    print(f"\n수집 {len(products)} → 유효 {len(off_items)} → 추가 {payload['off_items']} (수동 {manual}개 유지)")
    print(f"수동 제품에 바코드 연결 {len(report['manual_links'])}건 · 바코드 총 {len(payload['barcodes'])}개")
    valid_by_country = Counter(item["country"] for item in off_items)
    print("\n국가별 (유효 수집 → 중복 제거 후 앱 반영)")
    for country in (base_countries := payload.get("countries") or []):
        if valid_by_country.get(country) or by_country.get(country):
            print(f"  {country:<6} {valid_by_country.get(country, 0):>5} → {by_country.get(country, 0):>5}")
    nulls = Counter()
    for item in payload["items"]:
        if item.get("source") == "off":
            for key in ("kcal", "na"):
                if item.get(key) is None:
                    nulls[key] += 1
    print(f"  빈 값(null): 열량 {nulls['kcal']} · 나트륨 {nulls['na']}")
    print("검색별 수집:", ", ".join(f"{k} {v}" for k, v in per_query.items() if v))
    summary["valid_by_country"] = dict(valid_by_country)
    with open(REPORT_FILE, "w", encoding="utf-8") as handle:
        json.dump(summary, handle, ensure_ascii=False, indent=1)
    print("버린 이유:", ", ".join(f"{k} {v}" for k, v in reasons.most_common()))
    print(f"-> {OUT} ({size:.0f} KB), 보고서 {REPORT_FILE}")
    if MISSING:
        print(f"받지 못한 쪽 {len(MISSING)}개(서버 혼잡) · 나중에 같은 명령을 다시 실행하면 이 쪽들만 이어 받습니다.")


if __name__ == "__main__":
    sys.exit(main())

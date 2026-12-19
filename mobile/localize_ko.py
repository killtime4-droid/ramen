"""해외(OFF) 라면에 한국어 표시용 필드를 채운다.

- name_ko        : 한글 제품명. 원문이 여러 언어라 직역 대신 [제조사] [맛 키워드] [면 종류] 형태로 만든다.
- brand_ko       : 한글 제조사명.
- ingredients_ko : 원재료 중 사전에 있는 것만 한글로 옮기고, 나머지는 '외 N종'으로 줄인다.

원래 name/brand/ingredients 는 그대로 둔다(검색·영어 화면·바코드 연결에 쓴다).
사용:  python mobile/localize_ko.py            (web/data/ramen.json 갱신)
       build_ramen_db.py 가 DB 를 쓸 때도 자동으로 부른다.
"""
import json
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(os.path.dirname(HERE), "web", "data", "ramen.json")
HANGUL = re.compile(r"[가-힣]")

# ------------------------------------------------------------------ 제조사
BRANDS = {
    "Cup Noodles": "컵누들", "Cup Noodle": "컵누들", "KOKA": "코카", "Koka": "코카", "A-Sha": "아샤", "A SHA": "아샤",
    "JML": "제이엠엘", "Ajinomoto": "아지노모토", "Buldak": "불닭", "Sunfeast": "선피스트", "Itsuki": "이츠키",
    "itsuki tenryou": "이츠키", "Fortune": "포춘", "Fortune Food": "포춘", "Prep Kitchen": "프렙 키친", "Oyakata": "오야카타",
    "Noodlicious": "누들리셔스", "Noodle Master": "누들 마스터", "Nestlé": "네슬레", "Neslé": "네슬레", "Nescafé": "네스카페",
    "Thai Chef": "타이 셰프", "Knorr": "크노르", "Otafuku": "오타후쿠", "Asian Home Gourmet": "아시안 홈 고메", "VEDAN": "베단",
    "味丹": "베단", "Por Kwan": "포콴", "Ho-Ya": "호야", "Annie Chun's": "애니 천스", "snapdragon": "스냅드래곤",
    "Compliments": "컴플리먼츠", "Kitchen Joy": "키친 조이", "Costco": "코스트코", "Otoki": "오뚜기", "Menraku": "멘라쿠",
    "Green Home": "그린 홈", "Green home": "그린 홈", "Mr. Noodles": "미스터 누들", "Mr Noodles": "미스터 누들", "J-Basket": "제이바스켓",
    "J Basket": "제이바스켓", "APOLLO": "아폴로", "Tanoshi": "타노시", "Tanoshi Corée": "타노시", "Pop Mie": "팝미", "ITC": "아이티씨",
    "Silo StreetFood": "사일로 스트리트푸드", "Sun Noodle": "선 누들", "Swiss chalet": "스위스 샬레", "7-Eleven SG": "세븐일레븐",
    "Assi": "아씨", "indo nissin": "닛신", "Tradition": "트래디션", "Tiger Tiger": "타이거 타이거", "Sau tao": "사우타오",
    "Wanhua Foods Inc.": "완화 푸드", "Mi Sedaap": "미세답", "Pure Fit": "퓨어핏", "Purefit": "퓨어핏", "超力": "차오리",
    "Indofood": "인도푸드", "1 to 3 noodles": "원투스리 누들", "Gopal Namkeeen": "고팔", "President's Choice": "프레지던트 초이스",
    "SHIN CUP": "농심", "Twin Marquis": "트윈 마퀴스", "Ching's Secret": "칭스 시크릿", "Publix Meal for One": "퍼블릭스",
    "Authentic Asia": "어센틱 아시아", "Hyakunousha": "햐쿠노샤", "Mojo": "모조", "Immi": "이미", "Momofuku": "모모후쿠",
    "H-E-B": "에이치이비", "Hakubaku": "하쿠바쿠", "Merilin": "메릴린", "Lipton": "립톤", "Kyunu": "큐누", "Kroger": "크로거",
    "Kirkland Signature": "커클랜드", "The good grocer": "굿 그로서", "Great Value": "그레이트 밸류", "No cocino más": "노 코시노 마스",
    "Nisin": "닛신", "Nissin": "닛신", "Double Happiness Foods": "더블 해피니스", "Choi": "최", "Chef Woo": "셰프 우",
    "Nongshism": "농심", "Chewy": "츄이", "Muso": "무소", "Fujisan": "후지산", "Gefen": "게펜", "Fast Fuel Meals": "패스트 퓨얼",
    "Dragonfly": "드래곤플라이", "New Seasons": "뉴 시즌스", "F&S Fresh Foods": "에프앤에스", "MING": "밍", "MAIWA": "마이와",
    "Roka": "로카", "O Divine": "오 디바인", "japan": "일본", "Kangshifu": "캉스푸", "Itinéraire des Saveurs": "이티네레르 데 사뵈르",
    "A-roy": "아로이", "Tung-I": "퉁이", "Thai town": "타이 타운", "Wok time": "웍 타임", "Volo Vero": "볼로 베로", "Youmi": "유미",
    "Yadano": "야다노", "Yopokki": "요뽀끼", "Bamboo Garden": "뱀부 가든", "BASE Yakisoba": "베이스", "Maison De Corée": "메종 드 코레",
    "Kanesu Udon": "카네스", "Shin": "농심", "Mr. Min": "미스터 민", "Topvalu": "탑밸류", "Peyang": "페양",
    "Yamamoto Seifun": "야마모토 세이훈", "Ufo Japan": "닛신", "Iomiban Yakisoba": "요미반", "Heisei": "헤이세이",
    "Miyakoichi": "미야코이치", "Itsu": "잇츄", "Kool": "쿨", "Daily": "데일리", "Sa Giang": "사장", "Oh! Ricey": "오라이시",
    "Tien Shan": "톈산", "Thai Preserved Food Factory Co. Ltd.": "타이 프리저브드 푸드", "Chin-Su Pho Story": "친수", "yamyum": "얌얌",
    "Siu Kay": "시우케이", "OMG": "오엠지", "Yoodles": "유들스", "Yeo's": "여스", "Pama": "파마", "EATFULLY": "잇풀리",
    "Ayam": "아얌", "U.F.O": "닛신", "Laksa": "락사", "Thai Cube": "타이 큐브", "EZYGO": "이지고", "Charoen Pokphand": "씨피",
    "Exotic Food": "이그조틱 푸드", "EiEi": "에이에이", "Autour du Riz": "오투르 뒤 리", "Chaixi Gold": "차이시 골드",
    "Blue Elefant": "블루 엘레펀트", "FF": "에프에프", "Serda": "세르다", "SenSaiJai": "센사이자이", "Thai Choice": "타이 초이스",
    "Taste Thai": "테이스트 타이", "Manassen Foods": "마나센", "Jub Jub": "줍줍", "Perfect Earth": "퍼펙트 어스",
    "Miracle Noodle": "미라클 누들", "Indomie": "인도미", "Maggi": "매기", "Mama": "마마", "MAMA": "마마", "Samyang": "삼양",
    "Nongshim": "농심", "Ottogi": "오뚜기", "Paldo": "팔도", "Maruchan": "마루짱", "Myojo": "묘조", "Acecook": "에이스쿡",
    "Wai Wai": "와이와이", "Mamee": "마미", "Prima Taste": "프리마 테이스트", "Wei Lih": "웨이리", "Nestle": "네슬레",
    "Mykuali": "마이쿠알리", "MyKuali": "마이쿠알리", "Vifon": "비폰", "Ichiran": "이치란", "Sapporo Ichiban": "삿포로이치방",
}
SKIP_BRAND = {"-", ""}
BRANDS_LOWER = {k.lower(): v for k, v in BRANDS.items()}
# 맛 키워드 중 꾸밈말은 앞에 둔다(예: 매운 치킨맛)
DESCRIPTORS = {"매운", "새콤한", "달콤한", "구운", "튀긴", "크림", "한국식", "일본식", "태국식", "싱가포르식", "베트남식", "오리엔탈", "오리지널", "클래식", "로스트"}

# ------------------------------------------------------------------ 이름 키워드
# (원문 소문자 구절, 한글, 종류)  종류: L=제품 라인(고유명), F=맛, T=면 종류, M='맛' 표시어, X=버림
PHRASES = [
    ("cup noodles", "컵누들", "L"), ("cup noodle", "컵누들", "L"), ("top ramen", "탑라멘", "L"), ("demae ramen", "데마에 라멘", "L"),
    ("demae", "데마에", "L"), ("mi goreng", "미고렝", "T"), ("mie goreng", "미고렝", "T"), ("chow mein", "차우멘", "T"),
    ("lo mein", "로메인", "T"), ("tom yum", "똠얌", "F"), ("tom yam", "똠얌", "F"), ("tomyum", "똠얌", "F"), ("tomyam", "똠얌", "F"),
    ("hot & sour", "새콤매콤", "F"), ("hot and sour", "새콤매콤", "F"), ("sweet and sour", "새콤달콤", "F"),
    ("stir fry", "볶음", "F"), ("stir-fry", "볶음", "F"), ("stir fried", "볶음", "F"), ("stir-fried", "볶음", "F"),
    ("black pepper", "흑후추", "F"), ("soy sauce", "간장", "F"), ("wai wai", "와이와이", "L"), ("2-minute", "2분", "L"),
    ("2 minute", "2분", "L"), ("hakata", "하카타", "F"), ("kyushu", "규슈", "F"), ("u.f.o", "유에프오", "L"), ("ufo", "유에프오", "L"),
    ("yippee", "이피", "L"), ("chapaghetti", "짜파게티", "L"), ("buldak", "불닭", "L"), ("shin", "신", "L"), ("kimchi", "김치", "F"),
    ("donbei", "돈베이", "L"), ("donbe", "돈베이", "L"), ("peyang", "페양", "L"), ("peyoung", "페양", "L"), ("ippudo", "잇푸도", "L"),
    ("ichiban", "이치방", "L"), ("sapporo", "삿포로", "L"), ("supermi", "수페르미", "L"), ("pop mie", "팝미", "L"),
    ("yakisoba", "야키소바", "T"), ("yaki-soba", "야키소바", "T"), ("yakissoba", "야키소바", "T"), ("udon", "우동", "T"),
    ("soba", "소바", "T"), ("pho", "쌀국수", "T"), ("phở", "쌀국수", "T"), ("phô", "쌀국수", "T"), ("laksa", "락사", "T"),
    ("vermicelli", "버미셀리", "T"), ("vermicelle", "버미셀리", "T"), ("ramen", "라멘", "T"), ("lámen", "라멘", "T"),
    ("ramyeon", "라면", "T"), ("ramyun", "라면", "T"), ("lamian", "라몐", "T"), ("pasta", "파스타", "T"), ("rice noodle", "쌀국수", "T"),
    ("glass noodle", "당면", "T"), ("wonton", "완탕", "F"), ("pad thai", "팟타이", "T"),
    ("chicken", "치킨", "F"), ("chiken", "치킨", "F"), ("poulet", "치킨", "F"), ("pollo", "치킨", "F"), ("ayam", "치킨", "F"),
    ("huhn", "치킨", "F"), ("frango", "치킨", "F"), ("gà", "치킨", "F"), ("beef", "소고기", "F"), ("boeuf", "소고기", "F"),
    ("bœuf", "소고기", "F"), ("carne", "소고기", "F"), ("rindfleisch", "소고기", "F"), ("bò", "소고기", "F"), ("manzo", "소고기", "F"),
    ("shrimp", "새우", "F"), ("prawn", "새우", "F"), ("crevettes", "새우", "F"), ("crevette", "새우", "F"), ("camarón", "새우", "F"),
    ("camaron", "새우", "F"), ("tôm", "새우", "F"), ("goong", "새우", "F"), ("gamba", "새우", "F"), ("pork", "돼지고기", "F"),
    ("porc", "돼지고기", "F"), ("moo", "돼지고기", "F"), ("duck", "오리", "F"), ("canard", "오리", "F"), ("seafood", "해물", "F"),
    ("mariscos", "해물", "F"), ("crab", "게", "F"), ("lobster", "랍스터", "F"), ("salmon", "연어", "F"), ("curry", "카레", "F"),
    ("kari", "카레", "F"), ("masala", "마살라", "F"), ("spicy", "매운", "F"), ("hot", "매운", "F"), ("picante", "매운", "F"),
    ("épicé", "매운", "F"), ("pedas", "매운", "F"), ("fiery", "매운", "F"), ("chili", "칠리", "F"), ("chilli", "칠리", "F"),
    ("chile", "칠리", "F"), ("sriracha", "스리라차", "F"), ("teriyaki", "데리야키", "F"), ("tonkotsu", "돈코츠", "F"),
    ("tonkatsu", "돈코츠", "F"), ("miso", "미소", "F"), ("shoyu", "쇼유", "F"), ("shio", "시오", "F"), ("sesame", "참깨", "F"),
    ("sésame", "참깨", "F"), ("garlic", "마늘", "F"), ("onion", "양파", "F"), ("scallion", "파", "F"), ("mushroom", "버섯", "F"),
    ("shitake", "표고버섯", "F"), ("vegetable", "야채", "F"), ("vegetables", "야채", "F"), ("veggie", "야채", "F"), ("légumes", "야채", "F"),
    ("legumes", "야채", "F"), ("gemüse", "야채", "F"), ("verdure", "야채", "F"), ("cheese", "치즈", "F"), ("cheesy", "치즈", "F"),
    ("cheddar", "체다치즈", "F"), ("carbonara", "카르보나라", "F"), ("tomato", "토마토", "F"), ("lime", "라임", "F"), ("yuzu", "유자", "F"),
    ("lemongrass", "레몬그라스", "F"), ("coconut", "코코넛", "F"), ("peanut", "땅콩", "F"), ("satay", "사테", "F"), ("saté", "사테", "F"),
    ("rendang", "른당", "F"), ("soto", "소토", "F"), ("bbq", "바비큐", "F"), ("barbecue", "바비큐", "F"), ("barbeque", "바비큐", "F"),
    ("roast", "로스트", "F"), ("roasted", "로스트", "F"), ("creamy", "크림", "F"), ("sweet", "달콤한", "F"), ("sour", "새콤한", "F"),
    ("salted egg", "솔티드에그", "F"), ("egg", "계란", "F"), ("tofu", "두부", "F"), ("bacon", "베이컨", "F"), ("truffle", "트러플", "F"),
    ("pesto", "페스토", "F"), ("bolognese", "볼로네제", "F"), ("wakame", "미역", "F"), ("kitsune", "유부", "F"), ("tempura", "튀김", "F"),
    ("sukiyaki", "스키야키", "F"), ("mala", "마라", "F"), ("szechuan", "쓰촨", "F"), ("sichuan", "쓰촨", "F"), ("korean", "한국식", "F"),
    ("japanese", "일본식", "F"), ("thai", "태국식", "F"), ("singapore", "싱가포르식", "F"), ("vietnamese", "베트남식", "F"),
    ("oriental", "오리엔탈", "F"), ("original", "오리지널", "F"), ("classic", "클래식", "F"), ("fried", "튀긴", "F"),
    ("baked", "구운", "F"), ("kung pao", "궁바오", "F"), ("pepper", "후추", "F"), ("sauce", "소스", "F"), ("saucy", "소스", "F"),
    ("flavour", "", "M"), ("flavor", "", "M"), ("flavored", "", "M"), ("flavoured", "", "M"), ("saveur", "", "M"),
    ("sabor", "", "M"), ("rasa", "", "M"), ("perisa", "", "M"), ("goût", "", "M"), ("geschmack", "", "M"), ("taste", "", "M"),
]
HAN = [  # 중국어·일본어 한자/가나 키워드 (긴 것 먼저)
    ("红烧牛肉", "홍소 소고기", "F"), ("紅燒牛肉", "홍소 소고기", "F"), ("香辣牛肉", "매콤 소고기", "F"), ("番茄", "토마토", "F"),
    ("牛肉", "소고기", "F"), ("鸡汁", "치킨", "F"), ("鸡", "치킨", "F"), ("雞", "치킨", "F"), ("海鲜", "해물", "F"), ("羊肉", "양고기", "F"),
    ("排骨", "갈비", "F"), ("芝士", "치즈", "F"), ("咖喱", "카레", "F"), ("カレー", "카레", "F"), ("鸡蛋", "계란", "F"),
    ("酸辣", "새콤매콤", "F"), ("麻辣", "마라", "F"), ("黑胡椒", "흑후추", "F"), ("葱", "파", "F"), ("蒜", "마늘", "F"), ("菇", "버섯", "F"),
    ("しょうゆ", "쇼유", "F"), ("醤油", "쇼유", "F"), ("味噌", "미소", "F"), ("きつね", "유부", "F"), ("天ぷら", "튀김", "F"),
    ("刀削", "도삭면", "T"), ("拉面", "라몐", "T"), ("拉麵", "라몐", "T"), ("ラーメン", "라멘", "T"), ("うどん", "우동", "T"),
    ("乌冬", "우동", "T"), ("そば", "소바", "T"), ("蕎麥", "소바", "T"), ("焼そば", "야키소바", "T"), ("拌面", "비빔면", "T"),
    ("干脆面", "스낵면", "T"), ("方便面", "라면", "T"), ("汤面", "탕면", "T"), ("湯麵", "탕면", "T"), ("義大利麵", "파스타", "T"),
    ("カップヌードル", "컵누들", "L"), ("どん兵衛", "돈베이", "L"), ("出前一丁", "데마에 라멘", "L"), ("辛ラーメン", "신라면", "L"),
    ("康师傅", "", "X"), ("日清", "", "X"), ("統一", "", "X"),
    ("ต้มยำ", "똠얌", "F"), ("มยำ", "똠얌", "F"), ("หมู", "돼지고기", "F"), ("ไก่", "치킨", "F"), ("กุ้ง", "새우", "F"), ("ทะเล", "해물", "F"),
]


def phrase_hits(text):
    """원문에서 키워드를 나온 순서대로 찾는다. 겹치는 구절은 긴 것 하나만."""
    low = " " + text.lower() + " "
    hits = []
    taken = [False] * len(low)
    for src, ko, kind in sorted(PHRASES, key=lambda p: -len(p[0])):
        for m in re.finditer(r"(?<![\w])" + re.escape(src) + r"(?![\w])", low):
            if any(taken[m.start():m.end()]):
                continue
            for i in range(m.start(), m.end()):
                taken[i] = True
            hits.append((m.start(), ko, kind))
    for src, ko, kind in sorted(HAN, key=lambda p: -len(p[0])):
        for m in re.finditer(re.escape(src), low):
            if any(taken[m.start():m.end()]):
                continue
            for i in range(m.start(), m.end()):
                taken[i] = True
            hits.append((m.start(), ko, kind))
    return [h[1:] for h in sorted(hits)]


def brand_ko(brand):
    brand = (brand or "").strip()
    if brand in SKIP_BRAND:
        return ""
    if HANGUL.search(brand):
        return re.sub(r"\s*\([^)]*\)\s*$", "", brand)
    return BRANDS.get(brand) or BRANDS_LOWER.get(brand.lower(), "")


def name_ko(item):
    name = item.get("name") or ""
    weight = re.search(r"\((?:[\d.]+g|100g당)(?:\s·\s\d+)?\)\s*$", name)
    body = name[: weight.start()].strip() if weight else name
    brand0 = (item.get("brand") or "").strip()
    rest = body[len(brand0):] if brand0 and body.startswith(brand0) else re.sub(r"^\S+\s", "", body)
    if HANGUL.search(rest):   # 제조사 뒤 이름이 이미 한글이면 그대로
        return name
    b_ko = brand_ko(item.get("brand"))
    brand = (item.get("brand") or "").strip()
    if brand and body.lower().startswith(brand.lower()):
        body = body[len(brand):].strip()
    elif HANGUL.search(body.split(" ")[0] if body else ""):
        b_ko = b_ko or body.split(" ")[0]
        body = body[len(body.split(" ")[0]):].strip()

    words, kinds = [], []
    for ko, kind in phrase_hits(body):
        if kind == "X":
            continue
        if kind == "M":
            if kinds and kinds[-1] == "F" and not words[-1].endswith("맛"):
                words[-1] += "맛"
            continue
        if ko in words or (words and words[-1].rstrip("맛") == ko):
            continue
        if kind == "L" and b_ko and ko == b_ko:
            continue
        words.append(ko)
        kinds.append(kind)
    # 맛 키워드가 있는데 '맛' 표시가 없으면 마지막 맛 키워드에 붙인다(예: 치킨 라멘 → 치킨맛 라멘)
    if "F" in kinds and not any(w.endswith("맛") for w in words):
        idx = max(i for i, k in enumerate(kinds) if k == "F")
        if not words[idx].endswith(("식", "한", "운", "긴", "는")):
            words[idx] += "맛"
    # 순서: 제품 라인 → 꾸밈말 → 맛 → 면 종류
    rank = lambda i: (0 if kinds[i] == "L" else 1 if words[i].rstrip("맛") in DESCRIPTORS else 2 if kinds[i] == "F" else 3, i)
    order = sorted(range(len(words)), key=rank)
    words, kinds = [words[i] for i in order], [kinds[i] for i in order]
    cup = item.get("form") == "컵라면"
    has_noodle_word = any(k == "L" and w.endswith(("면", "라멘", "누들", "라몐")) for w, k in zip(words, kinds))
    if "T" not in kinds and not has_noodle_word:
        words.append("컵라면" if cup else "라면")
    parts = ([b_ko] if b_ko else []) + words
    out = " ".join(p for p in parts if p).strip() or ("컵라면" if cup else "라면")
    if weight:
        out += " " + weight.group(0).strip()
    return out


# ------------------------------------------------------------------ 원재료
ING = [
    ("wheat gluten", "밀글루텐"), ("gluten", "글루텐"), ("fécule de pomme de terre", "감자전분"), ("amidon modifié", "변성전분"),
    ("assaisonnement", "양념"), ("farine", "밀가루"), ("flour", "밀가루"), ("huile", "식물성유지"),
    ("enriched wheat flour", "강화 밀가루"), ("wheat flour", "밀가루"), ("farine de blé", "밀가루"), ("weizenmehl", "밀가루"),
    ("harina de trigo", "밀가루"), ("tepung terigu", "밀가루"), ("小麦粉", "밀가루"), ("小麦", "밀"), ("wheat", "밀"),
    ("palm oil", "팜유"), ("huile de palme", "팜유"), ("palmöl", "팜유"), ("minyak sawit", "팜유"), ("vegetable oil", "식물성유지"),
    ("植物油脂", "식물성유지"), ("vegetable fat", "식물성유지"), ("sunflower oil", "해바라기유"), ("sesame oil", "참기름"),
    ("canola oil", "카놀라유"), ("salt", "정제소금"), ("sel", "정제소금"), ("garam", "정제소금"), ("食塩", "정제소금"), ("salz", "정제소금"),
    ("sugar", "설탕"), ("sucre", "설탕"), ("gula", "설탕"), ("砂糖", "설탕"), ("zucker", "설탕"), ("dextrose", "포도당"),
    ("maltodextrin", "말토덱스트린"), ("glucose", "포도당"), ("corn starch", "옥수수전분"), ("potato starch", "감자전분"),
    ("tapioca starch", "타피오카전분"), ("modified starch", "변성전분"), ("starch", "전분"), ("amidon", "전분"), ("でん粉", "전분"),
    ("soy sauce", "간장"), ("醤油", "간장"), ("しょうゆ", "간장"), ("soybean", "대두"), ("soy", "대두"), ("soja", "대두"),
    ("monosodium glutamate", "L-글루탐산나트륨"), ("msg", "L-글루탐산나트륨"), ("flavour enhancer", "향미증진제"),
    ("flavor enhancer", "향미증진제"), ("yeast extract", "효모추출물"), ("hydrolyzed", "가수분해단백"), ("garlic", "마늘"),
    ("onion", "양파"), ("ginger", "생강"), ("chili", "고추"), ("chilli", "고추"), ("red pepper", "고춧가루"), ("black pepper", "후추"),
    ("pepper", "후추"), ("paprika", "파프리카"), ("turmeric", "강황"), ("curry", "카레"), ("spices", "향신료"), ("spice", "향신료"),
    ("épices", "향신료"), ("herbs", "허브"), ("chicken", "닭고기"), ("poulet", "닭고기"), ("beef", "소고기"), ("pork", "돼지고기"),
    ("shrimp", "새우"), ("prawn", "새우"), ("fish sauce", "액젓"), ("fish", "생선"), ("anchovy", "멸치"), ("bonito", "가쓰오부시"),
    ("seaweed", "해조류"), ("kelp", "다시마"), ("mushroom", "버섯"), ("carrot", "당근"), ("cabbage", "양배추"), ("corn", "옥수수"),
    ("green onion", "파"), ("scallion", "파"), ("leek", "대파"), ("tomato", "토마토"), ("milk", "우유"), ("whey", "유청"),
    ("cheese", "치즈"), ("egg", "계란"), ("butter", "버터"), ("cream", "크림"), ("coconut", "코코넛"), ("lemongrass", "레몬그라스"),
    ("lime", "라임"), ("lemon", "레몬"), ("vinegar", "식초"), ("sesame", "참깨"), ("peanut", "땅콩"), ("rice", "쌀"),
    ("potassium carbonate", "탄산칼륨"), ("sodium carbonate", "탄산나트륨"), ("guar gum", "구아검"), ("xanthan", "잔탄검"),
    ("thickener", "증점제"), ("acidity regulator", "산도조절제"), ("antioxidant", "산화방지제"), ("tbhq", "산화방지제(TBHQ)"),
    ("emulsifier", "유화제"), ("colour", "색소"), ("color", "색소"), ("caramel", "카라멜색소"), ("riboflavin", "비타민B2"),
    ("thiamine", "비타민B1"), ("niacin", "나이아신"), ("folic acid", "엽산"), ("iron", "철분"), ("natural flavor", "천연향료"),
    ("natural flavour", "천연향료"), ("artificial flavor", "합성향료"), ("flavoring", "향료"), ("flavouring", "향료"),
    ("flavour", "향료"), ("flavor", "향료"), ("arôme", "향료"), ("aroma", "향료"), ("disodium", "향미증진제"), ("inosinate", "향미증진제"),
    ("guanylate", "향미증진제"), ("citric acid", "구연산"), ("water", "정제수"), ("noodles", "면"), ("noodle", "면"),
    ("seasoning", "양념"), ("soup base", "수프"), ("sauce", "소스"), ("oil", "기름"),
]


def ingredients_ko(text):
    text = (text or "").strip()
    if not text or HANGUL.search(text):
        return ""
    plain = re.sub(r"\d+(?:[.,]\d+)?\s*%", " ", text).replace("_", "")
    parts = [p.strip(" .*_") for p in re.split(r"[,;、，()（）\[\]:]", plain) if p.strip(" .*_")]
    if not parts:
        return ""
    found, unknown = [], 0
    for part in parts:
        low = part.lower()
        hit = next((ko for src, ko in sorted(ING, key=lambda p: -len(p[0])) if re.search(r"(?<![a-zà-ÿ])" + re.escape(src) + r"(?![a-zà-ÿ])", low) or (not src.isascii() and src in part)), None)
        if hit == "면":   # "면(…)" 같은 구분 제목
            continue
        if hit:
            if hit not in found:
                found.append(hit)
        else:
            unknown += 1
    if not found:
        return ""
    out = ", ".join(found[:18])
    rest = unknown + max(0, len(found) - 18)
    return out + (f" 외 {rest}종" if rest else "")


def localize(payload):
    """payload(앱 DB)에 한국어 필드를 채운다. 바뀐 항목 수를 돌려준다."""
    changed = 0
    for item in payload.get("items", []):
        if item.get("source") != "off":
            continue
        before = (item.get("name_ko"), item.get("brand_ko"), item.get("ingredients_ko"))
        nk, bk, ik = name_ko(item), brand_ko(item.get("brand")), ingredients_ko(item.get("ingredients"))
        for key, value in (("name_ko", nk), ("brand_ko", bk), ("ingredients_ko", ik)):
            if value:
                item[key] = value
            else:
                item.pop(key, None)
        if before != (item.get("name_ko"), item.get("brand_ko"), item.get("ingredients_ko")):
            changed += 1
    return changed


JS_OUT = os.path.join(os.path.dirname(HERE), "web", "js", "ko-data.js")


def export_js():
    """같은 사전을 웹앱(js/ko.js)이 쓰도록 내보낸다. 바코드로 새로 찾은 해외 제품도 KO 화면에서 한글로 보인다."""
    data = {
        "brands": BRANDS, "descriptors": sorted(DESCRIPTORS),
        "phrases": sorted(PHRASES, key=lambda p: -len(p[0])), "han": sorted(HAN, key=lambda p: -len(p[0])),
        "ing": sorted(ING, key=lambda p: -len(p[0])),
    }
    with open(JS_OUT, "w", encoding="utf-8") as handle:
        handle.write("/* 자동 생성: mobile/localize_ko.py --js. 직접 고치지 말고 파이썬 사전을 고친 뒤 다시 만든다. */\n")
        handle.write("window.RAMEN_KO_DATA = " + json.dumps(data, ensure_ascii=False, separators=(",", ":")) + ";\n")
    print(f"번역 사전 내보냄 -> {JS_OUT}")


def main():
    export_js()
    if "--js" in sys.argv:
        return
    with open(OUT, encoding="utf-8") as handle:
        payload = json.load(handle)
    changed = localize(payload)
    with open(OUT, "w", encoding="utf-8") as handle:
        json.dump(payload, handle, ensure_ascii=False, separators=(",", ":"))
    off = [i for i in payload["items"] if i.get("source") == "off"]
    print(f"해외 제품 {len(off)}개 · 한글명 {sum(1 for i in off if i.get('name_ko'))} · 한글 제조사 {sum(1 for i in off if i.get('brand_ko'))} · 원재료 번역 {sum(1 for i in off if i.get('ingredients_ko'))} · 갱신 {changed}")
    if "--sample" in sys.argv:
        for i in off[:: max(1, len(off) // 40)]:
            print(f"  {i['name']}  →  {i.get('name_ko')}")


if __name__ == "__main__":
    main()

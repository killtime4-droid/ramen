"""흔한 음식(요리) 표 만들기 → web/data/dishes_kr.json

포장 없는 음식 사진(접시에 담긴 김치찌개·비빔밥 등)은 글자·바코드가 없어 기기 안에서는 알아볼 수 없다.
그래서 사진에서 아무것도 못 찾으면 '음식 고르기' 화면에서 한 번에 고르게 한다(고르면 그 사진을 학습 사진으로 기억).

영양값: 식약처 식품영양성분 자료(web/data/mfds/c/*.json, 100g 기준)에서 이름이 같은 제품들의 중간값(100g당).
1인분 무게: 흔히 먹는 양(대략값). 앱에서 '1인분 무게는 흔한 양(추정)'이라고 알리고 양을 고칠 수 있게 한다.

실행: python -I tools/build_dishes.py
"""
import glob
import json
import os
import re
import statistics

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "web", "data", "mfds", "c")
OUT = os.path.join(ROOT, "web", "data", "dishes_kr.json")

# (이름, 1인분 g, 묶음) — 묶음: soup 국·찌개 / rice 밥 / main 고기·반찬 / noodle 면 / snack 분식·간식
DISHES = [
    ("김치찌개", 400, "soup"), ("된장찌개", 400, "soup"), ("순두부찌개", 400, "soup"), ("부대찌개", 450, "soup"), ("미역국", 350, "soup"),
    ("육개장", 500, "soup"), ("갈비탕", 600, "soup"), ("설렁탕", 600, "soup"), ("삼계탕", 900, "soup"), ("감자탕", 600, "soup"),
    ("떡국", 600, "soup"), ("콩나물국밥", 600, "soup"), ("순대국", 600, "soup"), ("곰탕", 600, "soup"), ("북엇국", 400, "soup"),
    ("비빔밥", 500, "rice"), ("김치볶음밥", 400, "rice"), ("볶음밥", 400, "rice"), ("제육덮밥", 500, "rice"), ("카레라이스", 500, "rice"),
    ("오므라이스", 450, "rice"), ("김밥", 250, "rice"), ("참치김밥", 250, "rice"), ("유부초밥", 200, "rice"), ("주먹밥", 120, "rice"),
    ("불고기덮밥", 500, "rice"), ("돈부리", 450, "rice"), ("쌀밥", 210, "rice"),
    ("제육볶음", 200, "main"), ("불고기", 200, "main"), ("닭갈비", 300, "main"), ("돈까스", 250, "main"), ("삼겹살", 200, "main"),
    ("갈비찜", 250, "main"), ("닭볶음탕", 400, "main"), ("오징어볶음", 200, "main"), ("잡채", 200, "main"), ("계란말이", 100, "main"),
    ("계란찜", 150, "main"), ("고등어구이", 150, "main"), ("떡갈비", 150, "main"), ("족발", 250, "main"), ("보쌈", 250, "main"),
    ("짜장면", 650, "noodle"), ("짬뽕", 900, "noodle"), ("냉면", 800, "noodle"), ("물냉면", 800, "noodle"), ("비빔냉면", 550, "noodle"),
    ("칼국수", 800, "noodle"), ("잔치국수", 600, "noodle"), ("비빔국수", 450, "noodle"), ("우동", 600, "noodle"), ("쫄면", 450, "noodle"),
    ("라볶이", 400, "noodle"), ("콩국수", 700, "noodle"), ("스파게티", 400, "noodle"),
    ("떡볶이", 300, "snack"), ("순대", 250, "snack"), ("만두", 200, "snack"), ("군만두", 200, "snack"), ("어묵", 150, "snack"),
    ("후라이드치킨", 400, "snack"), ("양념치킨", 400, "snack"), ("피자", 300, "snack"), ("햄버거", 250, "snack"), ("토스트", 200, "snack"),
    ("샌드위치", 200, "snack"), ("핫도그", 150, "snack"), ("호떡", 100, "snack"), ("김치전", 200, "snack"), ("파전", 300, "snack"),
    ("튀김", 150, "snack"), ("닭강정", 250, "snack"), ("탕수육", 300, "snack"),
]
EN = {"김치찌개": "Kimchi stew", "된장찌개": "Soybean paste stew", "순두부찌개": "Soft tofu stew", "부대찌개": "Army stew", "미역국": "Seaweed soup",
      "육개장": "Spicy beef soup", "갈비탕": "Short rib soup", "설렁탕": "Ox bone soup", "삼계탕": "Ginseng chicken soup", "감자탕": "Pork bone stew",
      "떡국": "Rice cake soup", "콩나물국밥": "Bean sprout rice soup", "순대국": "Sundae soup", "곰탕": "Beef bone soup", "북엇국": "Dried pollack soup",
      "비빔밥": "Bibimbap", "김치볶음밥": "Kimchi fried rice", "볶음밥": "Fried rice", "제육덮밥": "Spicy pork rice bowl", "카레라이스": "Curry rice",
      "오므라이스": "Omurice", "김밥": "Gimbap", "참치김밥": "Tuna gimbap", "유부초밥": "Inari sushi", "주먹밥": "Rice ball",
      "불고기덮밥": "Bulgogi rice bowl", "돈부리": "Donburi", "쌀밥": "Steamed rice",
      "제육볶음": "Spicy stir-fried pork", "불고기": "Bulgogi", "닭갈비": "Spicy stir-fried chicken", "돈까스": "Pork cutlet", "삼겹살": "Pork belly",
      "갈비찜": "Braised short ribs", "닭볶음탕": "Braised spicy chicken", "오징어볶음": "Stir-fried squid", "잡채": "Japchae", "계란말이": "Rolled omelette",
      "계란찜": "Steamed egg", "고등어구이": "Grilled mackerel", "떡갈비": "Grilled short rib patty", "족발": "Braised pig trotters", "보쌈": "Boiled pork wraps",
      "짜장면": "Jajangmyeon", "짬뽕": "Jjamppong", "냉면": "Cold noodles", "물냉면": "Cold noodle soup", "비빔냉면": "Spicy cold noodles",
      "칼국수": "Knife-cut noodles", "잔치국수": "Banquet noodles", "비빔국수": "Spicy mixed noodles", "우동": "Udon", "쫄면": "Chewy spicy noodles",
      "라볶이": "Rabokki", "콩국수": "Cold soy milk noodles", "스파게티": "Spaghetti",
      "떡볶이": "Tteokbokki", "순대": "Sundae (blood sausage)", "만두": "Dumplings", "군만두": "Fried dumplings", "어묵": "Fish cake",
      "후라이드치킨": "Fried chicken", "양념치킨": "Seasoned fried chicken", "피자": "Pizza", "햄버거": "Hamburger", "토스트": "Toast",
      "샌드위치": "Sandwich", "핫도그": "Hot dog", "호떡": "Sweet pancake", "김치전": "Kimchi pancake", "파전": "Green onion pancake",
      "튀김": "Fritters", "닭강정": "Sweet crispy chicken", "탕수육": "Sweet and sour pork"}
# 같은 이름이라도 마른 면·분말·소스 원료(100g당 열량·나트륨이 조리한 음식보다 훨씬 큼)는 뺀다
MAX_KCAL = {"soup": 160, "noodle": 200, "rice": 260, "main": 350, "snack": 400}
# 식약처 자료에 조리한 음식이 없고 원료(마른 면·떡국떡·소스)만 있는 음식: 흔한 조리법 1인분을 100g당으로 환산한 대략값.
# n=0 으로 저장 → 앱에서 '흔한 조리법 기준 대략값'이라고 알린다. "=이름"은 그 음식 값을 그대로 쓴다.
FALLBACK = {   # kcal, 나트륨, 탄수, 당, 지방, 포화, 단백 (100g당)
    "떡국": [85, 260, 14, 0.5, 1.8, 0.6, 3.5], "돈부리": [155, 330, 22, 4, 4.5, 1.5, 6.5], "돈까스": [270, 420, 22, 3, 15, 4, 12],
    "칼국수": [75, 370, 13, 0.8, 1, 0.3, 3], "쫄면": [125, 330, 24, 6, 2, 0.4, 3.5], "스파게티": [150, 280, 22, 3.5, 4.5, 1.5, 5],
    "냉면": "=물냉면",
}
KEYS = ["kcal", "sodium_mg", "carbs_g", "sugars_g", "fat_g", "sat_fat_g", "protein_g"]


def nz(s):
    return re.sub(r"[^0-9a-z가-힣]", "", str(s or "").lower())


def main():
    meta = json.load(open(os.path.join(ROOT, "web", "data", "mfds", "meta.json"), encoding="utf-8"))
    col = {k: i for i, k in enumerate(meta["keys"])}
    want = {nz(n): n for n, _, _ in DISHES}
    rows = {n: [] for n, _, _ in DISHES}
    loose = {n: [] for n, _, _ in DISHES}
    for f in glob.glob(os.path.join(SRC, "*.json")):
        for r in json.load(open(f, encoding="utf-8"))["r"]:
            if str(r[col["basis"]]).replace(" ", "").lower() not in ("100g", "100ml"):
                continue
            kc, na = r[col["kcal"]], r[col["sodium_mg"]]
            if not isinstance(kc, (int, float)) or not isinstance(na, (int, float)) or na > 1000 or kc < 15:
                continue
            k = nz(r[col["name"]])
            if k in want:
                rows[want[k]].append(r)
            else:   # '돼지김치찌개'·'한우불고기'처럼 앞에 두세 글자만 더 붙은 이름은 수가 모자랄 때 보탠다
                for w, n in want.items():
                    if k.endswith(w) and len(k) - len(w) <= 3:
                        loose[n].append(r)
    out, later = [], []
    for n, g, grp in DISHES:
        rs = rows[n] if len(rows[n]) >= 3 else rows[n] + loose[n]
        rs = [r for r in rs if r[col["kcal"]] <= MAX_KCAL[grp]]
        if len(rs) < 3:
            fb = FALLBACK.get(n)
            if isinstance(fb, str):
                later.append((n, g, grp, fb[1:]))
            elif fb:
                out.append([n, EN.get(n, n), g, grp, 0] + list(fb))
            continue
        vals = []
        for k in KEYS:
            xs = [r[col[k]] for r in rs if isinstance(r[col[k]], (int, float))]
            vals.append(round(statistics.median(xs), 1) if len(xs) >= 3 else None)
        if vals[0] is None or vals[1] is None:
            continue
        out.append([n, EN.get(n, n), g, grp, len(rs)] + vals)
    for n, g, grp, same in later:   # 다른 음식 값을 그대로 쓰는 것(냉면 = 물냉면)은 모두 만든 뒤에
        src = next((o for o in out if o[0] == same), None)
        if src:
            out.insert(next(i for i, o in enumerate(out) if o[0] == same), [n, EN.get(n, n), g, grp, src[4]] + src[5:])
    with open(OUT, "w", encoding="utf-8", newline="\n") as fh:
        fh.write(json.dumps({"v": 1, "keys": ["name", "name_en", "serving_g", "group", "n"] + KEYS, "items": out}, ensure_ascii=False, separators=(",", ":")))
    miss = [n for n, _, _ in DISHES if n not in {o[0] for o in out}]
    print(f"음식 {len(out)}/{len(DISHES)} · 빠짐: {', '.join(miss) or '없음'}")
    for o in out[:80]:
        print(o[0], o[2], "g · 제품", o[4], "· 1인분", round(o[5] * o[2] / 100), "kcal", round(o[6] * o[2] / 100), "mg")


if __name__ == "__main__":
    main()

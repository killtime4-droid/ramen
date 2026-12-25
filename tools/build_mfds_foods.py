"""식약처(K-FIND) 공식 식품영양성분 자료 → web/data/foods_kr_mfds.json

1) 무료로 내려받기(회원가입·결제 없음)
   https://www.data.go.kr/data/15100066/standard.do  (전국통합식품영양성분정보 가공식품 표준데이터, CSV 권장)
2) 실행
   python build_mfds_foods.py 내려받은파일.csv [파일2 ...] [--max 건수] [--barcodes 코레일유통_편의점취급상품.csv] [--off off_kr_barcodes.jsonl]
빈칸은 0 으로 바꾸지 않고 비워 둔다(앱에서 정보 없음). 값은 원본의 기준량 그대로 두고, 앱이 100g(ml)당으로 맞춘다.
"""
import barcode_link
import argparse, csv, hashlib, io, json, re, shutil, sys, unicodedata
from collections import Counter, defaultdict
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / "web" / "data" / "foods_kr_mfds.json"
NUM = {"kcal": "에너지(kcal)", "sodium_mg": "나트륨(mg)", "carbs_g": "탄수화물(g)", "sugars_g": "당류(g)", "fat_g": "지방(g)",
       "sat_fat_g": "포화지방산(g)", "trans_g": "트랜스지방산(g)", "chol_mg": "콜레스테롤(mg)", "protein_g": "단백질(g)", "fiber_g": "식이섬유(g)"}
TXT = {"code": "식품코드", "name": "식품명", "basis": "영양성분함량기준량", "pack": "식품중량", "serving": "1회섭취참고량", "updated": "데이터생성일자"}
squeeze = lambda s: re.sub(r"\s+", "", str(s or "").lstrip("\ufeff"))


def number(v):
    s = str("" if v is None else v).replace(",", "").strip()
    return float(s) if re.fullmatch(r"\d+(\.\d+)?", s) else None


def rows_of(path):
    ext = path.suffix.lower()
    if ext == ".json":
        data = json.loads(path.read_text(encoding="utf-8-sig"))
        yield from (data if isinstance(data, list) else data.get("records") or data.get("items") or data.get("data") or [])
    elif ext in (".xlsx", ".xlsm"):
        try:
            import openpyxl
        except ImportError:
            sys.exit("xlsx 를 읽으려면 `pip install openpyxl` 이 필요합니다. CSV 로 받으면 필요 없습니다.")
        ws = openpyxl.load_workbook(path, read_only=True, data_only=True).active
        head = None
        for r in ws.iter_rows(values_only=True):
            if head is None:
                if any(squeeze(c) == "식품명" for c in r):
                    head = [squeeze(c) for c in r]
            else:
                yield dict(zip(head, r))
    else:
        raw = path.read_bytes()
        try:
            text = raw.decode("utf-8-sig")
        except UnicodeDecodeError:
            text = raw.decode("cp949", errors="replace")
        yield from csv.DictReader(io.StringIO(text))


# 식품코드로 앱의 식품군을 정한다. "" 는 앱이 이름으로 분류한다. (P1xx = 가공식품 대분류, Dxyy = 음식의 yy 대분류)
P_CAT = {"102": "dairy", "103": "snack", "104": "sauce", "105": "sauce", "106": "other", "107": "sauce", "108": "ramen", "109": "drink",
         "112": "sauce", "113": "sauce", "114": "other", "115": "alcohol", "117": "canned", "118": "other", "119": "dairy", "121": "other", "123": "porridge"}
BREAD = re.compile(r"빵|떡|케이크|케익|브레드|베이글|도넛|머핀|파이|크로와상|크루아상|카스테라|만주|스콘|와플|바게트|바게뜨|식빵|브리오슈|타르트|호두과자|약과|치아바타|설기|휘낭시에|마들렌|파운드|브라우니")
COOKIE = re.compile(r"쿠키|비스킷|크래커|마카롱|초콜릿|초콜렛|한과|강정|과자")
MEAL = re.compile(r"피자|버거|샌드위치|핫도그|토스트|크로켓|고로케|만두")
ORIGIN = {"1": "가정식", "2": "외식", "3": "외식", "4": "외식", "5": "급식", "6": "급식", "7": "급식"}
METHOD = {"분석": 2, "수집": 1}   # 같은 음식이면 실제 분석값 > 업체 제공값 > 재료량으로 계산한 값


# 자료가 33만 건이라 휴대폰에 다 담을 수 없다. 음식은 모두 담고, 가공식품은 아래 순서로 --max 까지 고른다(값은 고치지 않는다).
RETAIL = re.compile("농심|오리온|롯데웰푸드|롯데제과|롯데푸드|롯데칠성|해태|크라운제과|빙그레|매일유업|남양유업|서울우유|연세대학교|연세유업|동원F&B|동원에프앤비|오뚜기|씨제이제일제당|CJ제일제당|대상(?:주식|㈜|\\(주|$)|\\(주\\)대상|풀무원|삼양식품|삼양사|팔도|한국야쿠르트|에치와이|샘표|사조|하림|에스피씨삼립|SPC삼립|샤니|코카콜라|동아오츠카|광동제약|웅진식품|동서식품|네슬레|켈로그|정식품|삼육|한성기업|진주햄|목우촌|농협|일화|청우식품|길림양행|에이치비에이에프|신세계푸드|이마트|홈플러스|롯데쇼핑|코스트코|지에스리테일|비지에프|코리아세븐|씨피엘비|쿠팡|컬리|삼진식품|아워홈|본아이에프|순수본|한국인삼공사|동화약품|하이트진로음료|오케이에프|파리크라상|던킨|배스킨|비알코리아|마니커|체리부로|푸르밀|건국유업|파스퇴르|일동후디스|베베쿡|매일홀딩스|상하농원|엠즈베이커스|한국코카|펩시|스타벅스|남양에프앤비|대림선|동원산업|CJ씨푸드|씨제이씨푸드")
KR_PACK = OUT.with_name("foods_kr.json")
plain = lambda t: re.sub(r"[^0-9a-z가-힣]", "", re.sub(r"\(?\d+(?:\.\d+)?\s*(?:kg|g|ml|l)\)?", "", str(t or "").lower()))


def off_names():
    """바코드가 있는 오픈푸드DB 한국 제품의 한글 이름(같은 제품이면 바코드를 이어 줄 수 있어 먼저 담는다)"""
    try:
        rows = json.loads(KR_PACK.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return set()
    parts = (plain(x) for r in rows for x in [r.get("name")] + re.split(r"[()]", str(r.get("name") or "")))
    return {x for x in parts if len(x) >= 3 and re.search("[가-힣]", x)}


def grams(v):
    m = re.search(r"(\d+(?:\.\d+)?)\s*(kg|g|ml|l)?", str(v or "").lower())
    return float(m[1]) * (1000 if m[2] in ("kg", "l") else 1) if m else 0


def tier(it, makers, linked):
    g = grams(it["pack"])
    if not g or g > 2000 or not makers:
        return 3          # 내용량·업체를 모르거나 업소용 대용량
    if plain(it["name"]) in linked:
        return 0
    return 1 if RETAIL.search(makers) else 2


def pick(items, room):
    """같은 순위 안에서는 식품군마다 최신 것부터 번갈아 고른다(한 종류로 쏠리지 않게)"""
    out = []
    for t in range(4):
        groups = defaultdict(list)
        for it in items:
            if it["tier"] == t:
                groups[it["code"][1:4]].append(it)
        lines = [sorted(g, key=lambda x: x["updated"]) for g in groups.values()]
        while lines and len(out) < room:
            for g in lines:
                if len(out) < room:
                    out.append(g.pop())
            lines = [g for g in lines if g]
    return out


def category(code, name):
    if code[:1] == "P":
        return ("bakery" if BREAD.search(name) else "snack") if code[1:4] == "101" else P_CAT.get(code[1:4], "")
    if code[:1] == "D":
        g = code[2:4]
        if g == "02":
            return "porridge" if MEAL.search(name) else "snack" if COOKIE.search(name) else "bakery"
        return {"20": "drink", "19": "dairy", "18": "sauce", "22": "other", "26": "other"}.get(g) or ("ramen" if g == "03" and not MEAL.search(name) else "porridge")
    return ""


# 기본 파일에 못 담은 나머지: 이름 색인 1개(index.txt) + 영양값 조각 파일(c/번호.json). 앱은 검색할 때 필요한 조각만 받는다.
REST_KEYS = ["code", "name", "basis", "pack", "updated", "brand", "category", "kcal", "sodium_mg", "carbs_g", "sugars_g", "fat_g", "sat_fat_g", "trans_g", "chol_mg", "protein_g", "fiber_g"]
CHUNK = 250
index_name = lambda s: re.sub(r"[\s_~]+", "", unicodedata.normalize("NFKC", s).lower())


def base36(n):
    s = ""
    while True:
        n, r = divmod(n, 36)
        s = "0123456789abcdefghijklmnopqrstuvwxyz"[r] + s
        if not n:
            return s


def write_rest(folder, rest):
    rest = sorted(rest, key=lambda x: (index_name(x["name"]), x["code"]))
    rows = []
    for it in rest:
        row = [it.get(k) if it.get(k) != "" else None for k in REST_KEYS]
        while row and row[-1] is None:
            row.pop()
        rows.append(row)
    names = "\n".join(index_name(it["name"]) + ("~" if it.get("tier") == 3 else "") for it in rest)   # 끝의 ~ : 중량을 모르거나 업소용(검색 순위를 뒤로)
    body = json.dumps(rows, ensure_ascii=False, separators=(",", ":"))
    ver = hashlib.sha1((names + body).encode()).hexdigest()[:10]
    if (folder / "c").exists():
        shutil.rmtree(folder / "c")   # 이 스크립트가 만든 조각만 지운다
    (folder / "c").mkdir(parents=True)
    for i in range(0, len(rows), CHUNK):
        (folder / "c" / f"{i // CHUNK}.json").write_text(json.dumps({"v": ver, "r": rows[i:i + CHUNK]}, ensure_ascii=False, separators=(",", ":")), encoding="utf-8", newline="")
    (folder / "index.txt").write_text(names, encoding="utf-8", newline="")
    # 업체명 색인: 1줄째 업체 목록(탭 구분), 2줄째 제품 순서대로 업체 번호(36진수, 쉼표 구분)
    count = Counter(index_name(it["brand"]) for it in rest)
    order = {b: i for i, (b, _) in enumerate(count.most_common())}
    (folder / "brand.txt").write_text("\t".join(order) + "\n" + ",".join(base36(order[index_name(it["brand"])]) for it in rest), encoding="utf-8", newline="")
    # 수입·유통 업체 색인(같은 형식, 화면에 보일 이름 그대로). 조각 파일과 따로 두어 이미 받은 색인은 다시 받지 않는다.
    count = Counter(it.get("seller", "") for it in rest)
    order = {b: i for i, (b, _) in enumerate(count.most_common())}
    (folder / "seller.txt").write_text("\t".join(order) + "\n" + ",".join(base36(order[it.get("seller", "")]) for it in rest), encoding="utf-8", newline="")
    (folder / "meta.json").write_text(json.dumps({"v": ver, "n": len(rows), "size": CHUNK, "keys": REST_KEYS}), encoding="utf-8", newline="")
    print(f"검색용 나머지 {len(rows):,}건 → {folder} (조각 {(len(rows) + CHUNK - 1) // CHUNK:,}개)")
    return ver, {it["code"]: i for i, it in enumerate(rest)}


def write_barcodes(folder, shop, items, ver, place, off=None, c005=None, user=None):
    """바코드 연결표 barcodes.txt: 1줄째 조각 버전, 다음부터 '바코드,식품코드,나머지 자료의 순번(기본 목록이면 빈칸),환산할 용량(그대로면 빈칸)'"""
    # 식약처 바코드 자료(품목보고번호로 확실히 이음)가 먼저, 편의점 목록, 오픈푸드DB 한국 바코드는 빈 곳만
    rows = (list(barcode_link.load_c005(c005)) if c005 else []) + list(barcode_link.load_shop(shop)) + (list(barcode_link.load_off(off)) if off else [])   # 편의점 목록이 먼저, 오픈푸드DB 한국 바코드는 빈 곳만
    found, why = barcode_link.link(rows, items)
    lines = {b: f"{b},{it['code']},{place.get(it['code'], '')},{f'{q:g}' if q else ''}" for b, (it, q) in found.items()}
    if user and Path(user).exists():
        # 사용자가 앱에서 직접 고른 바코드(mobile/merge_barcodes.py 가 모은 것): 자동 연결보다 앞선다. 바코드마다 표가 많은 것, 같으면 나중 것
        import csv
        codes, best = {it["code"] for it in items}, {}
        for r in csv.DictReader(open(user, encoding="utf-8", newline="")):
            code, _, w = r["fcode"].partition("@")
            if code in codes and (r["barcode"] not in best or (int(r["votes"]), int(r["at"] or 0)) > best[r["barcode"]][0]):
                best[r["barcode"]] = ((int(r["votes"]), int(r["at"] or 0)), f"{r['barcode']},{code},{place.get(code, '')},{w}")
        for b, (_, l) in best.items():
            lines[b] = l
        why["사용자 선택"] = len(best)
    lines = [lines[b] for b in sorted(lines)]
    (folder / "barcodes.txt").write_text(ver + "\n" + "\n".join(lines), encoding="utf-8", newline="")
    print(f"바코드 연결 {len(lines):,}건 · " + " · ".join(f"{k} {v:,}" for k, v in why.most_common()))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("files", nargs="+")
    ap.add_argument("--max", type=int, default=50000, help="최대 건수(휴대폰 속도·용량 기준, 0 = 전부)")
    ap.add_argument("--out", default=str(OUT))
    ap.add_argument("--barcodes", help="코레일유통 편의점 취급상품 목록 CSV(data.go.kr 15168114)")
    ap.add_argument("--off", help="오픈푸드DB 원본에서 뽑은 한국 바코드(off_kr_barcodes.jsonl)")
    ap.add_argument("--user", default=str(Path(__file__).resolve().parent.parent / "mobile" / "user_barcodes.csv"), help="사용자가 고른 바코드(mobile/merge_barcodes.py)")
    ap.add_argument("--c005", help="식약처 바코드연계제품정보(fetch_c005.py 가 받은 c005_barcodes.jsonl)")
    a = ap.parse_args()
    linked = off_names()
    sellers = defaultdict(list)   # 같은 제품을 여러 곳이 수입·판매하면 모두 모은다
    codes, best, read, empty, same_code = set(), {}, Counter(), Counter(), Counter()
    kind = lambda c: {"P": "가공식품", "D": "음식"}.get(c[:1], "기타")
    names = Counter()
    for f in a.files:
        for raw in rows_of(Path(f)):
            r = {squeeze(k): v for k, v in raw.items()}
            it = {k: str(r.get(col) or "").strip() for k, col in TXT.items()}
            code, kd = it["code"], kind(it["code"])
            read[kd] += 1
            names[it["name"][:1]] += kd == "가공식품"
            if code and code in codes:   # 두 파일에 같은 식품코드가 들어 있다
                same_code[kd] += 1
                continue
            codes.add(code)
            it.update({k: number(r.get(col)) for k, col in NUM.items()})
            if not it["name"] or sum(it[k] is not None for k in ("kcal", "sodium_mg", "sugars_g", "protein_g")) < 2:
                empty[kd] += 1
                continue
            brand = next((str(r.get(c)).strip() for c in ("제조사명", "업체명", "유통업체명", "수입업체명") if r.get(c) and "해당없음" not in str(r.get(c))), "")
            it["brand"] = brand or (ORIGIN.get(code[1:2], "") if kd == "음식" else "")
            it["category"] = category(code, it["name"])
            if kd == "가공식품":
                it["report"] = squeeze(r.get("품목제조보고번호"))   # 바코드(C005) 연결용 · 저장 파일에는 넣지 않는다
            if kd == "가공식품":
                it["tier"] = tier(it, " ".join(str(r.get(c) or "") for c in ("제조사명", "업체명", "유통업체명", "수입업체명")).replace("해당없음", "").strip(), linked)
            rank = (METHOD.get(str(r.get("데이터생성방법명") or "").strip(), 0), it["updated"]) if kd == "음식" else (0, it["updated"])
            key = (kd, squeeze(it["name"]), squeeze(brand), squeeze(it["pack"]))
            for c in ("수입업체명", "유통업체명"):
                v = re.sub(r"\s+", " ", str(r.get(c) or "")).strip()
                if v and "해당없음" not in v and v != brand and v not in sellers[key]:
                    sellers[key].append(v)
            if key not in best or rank > best[key][0]:
                best[key] = (rank, it)
    if not best:
        sys.exit("읽은 제품이 없습니다. 파일의 첫 줄에 '식품명', '에너지(kcal)' 같은 열 이름이 있는지 확인해 주세요.")
    for key, (_, it) in best.items():
        if sellers.get(key):
            it["seller"] = " / ".join(sellers[key][:4])
    out = [it for _, it in sorted(best.values(), key=lambda x: x[1]["updated"], reverse=True)]
    if a.max and len(out) > a.max:
        dish = [it for it in out if kind(it["code"]) != "가공식품"][:a.max]
        out = dish + pick([it for it in out if kind(it["code"]) == "가공식품"], a.max - len(dish))
    taken = {it["code"] for it in out}
    rest = [it for _, it in best.values() if it["code"] not in taken]
    tiers = Counter(it["tier"] for it in out if "tier" in it)
    whole = lambda v: int(v) if isinstance(v, float) and v.is_integer() else v
    slim = [{k: whole(v) for k, v in it.items() if v not in (None, "") and k not in ("tier", "report")} for it in out]   # 없는 값은 키째 뺀다(앱은 '정보 없음'으로 읽는다). 0 은 남긴다
    Path(a.out).write_text(json.dumps(slim, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    for it in rest:
        for k in NUM:
            it[k] = whole(it[k])
    ver, place = write_rest(Path(a.out).with_name("mfds"), rest)
    if a.barcodes:
        write_barcodes(Path(a.out).with_name("mfds"), a.barcodes, [it for it in out + rest if kind(it["code"]) == "가공식품"], ver, place, a.off, a.c005, a.user)
    left, saved = Counter(k[0] for k in best), Counter(kind(it["code"]) for it in out)
    for kd in read:
        print(f"{kd}: 읽음 {read[kd]:,} · 식품코드 중복 {same_code[kd]:,} · 영양값 부족 {empty[kd]:,} · 이름·업체·중량 중복 {read[kd] - same_code[kd] - empty[kd] - left[kd]:,} · 저장 {saved[kd]:,}")
    print(f"가공식품 구성: 바코드 연결 후보 {tiers[0]:,} · 주요 업체 {tiers[1]:,} · 그 밖 {tiers[2]:,} · 정보 부족·대용량 {tiers[3]:,}")
    print(f"합계 {len(out):,}건 → {a.out}")
    if read["가공식품"] and not sum(names[c] for c in names if "가" <= c < "타"):
        print("주의: 가공식품 이름이 ㅌ~ㅎ 구간뿐입니다. 내려받은 파일이 중간에 잘렸을 수 있습니다.")


if __name__ == "__main__":
    main()

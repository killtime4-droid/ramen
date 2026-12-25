"""코레일유통 '역사내 편의점 취급상품 목록'(data.go.kr 15168114, 로그인·키 없음, 이용허락범위 제한 없음)의 바코드를
식약처 영양 자료에 잇는다. build_mfds_foods.py --barcodes 파일.csv 가 불러 쓴다.

잘못 이으면 다른 제품의 영양값이 나오므로, 이름·총내용량이 같고 제조사까지 맞을 때만 잇는다.
"""
import csv, io, re, unicodedata
from collections import Counter, defaultdict
from pathlib import Path

FOOD = {"01", "02", "03", "04", "05", "06", "07"}   # 주류·빵·음료·유제품/냉장·빙과·과자·식품
# 상품명 앞의 줄임말 → 식약처 자료의 업체명에 들어 있는 말
MAKER = {"빙": "빙그레|해태아이스", "lotte": "롯데", "orion": "오리온", "nongshim": "농심", "haitai": "해태", "ottogi": "오뚜기", "binggrae": "빙그레", "paldo": "팔도", "samyang": "삼양", "crown": "크라운", "pulmuone": "풀무원", "spc": "삼립|샤니|에스피씨|spc", "청정원": "대상", "비비고": "씨제이|cj", "bibigo": "씨제이|cj", "오뚜기": "오뚜기", "롯데웰푸드": "롯데", "롯데제과": "롯데", "해태제과": "해태", "삼양식품": "삼양", "농심켈로그": "켈로그", "브랑": "롯데", "삼강": "롯데", "델리카": "롯데", "비알": "비알코리아|푸르밀|연세", "빙그레": "빙그레|해태아이스", "소와나무": "동원", "동덴": "동원", "덴마크": "동원", "야쿠": "야쿠르트|에치와이|hy", "푸드": "롯데", "파스퇴르": "롯데|파스퇴르", "파리": "파리크라상|에스피씨|spc", "마즈": "마즈|mars", "허쉬": "허쉬|hershey", "정": "정식품", "순수본": "순수본", "서주": "서주", "cj": "씨제이|cj|제일제당", "롯데": "롯데", "롯데칠성": "롯데칠성", "칠성": "롯데칠성", "해태": "해태", "해태음료": "해태|에이치티비", "오리온": "오리온", "농심": "농심", "농심켈": "켈로그", "켈로그": "켈로그",
         "크라운": "크라운", "삼양": "삼양", "오뚜기": "오뚜기", "팔도": "팔도|야쿠르트", "동서": "동서", "광동": "광동", "코카": "코카", "동아": "동아", "동원": "동원", "대상": "대상", "청정원": "대상", "사조": "사조", "풀무원": "풀무원",
         "매일": "매일", "남양": "남양", "서울": "서울우유", "서울우유": "서울우유", "연세": "연세", "웅진": "웅진", "청우": "청우", "한성": "한성", "진주": "진주햄", "진주햄": "진주햄", "샘표": "샘표", "정식품": "정식품", "일화": "일화", "삼립": "삼립|에스피씨|spc",
         "샤니": "샤니|에스피씨|spc", "하림": "하림", "네슬레": "네슬레|롯데네슬레", "hk": "에이치케이이노엔|hk|씨제이헬스케어", "아워": "아워홈", "동학": "동학", "야쿠르트": "야쿠르트|에치와이|hy", "hy": "야쿠르트|에치와이|hy", "푸르밀": "푸르밀", "일동": "일동", "한국인삼": "인삼공사"}
KNOWN = "|".join(sorted({w for v in MAKER.values() for w in v.split("|") if len(w) >= 2}, key=len, reverse=True))
nf = lambda s: unicodedata.normalize("NFKC", str(s or "")).lower()
plain = lambda s: re.sub(r"[^0-9a-z가-힣]", "", nf(s))
UNIT = r"(\d+(?:\.\d+)?)\s*(kg|g|ml|l)(?![a-z])"
corp = lambda s: re.sub(r"주식회사|\(주\)|㈜|\(유\)|유한회사|\s", "", nf(s))


def size_of(*texts):
    """총내용량(g·ml). '40g*6' 은 240"""
    for t in texts:
        t = nf(t)
        m = re.search(UNIT + r"(?:\s*[*x×]\s*(\d+))?", t)
        if m:
            many = m[3] or (re.search(r"(\d+)\s*(?:입|개입|봉|팩|번들|개)", t) or [0, 1])[1]
            return float(m[1]) * (1000 if m[2] in ("kg", "l") else 1), int(many)
    return None, 1


def is_ml(*texts):
    m = next((m for m in (re.search(UNIT, nf(t)) for t in texts) if m), None)
    return bool(m) and m[2] in ("ml", "l")


def shop_name(name):
    """'농심)새우깡1000' → ('농심', '새우깡'). 앞의 업체 줄임말과 끝의 가격·용량·안내말을 뗀다"""
    s = re.sub(r"^\s*(?:구|신|\(?구\)?|nb|pb)[_)]\s*", "", nf(name))
    m = re.match(r"\s*([^()]{1,8}?)_?\)\s*(.+)", s)
    who, s = (plain(m[1]), m[2]) if m else ("", s)
    s = re.sub(r"\((?:단종|상생|신|구|리뉴얼|행사|증정|봉지|병|캔|펫|pet|컵|대|중|소|\d+입|\d+)\)?", " ", s)
    s = re.sub(UNIT + r"(?:\s*[*x×]\s*\d+)?", " ", s)
    s = re.sub(r"(?<![0-9])(?:[1-9]\d{2,3}|[1-9]\d?[05]00|\d{1,2},\d{3})\s*$", "", s.strip())   # 끝의 가격(900, 1300, 12,000 …)
    return who, plain(s)


def item_names(it):
    """식약처 제품명에서 용량·괄호·앞의 업체명을 뗀 이름들"""
    s = re.sub(r"\(?" + UNIT + r"\)?", " ", nf(it["name"]))
    out = {plain(s), plain(re.sub(r"\([^)]*\)", " ", s))}
    for n in list(out):
        for b in re.split(r"[|]", "|".join(MAKER.values())):
            if n.startswith(b) and len(n) >= len(b) + 2:
                out.add(n[len(b):])
    return {n for n in out if len(n) >= 2}


def load_shop(path):
    raw = Path(path).read_bytes()
    try:
        text = raw.decode("utf-8-sig")
    except UnicodeDecodeError:
        text = raw.decode("cp949", errors="replace")
    for r in csv.DictReader(io.StringIO(text)):
        code = re.sub(r"\D", "", r.get("바코드") or "")
        if r.get("상품대분류코드") not in FOOD or not re.fullmatch(r"\d{8}|\d{12,13}", code) or not check_digit(code):
            continue
        if (len(code) == 8 and not code.startswith("880")) or (len(code) == 13 and code[0] == "2") or code.startswith("02"):
            continue   # 매장이 스스로 붙인 번호(다른 나라 바코드와 겹칠 수 있다)
        who, name = shop_name(r["상품명"])
        q, many = size_of(r.get("규격"), r["상품명"])
        if len(name) >= 2:
            yield {"code": code, "who": who, "name": name, "q": q, "many": many, "ml": is_ml(r.get("규격"), r["상품명"]), "raw": r["상품명"], "spec": r.get("규격") or ""}


def load_off(path):
    """오픈푸드DB 원본에서 뽑은 한국 바코드(off_kr.jsonl: c 바코드, ko/n 이름, b 업체, q·pq·pu 용량)"""
    import json
    for line in Path(path).read_text(encoding="utf-8").splitlines():
        r = json.loads(line)
        name = next((x for x in (r.get("ko"), r.get("n")) if re.search("[가-힣]", x or "")), "")
        code = r["c"]
        if not name or not check_digit(code):
            continue
        name = re.sub(r"[a-z][a-z\s,.&'’-]*", " ", nf(name)) if re.search("[가-힣]", name) else name   # 한글 이름에 섞인 영어 번역은 뗀다
        q, many = size_of(r.get("q") or "")
        if not q and r.get("pq") and str(r.get("pu") or "g").lower() in ("g", "ml"):
            try:
                q, many = float(r["pq"]), 1
            except (TypeError, ValueError):
                q = None
        who = plain(re.split(r"[,/]", nf(r.get("b") or ""))[0])
        n = plain(re.sub(r"\(?" + UNIT + r"\)?", " ", name))
        if len(n) >= 2:
            yield {"code": code, "who": who, "name": n, "q": q, "many": many, "ml": is_ml(r.get("q") or "", str(r.get("pu") or "")), "raw": name, "spec": r.get("q") or "", "nosize_ok": True}


def load_c005(path):
    """식약처 바코드연계제품정보(C005: BAR_CD 바코드, PRDLST_REPORT_NO 품목보고번호, PRDLST_NM 제품명, BSSH_NM 업체). fetch_c005.py 가 받는다."""
    import json
    for line in Path(path).read_text(encoding="utf-8").splitlines():
        r = json.loads(line)
        code, rep, name = re.sub(r"\D", "", r.get("BAR_CD") or ""), report_key(r.get("PRDLST_REPORT_NO")), r.get("PRDLST_NM") or ""
        if len(code) not in (8, 12, 13, 14) or not check_digit(code) or not rep or not name:
            continue
        q, many = size_of(name)
        n = plain(re.sub(r"\(?" + UNIT + r"\)?", " ", nf(name)))
        yield {"code": code, "report": rep, "who": plain(corp(r.get("BSSH_NM") or "")), "name": n, "q": q, "many": many, "ml": is_ml(name), "raw": name, "spec": name}


report_key = lambda v: re.sub(r"[^0-9A-Z]", "", str(v or "").upper()).lstrip("0")


def by_report(s, rep_index):
    """품목보고번호가 같은 식약처 제품 중 이 바코드 제품: 이름이 닮고(같은 번호에 맛·규격이 여럿일 수 있다) 용량이 맞는 것. 확실하지 않으면 None"""
    cand = rep_index.get(s["report"]) or []
    if not cand:
        return None, 0, "보고번호 없음"
    mine = grams(squash(s["name"])) if s["name"] else set()
    def sim(it):
        return max((dice(mine, grams(squash(n))) for n in item_names(it)), default=0) if mine else 0
    scored = sorted(((sim(it), it) for it in cand), key=lambda x: -x[0])
    names = {plain(re.sub(r"\(?" + UNIT + r"\)?", "", nf(it["name"]))) for it in cand}
    # 번호 하나에 제품이 하나뿐이면 이름이 조금 달라도(약칭·띄어쓰기) 같은 제품으로 본다. 여럿이면 이름이 가장 닮은 이름 하나만
    if len(names) > 1:
        top = scored[0][0]
        if top < 0.5 or (len(scored) > 1 and scored[1][0] > top - 0.1 and plain(scored[1][1]["name"]) != plain(scored[0][1]["name"])):
            return None, 0, "보고번호 이름 모호"
        key = plain(re.sub(r"\(?" + UNIT + r"\)?", "", nf(scored[0][1]["name"])))
        cand = [it for it in cand if plain(re.sub(r"\(?" + UNIT + r"\)?", "", nf(it["name"]))) == key]
    elif scored[0][0] < 0.25 and s["name"]:
        return None, 0, "보고번호 이름 다름"
    if s["q"]:
        total = s["q"] * s["many"]
        same = [it for it in cand if it.get("_q") and abs(it["_q"] - total) <= max(1, total * 0.02)]
        if same:
            cand = same
        else:
            sized = [it for it in cand if it.get("_q") and is_ml(it["pack"]) == s["ml"]]
            if not sized or not 0.1 <= total / max(sized, key=lambda x: x["updated"])["_q"] <= 10 or not close(sized):
                return None, 0, "보고번호 용량 다름"
            return max(sized, key=lambda x: x["updated"]), total, "보고번호 용량 환산"
    elif len({round(it.get("_q") or 0) for it in cand}) > 1:
        return None, 0, "보고번호 용량 모름"
    if not close(cand):
        return None, 0, "값이 엇갈림"
    return max(cand, key=lambda x: x["updated"]), 0, "보고번호 연결"


def check_digit(code):
    d = [int(c) for c in code]
    s = sum(v * (3 if i % 2 == 0 else 1) for i, v in enumerate(reversed(d[:-1])))
    return (10 - s % 10) % 10 == d[-1]


def maker(who):
    """줄임말의 업체명 정규식. '동아제약'처럼 뒤가 더 붙어도 앞이 맞으면 쓴다"""
    if who in MAKER:
        return MAKER[who]
    k = max((k for k in MAKER if len(k) >= 2 and who.startswith(k)), key=len, default="")
    return MAKER[k] if k else re.escape(who) if len(who) >= 2 else ""


# 이름이 조금 다를 때(띄어쓰기·순서 일부·'병','리필' 같은 덧말) 쓰는 비교. 같은 회사·같은 용량 안에서만 쓴다
NOISE = re.compile(r"큰컵|소컵|\d+p$|\d+입|리필|원컵|페트|pet|캔$|병$|봉지|현지|리뉴얼|단종|신제품|기획|증정|행사|번들|멀티")
squash = lambda n: NOISE.sub("", n)
grams = lambda n: {n[i:i + 2] for i in range(len(n) - 1)} or {n}
FUZZY = set()   # 비슷한 이름으로 이은 바코드(점검용)


def dice(a, b):
    return 2 * len(a & b) / (len(a) + len(b))


def link(shop_rows, items):
    """바코드 → 식약처 제품. 확실하지 않으면 잇지 않는다"""
    by, sizes, rep_index = defaultdict(list), [], defaultdict(list)
    for it in items:
        if it.get("report"):
            rep_index[report_key(it["report"])].append(it)
            it.setdefault("_q", size_of(it.get("pack"))[0])
        q = size_of(it.get("pack"))[0]
        if q:
            it["_q"], it["_m"] = q, corp(it.get("brand", "") + "/" + it.get("seller", ""))
            for n in item_names(it):
                by[n].append(it)
            sizes.append((q, it))
    sizes.sort(key=lambda x: x[0])
    qs = [x[0] for x in sizes]
    import bisect

    def near(s):
        """같은 회사 · 같은 용량에서 이름이 가장 비슷한 제품 하나(비슷한 것이 둘 이상이면 None)"""
        pat = maker(s["who"])
        if not pat or not s["q"] or len(s["name"]) < 4:
            return None
        total = s["q"] * s["many"]
        lo, hi = bisect.bisect_left(qs, total - max(1, total * 0.02)), bisect.bisect_right(qs, total + max(1, total * 0.02))
        mine = grams(squash(s["name"]))
        score = {}
        for _, it in sizes[lo:hi]:
            if not re.search(pat, it["_m"]) or is_ml(it["pack"]) != s["ml"]:
                continue
            if "_g" not in it:
                it["_g"] = [grams(squash(n)) for n in item_names(it)] or [set()]
            # 가게 이름의 글자 묶음이 거의 다 들어 있어야 한다('가나초코바땅콩' ↔ '가나초코바'는 아님)
            v = max((dice(mine, g) if len(mine & g) >= 0.9 * len(mine) else 0) for g in it["_g"])
            key = plain(re.sub(r"\(?" + UNIT + r"\)?", "", nf(it["name"])))
            if v > score.get(key, (0,))[0]:
                score[key] = (v, it)
        top = sorted(score.values(), key=lambda x: -x[0])
        if not top or top[0][0] < 0.8 or (len(top) > 1 and top[1][0] > top[0][0] - 0.1):
            return None
        return top[0][1]

    out, why, seen = {}, Counter(), set()
    for s in shop_rows:
        if s["code"] in seen:
            continue
        if s.get("report"):   # 식약처 바코드 자료: 품목보고번호로 바로 잇는다(이름 추측보다 확실)
            hit, resize, w = by_report(s, rep_index)
            if not hit:
                why[w] += 1; continue
            out[s["code"]] = (hit, resize); seen.add(s["code"]); why[w] += 1
            continue
        cand = by.get(s["name"]) or by.get(squash(s["name"])) or []
        if not cand:
            hit = near(s)
            if not hit:
                why["이름 없음"] += 1; continue
            cand = [hit]; FUZZY.add(s["code"])
        if not s["q"] and s.get("nosize_ok"):
            # 용량이 없는 자료(오픈푸드DB): 같은 회사의 그 이름이 한 가지 용량뿐일 때만 그 용량으로 본다
            pat0 = maker(s["who"])
            sz = {round(it["_q"]) for it in cand if pat0 and re.search(pat0, it["_m"])}
            if len(sz) == 1 and next(iter(sz)) <= 1000:
                s = dict(s, q=float(sz.pop()), many=1)
        if not s["q"]:
            why["용량 모름"] += 1; continue
        total = s["q"] * s["many"]
        pat = maker(s["who"])
        ours = [it for it in cand if pat and re.search(pat, it["_m"])]
        same = lambda its: [it for it in its if abs(it["_q"] - total) <= max(1, total * 0.02)]
        good, resize = same(ours), 0
        if not good and ours:
            # 같은 회사의 같은 이름인데 규격만 다르다: 규격마다 100g당 값이 비슷할 때만 그 값을 이 용량으로 환산해 쓴다
            if not 0.1 <= total / max(ours, key=lambda x: x["updated"])["_q"] <= 10 or not close([it for it in ours if it.get("kcal") is not None]):
                why["용량 다름"] += 1; continue
            good, resize = [it for it in ours if is_ml(it["pack"]) == s["ml"]], total   # g 과 ml 은 서로 환산하지 않는다
            if not good:
                why["단위 다름"] += 1; continue
        if not good:   # 제조사를 확인할 수 없으면: 용량이 같고, 이름이 충분히 길고, 그 이름의 제조사가 하나뿐일 때만
            good = [it for it in same(cand) if is_ml(it["pack"]) == s["ml"]]
            # 가게 이름에 적힌 회사와 다른 이름난 회사의 제품이면 쓰지 않는다('서울)바나나우유' ↔ 연세우유)
            if pat and any((m := re.match(KNOWN, plain(it["name"]))) and not re.search(pat, m[0]) for it in good):
                why["다른 회사"] += 1; continue
            if not good:
                why["용량 다름"] += 1; continue
            # 만든 곳이 여럿이어도, 이름이 너무 짧지 않고 그 제품들의 값이 서로 비슷하면(공장만 다른 같은 제품 등) 쓴다
            if len(s["name"]) < (6 if pat else 4) or (len({it["_m"][:4] for it in good}) != 1 and not (len(s["name"]) >= 5 and close(good))) or (len(s["name"]) < 6 and len(good) == 1 and not s["who"]):
                why["제조사 불확실"] += 1; continue
            if len({it["_m"][:4] for it in good}) != 1:
                FUZZY.add(s["code"])
        if not close(good):
            why["값이 엇갈림"] += 1; continue
        best = max(good, key=lambda x: x["updated"])
        # 원본이 한 통 전체 값을 100ml 값으로 적은 경우: 같은 회사의 다른 규격들과 크게 다르면 쓰지 않는다
        peers = sorted(it["kcal"] for it in ours if it.get("kcal") is not None)
        if len(peers) >= 3 and best.get("kcal") is not None and abs(best["kcal"] - peers[len(peers) // 2]) > max(15, peers[len(peers) // 2] * 0.3):
            why["원본 값 의심"] += 1; continue
        if best["code"][1:4] == "109" and (best.get("kcal") or 0) > 130 and total >= 150 and nf(best.get("pack")).rstrip().endswith(("ml", "l")):
            why["원본 값 의심"] += 1; continue   # 마시는 음료가 100ml에 130kcal를 넘는 일은 거의 없다
        out[s["code"]] = (best, resize); seen.add(s["code"]); why["비슷한 이름" if s["code"] in FUZZY else "용량 환산" if resize else "연결"] += 1
    # 2차: 오픈푸드DB 바코드 중 못 이은 것. 바코드 앞자리(880+업체 번호)는 만든 회사를 뜻하므로, 이미 이은 바코드에서
    # '앞자리 → 회사'를 배워 그 회사 제품 안에서만 이름을 비교한다(이름만 같은 다른 회사 제품을 피한다)
    pref = prefix_makers(out)
    # 아직 모르는 앞자리: 오픈푸드DB 행들의 브랜드가 같은 이름난 회사를 가리키면(3개 이상, 80%) 그 회사로 본다
    votes = defaultdict(Counter)
    for s in shop_rows:
        if s.get("nosize_ok") and len(s["code"]) == 13 and s["who"]:
            k = re.search(KNOWN, maker(s["who"]) or "")
            if k:
                for n in (7, 8):
                    votes[s["code"][:n]][k[0]] += 1
    for k, c in votes.items():
        w, v = c.most_common(1)[0]
        if k not in pref and sum(c.values()) >= 3 and v >= 0.8 * sum(c.values()):
            pref[k] = w
    for s in shop_rows:
        if s["code"] in seen or not s.get("nosize_ok"):
            continue
        hit = by_prefix(s, pref, sizes)
        if hit:
            out[s["code"]] = hit; seen.add(s["code"]); why["업체번호+이름"] += 1
    return out, why


def prefix_makers(out):
    """이미 이은 바코드로 배운 '앞 7·8자리 → 회사 이름 앞 4글자'. 표본 3개 이상, 80% 이상 한 회사일 때만"""
    cnt = defaultdict(Counter)
    for code, (it, _) in out.items():
        if len(code) == 13 and code.startswith("880") and it.get("_m"):
            m = mkey(it["_m"])
            for n in (7, 8):
                cnt[code[:n]][m] += 1
    res = {}
    for k, c in cnt.items():
        m, v = c.most_common(1)[0]
        if sum(c.values()) >= 3 and v >= 0.8 * sum(c.values()) and len(m) >= 2:
            res[k] = m
    return res


KIND = ("제로", "큰컵", "미니", "라이트", "저당", "로어슈거", "무가당", "저지방", "무지방", "디카페인", "더블", "골드", "블랙", "매운", "순한", "핵", "콘", "쿡반")


def mkey(m):
    """회사 대표 이름: 이름난 회사면 그 이름(오리온청주공장 → 오리온), 아니면 앞 3글자"""
    k = re.search(KNOWN, m)
    return k[0] if k else re.split(r"/", m)[0][:3] or m[:3]


def by_prefix(s, pref, sizes):
    m = pref.get(s["code"][:8]) or pref.get(s["code"][:7])
    if not m or len(s["name"]) < 3:
        return None
    # 이름 앞에 붙은 회사 이름('삼양 불닭볶음면', '오뚜기 진라면')은 떼고도 비교한다
    names = {s["name"]}
    for w in re.findall(KNOWN, s["name"]) + [s["who"]]:
        if w and s["name"].startswith(w) and len(s["name"]) - len(w) >= 2:
            names.add(s["name"][len(w):])
    mines = [grams(squash(n)) for n in names]
    score = {}
    for _, it in sizes:
        if m not in it["_m"]:
            continue
        if "_g" not in it:
            it["_g"] = [grams(squash(n)) for n in item_names(it)] or [set()]
        v = max((dice(mine, g) if len(mine & g) >= 0.9 * len(mine) else 0) for g in it["_g"] for mine in mines)
        if v < 0.8:
            continue
        key = plain(re.sub(r"\(?" + UNIT + r"\)?", "", nf(it["name"])))
        score.setdefault(key, [0, []])
        score[key][0] = max(score[key][0], v)
        score[key][1].append(it)
    top = sorted(score.values(), key=lambda x: -x[0])
    if not top or (len(top) > 1 and top[1][0] > top[0][0] - 0.1):
        return None
    v, its = top[0]
    if v < (0.85 if len(s["name"]) >= 4 else 0.99):
        return None
    # 종류를 가르는 말이 제품 쪽에만 있으면(빵빠레초코 ↔ 빵빠레초코바, 초코파이 ↔ 제로초코파이) 다른 제품일 수 있다
    k = plain(re.sub(r"\(?" + UNIT + r"\)?", "", nf(its[0]["name"])))
    if any(w in k and w not in s["name"] for w in KIND) or (k.endswith("바") and not s["name"].endswith("바")):
        return None
    if s["q"]:
        total = s["q"] * s["many"]
        good = [it for it in its if abs(it["_q"] - total) <= max(1, total * 0.02) and is_ml(it["pack"]) == s["ml"]]
        if not good:
            return None
    else:
        # 용량을 모르면: 그 회사의 그 이름이 한 가지 용량뿐일 때만
        if len({round(it["_q"]) for it in its}) != 1 or its[0]["_q"] > 1000:
            return None
        good = its
    if not close(good):
        return None
    return max(good, key=lambda x: x["updated"]), 0


def close(its):
    ks = [it["kcal"] for it in its if it.get("kcal") is not None]
    return bool(ks) and max(ks) - min(ks) <= max(8, max(ks) * 0.15)

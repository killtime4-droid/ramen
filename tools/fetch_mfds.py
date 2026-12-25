"""공공데이터포털 '전국통합식품영양성분정보' 표준데이터를 CSV로 받는다(로그인·인증키 없음).

포털의 [CSV 다운로드] 버튼이 쓰는 공개 주소(/download/columList.json, /download/standard.json)를 그대로 부른다.
  가공식품 15100066 · 음식 15100070 · 원재료성 식품 15100065
열은 지금 쓰는 CSV(build_mfds_foods.py 입력)와 같은 한글 이름·순서로 쓴다.
'1회 섭취참고량'은 일부러 넣지 않는다(지금 자료와 제품 이름·중량이 달라지지 않게).

  python tools/fetch_mfds.py 출력폴더
"""
import csv, json, re, sys, time, urllib.parse, urllib.request
from pathlib import Path

SETS = {"15100066": "식품의약품안전처_통합식품영양성분정보.csv", "15100070": "식품의약품안전처_통합식품영양성분정보(음식).csv",
        "15100065": "식품의약품안전처_통합식품영양성분정보(원재료성식품).csv"}   # 원재료성: 과일·채소·고기·수산물 생것 등(농촌진흥청·국립수산과학원 성분표)
COLS = ["식품코드", "식품명", "데이터구분코드", "데이터구분명", "영양성분함량기준량", "에너지(kcal)", "수분(g)", "단백질(g)", "지방(g)", "회분(g)", "탄수화물(g)", "당류(g)", "식이섬유(g)",
        "칼슘(mg)", "철(mg)", "인(mg)", "칼륨(mg)", "나트륨(mg)", "비타민 A(μg RAE)", "레티놀(μg)", "베타카로틴(μg)", "티아민(mg)", "리보플라빈(mg)", "니아신(mg)", "비타민 C(mg)", "비타민 D(μg)",
        "콜레스테롤(mg)", "포화지방산(g)", "트랜스지방산(g)", "폐기율(%)", "출처코드", "출처명", "식품중량", "수입여부", "원산지국코드", "원산지국명", "품목제조보고번호", "업체명", "제조사명",
        "수입업체명", "유통업체명", "데이터생성방법코드", "데이터생성방법명", "데이터생성일자", "데이터기준일자"]
BASE = "https://www.data.go.kr/download/"
UA = {"User-Agent": "Mozilla/5.0 (ramen-data-update)"}
# 표준데이터의 가공식품 식품코드는 끝 번호가 6자리('P101-104000100-001203')다. 지금 자료·사용자 기록은 4자리('…-1203')라
# 앞의 00 을 떼어 같은 코드로 맞춘다(33.5만 건 중 이름까지 같은 것 33.5만). 1만 번 이상(새 제품)은 6자리 그대로.
short = lambda c: re.sub(r"^(P\d{3}-\d{9})-00(\d{4})$", r"\1-\2", c)
# 원재료성 식품 이름의 '깨소금_ 가루_ 볶은것' 같은 밑줄 옆 빈칸은 없앤다(앱이 밑줄을 빈칸으로 바꾸면 두 칸이 된다)
rname = lambda code, n: re.sub(r"\s*_\s*", "_", n).strip() if code.startswith("R") else n


def get(url, tries=5):
    for t in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=180) as r:
                return json.loads(r.read())
        except Exception as e:   # 포털이 잠깐 느리거나 끊기면 다시
            if t == tries - 1:
                raise
            print(f"  다시 시도({t + 1}): {e}", flush=True)
            time.sleep(10 * (t + 1))


def fetch(pk, path):
    head = get(f"{BASE}columList.json?pk={pk}&ext=CSV")
    total, per = int(head["totalCount"]), 10000
    code_of = {c["columNm"]: c["columCode"] for c in head["columList"]}
    missing = [c for c in ("식품코드", "식품명", "에너지(kcal)", "나트륨(mg)") if c not in code_of]
    if missing:
        sys.exit(f"{pk}: 필요한 열이 없습니다 {missing} (포털 형식이 바뀐 듯)")
    base = {"colNmList": head["tableVO"]["colNmList"], "totalCount": total, "svcTableNm": head["tableVO"]["svcTableNm"], "perPage": per}
    n = 0
    with open(path, "w", encoding="utf-8-sig", newline="") as f:
        w = csv.writer(f)
        w.writerow(COLS)
        # 포털이 알려 주는 totalCount(5만)는 실제(약 34만)보다 작다: 빈 쪽이 나올 때까지 받는다
        page, seen = 1, set()
        while True:
            rows = get(BASE + f"standard.json?publicDataPk={pk}&" + urllib.parse.urlencode(dict(base, page=page), doseq=True))
            if rows and rows[0].get(code_of["식품코드"]) in seen:
                sys.exit(f"{pk}: {page}쪽이 앞쪽과 같습니다(쪽 넘김이 안 됨)")
            for r in rows:
                seen.add(r.get(code_of["식품코드"]))
                code = short(r.get(code_of["식품코드"]) or "")
                w.writerow([(code if c == "식품코드" else rname(code, r.get(code_of[c]) or "") if c == "식품명" else r.get(code_of[c], "")) if c in code_of else "" for c in COLS])
            n += len(rows)
            print(f"  {pk} {page}쪽 · {n:,}", flush=True)
            if len(rows) < per or page >= 200:
                break
            page += 1
    if n < total:
        sys.exit(f"{pk}: {n:,}건만 받았습니다(중간에 끊김)")
    return n


def main():
    out = Path(sys.argv[1] if len(sys.argv) > 1 else ".")
    out.mkdir(parents=True, exist_ok=True)
    for pk, name in SETS.items():
        print(f"{name}: {fetch(pk, out / name):,}건", flush=True)


if __name__ == "__main__":
    main()

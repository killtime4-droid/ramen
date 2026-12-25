"""매주 자동 자료 갱신(GitHub Actions .github/workflows/weekly-data.yml 이 부른다. 손으로 돌려도 된다).

1) 식약처 표준데이터 받기(fetch_mfds.py) · 오픈푸드DB 하루치 변경 반영(off_delta.py)
2) build_mfds_foods.py 로 임시 폴더에 다시 만들기(편의점 목록·오픈푸드DB·사용자가 고른 바코드 포함)
3) 점검을 모두 통과할 때만 web/data/foods_kr_mfds.json · web/data/mfds/ 를 바꾼다
   (라면 기본 DB data/ramen.json · 앱 코드는 건드리지 않는다)

  python tools/weekly_update.py [--dry]     --dry: 점검까지만 하고 반영하지 않음
"""
import json, shutil, subprocess, sys, tempfile
from pathlib import Path

T = Path(__file__).resolve().parent
ROOT, DATA = T.parent, T / "data"
WEB = ROOT / "web" / "data"
FILES = ["meta.json", "index.txt", "brand.txt", "seller.txt", "barcodes.txt"]


def run(*args):
    print("$", " ".join(str(a) for a in args), flush=True)
    subprocess.run([sys.executable, *map(str, args)], check=True, cwd=ROOT)


def stats(folder_json, mfds):
    meta = json.loads((mfds / "meta.json").read_text(encoding="utf-8"))
    bars = (mfds / "barcodes.txt").read_text(encoding="utf-8").replace("\r", "").split("\n")
    return {"base": len(json.loads(folder_json.read_text(encoding="utf-8"))), "rest": meta["n"], "v": meta["v"],
            "bars": {l.split(",")[0] for l in bars[1:] if l}, "chunks": len(list((mfds / "c").glob("*.json")))}


def keep_links(new_dir, old_dir, base_json):
    """예전 바코드 연결 중 이번에 못 이은 것: 그 제품이 새 자료에도 있으면 그대로 잇는다(새 순번으로)"""
    meta = json.loads((new_dir / "meta.json").read_text(encoding="utf-8"))
    place = {}
    for n in range((meta["n"] + meta["size"] - 1) // meta["size"]):
        for i, r in enumerate(json.loads((new_dir / "c" / f"{n}.json").read_text(encoding="utf-8"))["r"]):
            place[r[0]] = n * meta["size"] + i
    base = {it["code"] for it in json.loads(base_json.read_text(encoding="utf-8"))}
    lines = (new_dir / "barcodes.txt").read_text(encoding="utf-8").split("\n")
    now = {l.split(",")[0]: l for l in lines[1:] if l}
    user = ROOT / "mobile" / "user_barcodes.csv"   # 사용자가 앱에서 고른 바코드는 새로 만든 쪽(그 선택)을 따른다
    picked = {l.split(",")[0] for l in user.read_text(encoding="utf-8").splitlines()[1:]} if user.exists() else set()
    kept = same = 0
    for l in (old_dir / "barcodes.txt").read_text(encoding="utf-8").replace("\r", "").split("\n")[1:]:
        b, code, _, q = (l.split(",") + ["", "", "", ""])[:4]
        if not b or b in picked or not (code in base or code in place):
            continue
        if b in now and now[b].split(",")[1] == code:
            continue
        # 못 이었거나, 같은 이름의 다른 기록(용량·날짜만 다른)으로 옮겨 갔으면 예전 연결을 그대로 둔다(같은 바코드가 다른 값으로 바뀌지 않게)
        same += b in now; kept += b not in now
        now[b] = f"{b},{code},{'' if code in base else place[code]},{q}"
    (new_dir / "barcodes.txt").write_text(lines[0] + "\n" + "\n".join(now[b] for b in sorted(now)), encoding="utf-8", newline="")
    print(f"예전 바코드 연결 유지: 못 이은 것 {kept} · 다른 기록으로 옮겨 간 것 {same}")


def main():
    if hasattr(sys.stdout, "reconfigure"): sys.stdout.reconfigure(encoding="utf-8", errors="replace")   # Windows 콘솔에서도 한글·기호 출력
    dry = "--dry" in sys.argv
    with tempfile.TemporaryDirectory() as tmp:
        tmp = Path(tmp)
        run(T / "fetch_mfds.py", tmp / "src")
        run(T / "off_delta.py")
        out = tmp / "out" / "foods_kr_mfds.json"
        out.parent.mkdir()
        src = sorted((tmp / "src").glob("*.csv"))
        run(T / "build_mfds_foods.py", *src, "--max", "54000", "--barcodes", next(DATA.glob("코레일유통_편의점취급상품_*.csv")), "--off", DATA / "off_kr_barcodes.jsonl", "--out", out)   # 기본 목록 5만→5.4만: 원재료성 3.7천을 넣어도 가공식품이 줄지 않게
        keep_links(out.parent / "mfds", WEB / "mfds", out)
        old, new = stats(WEB / "foods_kr_mfds.json", WEB / "mfds"), stats(out, out.parent / "mfds")
        lost = old["bars"] - new["bars"]
        ramen = len(json.loads((WEB / "ramen.json").read_text(encoding="utf-8")).get("items", [])) if (WEB / "ramen.json").exists() else 0
        print(f"기본 목록 {old['base']:,} → {new['base']:,} · 검색용 {old['rest']:,} → {new['rest']:,} · 바코드 {len(old['bars']):,} → {len(new['bars']):,} (빠짐 {len(lost)}) · 라면 DB {ramen:,}")
        bad = []
        if new["base"] < old["base"] * 0.98: bad.append("기본 목록이 2% 넘게 줄었음")
        if new["rest"] < old["rest"] * 0.98: bad.append("검색용 자료가 2% 넘게 줄었음")
        if len(lost) > max(20, len(old["bars"]) * 0.01): bad.append(f"바코드 연결 {len(lost)}개가 빠짐")
        if new["chunks"] * json.loads((out.parent / "mfds" / "meta.json").read_text(encoding="utf-8"))["size"] < new["rest"]: bad.append("조각 파일 수가 모자람")
        if ramen and ramen != 1224: bad.append(f"라면 DB가 {ramen}개(1,224개여야 함)")
        if bad:
            sys.exit("반영하지 않음: " + " · ".join(bad))
        if new["v"] == old["v"] and (out.parent / "mfds" / "barcodes.txt").read_bytes() == (WEB / "mfds" / "barcodes.txt").read_bytes() and out.read_bytes() == (WEB / "foods_kr_mfds.json").read_bytes():
            print("바뀐 것 없음")
            return
        if dry:
            print("--dry: 점검 통과, 반영하지 않음")
            return
        shutil.copyfile(out, WEB / "foods_kr_mfds.json")
        for f in FILES:
            shutil.copyfile(out.parent / "mfds" / f, WEB / "mfds" / f)
        shutil.rmtree(WEB / "mfds" / "c")
        shutil.copytree(out.parent / "mfds" / "c", WEB / "mfds" / "c")
        msg = f"Data: 자동 주간 갱신 — 식약처 기본 목록 {old['base']:,}→{new['base']:,} · 검색용 {old['rest']:,}→{new['rest']:,} · 바코드 연결 {len(old['bars']):,}→{len(new['bars']):,}"
        (DATA / "last_update.txt").write_text(msg + "\n", encoding="utf-8", newline="")   # 워크플로가 커밋 메시지로 쓴다
        print(msg)


if __name__ == "__main__":
    main()

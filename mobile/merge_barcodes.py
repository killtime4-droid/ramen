"""사용자가 앱에서 고른 바코드(후보 카드에서 '이 제품'을 고른 것)를 공용 바코드 표에 모은다.

앱의 동기화 파일(ramen-sync-*.json, 메뉴 > 동기화 내보내기)이나 백업 파일에 든 기여 큐(contrib)와
바코드 연결(barcodes)을 읽는다.

- 식약처 제품(식품코드 P…/D…)은 mobile/user_barcodes.csv 에 쌓고, web/data/mfds/barcodes.txt 에도 바로 넣는다.
  (build_mfds_foods.py 를 다시 돌려도 --user mobile/user_barcodes.csv 로 다시 들어간다)
- 기본 라면 DB(web/data/ramen.json) 제품은 기존 mobile/merge_contrib.py 가 맡는다(여기서는 건너뛴다).
- 같은 바코드를 사람마다 다르게 고르면 많이 고른 쪽, 같으면 나중 것을 쓴다. 자동 연결과 다르면 사람이 고른 쪽을 쓰고 알려 준다.

사용:  python mobile/merge_barcodes.py ramen-sync-2026-12-25.json [파일2 ...]
       python mobile/merge_barcodes.py 파일.json --dry-run      (바꾸지 않고 결과만)
"""
import argparse
import csv
import json
import re
import sys
from collections import Counter, defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
MFDS = ROOT / "web" / "data" / "mfds"
MAIN = ROOT / "web" / "data" / "foods_kr_mfds.json"
STORE = ROOT / "mobile" / "user_barcodes.csv"
FIELDS = ["barcode", "fcode", "name", "votes", "at"]


def check_digit(code):
    d = [int(c) for c in code]
    s = sum(v * (3 if i % 2 == 0 else 1) for i, v in enumerate(reversed(d[:-1])))
    return (10 - s % 10) % 10 == d[-1]


def good_barcode(b):
    return bool(re.fullmatch(r"\d{8}|\d{12,14}", b or "")) and check_digit(b) and not b.startswith("2") and not b.startswith("02")


def load_main():
    """기본 목록(foods_kr_mfds.json): 식품코드 → 이름, 이름 → 식품코드"""
    by_code, by_name = {}, {}
    for r in json.loads(MAIN.read_text(encoding="utf-8")):
        if r.get("code"):
            by_code[r["code"]] = r.get("name", "")
            # 앱의 표시 이름은 '이름 (총내용량)'
            for n in (r.get("name", ""), f"{r.get('name', '')} ({r.get('pack', '')})"):
                by_name.setdefault(n, r["code"])
    return by_code, by_name


def rest_place():
    """나머지 자료(조각 c/N.json): 식품코드 → 순번"""
    meta = json.loads((MFDS / "meta.json").read_text(encoding="utf-8"))
    size, place = meta["size"], {}
    for f in (MFDS / "c").glob("*.json"):
        n = int(f.stem)
        for i, row in enumerate(json.loads(f.read_text(encoding="utf-8"))["r"]):
            if row and row[0]:
                place[row[0]] = n * size + i
    return place


def picks_from(path):
    """동기화/백업 파일 → [(바코드, 식품코드 또는 '', 이름, 시각)]"""
    data = json.loads(Path(path).read_text(encoding="utf-8"))
    if data.get("app") not in ("ramen-sync", "ramen-health"):
        sys.exit(f"{path}: 앱의 동기화·백업 파일이 아닙니다.")
    out = {}
    for code, name in (data.get("barcodes") or {}).items():
        if isinstance(name, str):
            out[code] = (code, "", name, 0)
    for e in data.get("contrib") or []:
        if e.get("type") == "barcode" and e.get("code") and e.get("name"):
            out[e["code"]] = (e["code"], e.get("fcode") or "", e["name"], e.get("at") or 0)
    return list(out.values())


def load_store():
    if not STORE.exists():
        return {}
    with STORE.open(encoding="utf-8", newline="") as f:
        return {(r["barcode"], r["fcode"]): r for r in csv.DictReader(f)}


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("files", nargs="+")
    ap.add_argument("--dry-run", action="store_true")
    a = ap.parse_args()

    by_code, by_name = load_main()
    place = rest_place()
    known = lambda fc: fc.split("@")[0] in by_code or fc.split("@")[0] in place
    store = load_store()
    rep = Counter()
    for path in a.files:
        for b, fc, name, at in picks_from(path):
            if not good_barcode(b):
                rep["바코드 형식 아님"] += 1; continue
            if not fc:   # 예전 기록(식품코드 없음): 기본 목록 이름으로만 찾는다
                fc = by_name.get(name, "")
            if not fc or not re.match(r"^[A-Z]\d{3}-", fc):
                rep["식약처 제품 아님(라면 DB 등)"] += 1; continue
            if not known(fc):
                rep["지금 자료에 없는 식품코드"] += 1; continue
            key = (b, fc)
            r = store.get(key)
            if r and int(at or 0) and int(at or 0) <= int(r["at"] or 0):
                rep["이미 모은 선택"] += 1   # 같은 파일·같은 선택을 다시 합쳐도 표를 늘리지 않는다
            elif r:
                r["votes"] = str(int(r["votes"]) + 1); r["at"] = str(max(int(r["at"] or 0), int(at or 0)))
                rep["이미 있음(표 +1)"] += 1
            else:
                store[key] = {"barcode": b, "fcode": fc, "name": name, "votes": "1", "at": str(int(at or 0))}
                rep["새로 모음"] += 1

    # 바코드마다 하나: 표가 많은 쪽, 같으면 나중 것
    best = {}
    for r in store.values():
        cur = best.get(r["barcode"])
        if not cur or (int(r["votes"]), int(r["at"] or 0)) > (int(cur["votes"]), int(cur["at"] or 0)):
            best[r["barcode"]] = r

    # 바코드 표에 넣기
    lines = (MFDS / "barcodes.txt").read_text(encoding="utf-8").split("\n")
    head, table = lines[0], {}
    for l in lines[1:]:
        if l:
            table[l.split(",")[0]] = l
    changed = []
    for b, r in sorted(best.items()):
        code, _, w = r["fcode"].partition("@")
        line = f"{b},{code},{'' if code in by_code else place[code]},{w}"
        old = table.get(b)
        if old == line:
            continue
        if old:
            changed.append((b, old.split(",")[1], code, r["name"]))
        table[b] = line
        rep["바코드 표 반영"] += 1

    print(" · ".join(f"{k} {v:,}" for k, v in rep.most_common()) or "모을 바코드 없음")
    for b, was, now, name in changed:
        print(f"  자동 연결과 다름 → 사람이 고른 쪽: {b}  {was} → {now} ({name})")
    if a.dry_run:
        return
    STORE.parent.mkdir(exist_ok=True)
    with STORE.open("w", encoding="utf-8", newline="") as f:
        w = csv.DictWriter(f, FIELDS)
        w.writeheader()
        for r in sorted(store.values(), key=lambda x: (x["barcode"], x["fcode"])):
            w.writerow({k: r[k] for k in FIELDS})
    (MFDS / "barcodes.txt").write_text(head + "\n" + "\n".join(table[b] for b in sorted(table)), encoding="utf-8", newline="")
    print(f"저장: {STORE.relative_to(ROOT)} ({len(store):,}건) · web/data/mfds/barcodes.txt ({len(table):,}건)")


if __name__ == "__main__":
    main()

"""오픈푸드DB(Open Food Facts)의 '하루치 바뀐 제품' 파일로 tools/data/off_kr_barcodes.jsonl 을 새로 고친다(무료·키 없음).

  https://static.openfoodfacts.org/data/delta/index.txt  (openfoodfacts_products_<시작>_<끝>.json.gz, 하루 약 17MB)
담는 것: 바코드가 880(한국)으로 시작하는 제품, 또는 한글 이름이 있는 다른 바코드 제품
  (매장 내부 번호 20~29 · 책 번호 978/979 는 다른 제품과 겹칠 수 있어 뺀다)
마지막으로 반영한 파일의 끝 시각은 tools/data/off_state.json 에 둔다.

  python tools/off_delta.py
"""
import gzip, io, json, re, sys, time, urllib.request
from pathlib import Path

D = Path(__file__).resolve().parent / "data"
LIST, STATE = D / "off_kr_barcodes.jsonl", D / "off_state.json"
URL = "https://static.openfoodfacts.org/data/delta/"
UA = {"User-Agent": "ramen-data-update/1.0"}
H = re.compile("[가-힣]")


def get(url, tries=4):
    for t in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=300) as r:
                return r.read()
        except Exception as e:
            if t == tries - 1:
                raise
            print(f"  다시 시도({t + 1}): {e}", flush=True)
            time.sleep(15 * (t + 1))


def keep(p):
    c = str(p.get("code") or "")
    if not c.isdigit() or len(c) not in (8, 12, 13, 14):
        return None
    ko, nm = (p.get("product_name_ko") or "").strip(), (p.get("product_name") or "").strip()
    if not c.startswith("880"):
        if c[:2] in {str(x) for x in range(20, 30)} or c[:3] in ("978", "979") or not (H.search(ko) or H.search(nm)):
            return None
    return {"c": c, "ko": ko, "n": nm, "g": p.get("generic_name") or "", "b": p.get("brands") or "", "q": p.get("quantity") or "",
            "pq": p.get("product_quantity"), "pu": p.get("product_quantity_unit") or "", "k": None, "na": None}


def main():
    state = json.loads(STATE.read_text(encoding="utf-8")) if STATE.exists() else {"last": 0}
    rows = {json.loads(l)["c"]: json.loads(l) for l in LIST.read_text(encoding="utf-8").splitlines() if l.strip()}
    before = len(rows)
    files = []
    for name in get(URL + "index.txt").decode().split():
        m = re.match(r"openfoodfacts_products_(\d+)_(\d+)\.json\.gz$", name)
        if m and int(m[2]) > state["last"]:
            files.append((int(m[2]), name))
    added = changed = 0
    for end, name in sorted(files):
        n = 0
        with gzip.open(io.BytesIO(get(URL + name)), "rt", encoding="utf-8", errors="replace") as f:
            for line in f:
                if '"880' not in line and not H.search(line):
                    continue
                try:
                    r = keep(json.loads(line))
                except ValueError:
                    continue
                if not r:
                    continue
                old = rows.get(r["c"])
                if old is None:
                    added += 1
                elif {k: old.get(k) for k in r} != r:
                    changed += 1
                else:
                    continue
                rows[r["c"]] = r; n += 1
        state["last"] = end
        print(f"  {name}: 반영 {n}", flush=True)
    LIST.write_text("".join(json.dumps(rows[c], ensure_ascii=False) + "\n" for c in sorted(rows)), encoding="utf-8", newline="")
    STATE.write_text(json.dumps(state), encoding="utf-8", newline="")
    print(f"오픈푸드DB 한국 바코드: {before:,} → {len(rows):,} (새 {added} · 바뀜 {changed} · 파일 {len(files)}개)")


if __name__ == "__main__":
    main()

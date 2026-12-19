"""앱의 [기여 데이터 JSON 내보내기] 파일(ramen-contrib)을 공용 web/data/ramen.json 에 병합한다.

- 신규 라면: 같은 바코드 또는 같은 이름이 이미 있으면 건너뛰고, 없으면 추가한다(source="user").
- 바코드: 이미 있는 제품 이름과 연결되는 것만 barcodes 에 넣는다(기존 연결은 덮어쓰지 않음).
- 보정값: 바코드/이름으로 제품을 찾아 영양값을 고친다(고친 값은 _fixed 메모에 원래 값을 남기지 않고, 리포트에만 적는다).
- 병합 뒤 localize_ko 로 한글 표시용 필드(name_ko 등)를 채운다.

사용:  python mobile/merge_contrib.py ramen-contrib-2026-12-19.json            (web/data/ramen.json 갱신)
       python mobile/merge_contrib.py 파일.json --dry-run                       (바꾸지 않고 결과만 출력)
       python mobile/merge_contrib.py 파일.json --out 다른경로.json             (다른 파일로 저장)
"""
import argparse
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
DB = os.path.join(os.path.dirname(HERE), "web", "data", "ramen.json")
NUTRIENTS = ("weight", "kcal", "na", "carbo", "sugar", "fat", "sat_fat", "trans", "chol", "pro", "fiber")
DEFAULTS = {"brand": "-", "country": "한국", "form": "봉지라면", "broth": True, "spiciness": "보통맛", "note": "사용자 기여", "ingredients": "", "allergy": []}


def merge(payload, contrib):
    items = payload["items"]
    by_name = {i["name"]: i for i in items}
    by_code = {i["barcode"]: i for i in items if i.get("barcode")}
    barcodes = payload.setdefault("barcodes", {})
    countries = set(payload.get("countries") or [])
    report = {"added": [], "skipped": [], "barcodes": 0, "fixed": [], "fix_missed": []}

    for raw in contrib.get("items", []):
        name = raw.get("name")
        if not name:
            continue
        code = raw.get("barcode")
        if name in by_name or (code and code in by_code):
            report["skipped"].append(name)
            continue
        item = dict(DEFAULTS)
        item.update({k: v for k, v in raw.items() if v is not None})
        item["allergy"] = list(item.get("allergy") or [])
        if countries and item["country"] not in countries:
            item["country"] = "한국"
        for key in NUTRIENTS:
            item.setdefault(key, None)
        item.setdefault("source", "user")
        items.append(item)
        by_name[name] = item
        if code:
            by_code[code] = item
            barcodes.setdefault(code, name)
        report["added"].append(name)

    for code, name in (contrib.get("barcodes") or {}).items():
        if name in by_name and code not in barcodes and code not in by_code:
            barcodes[code] = name
            report["barcodes"] += 1

    for fix in contrib.get("fixes", []):
        target = by_code.get(fix.get("barcode")) or by_name.get(barcodes.get(fix.get("barcode"), "")) or by_name.get(fix.get("name"))
        if not target:
            report["fix_missed"].append(fix.get("name") or fix.get("barcode"))
            continue
        changed = {}
        for key, change in (fix.get("fixes") or {}).items():
            if key in NUTRIENTS and isinstance(change, dict) and change.get("to") is not None:
                changed[key] = (target.get(key), change["to"])
                target[key] = change["to"]
        if changed:
            report["fixed"].append((target["name"], changed))
    return report


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("contrib", help="앱에서 내보낸 ramen-contrib-*.json")
    parser.add_argument("--db", default=DB, help="병합할 공용 DB (기본 web/data/ramen.json)")
    parser.add_argument("--out", help="결과를 다른 파일로 저장")
    parser.add_argument("--dry-run", action="store_true", help="저장하지 않고 결과만 출력")
    args = parser.parse_args()

    with open(args.contrib, encoding="utf-8") as handle:
        contrib = json.load(handle)
    if contrib.get("app") != "ramen-contrib":
        sys.exit("ramen-contrib 파일이 아닙니다.")
    with open(args.db, encoding="utf-8") as handle:
        payload = json.load(handle)

    report = merge(payload, contrib)
    sys.path.insert(0, HERE)
    import localize_ko  # noqa: E402
    localized = localize_ko.localize(payload)

    print(f"신규 {len(report['added'])} · 중복 건너뜀 {len(report['skipped'])} · 바코드 +{report['barcodes']} · "
          f"보정 {len(report['fixed'])}(못 찾음 {len(report['fix_missed'])}) · 한글화 갱신 {localized}")
    for name in report["added"]:
        print("  +", name)
    for name, changed in report["fixed"]:
        print("  ~", name, {k: f"{a}->{b}" for k, (a, b) in changed.items()})
    if args.dry_run:
        return
    out = args.out or args.db
    with open(out, "w", encoding="utf-8") as handle:
        json.dump(payload, handle, ensure_ascii=False, separators=(",", ":"))
    print("저장:", out)


if __name__ == "__main__":
    main()

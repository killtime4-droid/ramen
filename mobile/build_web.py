"""휴대폰용 웹앱(web 폴더)에 넣을 라면 데이터를 ramen.db 에서 뽑는다.

    venv\\Scripts\\python.exe mobile\\build_web.py

식단 기록(schedule.db)과 API 키는 내보내지 않는다. 공개 저장소에 올라가기 때문이다.
"""
import json
import os
import sqlite3
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import engine  # noqa: E402

OUT = os.path.join(os.path.dirname(HERE), "web", "data", "ramen.json")
NUTRIENTS = ("weight", "kcal", "na", "carbo", "sugar", "fat", "sat_fat", "trans", "chol", "pro", "fiber")


def barcodes():
    conn = sqlite3.connect(engine.DB_FILE)
    try:
        engine.ensure_barcodes(conn)
        rows = conn.execute("SELECT barcode, name FROM ramen_barcodes").fetchall()
    finally:
        conn.close()
    return {code: name for code, name in rows if name in engine.DB}


def main():
    db = engine.reload_db()
    items = []
    for name, data in db.items():
        item = {
            "name": name,
            "brand": data.get("brand") or "",
            "country": engine.product_country(name, data),
            "form": "컵라면" if engine.product_form(name, data) == "컵" else "봉지라면",
            "broth": engine.is_broth(name, data),
            "spiciness": engine.get_spiciness(name),
            "note": data.get("note") or "",
            "ingredients": data.get("ingredients") or "",
            "allergy": data.get("allergy") or [],
        }
        for key in NUTRIENTS:
            item[key] = data.get(key) or 0
        items.append(item)
    order = engine.COUNTRY_ORDER
    items.sort(key=lambda it: (order.index(it["country"]) if it["country"] in order else 99, it["name"]))
    payload = {"version": 1, "countries": list(order), "items": items, "barcodes": barcodes()}
    # 식약처(mfds_items.json)·Open Food Facts(off_items.json) 정제본이 있으면 우선순위대로 다시 붙인다.
    import merge_mfds_ramen  # noqa: E402
    mfds = merge_mfds_ramen.MFDS_ITEMS
    offf = merge_mfds_ramen.off.ITEMS_FILE
    load = lambda path: json.load(open(path, encoding="utf-8")) if os.path.exists(path) else []  # noqa: E731
    if os.path.exists(mfds) or os.path.exists(offf):
        payload, _ = merge_mfds_ramen.merge_all(payload, load(mfds), load(offf))
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w", encoding="utf-8") as handle:
        json.dump(payload, handle, ensure_ascii=False, separators=(",", ":"))
    print(f"{len(payload['items'])}개 라면(OFF {payload.get('off_items', 0)}), 바코드 {len(payload['barcodes'])}개 -> {OUT}")


if __name__ == "__main__":
    main()

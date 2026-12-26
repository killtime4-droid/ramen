"""제품 사진을 GitHub 에 함께 올리기 (web/data/img/<바코드>.jpg, 200px).

web/data/images.json 의 바코드마다 오픈푸드DB 앞면 사진(400 → 200px)을 받아 200px JPEG 로 저장한다.
이미 있는 파일은 건너뛴다. 받지 못한 바코드는 images.json 의 "nl" 에 적어 앱이 오픈푸드DB 주소를 쓰게 한다.
사진은 오픈푸드DB 의 CC BY-SA 자료라 앱 상세 화면의 출처 표시를 그대로 둔다.

실행: python -I tools/build_local_images.py
"""
import io
import json
import os
import urllib.request

from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
JSON = os.path.join(ROOT, "web", "data", "images.json")
OUT = os.path.join(ROOT, "web", "data", "img")


def off_path(c):
    z = c if len(c) <= 8 else c.zfill(13)
    return z if len(z) <= 8 else f"{z[:3]}/{z[3:6]}/{z[6:9]}/{z[9:]}"


def main():
    d = json.load(open(JSON, encoding="utf-8"))
    os.makedirs(OUT, exist_ok=True)
    got = 0
    for c, v in d["bc"].items():
        dst = os.path.join(OUT, f"{c}.jpg")
        if os.path.exists(dst):
            continue
        k, r = v.split(".")
        for sz in ("400", "200"):
            u = f"{d['base']}{off_path(c)}/front{'' if k == '_' else '_' + k}.{r}.{sz}.jpg"
            try:
                b = urllib.request.urlopen(urllib.request.Request(u, headers={"User-Agent": "ramen-app/1.0"}), timeout=20).read()
                im = Image.open(io.BytesIO(b)).convert("RGB")
                im.thumbnail((200, 200), Image.LANCZOS)
                im.save(dst, "JPEG", quality=78, optimize=True, progressive=True)
                got += 1
                break
            except Exception:
                pass
    d["loc"] = "data/img/"
    d["nl"] = sorted(c for c in d["bc"] if not os.path.exists(os.path.join(OUT, f"{c}.jpg")))
    with open(JSON, "w", encoding="utf-8", newline="\n") as f:
        f.write(json.dumps(d, ensure_ascii=False, separators=(",", ":")))
    print(f"새로 받음 {got} · 없는 사진 {len(d['nl'])} / {len(d['bc'])}")


if __name__ == "__main__":
    main()

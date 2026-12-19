"""라면 건강 분석 앱. 브라우저를 앱 창처럼 연다."""
import json
import mimetypes
import os
import sys

mimetypes.add_type("text/javascript", ".js")
mimetypes.add_type("text/css", ".css")
mimetypes.add_type("image/png", ".png")
mimetypes.add_type("application/manifest+json", ".webmanifest")
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse

from PIL import Image, ImageOps

import engine

ROOT = os.path.dirname(os.path.abspath(__file__))
STATIC = os.path.join(ROOT, "static")
HOST = "127.0.0.1"
# 8765는 다른 프로그램과 겹쳐서 8770을 쓴다. RAMEN_PORT 로 바꿀 수 있다.
PORT = int(os.environ.get("RAMEN_PORT") or 8770)
APP_ID = "ramen-health"
PENDING = {}


def read_json(handler):
    length = int(handler.headers.get("Content-Length") or 0)
    raw = handler.rfile.read(length) if length else b"{}"
    if not raw:
        return {}
    return json.loads(raw.decode("utf-8"))


MAX_UPLOAD = 20 * 1024 * 1024


def open_image(data):
    import io

    image = Image.open(io.BytesIO(data))
    image = ImageOps.exif_transpose(image).convert("RGB")
    image.thumbnail((1600, 1600))
    return image


def read_upload(handler):
    """multipart(photo 칸) 또는 이미지 본문 그대로를 받는다."""
    length = int(handler.headers.get("Content-Length") or 0)
    if length <= 0:
        raise ValueError("사진 파일이 없습니다.")
    if length > MAX_UPLOAD:
        raise ValueError("사진이 너무 큽니다. 20MB 이하로 찍어 주세요.")
    body = handler.rfile.read(length)
    content_type = handler.headers.get("Content-Type") or ""
    if content_type.startswith("image/"):
        return open_image(body)
    marker = "boundary="
    if marker not in content_type:
        raise ValueError("사진 파일이 없습니다.")
    boundary = content_type.split(marker, 1)[1].split(";", 1)[0].strip().strip('"')
    fence = ("--" + boundary).encode("utf-8")
    for chunk in body.split(fence):
        if b'name="photo"' not in chunk and b"name=photo" not in chunk:
            continue
        split_at = chunk.find(b"\r\n\r\n")
        sep = 4
        if split_at < 0:
            split_at = chunk.find(b"\n\n")
            sep = 2
        if split_at < 0:
            continue
        data = chunk[split_at + sep:]
        if data.endswith(b"\r\n"):
            data = data[:-2]
        elif data.endswith(b"\n"):
            data = data[:-1]
        return open_image(data)
    raise ValueError("사진 파일이 없습니다.")


class AppHandler(BaseHTTPRequestHandler):
    def log_message(self, fmt, *args):
        sys.stderr.write("%s\n" % (fmt % args))

    def send_json(self, payload, status=200):
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def send_file(self, path):
        if not os.path.isfile(path):
            self.send_error(404)
            return
        mime = mimetypes.guess_type(path)[0] or "application/octet-stream"
        if path.endswith(".webmanifest"):
            mime = "application/manifest+json"
        with open(path, "rb") as handle:
            body = handle.read()
        self.send_response(200)
        self.send_header("Content-Type", mime if "text/" not in mime and "javascript" not in mime and "json" not in mime else mime + "; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        path = urlparse(self.path).path
        if path in ("/", "/index.html"):
            self.send_file(os.path.join(STATIC, "index.html"))
            return
        if path.startswith("/static/"):
            target = os.path.normpath(os.path.join(STATIC, path[len("/static/"):]))
            if not target.startswith(STATIC):
                self.send_error(403)
                return
            self.send_file(target)
            return
        if path == "/api/ping":
            self.send_json({"app": APP_ID})
            return
        if path == "/api/catalog":
            self.send_json(engine.catalog())
            return
        if path == "/api/meals":
            meals = engine.list_meals()
            self.send_json({"meals": meals, "today": __import__("datetime").date.today().isoformat()})
            return
        self.send_error(404)

    def do_POST(self):
        path = urlparse(self.path).path
        try:
            if path == "/api/analyze":
                body = read_json(self)
                report = engine.analyze(
                    body.get("name") or "",
                    body.get("portion") or 1,
                    body.get("sex") or "남성",
                    body.get("age") or "성인 (19~64세)",
                    body.get("condition") or "없음",
                    body.get("spiciness") or "",
                )
                self.send_json(report)
                return
            if path == "/api/meals":
                body = read_json(self)
                if body.get("name"):
                    report = engine.analyze(
                        body["name"], body.get("portion") or 1,
                        body.get("sex") or "남성", body.get("age") or "성인 (19~64세)",
                        body.get("condition") or "없음", body.get("spiciness") or "",
                    )
                    saved = engine.save_analyzed_meal(report, body.get("meal") or "점심")
                    self.send_json(saved)
                    return
                title = (body.get("title") or "").strip()
                if not title:
                    self.send_json({"error": "식단 제목을 입력하세요."}, 400)
                    return
                category = body.get("category") or "점심"
                engine.add_meal(
                    f"[{category}] {title}",
                    body.get("date") or __import__("datetime").date.today().isoformat(),
                    body.get("time") or "12:00",
                    body.get("description") or "",
                    body.get("status") or "대기중",
                )
                self.send_json({"ok": True})
                return
            if path == "/api/meals/status":
                body = read_json(self)
                engine.set_meal_status(int(body["id"]), body.get("status") or "완료")
                self.send_json({"ok": True})
                return
            if path == "/api/meals/delete":
                body = read_json(self)
                engine.delete_meal(int(body["id"]))
                self.send_json({"ok": True})
                return
            if path == "/api/scan":
                self.send_json(engine.scan_outcome(read_upload(self)))
                return
            if path == "/api/barcode/link":
                body = read_json(self)
                name = body.get("name") or ""
                code = body.get("barcode") or ""
                if not engine.link_barcode(code, name):
                    self.send_json({"error": "바코드를 연결하지 못했습니다."}, 400)
                    return
                self.send_json({"status": "ok", "name": name, "barcode": engine.clean_barcode(code), "source": "barcode", "changes": []})
                return
            if path == "/api/photo":
                image = read_upload(self)
                # 아는 바코드면 Gemini 없이 바로 연다.
                scanned = engine.scan_outcome(image)
                if scanned["status"] == "ok":
                    self.send_json(scanned)
                    return
                try:
                    result = engine.analyze_package_image(image)
                except Exception as exc:
                    if scanned["status"] == "unknown":
                        scanned["ai_error"] = str(exc)
                        self.send_json(scanned)
                        return
                    raise
                if scanned.get("barcode") and not engine.clean_barcode(result.get("barcode")):
                    result["barcode"] = scanned["barcode"]
                token = os.urandom(8).hex()
                if len(PENDING) >= 20:
                    PENDING.pop(next(iter(PENDING)))
                PENDING[token] = result
                outcome = engine.photo_outcome(result)
                outcome["token"] = token
                self.send_json(outcome)
                return
            if path == "/api/photo/choose":
                body = read_json(self)
                result = PENDING.get(body.get("token") or "")
                if not result:
                    self.send_json({"error": "촬영 결과가 만료되었습니다. 다시 찍어 주세요."}, 400)
                    return
                outcome = engine.photo_outcome(result, choice=body.get("name"), create=bool(body.get("create")))
                self.send_json(outcome)
                return
        except KeyError:
            self.send_json({"error": "목록에 없는 라면입니다."}, 404)
            return
        except Exception as exc:
            self.send_json({"error": engine.hide_secret(exc, engine.load_api_key())}, 400)
            return
        self.send_error(404)


def main():
    engine.reload_db()
    server = ThreadingHTTPServer((HOST, PORT), AppHandler)
    print(f"라면 앱: http://{HOST}:{PORT}")
    server.serve_forever()


if __name__ == "__main__":
    main()

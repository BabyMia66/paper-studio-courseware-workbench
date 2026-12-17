#!/usr/bin/env python3
"""Local static server and same-origin proxy for the Paper Studio model API."""

import argparse
import base64
import ipaddress
import json
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit, urlunsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener


ROOT = Path(__file__).resolve().parent
MAX_REQUEST_BYTES = 128 * 1024 * 1024
MAX_RESPONSE_BYTES = 96 * 1024 * 1024


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, request, file_pointer, code, message, headers, new_url):
        return None


class Handler(SimpleHTTPRequestHandler):
    server_version = "PaperStudioLocal/1.0"

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def do_GET(self):
        if urlsplit(self.path).path == "/api/health":
            self._send_json(200, {"ok": True, "service": "paper-studio-local"})
            return
        super().do_GET()

    def do_POST(self):
        route = urlsplit(self.path).path
        if route not in ("/api/model-proxy", "/api/model-catalog", "/api/cache-image"):
            self._send_json(404, {"message": "未找到本地接口。"})
            return

        content_type = self.headers.get("Content-Type", "").lower()
        if not content_type.startswith("application/json"):
            self._send_json(415, {"message": "本地接口只接受 JSON 请求。"})
            return
        origin = self.headers.get("Origin")
        port = self.server.server_port
        allowed_origins = {f"http://127.0.0.1:{port}", f"http://localhost:{port}"}
        if origin and origin not in allowed_origins:
            self._send_json(403, {"message": "只允许本地网页调用模型接口。"})
            return

        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            self._send_json(400, {"message": "请求长度无效。"})
            return
        if length <= 0 or length > MAX_REQUEST_BYTES:
            self._send_json(413, {"message": "请求为空或素材总量超过 128 MB。"})
            return

        try:
            payload = json.loads(self.rfile.read(length).decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError):
            self._send_json(400, {"message": "请求内容不是有效的 JSON。"})
            return

        if route == "/api/cache-image":
            self._cache_remote_image(payload)
            return

        endpoint = payload.get("endpoint") if isinstance(payload, dict) else None
        request_body = payload.get("request") if isinstance(payload, dict) else None
        api_key = payload.get("apiKey", "") if isinstance(payload, dict) else ""
        if not isinstance(endpoint, str) or (route == "/api/model-proxy" and not isinstance(request_body, dict)):
            self._send_json(400, {"message": "缺少接口地址或模型请求内容。"})
            return

        parsed = urlsplit(endpoint)
        if parsed.scheme not in ("http", "https") or not parsed.netloc or parsed.username or parsed.password:
            self._send_json(400, {"message": "接口地址必须是有效的 HTTP 或 HTTPS URL。"})
            return

        headers = {
            "Content-Type": "application/json",
            "Accept": "application/json, image/*",
        }
        if isinstance(api_key, str) and api_key:
            headers["Authorization"] = f"Bearer {api_key}"

        if route == "/api/model-catalog":
            path = parsed.path
            if path.endswith("/images/generations"):
                path = path[: -len("/images/generations")] + "/models"
            elif path.endswith("/images/edits"):
                path = path[: -len("/images/edits")] + "/models"
            else:
                path = path.rsplit("/", 1)[0] + "/models"
            target = urlunsplit((parsed.scheme, parsed.netloc, path, parsed.query, ""))
            upstream_request = Request(target, headers=headers, method="GET")
        else:
            body = json.dumps(request_body, ensure_ascii=False).encode("utf-8")
            upstream_request = Request(endpoint, data=body, headers=headers, method="POST")
        opener = build_opener(NoRedirect())
        try:
            with opener.open(upstream_request, timeout=180) as upstream:
                response_body = upstream.read(MAX_RESPONSE_BYTES + 1)
                if len(response_body) > MAX_RESPONSE_BYTES:
                    self._send_json(502, {"message": "模型响应超过 96 MB。"})
                    return
                content_type = upstream.headers.get_content_type()
                if content_type.startswith("image/"):
                    image_url = "data:{};base64,{}".format(
                        content_type, base64.b64encode(response_body).decode("ascii")
                    )
                    self._send_json(200, {"imageUrl": image_url})
                    return
                try:
                    json.loads(response_body.decode("utf-8"))
                except (UnicodeDecodeError, json.JSONDecodeError):
                    self._send_json(502, {"message": "模型返回内容不是 JSON 图片响应，请检查 model-adapter.js。"})
                    return
                self._send_bytes(200, response_body, "application/json; charset=utf-8")
        except HTTPError as error:
            response_body = error.read(MAX_RESPONSE_BYTES + 1)
            try:
                data = json.loads(response_body.decode("utf-8"))
                message = data.get("message") or data.get("error", {}).get("message") or data.get("error")
                if not isinstance(message, str):
                    message = json.dumps(data, ensure_ascii=False)
            except (UnicodeDecodeError, json.JSONDecodeError, AttributeError):
                message = response_body.decode("utf-8", errors="replace")
            if isinstance(api_key, str) and api_key:
                message = message.replace(api_key, "[已隐藏]")
            self._send_json(error.code, {"message": message[:1500] or f"模型接口返回 {error.code}。"})
        except (URLError, TimeoutError, OSError) as error:
            reason = getattr(error, "reason", error)
            message = str(reason)
            if isinstance(api_key, str) and api_key:
                message = message.replace(api_key, "[已隐藏]")
            self._send_json(502, {"message": f"无法连接模型接口：{message[:500]}"})

    def _send_json(self, status, data):
        encoded = json.dumps(data, ensure_ascii=False).encode("utf-8")
        self._send_bytes(status, encoded, "application/json; charset=utf-8")

    def _send_bytes(self, status, body, content_type):
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        self.wfile.write(body)

    def _cache_remote_image(self, payload):
        image_url = payload.get("url") if isinstance(payload, dict) else None
        if not isinstance(image_url, str):
            self._send_json(400, {"message": "缺少图片地址。"})
            return
        parsed = urlsplit(image_url)
        if parsed.scheme not in ("http", "https") or not parsed.netloc or parsed.username or parsed.password:
            self._send_json(400, {"message": "图片地址必须是有效的 HTTP 或 HTTPS URL。"})
            return

        request = Request(image_url, headers={"Accept": "image/*", "User-Agent": "PaperStudioLocal/1.0"}, method="GET")
        try:
            with build_opener().open(request, timeout=60) as upstream:
                final_url = urlsplit(upstream.geturl())
                if final_url.scheme not in ("http", "https") or final_url.username or final_url.password:
                    self._send_json(400, {"message": "图片服务器跳转到了不支持的地址。"})
                    return
                content_type = upstream.headers.get_content_type()
                if not content_type.startswith("image/"):
                    self._send_json(415, {"message": "图片地址返回的内容类型不是图片。"})
                    return
                body = upstream.read(MAX_RESPONSE_BYTES + 1)
                if len(body) > MAX_RESPONSE_BYTES:
                    self._send_json(413, {"message": "图片超过 96 MB，无法保存到本机。"})
                    return
                self._send_bytes(200, body, content_type)
        except HTTPError as error:
            self._send_json(error.code, {"message": f"图片服务器返回 HTTP {error.code}。"})
        except (URLError, TimeoutError, OSError) as error:
            reason = getattr(error, "reason", error)
            self._send_json(502, {"message": f"无法读取远程图片：{str(reason)[:300]}"})

    def log_message(self, format, *args):
        # Keep model payloads and credentials out of the local server log.
        if self.path.startswith(("/api/model-proxy", "/api/model-catalog", "/api/cache-image")):
            print("[paper-studio] model proxy request", flush=True)
            return
        super().log_message(format, *args)


def main():
    parser = argparse.ArgumentParser(description="Run the local Paper Studio app.")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=4173)
    args = parser.parse_args()

    try:
        loopback = ipaddress.ip_address(args.host).is_loopback
    except ValueError:
        loopback = args.host == "localhost"
    if not loopback:
        parser.error("本地模型代理只允许绑定到回环地址（127.0.0.1 或 localhost）。")

    server = ThreadingHTTPServer((args.host, args.port), Handler)
    server.daemon_threads = True
    print(f"Paper Studio: http://{args.host}:{args.port}/", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()

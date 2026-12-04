"""Loopback HTTP application. Run with python server.py."""
from __future__ import annotations

import argparse
import os
import secrets
import re
from concurrent.futures import ThreadPoolExecutor
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import threading
import uuid
from urllib.parse import parse_qs, urlparse

# Embedded Python may omit the script directory from sys.path.
import sys
APP_ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(APP_ROOT))
bundled_packages = APP_ROOT / "runtime" / "python" / "site-packages"
if bundled_packages.is_dir():
    sys.path.insert(1, str(bundled_packages))

import core
import education
import engine
import opening_explorer
from public_games import public_games


PUBLIC = os.environ.get("ACADEMY_PUBLIC") == "1"


class Jobs:
    """Isolate cancellation events; reserve a worker for interactive positions."""
    def __init__(self):
        self.lock = threading.RLock()
        self.jobs: dict = {}
        shared = ThreadPoolExecutor(max_workers=1) if PUBLIC else None
        self.pools = {kind: shared or ThreadPoolExecutor(max_workers=1, thread_name_prefix=kind) for kind in ("analysis", "review", "coach")}

    def snapshot(self, job_id, after=None):
        with self.lock:
            job = self.jobs[job_id]
            data = {k: v for k, v in job.items() if k not in {"cancel", "future", "owner", "rows"}}
            if after is not None and job["status"] == "running":
                data["moves"] = job.get("rows", [])[after:]
            return data

    def start(self, payload, owner=None):
        kind = payload.get("kind")
        if kind not in self.pools:
            raise ValueError("Выберите анализ позиции или разбор партии.")
        job_id = uuid.uuid4().hex
        cancel = threading.Event()
        with self.lock:
            if PUBLIC and sum(j["owner"]==owner and j["status"] in {"running","queued"} for j in self.jobs.values()) >= 3:
                raise ValueError("Дождитесь завершения одного из своих разборов.")
            if len(self.jobs) >= 64:
                for key, entry in list(self.jobs.items()):
                    if entry["status"] in {"done", "error", "cancelled"}:
                        del self.jobs[key]
                        break
                else:
                    raise ValueError("Очередь заполнена. Завершите предыдущие вычисления.")
            self.jobs[job_id] = {"owner": owner, "id": job_id, "status": "queued", "progress": {"done": 0, "total": 0}, "result": None, "error": None, "cancel": cancel}
            self.jobs[job_id]["future"] = self.pools[kind].submit(self.run, job_id, kind, payload, cancel)
            return self.snapshot(job_id)

    def run(self, job_id, kind, payload, cancel):
        def update(**changes):
            with self.lock:
                if job_id in self.jobs:
                    self.jobs[job_id].update(changes)
        try:
            with self.lock:
                if cancel.is_set():
                    return
                update(status="running")
            compute = {"analysis":engine.analyse, "review":engine.review, "coach":engine.coach}[kind]
            def progress(p):
                update(progress=p)
            def publish(row):
                with self.lock:
                    if not cancel.is_set():
                        self.jobs[job_id].setdefault("rows", []).append(row)
            result = compute(payload, cancel, progress, publish) if kind == "review" else compute(payload, cancel, progress)
            with self.lock:
                update(status="cancelled" if cancel.is_set() else "done", result=None if cancel.is_set() else result)
        except Exception as exc:
            with self.lock:
                update(status="cancelled" if cancel.is_set() else "error", error=None if cancel.is_set() else str(exc))

        finally:
            with self.lock:
                if job_id in self.jobs:
                    self.jobs[job_id].pop("rows", None)

    def stop(self, job_id):
        with self.lock:
            entry = self.jobs[job_id]
            if entry["status"] in {"queued", "running"}:
                entry["cancel"].set()
                entry["future"].cancel()
                entry.update(status="cancelled", result=None)
            return self.snapshot(job_id)

    def shutdown(self):
        with self.lock:
            for entry in self.jobs.values():
                entry["cancel"].set()
        for pool in self.pools.values():
            pool.shutdown(wait=True, cancel_futures=True)


JOBS = Jobs()
STATIC = Path(__file__).resolve().parent / "static"


class Handler(SimpleHTTPRequestHandler):
    server_version = "ChessAcademy/0.1"
    extensions_map = {**SimpleHTTPRequestHandler.extensions_map, ".ico": "image/x-icon"}

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(STATIC), **kwargs)

    def visitor(self):
        for field in self.headers.get("Cookie", "").split(";"):
            name, _, value = field.strip().partition("=")
            if name == "academy_visitor" and re.fullmatch(r"[0-9a-f]{64}", value):
                return value
        return None

    def end_headers(self):
        if PUBLIC and (self.path.split("?")[0] in {"/","/index.html"} or self.command == "POST" and self.path == "/api/jobs") and not self.visitor():
            token = getattr(self, "new_visitor", None) or secrets.token_hex(32)
            self.send_header("Set-Cookie", f"academy_visitor={token}; Path=/; HttpOnly; Secure; SameSite=Lax")
            self.send_header("Cache-Control","private, no-store")
        super().end_headers()

    def start_job(self, payload):
        self.new_visitor = self.visitor() or secrets.token_hex(32)
        return JOBS.start(payload, self.new_visitor)

    def send_json(self, status, data):
        encoded = json.dumps(data, ensure_ascii=False, allow_nan=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(encoded)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(encoded)

    def json_payload(self):
        if self.headers.get_content_type() != "application/json":
            raise ValueError("Требуется application/json.")
        count = int(self.headers.get("Content-Length", 0))
        if not 0 < count <= 8 * 1024 * 1024:
            raise ValueError("Запрос пуст или превышает 8 МБ.")
        obj = json.loads(self.rfile.read(count))
        if not isinstance(obj, dict):
            raise ValueError("Требуется объект JSON.")
        return obj

    def dispatch(self, method):
        url = urlparse(self.path)
        path = url.path
        origin = self.headers.get("Origin")
        if origin and urlparse(origin).netloc != self.headers.get("Host"):
            self.send_json(403, {"error": "Откройте приложение на локальном адресе сервера."})
            return
        try:
            if method == "GET" and not path.startswith("/api/"):
                return super().do_GET()
            query = parse_qs(url.query)
            if path.startswith("/api/jobs/") and method in {"GET", "DELETE"}:
                job_id = path.rsplit("/", 1)[-1]
                if PUBLIC:
                    with JOBS.lock:
                        if JOBS.jobs[job_id]["owner"] != self.visitor():
                            raise KeyError(job_id)
                data = JOBS.stop(job_id) if method == "DELETE" else JOBS.snapshot(job_id, max(0, int(query["after"][0])) if "after" in query else None)
            elif method == "POST":
                payload = self.json_payload()
                routes = {
                    "/api/annotate": core.annotated_pgn, "/api/board": core.board_view, "/api/jobs": self.start_job,
                    "/api/public": public_games, "/api/explorer": opening_explorer.explorer,
                    "/api/import": lambda p: {"games": [{"pgn": core.serialize(g), "headers": dict(g.headers)} for g in core.games_from_pgn(p.get("pgn", ""))]},
                    "/api/check": lambda p: education.check(p["id"], p["uci"]),
                }
                if path not in routes:
                    raise KeyError(path)
                data = routes[path](payload)
            elif method == "GET" and path == "/api/engine":
                data = engine.status()
            elif method == "GET" and path == "/api/openings":
                data = education.search_openings(query.get("q", [""])[0])
            elif method == "GET" and path == "/api/opening":
                data = education.opening(core.position(query.get("fen", [""])[0]))
            elif method == "GET" and path == "/api/education":
                data = education.catalog()
            elif method == "GET" and path in {"/api/lesson", "/api/exercise"}:
                function = education.lesson if path == "/api/lesson" else education.exercise
                data = function(query.get("id", [""])[0])
                if data is None:
                    raise KeyError(path)
            else:
                raise KeyError(path)
            self.send_json(200, data)
        except KeyError:
            self.send_json(404, {"error": "Запись или адрес не найдены."})
        except (ValueError, TypeError, IndexError, UnicodeError) as exc:
            self.send_json(400, {"error": str(exc)})
        except (ConnectionError, BrokenPipeError):
            pass
        except Exception as exc:
            self.log_error("Обработка запроса: %r", exc)
            self.send_json(500, {"error": "Не удалось обработать запрос. Подробности в консоли сервера."})

    def do_GET(self):
        self.dispatch("GET")

    def do_POST(self):
        self.dispatch("POST")

    def do_DELETE(self):
        self.dispatch("DELETE")


def main(on_ready=None):
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=int(os.environ.get("PORT", "8765")))
    args = parser.parse_args()
    with ThreadingHTTPServer(("0.0.0.0" if PUBLIC else "127.0.0.1", args.port), Handler) as server:
        print(f"Chess Academy AI: http://127.0.0.1:{server.server_port}/", flush=True)
        try:
            if on_ready:
                on_ready(server.server_port)
            server.serve_forever()
        except KeyboardInterrupt:
            pass
        finally:
            JOBS.shutdown()


if __name__ == "__main__":
    main()

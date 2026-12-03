"""Real loopback HTTP tests, with Stockfish integration when available."""
import json
import os
from pathlib import Path
import sys
import tempfile
import threading
import time
import unittest
from unittest.mock import patch
from urllib.error import HTTPError
from urllib.request import Request, urlopen

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import chess
import engine
import server


class QuietHandler(server.Handler):
    def log_message(self, *args):
        pass


class LocalHTTP(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        cls.env = patch.dict(os.environ, {"ACADEMY_CACHE": str(Path(cls.tmp.name) / "test.sqlite")})
        cls.env.start()
        cls.jobs = server.Jobs()
        cls.routing = patch.object(server, "JOBS", cls.jobs)
        cls.routing.start()
        cls.server = server.ThreadingHTTPServer(("127.0.0.1", 0), QuietHandler)
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()
        cls.base = f"http://127.0.0.1:{cls.server.server_port}"

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()
        cls.thread.join()
        cls.jobs.shutdown()
        cls.routing.stop()
        cls.env.stop()
        cls.tmp.cleanup()

    def api(self, path, data=None, method=None):
        body = json.dumps(data).encode() if data is not None else None
        request = Request(self.base + "/api/" + path, data=body, method=method, headers={"Content-Type":"application/json"})
        with urlopen(request, timeout=10) as response:
            return json.loads(response.read())

    def terminal(self, job_id):
        deadline = time.monotonic() + 35
        while time.monotonic() < deadline:
            job = self.api("jobs/" + job_id)
            if job["status"] not in {"queued", "running"}:
                return job
            time.sleep(.03)
        self.fail("Истёк таймаут вычисления.")

    def test_static_and_board_routes(self):
        with urlopen(self.base + "/") as response:
            self.assertIn("Chess Academy", response.read().decode())
        state = self.api("board", {"move":"e2e4"})
        self.assertEqual(state["path"], [0])
        self.assertEqual(state["squares"]["e4"], "P")
        with self.assertRaises(HTTPError) as error:
            self.api("board", {"move":"e2e5"})
        self.assertEqual(error.exception.code, 400)

    def test_educational_endpoints(self):
        catalog = self.api("education")
        lesson = self.api("lesson?id=" + catalog["lessons"][0]["id"])
        self.assertGreater(len(self.api("board", {"pgn":lesson["pgn"]})["mainline"]), 8)
        task = self.api("exercise?id=" + catalog["exercises"][0]["id"])
        answer = self.api("check", {"id": task["id"], "uci":"a1a1"})
        self.assertFalse(answer["correct"])
        self.assertTrue(self.api("check", {"id": task["id"], "uci": answer["accepted"][0]})["correct"])

    def test_local_explorer_and_batch_import(self):
        imported = self.api("import", {"pgn": '1. e4 1-0\n\n1. d4 0-1'})
        self.assertEqual(len(imported["games"]), 2)
        result = self.api("explorer", {"games":[game["pgn"] for game in imported["games"]]})
        self.assertEqual(result["total"], 2)
        self.assertEqual({m["san"] for m in result["moves"]}, {"d4","e4"})

    def test_cancellation_and_invalid_jobs(self):
        seen = threading.Event()

        def blocker(payload, cancel, progress):
            progress({"done":1,"total":5})
            seen.set()
            cancel.wait(4)
            return {}

        with patch.object(engine, "analyse", blocker):
            first = self.api("jobs", {"kind":"analysis"})
            self.assertTrue(seen.wait(2))
            second = self.api("jobs", {"kind":"analysis"})
            self.assertEqual(self.api("jobs/"+second["id"], method="DELETE")["status"], "cancelled")
            self.assertEqual(self.api("jobs/"+first["id"], method="DELETE")["status"], "cancelled")
            self.assertIsNone(self.terminal(first["id"])["result"])
        failed = self.api("jobs", {"kind":"analysis","fen":"invalid"})
        self.assertEqual(self.terminal(failed["id"])["status"], "error")

    @unittest.skipUnless(engine.status()["available"], "Stockfish не найден")
    def test_review_to_annotated_pgn_and_branch_analysis(self):
        source = "1. e4 e5 (1... c5) 2. Nf3 *"
        job = self.api("jobs", {"kind":"review","pgn":source,"settings":{"depth":3,"multiPV":2}})
        review = self.terminal(job["id"])
        self.assertEqual(review["status"], "done", review["error"])
        self.assertEqual(len(review["result"]["moves"]), 3)
        self.assertEqual(review["progress"], {"done":3,"total":3})
        exported = self.api("annotate", {"pgn":source, "review":review["result"]})["pgn"]
        branch = self.api("board", {"pgn":exported,"path":[0,1]})
        self.assertEqual(branch["lastMove"], "c7c5")
        main = self.api("board", {"pgn":exported,"path":[0]})
        self.assertTrue(main["comment"])
        analysis = self.api("jobs", {"kind":"analysis","pgn":source,"path":[0,1],"settings":{"depth":3}})
        done = self.terminal(analysis["id"])
        self.assertEqual(done["status"], "done", done["error"])
        self.assertEqual(done["result"]["fen"], branch["fen"])
        self.assertTrue(done["result"]["lines"][0]["pv"])

"""Exercise local replay routes using an isolated database and no listening socket."""
import io
import json
import tempfile
import unittest
from unittest.mock import patch

import server_local


class LocalReplayTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        config = patch.multiple(server_local, DB_PATH=temp.name + "/test.sqlite3", ADMIN_KEY="test-only")
        config.start()
        self.addCleanup(config.stop)
        server_local.init_db()

    def request(self, path, body=None):
        handler = object.__new__(server_local.WishHandler)
        handler.path = path
        handler.wfile = io.BytesIO()
        handler.headers = {}
        handler.send_response = lambda status: setattr(handler, "status", status)
        handler.send_header = lambda *args: None
        handler.end_headers = lambda: None
        if body is None:
            handler.do_GET()
            return handler.status, handler.wfile.getvalue()
        raw = json.dumps(body).encode()
        handler.headers["Content-Length"] = str(len(raw))
        handler.rfile = io.BytesIO(raw)
        handler.do_POST()
        return handler.status, json.loads(handler.wfile.getvalue())

    def test_assets(self):
        self.assertEqual(self.request("/replay"), self.request("/replay.html"))
        self.assertIn(b"createReplayCapture", self.request("/replay-capture.js")[1])

    def test_replay_roundtrip(self):
        for n in (1, 0):
            status, result = self.request("/api/replay", {
                "action": "upload", "sessionId": "fixture", "chunkIndex": n,
                "playerName": "测试", "events": [{"timestamp": 1000 + n, "type": 2 if n else 4}],
            })
            self.assertEqual((status, result["saved"]), (200, 1))
        self.assertEqual(self.request("/api/replay", {"action": "list"})[0], 401)
        _, listing = self.request("/api/replay", {"key": "test-only", "action": "list"})
        self.assertEqual(listing["sessions"][0]["chunk_count"], 2)
        _, data = self.request("/api/replay", {"key": "test-only", "action": "get", "sessionId": "fixture"})
        self.assertEqual([e["timestamp"] for e in data["events"]], [1000, 1001])
        self.assertEqual(data["playerName"], "测试")

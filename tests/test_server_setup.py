"""Integration tests for the generated server; no Docker or AI models required."""
import importlib.util
import json
import os
from pathlib import Path
import sys
import tempfile
import types
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parents[1]


class ServerSetupTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        temp = Path(cls.tmp.name)
        script = (ROOT / "scripts/install-ki-karro-oke-server.sh").read_text()
        source = script.split('cat > "$DEST/app/main.py" <<\'PYEOF\'\n', 1)[1].split("\nPYEOF\n", 1)[0]
        (temp / "main.py").write_text(source)
        (temp / "setup.html").write_text((ROOT / "scripts/server-setup.html").read_text())
        (temp / "favicon-ameciclo.svg").write_bytes((ROOT / "static/favicon-ameciclo.svg").read_bytes())
        cls.env = patch.dict(os.environ, {
            "KIKARRO_TOKEN": "test-token",
            "KIKARRO_DATA_DIR": str(temp / "data"),
            "KIKARRO_MODELS_DIR": str(temp / "models"),
        })
        cls.env.start()
        spec = importlib.util.spec_from_file_location("generated_server", temp / "main.py")
        cls.server = importlib.util.module_from_spec(spec)
        with patch("threading.Thread.start"):
            spec.loader.exec_module(cls.server)
        cls.client = TestClient(cls.server.app)

    @classmethod
    def tearDownClass(cls):
        cls.client.close()
        cls.env.stop()
        cls.tmp.cleanup()

    def test_page_public_api_requires_token(self):
        page = self.client.get("/")
        self.assertEqual(page.status_code, 200)
        self.assertIn("Configure seu servidor", page.text)
        self.assertEqual(page.headers["cache-control"], "no-store")
        self.assertIn("frame-ancestors 'none'", page.headers["content-security-policy"])
        self.assertIn('href="/favicon-ameciclo.svg"', page.text)
        icon = self.client.get("/favicon-ameciclo.svg")
        self.assertEqual(icon.status_code, 200)
        self.assertTrue(icon.headers["content-type"].startswith("image/svg+xml"))
        self.assertEqual(icon.content, (ROOT / "static/favicon-ameciclo.svg").read_bytes())
        self.assertEqual(self.client.get("/jobs").status_code, 401)
        self.assertEqual(self.client.post("/jobs", data={"service": "install-models"}).status_code, 401)

    def test_cors_allows_editor_alias_but_not_arbitrary_origins(self):
        for origin in ("http://karaoke.localhost:5173", "http://localhost:5173"):
            response = self.client.options("/jobs", headers={
                "Origin": origin,
                "Access-Control-Request-Method": "POST",
                "Access-Control-Request-Headers": "authorization",
            })
            self.assertEqual(response.status_code, 200)
            self.assertEqual(response.headers["access-control-allow-origin"], origin)
        for origin in ("http://evil.karaoke.localhost:5173", "https://karaoke.localhost.attacker.test"):
            response = self.client.options("/jobs", headers={
                "Origin": origin, "Access-Control-Request-Method": "POST"
            })
            self.assertNotEqual(response.status_code, 200)

    def test_selection_validated_and_retry_is_not_cached(self):
        headers = {"Authorization": "Bearer test-token"}
        for steps in ([], ["unknown"], "cover", [None]):
            response = self.client.post("/jobs", headers=headers, data={
                "service": "install-models", "params": json.dumps({"steps": steps})
            })
            self.assertEqual(response.status_code, 400)
        data = {"service": "install-models", "params": json.dumps({"steps": ["cover"]})}
        first = self.client.post("/jobs", headers=headers, data=data).json()
        job = self.server._jobs[first["jobId"]]
        cached = self.server.result_dir(job["resultKey"])
        cached.mkdir(parents=True)
        (cached / "_meta.json").write_text('{"files": []}')
        second = self.client.post("/jobs", headers=headers, data=data).json()
        self.assertFalse(second["reused"])
        self.assertNotEqual(job["resultKey"], self.server._jobs[second["jobId"]]["resultKey"])

    def test_selected_steps_and_partial_failures_are_reported(self):
        calls = []
        def succeeds():
            calls.append("separate")
        def fails():
            calls.append("cover")
            raise RuntimeError("download failed")
        steps = [
            {"id": "separate", "label": "separate", "weight": 0.03, "run": succeeds},
            {"id": "align", "label": "align", "weight": 0.05, "run": lambda: calls.append("align")},
            {"id": "cover", "label": "cover", "weight": 0.51, "run": fails},
        ]
        torch = types.SimpleNamespace(cuda=types.SimpleNamespace(is_available=lambda: False))
        updates = []
        out = Path(self.tmp.name)
        with patch.object(self.server, "_INSTALL_STEPS", steps), patch.dict(sys.modules, {"torch": torch}):
            self.server.run_install_models(None, "", {"steps": ["separate", "cover"]}, out, lambda p, n: updates.append(p))
        self.assertEqual(calls, ["separate", "cover"])
        report = json.loads((out / "install.json").read_text())
        self.assertEqual([step["ok"] for step in report["steps"]], [True, False])
        self.assertEqual(report["steps"][1]["error"], "download failed")
        self.assertAlmostEqual(updates[1], 0.03 / 0.54)

    def test_queued_and_running_cancellation(self):
        headers = {"Authorization": "Bearer test-token"}
        data = {"service": "install-models", "params": json.dumps({"steps": ["align", "cover"]})}
        job_id = self.client.post("/jobs", headers=headers, data=data).json()["jobId"]
        result = self.client.delete(f"/jobs/{job_id}", headers=headers)
        self.assertEqual(result.json()["state"], "cancelled")
        job = self.client.get(f"/jobs/{job_id}", headers=headers).json()
        self.assertTrue(job["cancelRequested"])
        self.assertEqual([s["state"] for s in job["steps"]], ["cancelled", "cancelled"])

        job_id = self.client.post("/jobs", headers=headers, data=data).json()["jobId"]
        self.server._jobs[job_id]["state"] = "running"
        result = self.client.delete(f"/jobs/{job_id}", headers=headers)
        self.assertEqual(result.json()["state"], "running")
        job = self.client.get(f"/jobs/{job_id}", headers=headers).json()
        self.assertTrue(job["cancelRequested"])
        self.assertEqual(job["state"], "running")

    def test_cancel_during_step_preserves_completion_and_skips_next(self):
        flag = {"cancelled": False}
        calls = []
        states = []
        def first():
            calls.append("align")
            flag["cancelled"] = True
        steps = [
            {"id": "align", "label": "align", "weight": 1, "run": first},
            {"id": "cover", "label": "cover", "weight": 1, "run": lambda: calls.append("cover")},
        ]
        torch = types.SimpleNamespace(cuda=types.SimpleNamespace(is_available=lambda: False))
        with patch.object(self.server, "_INSTALL_STEPS", steps), patch.dict(sys.modules, {"torch": torch}):
            self.server.run_install_models(None, "", {}, Path(self.tmp.name), lambda *_: None,
                lambda ident, state, *_: states.append((ident, state)), lambda: flag["cancelled"])
        self.assertEqual(calls, ["align"])
        self.assertEqual(states, [("align", "running"), ("align", "done"), ("cover", "cancelled")])

    def test_worker_keeps_cancelled_state_and_report(self):
        headers = {"Authorization": "Bearer test-token"}
        data = {"service": "install-models", "params": json.dumps({"steps": ["align", "cover"]})}
        job_id = self.client.post("/jobs", headers=headers, data=data).json()["jobId"]
        def install(_input, _model, _params, out, _progress, update, cancelled):
            update("align", "running", None, None)
            self.client.delete(f"/jobs/{job_id}", headers=headers)
            self.assertTrue(cancelled())
            update("align", "done", None, None)
            update("cover", "cancelled", None, None)
            (out / "install.json").write_text('{"steps":[]}')
            return ["install.json"]
        with patch.object(self.server._queue, "get", side_effect=[job_id, StopIteration]), \
             patch.object(self.server, "run_install_models", side_effect=install):
            with self.assertRaises(StopIteration):
                self.server.worker()
        job = self.client.get(f"/jobs/{job_id}", headers=headers).json()
        self.assertEqual(job["state"], "cancelled")
        self.assertEqual([s["state"] for s in job["steps"]], ["done", "cancelled"])
        self.assertEqual(job["files"][0]["name"], "install.json")
        self.assertEqual(self.client.get(f"/jobs/{job_id}/files/install.json", headers=headers).status_code, 200)


if __name__ == "__main__":
    unittest.main()

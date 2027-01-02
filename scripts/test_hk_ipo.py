import contextlib
from datetime import datetime, timedelta
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

import hk_ipo as ipo


# Exercise the real subprocess boundary without an OpenD connection or real account data.
FAKE_SDK = """
from types import SimpleNamespace
import json
import os
import time

print("private-sdk-output", flush=True)
TrdMarket = Market = SimpleNamespace(HK='HK')
SecurityFirm = SimpleNamespace(FUTUSECURITIES=1)
SecurityType = SimpleNamespace(STOCK=1)
TrdEnv = SimpleNamespace(REAL='REAL')

def ok(*rows):
    return 0, SimpleNamespace(to_json=lambda **kw: json.dumps(rows))

class OpenSecTradeContext:
    def __init__(self, port, **kw):
        self.port = port
        if os.getenv('HANG'):
            time.sleep(60)
    def get_acc_list(self):
        return ok(dict(trd_env='REAL', acc_id=self.port + int(os.getenv('SWITCH', 0))))
    def history_order_list_query(self, **kw):
        if os.getenv('FAIL') and self.port == 11112:
            return -1, 'private-error'
        if os.getenv('EMPTY') and self.port == 11112:
            return ok()
        order = dict(code='HK.TEST', stock_name='private-name', order_status='FILLED_ALL',
                     create_time='2027-01-02 09:00:00', price=12, qty=2, order_id='private-id')
        rows = [order, order]
        if kw['start'] < '2026-12-25':
            rows.append(dict(order, order_id='prior', create_time='2026-12-24 09:00:00'))
        return ok(*rows)
    def close(self):
        pass

class OpenQuoteContext:
    def __init__(self, **kw):
        pass
    def get_stock_basicinfo(self, market, kind, codes):
        assert codes == ['HK.TEST']
        return ok(dict(code='HK.TEST', listing_date='2027-01-01'))
    def get_company_profile(self, code):
        if os.getenv('NO_PRICE'):
            return ok()
        return ok(dict(name='发行价格', value='10'))
    def close(self):
        pass
"""


class SyncTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.output = self.root / "data.json"
        self.cache = self.root / "cache"
        self.now = datetime(2027, 1, 2, 12)
        self.args = ipo.build_parser().parse_args([])
        self.args.ports = [11111, 11112]
        sdk = self.root / "futu"
        (sdk / "common").mkdir(parents=True)
        (sdk / "__init__.py").write_text(FAKE_SDK)
        (sdk / "common/ft_logger.py").write_text("from types import SimpleNamespace\nlogger=SimpleNamespace()")
        self.stack = contextlib.ExitStack()
        self.addCleanup(self.stack.close)
        self.stack.enter_context(patch.dict(os.environ, PYTHONPATH=str(self.root)))
        self.stack.enter_context(patch.object(ipo, "OUTPUT_PATH", self.output))
        self.stack.enter_context(patch.object(ipo, "CACHE_DIR", self.cache))
        self.stack.enter_context(patch.object(ipo, "git_pull_target_repo"))
        self.publish = self.stack.enter_context(patch.object(ipo, "git_commit_and_push_target_repo"))
        self.connect = self.stack.enter_context(patch.object(ipo.socket, "create_connection"))
        self.sleep = self.stack.enter_context(patch.object(ipo.time, "sleep"))

    def test_preflight_retries_missing_port_only(self):
        self.connect.side_effect = [self.connect.return_value, OSError(), OSError(), OSError()]
        with self.assertRaises(ipo.SyncError):
            ipo.sync(self.args, self.now)
        self.assertEqual(self.connect.call_count, 4)
        self.assertEqual(self.sleep.call_count, 2)
        self.publish.assert_not_called()

    def test_timeout_kills_hung_sdk(self):
        with patch.dict(os.environ, HANG="1"), self.assertRaisesRegex(ipo.SyncError, "已终止"):
            ipo.run_query("orders", 0.25, host="localhost", port=11111, env="REAL",
                          firm="FUTUSECURITIES", start="", end="")

    def test_incremental_cache_and_reconciliation(self):
        with patch.object(ipo, "run_query", wraps=ipo.run_query) as run:
            ipo.sync(self.args, self.now)
            original = self.output.read_bytes()
            self.assertEqual(json.loads(original)["summary"], {"totalCount": 4, "totalPnl": 16, "currency": "HKD"})
            self.assertNotIn(b'private-id', original)
            self.assertEqual(run.call_count, 4)
            state = next(self.cache.glob("*.json"))
            self.assertEqual(state.stat().st_mode & 0o777, 0o600)
            run.reset_mock()
            ipo.sync(self.args, self.now + timedelta(days=1))
            self.assertEqual(run.call_count, 2)
            self.assertEqual(run.call_args.kwargs["start"], "2026-12-28 00:00:00")
            self.assertEqual(self.output.read_bytes(), original)
            run.reset_mock()
            ipo.sync(self.args, self.now + timedelta(days=7))
            self.assertEqual(run.call_count, 4)
            self.assertEqual(self.publish.call_count, 1)
            self.assertEqual(self.output.read_bytes(), original)

    def test_incomplete_inputs_preserve_both_files(self):
        ipo.sync(self.args, self.now)
        state = next(self.cache.glob("*.json"))
        before = self.output.read_bytes(), state.read_bytes()
        for reason in ("FAIL", "EMPTY", "NO_PRICE", "SWITCH"):
            with self.subTest(reason=reason), patch.dict(os.environ, {reason: "1"}), self.assertRaises(ipo.SyncError):
                ipo.sync(self.args, self.now + timedelta(days=7))
            self.assertEqual(before, (self.output.read_bytes(), state.read_bytes()))
        self.assertEqual(self.publish.call_count, 1)

    def test_new_order_is_merged_without_republishing_duplicates(self):
        ipo.sync(self.args, self.now)
        original = ipo.run_query

        def extra_order(stage, timeout, **params):
            result = original(stage, timeout, **params)
            if stage == "orders" and params["port"] == 11111:
                result["orders"].append(dict(result["orders"][0], create_time="2027-01-03 10:00:00"))
            return result

        with patch.object(ipo, "run_query", side_effect=extra_order):
            for _ in range(2):
                ipo.sync(self.args, self.now + timedelta(days=1))
        self.assertEqual(self.publish.call_count, 2)
        self.assertEqual(json.loads(self.output.read_text())["summary"]["totalCount"], 5)

    def test_worker_output_is_private(self):
        request = dict(stage="orders", port=11111, host="localhost", env="REAL",
                       firm="FUTUSECURITIES", start="2027-01-01", end="2027-01-03")
        result = subprocess.run([sys.executable, ipo.__file__, "--worker"], input=json.dumps(request),
                                text=True, capture_output=True, check=True, timeout=10)
        self.assertEqual(len(json.loads(result.stdout)["orders"]), 1)
        self.assertNotIn("private", result.stderr)

    def test_window_expiry_and_missing_history(self):
        old = dict(account="a", code="HK.TEST", tradeDate="2022-01-01")
        ipo.validate_history({"rows": [old]}, {"rows": []}, "2022-01-02")
        with self.assertRaises(ipo.SyncError):
            ipo.validate_history({"rows": [old, old]}, {"rows": [old]}, "2022-01-01")

    def test_atomic_write_failure_leaves_original(self):
        self.output.write_text("original")
        with self.assertRaises(ValueError):
            ipo.atomic_json(self.output, {"bad": float("nan")})
        self.assertEqual(self.output.read_text(), "original")

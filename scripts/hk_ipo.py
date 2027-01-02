#!/usr/bin/env python3
# -*- coding: utf-8 -*-

"""
    HK IPO
    ~~~~~~

    查询港股打新数据。

    逻辑：
    - 日常回查七天港股 FILLED_ALL 订单，每七天全量校准近五年
    - 通过 get_stock_basicinfo 获取每只股票的上市日期
    - 按上市日前后窗口识别打新单

    :author:    Feei <feei@feei.cn>
    :homepage:  https://github.com/FeeiCN/StockAnalysis
    :license:   GPL, see LICENSE for more details.
    :copyright: Copyright (c) 2024 Feei. All rights reserved
"""

import argparse
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta
import hashlib
import json
import logging
import math
import os
from pathlib import Path
import socket
import subprocess
import sys
import tempfile
import time

from git_ops import git_commit_and_push_target_repo, git_pull_target_repo

FEEICN_REPO_ROOT = Path(__file__).resolve().parents[1]
OUTPUT_PATH = FEEICN_REPO_ROOT / "static/data/hk-ipo/data.json"
CACHE_DIR = Path.home() / "Library/Caches/FEEI.CN/hk-ipo"
PORT_LABELS = {11111: "FeeiCN", 11112: "FeeiCN2"}
IPO_DAYS_BEFORE = 10
IPO_DAYS_AFTER = 5
CALIBRATION_DAYS = 7
LOG_STREAM = sys.stderr


class SyncError(Exception):
    """Only sanitized messages may reach Actions."""


def log(message):
    print(f"[{datetime.now():%H:%M:%S}] {message}", file=LOG_STREAM, flush=True)


def atomic_json(path, data):
    path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(mode="w", dir=path.parent, encoding="utf-8", delete=False) as tmp:
        try:
            json.dump(data, tmp, ensure_ascii=False, indent=2, allow_nan=False)
            tmp.flush()
            os.fsync(tmp.fileno())
            tmp.close()
            os.replace(tmp.name, path)
        finally:
            Path(tmp.name).unlink(missing_ok=True)


def check_ports(host, ports):
    pending = set(ports)
    for attempt in range(3):
        for port in sorted(pending):
            try:
                with socket.create_connection((host, port), timeout=2):
                    pending.remove(port)
            except OSError:
                pass
        if not pending:
            log("OpenD 端口检查通过")
            return
        log(f"OpenD 端口 {sorted(pending)} 未响应，检查 {attempt + 1}/3")
        if attempt < 2:
            time.sleep(3)
    raise SyncError("请检查对应的 OpenD 实例是否启动，保留原有数据")


def records(response, stage):
    ret, frame = response
    if ret != 0 or frame is None:
        raise SyncError(f"{stage}失败")
    return json.loads(frame.to_json(orient="records", force_ascii=False))


def query_orders(ft, host, port, env, firm, start, end):
    log(f"端口 {port} 建立交易连接")
    ctx = ft.OpenSecTradeContext(filter_trdmarket=ft.TrdMarket.HK, host=host, port=port,
                                 security_firm=getattr(ft.SecurityFirm, firm))
    try:
        log(f"端口 {port} 核对账户")
        accounts = records(ctx.get_acc_list(), "查询账户")
        account = next((a for a in accounts if a["trd_env"] == env), None)
        if not account:
            raise SyncError("缺少目标账户")
        log(f"端口 {port} 查询订单")
        rows = records(ctx.history_order_list_query(
            start=start, end=end, trd_env=getattr(ft.TrdEnv, env), acc_id=int(account["acc_id"])
        ), "查询历史订单")
        orders = {}
        for row in rows:
            if not row["code"].startswith("HK.") or row["order_status"] != "FILLED_ALL":
                continue
            if not row["order_id"] or not start <= row["create_time"][:19] <= end:
                raise SyncError("订单标识或时间不完整")
            order = {key: row[key] for key in ("code", "stock_name", "create_time", "qty", "price")}
            if not all(math.isfinite(order[k]) and order[k] >= 0 for k in ("qty", "price")):
                raise SyncError("订单数量或价格无效")
            if orders.setdefault(row["order_id"], order) != order:
                raise SyncError("同一订单存在冲突")
        return {"account": hashlib.sha256(str(account["acc_id"]).encode()).hexdigest(),
                "orders": list(orders.values())}
    finally:
        ctx.close()


def query_metadata(ft, host, port, codes, kind):
    ctx = ft.OpenQuoteContext(host=host, port=port)
    try:
        values = {}
        if kind == "上市日期":
            for i in range(0, len(codes), 100):
                rows = records(ctx.get_stock_basicinfo(ft.Market.HK, ft.SecurityType.STOCK, codes[i:i+100]), kind)
                for row in rows:
                    values[row["code"]] = date.fromisoformat(row["listing_date"][:10]).isoformat()
        else:
            for code in codes:
                for row in records(ctx.get_company_profile(code), kind):
                    if row["name"] == "发行价格":
                        price = float(row["value"])
                        if math.isfinite(price) and price > 0:
                            values[code] = price
                        break
        if set(codes) - values.keys():
            raise SyncError(f"{kind}资料不完整")
        return values
    finally:
        ctx.close()


def worker():
    # Keep SDK output, raw orders and exception text out of the workflow logs.
    global LOG_STREAM
    LOG_STREAM = os.fdopen(os.dup(2), "w")
    with os.fdopen(os.dup(1), "w", encoding="utf-8") as output, open(os.devnull, "w") as sink:
        os.dup2(sink.fileno(), 1)
        os.dup2(sink.fileno(), 2)
        try:
            import futu as ft
            from futu.common.ft_logger import logger
            logger.console_level = logging.CRITICAL + 1
            request = json.load(sys.stdin)
            query = query_orders if request.pop("stage") == "orders" else query_metadata
            json.dump(query(ft, **request), output, allow_nan=False)
        except SyncError as exc:
            log(str(exc))
            return 1
        except Exception as exc:
            log(f"OpenD 查询异常 ({type(exc).__name__})")
            return 1
    return 0


def run_query(stage, timeout, **params):
    started = time.monotonic()
    label = f"端口 {params['port']} {params.get('kind', '账户查询')}"
    try:
        result = subprocess.run([sys.executable, "-u", __file__, "--worker"],
                                input=json.dumps(dict(stage=stage, **params)), stdout=subprocess.PIPE,
                                encoding="utf-8", timeout=timeout)
    except subprocess.TimeoutExpired:
        raise SyncError(f"{label}超过 {timeout} 秒，已终止") from None
    if result.returncode:
        raise SyncError(f"{label}失败，未发布")
    log(f"{label}完成，耗时 {time.monotonic() - started:.1f} 秒")
    return json.loads(result.stdout)


def enrich(args, batches, metadata):
    def fill(kind, codes):
        cache = metadata.setdefault(kind, {})
        missing = sorted(codes - cache.keys())
        log(f"{kind}缓存命中 {len(codes) - len(missing)}/{len(codes)}")
        if missing:
            cache.update(run_query("quotes", 150, host=args.host, port=args.ports[0], kind=kind, codes=missing))
        return cache

    orders = [order for batch in batches for order in batch["orders"]]
    listings = fill("上市日期", {o["code"] for o in orders})
    for batch in batches:
        selected = []
        for order in batch["orders"]:
            listed = listings[order["code"]]
            delta = (date.fromisoformat(order["create_time"][:10]) - date.fromisoformat(listed)).days
            if -args.days_before <= delta <= args.days_after:
                selected.append(dict(order, listing_date=listed, delta=delta))
        batch["orders"] = selected
    selected = [order for batch in batches for order in batch["orders"]]
    prices = fill("发行价", {o["code"] for o in selected})
    for order in selected:
        issue = prices[order["code"]]
        price = order["price"]
        order.update(issue_price=issue,
                     pnl=order["qty"] * (price - issue) if price else None,
                     pnl_pct=(price - issue) / issue * 100 if price else None)


def load_state(path):
    if path.is_file():
        try:
            state = json.loads(path.read_text(encoding="utf-8"))
            date.fromisoformat(state["calibrated"])
            if (state["version"] == 1 and isinstance(state["accounts"], list)
                    and isinstance(state["orders"], dict) and isinstance(state["metadata"], dict)):
                return state
        except (ValueError, KeyError, TypeError):
            log("缓存无效，重新全量核对")
    return None


def validate_history(previous, current, cutoff):
    def counts(rows):
        return Counter((r["account"], r["code"], r["tradeDate"]) for r in rows if r["tradeDate"] >= cutoff)
    if previous and counts(previous["rows"]) - counts(current["rows"]):
        raise SyncError("五年窗口内历史记录减少，保留旧版，请核对账户与订单范围")


def write_to_feeicn(content, cutoff):
    git_pull_target_repo(FEEICN_REPO_ROOT)
    previous = json.loads(OUTPUT_PATH.read_text(encoding="utf-8")) if OUTPUT_PATH.exists() else None
    validate_history(previous, content, cutoff)
    if previous and all(previous.get(k) == v for k, v in content.items() if k != "fetchedAt"):
        log("业务数据未变化，跳过写入与提交")
        return
    atomic_json(OUTPUT_PATH, content)
    git_commit_and_push_target_repo([OUTPUT_PATH], repo_root=FEEICN_REPO_ROOT, description="更新港股打新数据")


def sync(args, now):
    check_ports(args.host, args.ports)
    scope = [args.host, args.ports, args.env, args.security_firm, args.days_before, args.days_after]
    cache = CACHE_DIR / (hashlib.sha256(json.dumps(scope).encode()).hexdigest() + ".json")
    today = now.date()
    previous = load_state(cache)
    state = None
    if previous and 0 <= (today - date.fromisoformat(previous["calibrated"])).days < CALIBRATION_DAYS:
        state = previous
    cutoff = (today - timedelta(days=365 * 5)).isoformat()
    start = (today - timedelta(days=6)).isoformat() if state else cutoff
    log("增量回查最近七天" if state else "全量校准近五年")
    with ThreadPoolExecutor(max_workers=len(args.ports)) as pool:
        jobs = [pool.submit(run_query, "orders", 100, host=args.host, port=port,
                            env=args.env, firm=args.security_firm,
                            start=start + " 00:00:00", end=now.strftime("%Y-%m-%d %H:%M:%S"))
                for port in args.ports]
        batches = [job.result() for job in jobs]
    accounts = [batch["account"] for batch in batches]
    if len(set(accounts)) != len(args.ports) or (previous and previous["accounts"] != accounts):
        raise SyncError("账户重复或发生变化，停止合并")
    metadata = state["metadata"] if state else {}
    enrich(args, batches, metadata)
    results = []
    for port, batch in zip(args.ports, batches):
        label = PORT_LABELS.get(port, str(port))
        older = state["orders"][label] if state else []
        retained = [o for o in older if cutoff <= o["create_time"][:10] < start]
        results.append({"label": label, "ipo_orders": retained + batch["orders"]})
    write_to_feeicn(build_ipo_payload(results), cutoff)
    atomic_json(cache, {"version": 1, "calibrated": state["calibrated"] if state else today.isoformat(),
                        "accounts": accounts, "metadata": metadata,
                        "orders": {r["label"]: r["ipo_orders"] for r in results}})
    log("同步完成，缓存已更新")


def collect_all_orders(account_results):
    all_orders = []
    for result in account_results:
        for order in result["ipo_orders"]:
            all_orders.append({**order, "label": result["label"]})
    all_orders.sort(key=lambda o: (o["create_time"], o["label"], o["code"], o["qty"], o["price"]), reverse=True)
    return all_orders


def build_ipo_payload(account_results):
    all_orders = collect_all_orders(account_results)
    total_pnl = sum(o["pnl"] for o in all_orders if o.get("pnl") is not None)

    trades = []
    for order in sorted(all_orders, key=lambda o: o.get("create_time", "")):
        trades.append({
            "date": (order.get("create_time") or "")[:10],
            "account": order["label"],
            "name": order.get("stock_name", ""),
            "pnl": int(round(order["pnl"])) if order.get("pnl") is not None else 0,
            "sold": order.get("pnl") is not None,
        })

    rows = []
    for order in all_orders:
        qty = order.get("qty") or 0
        price = order.get("price") or 0
        rows.append({
            "account": order.get("label", ""),
            "code": order.get("code", ""),
            "stockName": order.get("stock_name", ""),
            "tradeDate": (order.get("create_time") or "")[:10],
            "listingDate": order.get("listing_date", ""),
            "delta": order.get("delta"),
            "deltaText": fmt_delta(order.get("delta")),
            "qty": qty,
            "issuePrice": order.get("issue_price"),
            "price": price,
            "amount": round(qty * price, 2),
            "pnl": round(order["pnl"], 2) if order.get("pnl") is not None else None,
            "pnlPct": round(order["pnl_pct"], 2) if order.get("pnl_pct") is not None else None,
        })

    return {
        "fetchedAt": datetime.now().isoformat(timespec="seconds"),
        "summary": {
            "totalCount": len(all_orders),
            "totalPnl": round(total_pnl, 2),
            "currency": "HKD",
        },
        "trades": trades,
        "rows": rows,
    }


def fmt_delta(delta):
    if delta is None:
        return ""
    if delta == 0:
        return "上市当天"
    if delta < 0:
        return f"上市前{abs(delta)}天"
    return f"上市后{delta}天"


def build_parser():
    parser = argparse.ArgumentParser(description="查询港股打新历史")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--ports", default="11111,11112", help="OpenD ports，逗号分隔")
    parser.add_argument("--env", default="REAL", choices=["REAL", "SIMULATE"])
    parser.add_argument(
        "--security-firm",
        default="FUTUSECURITIES",
        choices=["FUTUSECURITIES", "FUTUINC", "FUTUSG", "FUTUAU"],
    )
    parser.add_argument(
        "--days-after",
        type=int,
        default=IPO_DAYS_AFTER,
        help=f"上市后多少天内视为打新（默认 {IPO_DAYS_AFTER}）",
    )
    parser.add_argument(
        "--days-before",
        type=int,
        default=IPO_DAYS_BEFORE,
        help=f"上市前多少天内视为打新申购（默认 {IPO_DAYS_BEFORE}）",
    )
    return parser


def main():
    if sys.argv[1:] == ["--worker"]:
        return worker()
    parser = build_parser()
    args = parser.parse_args()
    try:
        args.ports = [int(port) for port in args.ports.split(",") if port.strip()]
    except ValueError:
        parser.error("OpenD 端口必须为整数")
    if not args.ports or len(args.ports) != len(set(args.ports)) or not all(0 < p <= 65535 for p in args.ports):
        parser.error("端口列表为空、重复或无效")
    try:
        sync(args, datetime.now())
    except SyncError as exc:
        log(str(exc))
        return 1
    except Exception as exc:
        log(f"港股同步失败 ({type(exc).__name__})，请核对最近阶段")
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())

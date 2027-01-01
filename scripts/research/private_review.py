"""Private decision journal. Standard library only. No network, model or GitHub integration."""
import argparse
from datetime import date
from decimal import Decimal
import json
import os
from pathlib import Path
import re
import sqlite3
import sys


def database():
    if os.environ.get('CI') or os.environ.get('GITHUB_ACTIONS') or os.environ.get('RUNNER_TEMP'):
        raise RuntimeError('仅允许在本地运行')
    root = Path.home() / '.local' / 'share' / 'feei-research'
    path = root / 'review.sqlite3'
    if (root.is_symlink() or path.is_symlink() or any((p / '.git').exists() for p in path.resolve().parents)
            or path.resolve().is_relative_to(Path(__file__).resolve().parents[2])):
        raise RuntimeError('私有目录须在仓库外，且不能使用软链接')
    os.umask(0o077)
    root.mkdir(parents=True, exist_ok=True, mode=0o700)
    root.chmod(0o700)
    db = sqlite3.connect(path)
    path.chmod(0o600)
    db.executescript("""
        CREATE TABLE IF NOT EXISTS decisions (
          id INTEGER PRIMARY KEY, created TEXT NOT NULL, decision TEXT NOT NULL, reason TEXT NOT NULL,
          expected TEXT NOT NULL, due TEXT NOT NULL, resolved TEXT, outcome TEXT, lesson TEXT);
        CREATE TABLE IF NOT EXISTS entries (
          id INTEGER PRIMARY KEY, day TEXT NOT NULL, item TEXT NOT NULL, cents INTEGER,
          saved INTEGER, review INTEGER, asset TEXT, stopped TEXT, paid INTEGER);
    """)
    return db


def content(value):
    if not isinstance(value, str) or not value.strip():
        raise ValueError('缺少必要记录')
    return value.strip()


def minutes(value):
    if value is not None and (type(value) is not int or value < 0):
        raise ValueError('分钟数须为非负整数')
    return value


def record(db, action, data, today):
    day = today.isoformat()
    if action == 'decide':
        due = date.fromisoformat(data['due'])
        if due <= today:
            raise ValueError('复查日须在未来')
        row = db.execute('INSERT INTO decisions(created,decision,reason,expected,due) VALUES(?,?,?,?,?)',
                         (day, *[content(data[k]) for k in ('decision', 'reason', 'expected')], due.isoformat()))
        return row.lastrowid
    if action == 'resolve':
        row = db.execute('UPDATE decisions SET resolved=?, outcome=?, lesson=? WHERE id=? AND resolved IS NULL',
                         (day, content(data['outcome']), content(data['lesson']), data['id']))
        if not row.rowcount:
            raise ValueError('决定不存在或已复核')
        return data['id']
    if action != 'log':
        raise ValueError('未知操作')
    when = date.fromisoformat(data.get('day', day))
    if when > today:
        raise ValueError('不能记录未来收益')
    amount = data.get('income_cny')
    if amount is not None and not re.fullmatch(r'-?[0-9]{1,12}(?:\.[0-9]{1,2})?', str(amount)):
        raise ValueError('收入按人民币元填写，最多两位小数')
    paid = data.get('paid')
    if paid is not None and type(paid) is not bool:
        raise ValueError('付费证据须为布尔值')
    row = db.execute('INSERT INTO entries(day,item,cents,saved,review,asset,stopped,paid) VALUES(?,?,?,?,?,?,?,?)',
                     (when.isoformat(), content(data['item']), None if amount is None else int(Decimal(str(amount))*100),
                      minutes(data.get('saved')), minutes(data.get('review')),
                      content(data['asset']) if data.get('asset') else None,
                      content(data['stopped']) if data.get('stopped') else None, paid))
    return row.lastrowid


def summary(db, period, today):
    if not re.fullmatch(r'[0-9]{4}(?:-Q[1-4]|-(?:0[1-9]|1[0-2]))?', period):
        raise ValueError('复盘周期须为年、年-Q季度或年-月')
    year = int(period[:4])
    start, size = ((1, 12) if len(period) == 4 else
                   (int(period[-1])*3-2, 3) if 'Q' in period else (int(period[-2:]), 1))
    left = date(year, start, 1).isoformat()
    right = date(year + (start+size-1)//12, (start+size-1)%12+1, 1).isoformat()
    interval = (left, right)
    total, income, saved, review, paid, assessed, paired = db.execute("""
        SELECT count(*), sum(cents), sum(saved), sum(review),
               count(distinct case when paid=1 then item end), count(paid), count(saved+review)
        FROM entries WHERE day>=? AND day<?""", interval).fetchone()
    result = {'周期': period, '实际记录数': total, '有付费证据的机会': paid if assessed else None,
              '已记收入（元）': None if income is None else format(Decimal(income)/100, '.2f'),
              '节省分钟': saved, '审阅分钟': review,
              '净节省分钟': saved-review if total and paired == total else None}
    for field, key in [('asset', '可复用资产'), ('stopped', '停止事项')]:
        result[key] = [r[0] for r in db.execute(
            f'SELECT DISTINCT {field} FROM entries WHERE day>=? AND day<? AND {field} IS NOT NULL', interval)]
    db.row_factory = sqlite3.Row
    result['待复核'] = [dict(r) for r in db.execute(
        'SELECT * FROM decisions WHERE resolved IS NULL AND due<=? ORDER BY due', (today.isoformat(),))]
    result['尚未到期'] = [dict(r) for r in db.execute(
        'SELECT * FROM decisions WHERE resolved IS NULL AND due>? ORDER BY due', (today.isoformat(),))]
    result['实际结果与教训'] = [dict(r) for r in db.execute(
        'SELECT * FROM decisions WHERE resolved>=? AND resolved<? ORDER BY resolved', interval)]
    return result


def main():
    parser = argparse.ArgumentParser(description='本地复盘。写入操作只从标准输入读取一条 JSON。')
    parser.add_argument('action', choices=['decide', 'resolve', 'log', 'review'], nargs='?', default='review')
    parser.add_argument('--period', help='如 2027-01、2027-Q1 或 2027')
    args = parser.parse_args()
    today = date.today()
    with database() as db:
        if args.action != 'review':
            record(db, args.action, json.load(sys.stdin), today)
        print(json.dumps(summary(db, args.period or today.strftime('%Y-%m'), today), ensure_ascii=False, indent=2))


if __name__ == '__main__':
    try:
        main()
    except (ValueError, KeyError, TypeError, RuntimeError, sqlite3.Error, OSError):
        sys.exit('未完成，检查本地目录、记录字段、日期及运行环境。')

"""Send only authenticated ciphertext through public Actions artifacts."""
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import time

PRIVATE = {'daily-reading-selection', 'weekly-reading-review', 'personal-health-trend-research'}
FOLDERS = {'daily-reading-selection': '阅读库/精选', 'weekly-reading-review': '阅读库/回访',
           'personal-health-trend-research': '健康趋势', 'weread': '阅读库/划线', 'web': '资料库/网页'}
BASE = Path.home() / 'Library/Application Support/FEEI.CN/Archives'


def seal(task, records):
    if task not in FOLDERS or not records:
        raise ValueError('归档类型或内容无效')
    temp = Path(os.environ['RUNNER_TEMP'])
    cert = temp / 'archive-recipient.pem'
    cert.write_text(os.environ['ARCHIVE_CERT'])
    payload = json.dumps(dict(task=task, run=os.environ['GITHUB_RUN_ID'], records=records),
                         ensure_ascii=False).encode()
    subprocess.run(['openssl', 'cms', '-encrypt', '-binary', '-outform', 'DER', '-aes-256-gcm',
                    '-recip', str(cert), '-keyopt', 'rsa_padding_mode:oaep', '-out', str(temp / 'archive.cms')],
                   input=payload, check=True)
    with open(os.environ['GITHUB_OUTPUT'], 'a') as stream:
        stream.write('archive=true\n')


def store(data, base, task, run):
    if task not in FOLDERS or data['task'] != task or data['run'] != run or not data['records']:
        raise ValueError('归档来源不匹配')
    directory = base / FOLDERS[task]
    directory.mkdir(parents=True, exist_ok=True, mode=0o700)
    for record in data['records']:
        body = record['body'].encode()
        if not body.strip():
            raise ValueError('空正文')
        name = hashlib.sha256(body).hexdigest()
        target = directory / (name + '.md')
        if not target.exists():
            pending = directory / (name + '.tmp')
            pending.write_bytes(body)
            pending.replace(target)
        if target.read_bytes() != body:
            raise ValueError('归档回读不一致')
    print(f"已核验 {len(data['records'])} 条私有归档")


def restore():
    os.umask(0o077)
    raw = subprocess.check_output(['/opt/homebrew/bin/openssl', 'cms', '-decrypt', '-binary',
                                   '-inform', 'DER', '-recip', str(BASE / 'recipient.pem'),
                                   '-inkey', str(BASE / 'identity.pem'), '-in',
                                   str(Path(os.environ['RUNNER_TEMP']) / 'sealed/archive.cms')])
    store(json.loads(raw), BASE, os.environ['ARCHIVE_TASK'], os.environ['GITHUB_RUN_ID'])


def highlights():
    from import_weread_latest_highlight import fetch_recent_highlights, build_issue_body
    hours = max(int(os.getenv('LOOKBACK_HOURS') or 48), int(os.getenv('OVERLAP_HOURS') or 24))
    if not 1 <= hours <= 24 * 365:
        raise ValueError('回看窗口无效')
    items = fetch_recent_highlights(int(time.time()) - hours * 3600)
    print(f'窗口内 {len(items)} 条划线')
    if items and os.getenv('DRY_RUN') != 'true':
        records = [dict(body=build_issue_body(item).rsplit('\n任务运行：https://github.com/', 1)[0].rstrip() + '\n')
                   for item in items]
        seal('weread', records)


if __name__ == '__main__':
    if sys.argv[1] == 'restore':
        restore()
    elif sys.argv[1] == 'weread':
        highlights()
    elif sys.argv[1] == 'web':
        from issue_url_delivery import format_capture
        seal('web', [dict(body=format_capture(json.loads(Path('/tmp/result.json').read_text()), os.environ['URL']))])
    else:
        raise SystemExit(2)

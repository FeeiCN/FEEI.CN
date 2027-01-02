"""Deliver a single immutable URL capture, resuming only missing comments."""
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import time
from datetime import datetime, timezone

LIMIT = 60000
ARCHIVE = '<!-- source-archive:v1 -->\n'


def digest(text):
    return hashlib.sha256(text.encode()).hexdigest()


def split_text(text, limit=LIMIT):
    """Count UTF-16 units conservatively, retaining every separator."""
    while len(text.encode('utf-16-le')) > limit * 2:
        end = len(text.encode('utf-16-le')[:limit * 2].decode('utf-16-le', errors='ignore'))
        for sep in ('\n\n', '\n', ' '):
            pos = text.rfind(sep, end // 2, end)
            if pos >= 0:
                end = pos + len(sep)
                break
        yield text[:end]
        text = text[end:]
    if text:
        yield text


def format_capture(data, url):
    text = (data.get('markdown') or '').replace('\r\n', '\n').strip()
    if data.get('status') != 'success' or not text:
        raise ValueError('没有可交付的正文')
    source = data.get('source_url') or url
    lines = ['## 来源', '', f'- 原文: {url}']
    if source != url:
        lines.append(f'- 内容来源: {source}')
    lines.extend(['', '## 内容', ''])
    if data.get('translate_error'):
        lines.append('> 翻译失败，以下为原文。\n')
    if source.startswith('https://web.archive.org/'):
        lines.append('> 内容取自 Wayback Machine 快照。\n')
    return '\n'.join(lines + [text])


def parts(url, text, captured_at):
    key = digest(url)
    version = digest(text)
    chunks = list(split_text(text))
    for index, chunk in enumerate(chunks, 1):
        tag = f'<!-- url-capture:{key}:{version}:{index}/{len(chunks)} -->'
        yield f'{tag}\n第 {index}/{len(chunks)} 段 · 抓取时间 {captured_at}\n\n{chunk}\n<!-- /url-capture -->'


def missing(url, expected, comments):
    prefix = '<!-- url-capture:' + digest(url) + ':'
    by_tag = {body.split('\n', 1)[0]: body for body in expected}
    seen = set()
    for comment in comments:
        if comment['user']['login'] != 'github-actions[bot]':
            continue
        body = comment['body'].replace('\r\n', '\n')
        if not body.startswith(prefix):
            continue
        tag = body.split('\n', 1)[0]
        if tag in seen or tag not in by_tag or body.partition('\n\n')[2] != by_tag[tag].partition('\n\n')[2]:
            raise ValueError('原评论重复、正文已变或属于另一版本，停止补发')
        seen.add(tag)
    return [body for tag, body in by_tag.items() if tag not in seen]


def api(path, data=None, method='POST'):
    args = ['gh', 'api', path]
    payload = None
    if data is not None:
        args.extend(['--method', method, '--input', '-'])
        payload = json.dumps(data)
    return json.loads(subprocess.check_output(args, text=True, input=payload, timeout=60))


def comments(path):
    pages = subprocess.check_output(['gh', 'api', '--paginate', '--slurp', path + '/comments?per_page=100'],
                                    text=True, timeout=90)
    return [item for page in json.loads(pages) for item in page]


def verify_archive(issue, items, checksum):
    if not re.fullmatch('[a-f0-9]{64}', checksum):
        raise ValueError('归档摘要格式有误')
    bodies = [c['body'].replace('\r\n', '\n').strip() for c in items
              if c['user']['login'] == issue['user']['login'] and c['body'].startswith(ARCHIVE)]
    matches = [body for body in bodies if digest(body) == checksum]
    if len(matches) != 1 or '内容过长,已截断' in matches[0]:
        raise ValueError('缺少唯一、完整的已核对归档')
    return matches[0].splitlines()[1].removeprefix('## ').strip()


def deliver(path, url, expected, items):
    remaining = missing(url, expected, items)
    for attempt in range(3):
        try:
            for body in remaining:
                api(path + '/comments', {'body': body})
            if missing(url, expected, comments(path)):
                raise ValueError('回读未找到全部分段')
            return
        except (subprocess.CalledProcessError, subprocess.TimeoutExpired):
            if attempt == 2:
                raise
            time.sleep(5 * (attempt + 1))
            remaining = missing(url, expected, comments(path))


def main():
    repo = os.environ['GITHUB_REPOSITORY']
    number = int(os.environ['ISSUE_NUMBER'])
    path = f'repos/{repo}/issues/{number}'
    issue = api(path)
    if 'pull_request' in issue or issue['user']['login'] != repo.split('/')[0]:
        raise ValueError('只处理本人创建的 Issue')
    items = comments(path)
    if sys.argv[1] == 'verify':
        title = verify_archive(issue, items, os.environ['ARCHIVE_SHA'])
        print('既有归档与核验摘要一致，补发 0 段')
        if not re.fullmatch(r'https?://\S+', issue['title']):
            return
    else:
        url = os.environ['URL']
        result = Path('/tmp/result.json')
        data = json.loads(result.read_text())
        title = (data.get('title') or '').strip()
        captured = data.get('captured_at') or datetime.fromtimestamp(result.stat().st_mtime, timezone.utc).isoformat(timespec='seconds')
        expected = list(parts(url, format_capture(data, url), captured))
        if issue['title'].strip() not in {url, title[:255].rstrip() + '…' if len(title) > 256 else title}:
            raise ValueError('标题已被修改，停止交付')
        remaining = missing(url, expected, items)
        deliver(path, url, expected, items)
        print(f'共 {len(expected)} 段，本轮补发 {len(remaining)} 段，回读完整')
        if issue['title'].strip() != url:
            return
    if title and title != issue['title'] and api(path)['title'] == issue['title']:
        api(path, {'title': title[:255].rstrip() + '…' if len(title) > 256 else title}, 'PATCH')


if __name__ == '__main__':
    main()

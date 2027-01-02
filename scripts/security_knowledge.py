"""Shared research context. Only a matching Git commit counts as integrated."""
from collections import Counter
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
from urllib.parse import urldefrag

DEFAULT = 'security-architecture-defense'
LANES = {
    DEFAULT: '架构与防御设计',
    'security-event-alerts': '事件进展，查阅安全事件动态提醒.md',
    'security-event-research': '事件复盘，查阅安全事件分析.md',
    'security-vulnerability-research': '重大漏洞，查阅重大漏洞分析.md',
    'ai-security-frontier-research': 'AI 安全，查阅 AI安全前沿研究.md',
    'security-knowledge-discovery': '新知识发现',
    'security-knowledge-integration': '跨文章联动',
    'security-knowledge-audit': '存量复查',
    'security-knowledge-evolution': '月度复盘',
}
WORKFLOW = '.github/workflows/security-research.yml'
WORKFLOWS = {WORKFLOW} | {f'.github/workflows/{key}.yml' for key in LANES}


def lane():
    ref = os.getenv('GITHUB_WORKFLOW_REF')
    if not ref:
        return DEFAULT
    path = ref.partition('@')[0].split('/', 2)[-1]
    if path == WORKFLOW:
        selected = os.environ.get('SECURITY_LANE')
        if selected not in LANES:
            raise ValueError('缺少有效的安全研究方向')
        return selected
    if path not in WORKFLOWS:
        raise ValueError('未知安全研究入口')
    return Path(path).stem


def fingerprint(result):
    files = {item['path']: item['content'].strip() for item in result.get('files', [])}
    return hashlib.sha256(json.dumps(files, sort_keys=True).encode()).hexdigest()


def record(result, out, root):
    sources = sorted({urldefrag(url)[0] for url in result['sources']})
    paths = sorted(f['path'] for f in result.get('files', []))
    key = re.match(r'\[([a-zA-Z0-9._-]{3,100})\]', result['audit']['deduplication_reason'])
    reviews = [json.loads(p.read_text()) for p in sorted((out / 'writing').glob('review-[0-9].json'))]
    rejected = [name for review in reviews for name, check in review['checks'].items() if not check['passed']]
    return {
        'fingerprint': fingerprint(result), 'lane': lane(), 'id': key[1].lower() if key else hashlib.sha256('\n'.join(sources).encode()).hexdigest(),
        'sources': [url[:500] for url in sources[:8]], 'paths': paths,
        'new': [p for p in paths if not (root / p).exists()],
        'delta': result['audit']['deduplication_reason'][:600],
        'reviews': len(reviews), 'rejected': rejected,
        'feedback': [r['summary'][:300] for r in reviews if not all(c['passed'] for c in r['checks'].values())],
    }


def context(root, records):
    log = subprocess.check_output(
        ['git', 'log', '-100', '--format=%H%x09%ct%x09%s%x09%(trailers:key=Security-Run,valueonly,separator=%x2C)',
         '--name-only', '--', 'docs/01-网络安全/01-网络空间安全'], cwd=root, text=True)
    commits = {m[2]: m[1] for m in re.finditer(r'^([a-f0-9]{40})\t\d+\t[^\n]*\t(\d+)$', log, re.M)}
    stats = Counter()
    for item in records:
        info = item.get('knowledge')
        if not info:
            continue
        info['published_commit'] = commits.get(str(item['run']))
        stats['sample'] += 1
        stats[item['status']] += 1
        stats['duplicate'] += int(item['duplicate'])
        stats['reviewed'] += int(bool(info['reviews']))
        stats['returned'] += int(bool(info['rejected']))
        if info['published_commit']:
            stats['integrated'] += 1
            stats['revision'] += int(not info['new'])
    return {'lane': lane(), 'focus': LANES[lane()], 'sample_counts': dict(stats),
            'recent_security_changes': log[:24000], 'shallow': (root / '.git/shallow').exists(),
            'coverage': '仅覆盖已读取附件和本地可见提交。缺少提交不能证明未发布，必须核对当前正文。'}

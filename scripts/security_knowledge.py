"""Shared research context. Only a matching Git commit counts as integrated."""
from collections import Counter
from datetime import date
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
    'security-event-alerts': '事件进展',
    'security-event-research': '事件复盘',
    'security-vulnerability-research': '重大漏洞',
    'ai-security-frontier-research': 'AI 安全',
    'security-knowledge-discovery': '新知识发现',
    'security-knowledge-integration': '跨文章联动',
    'security-knowledge-audit': '存量复查',
    'security-knowledge-evolution': '月度复盘',
}
METHODS = {
    'security-event-alerts': ('安全事件动态提醒', None),
    'security-event-research': ('安全事件分析', '安全事件自动选题'),
    'security-vulnerability-research': ('重大漏洞分析', '重大漏洞自动选题'),
    'ai-security-frontier-research': ('AI安全前沿研究', None),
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

# Only the unchanged bot reports in the approved historical batch are eligible.
BACKLOG = {
    1314: ('2026-12-28T08:20:35Z', 'tj-actions', '2025 年 changed-files 事件与构建环境防护'),
    1245: ('2026-12-14T15:47:26Z', 'Desjardins', 'Desjardins 共享盘客户资料保护'),
    1202: ('2026-12-07T09:54:08Z', 'CircleCI', 'CircleCI 事件与客户侧恢复'),
    888: ('2026-11-12T15:51:49Z', 'XZ', 'XZ 供应链事件与发布包审查'),
    1280: ('2026-12-21T07:50:52Z', 'Midnight Blizzard', '微软 2024 年事件，按未解决审稿意见重新核实披露范围'),
    1235: ('2026-12-12T16:28:12Z', 'Capital One', '修订 Capital One 既有复盘的影响范围、证据和成本口径'),
    884: ('2026-11-12T15:39:39Z', 'GitHub', 'GitHub 凭据泄露响应与恢复，保留历史演讲'),
}


def historical_issue(number):
    issue = json.loads(subprocess.check_output(
        ['gh', 'api', f'repos/FeeiCN/FEEI.CN/issues/{number}'], text=True, timeout=30))
    if (issue['number'] == number and 'pull_request' not in issue and issue['state'] == 'open'
            and issue['user']['login'] == 'github-actions[bot]' and issue['comments'] == 0
            and issue['updated_at'] == BACKLOG[number][0]):
        return re.sub(r'<!--.*?-->', '', issue['body'], flags=re.S).strip()


def pending_issue(repo, records, day):
    if repo != 'FeeiCN/FEEI.CN' or lane() != 'security-knowledge-integration':
        return
    recent = [r.get('knowledge', {}).get('historical_issue') for r in records]
    # A failed model call can leave no progress artifact. Rotate even on those days.
    order = list(BACKLOG)
    start = (day - date(2027, 1, 1)).days % len(order)
    order = order[start:] + order[:start]
    for number in sorted(order, key=lambda n: -recent.index(n) if n in recent else -len(recent)-1):
        body = historical_issue(number)
        if body:
            return {'number': number, 'topic': BACKLOG[number][2], 'report': body}


def check_historical_target(number, files, baseline):
    if type(number) is not int or number not in BACKLOG:
        raise ValueError('未授权的历史议题')
    for path, text in files.items():
        if number == 1235:
            eligible = path.endswith('/2019-CapitalOne云数据泄露事件分析.md') and baseline[path] is not None
        else:
            chapter = '/02-风险发现治理/' if number == 884 else '/01-历史攻击事件/'
            eligible = chapter in path and baseline[path] is None
        if eligible and BACKLOG[number][1].lower() in text.lower():
            return
    raise ValueError('审定稿与历史议题的目标或主题不匹配')

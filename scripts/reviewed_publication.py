"""Bind public proposals to their review, enforce scope again before each write."""
from datetime import datetime
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
from zoneinfo import ZoneInfo

import conversation as core
import continuous_improvement as goals
import defense_publication as defense
import issue_conversation as delivery

AI = 'ai-coding-rd-efficiency'
GOV = 'knowledge-base-governance'
PUBLIC = goals.SHARED | {GOV, 'personal-research'}
RECORDS = goals.SKILLS.parent / '研究记录'
AI_ROOT = 'docs/01-网络安全/01-网络空间安全/04-软件工程/01-人工智能/'
TITLES = {'decision-support': '个人决策支持', 'site-improvement': '外部实践研究',
          'personal-research': '个人研究', 'agent-improvement': 'Agent 持续优化',
          'site-experience': '站点体验优化', GOV: '知识库治理'}
ROOT = Path(__file__).resolve().parents[1]


def history(root, task, repo):
    if task not in TITLES:
        return []
    rows = []
    for path in sorted((root / RECORDS).glob(task + '-*.md'), reverse=True):
        text = path.read_text()
        header, _, body = text.partition('\n---\n')
        stamp = re.search(r'^published_at: (\d{4}-\d\d-\d\d)$', header, re.M)
        if stamp:
            rows.append(dict(title=path.stem, body=body, created_at=stamp[1], updated_at=stamp[1],
                             html_url=f'https://github.com/{repo}/blob/main/{RECORDS}/{path.name}', comments=[]))
    return rows


def record(task, report, meta, digest):
    report = re.sub(r'\]\(<(https?://[^<>\s]+)>\)', r'](\1)', report)
    day = datetime.fromisoformat(meta['prepared_at']).astimezone(ZoneInfo('Asia/Shanghai')).date()
    slug = f'{task}-{day}-{digest[:10]}'
    title = TITLES[task]
    text = (f'---\nslug: /{slug}\ntitle: {title} · {day}\nicon: code-icon\n'
            f'description: {day} 的{title}，记录核验依据、结论与适用范围。\npublished_at: {day}\n---\n\n'
            f'<!-- report-sha256:{digest} -->\n\n{report.strip()}\n')
    return {str(RECORDS / (slug + '.md')): text}


def css_shape(text):
    return re.sub(r'(?m)^(\s*(?:line-height|font-size|gap|padding|margin|letter-spacing):\s*)'
                  r'\d+(?:\.\d+)?(?:px|rem|em)?(\s*;\s*)$', r'\1#\2', text)


def safe(task, files, root):
    if task not in PUBLIC or not 1 <= len(files) <= 3:
        return False
    for name, text in files.items():
        path = core.target_path(root, name)
        if not name.startswith(('src/', 'docs/')):
            return False
        if (len(text.encode()) > 250000 or re.search(
                r'(?i)-----BEGIN [^-]*PRIVATE KEY|\b(?:github_pat_|gh[pousr]_|sk-)[\w-]{16,}|'
                r'\b(?:javascript|vbscript|data)\s*:|@include|^(?:import|export)\s', text, re.M)):
            return False
        if not path.exists():
            if (task not in TITLES or path.parent != root / RECORDS or len(files) != 1
                    or not re.fullmatch(task + r'-\d{4}-\d\d-\d\d-[a-f0-9]{10}\.md', path.name)):
                return False
            header, sep, body = text.partition('\n---\n')
            if not sep or not re.fullmatch(
                    r'---\nslug: /' + re.escape(path.stem) + r'\ntitle: [^\n]+\nicon: code-icon\ndescription: [^\n]+\npublished_at: \d{4}-\d\d-\d\d', header):
                return False
            if not re.match(r'^\s*<!-- report-sha256:[a-f0-9]{64} -->', body):
                return False
            old = ''
            body = body.split('-->', 1)[1]
        else:
            original = path.read_text()
            if text == original:
                return False
            if task == 'site-experience':
                if not (name.startswith('src/') and name.endswith('.css') and css_shape(text) == css_shape(original)):
                    return False
                continue
            if not name.startswith('docs/') or not name.endswith('.md'):
                return False
            front, sep, body = text.partition('\n---\n')
            previous, _, old = original.partition('\n---\n')
            if not sep or front != previous or '演讲' in front or 'mdx:' in front:
                return False
            if task == AI:
                if not name.startswith(AI_ROOT):
                    return False
            elif task == GOV:
                link = r'(\]\()/(?!/)[a-z0-9/-]+(\))'
                if '/SKILL/' in name or re.sub(link, r'\1\2', old) != re.sub(link, r'\1\2', body):
                    return False
            elif task == 'agent-improvement':
                if path.parent != root / goals.SKILLS or path.stem not in {
                        '经验检索与应用', '知识库治理', '站点体验优化', '个人决策支持', 'AI编程与研发提效', '安全架构与防御研究'}:
                    return False
                if re.findall(r'<!-- task-prompt:.*?<!-- task-prompt:[^>]+:end -->', old, re.S) != re.findall(
                        r'<!-- task-prompt:.*?<!-- task-prompt:[^>]+:end -->', body, re.S):
                    return False
            else:
                return False
            if not set(re.findall(r'^#{1,6} .+$', old, re.M)).issubset(body.splitlines()):
                return False
        if defense.embeds(body) != defense.embeds(old) or any(
                line not in old.splitlines() for line in body.splitlines() if '{' in line or '}' in line):
            return False
    return True


def seal(task, result, meta, digest, out, root):
    from scheduled_issue_review import draft_contents
    if task == AI:
        from run_automation_task import review_ready, MAX_REVISIONS
        writing = out / 'writing'
        goal = json.loads((writing / 'goal.json').read_text())
        index = goal['selected_version']
        candidate = json.loads((writing / f'draft-{index}.json').read_text()) if type(index) is int and 0 <= index <= MAX_REVISIONS else {}
        if (goal['state'] != 'ready' or goal['task_id'] != AI or type(index) != int or not 0 <= index <= MAX_REVISIONS
                or {**candidate, 'audit': result['audit']} != result
                or not review_ready(json.loads((writing / f'review-{index}.json').read_text()), candidate, AI)):
            raise ValueError('稿件版本未通过审稿')
    elif task in goals.GOALS:
        if (Path(os.environ['RUNNER_TEMP']) / 'review.sha256').read_text() != core.digest(result):
            raise ValueError('复核版本不一致')
    files = core.files_mapping(result.get('files', []))
    if task == GOV:
        files = draft_contents(result['report_markdown'])
    if not files and task in TITLES:
        files = record(task, result['report_markdown'], meta, digest)
    if not safe(task, files, root):
        return False
    base = meta['commit']
    if defense.git(root, 'rev-parse', 'HEAD') != base:
        raise ValueError('执行版本变化')
    draft = core.draft_version(task, [dict(path=k, content=v) for k, v in files.items()],
                               core.git_baselines(base, files, root), base)
    folder = Path(os.environ['RUNNER_TEMP']) / 'reviewed'
    folder.mkdir(exist_ok=True)
    payload = json.dumps(dict(task=task, run=os.environ['GITHUB_RUN_ID'], draft=draft)).encode()
    (folder / 'draft.json').write_bytes(payload)
    with open(os.environ['GITHUB_OUTPUT'], 'a') as stream:
        stream.write('publication=' + hashlib.sha256(payload).hexdigest() + '\n')
    return True


def run(mode, root, directory):
    base = defense.git(root, 'rev-parse', 'HEAD')
    payload = (directory / 'draft.json').read_bytes()
    if (os.environ['GITHUB_REF'] != 'refs/heads/main' or hashlib.sha256(payload).hexdigest() != os.environ['PUBLICATION']
            or defense.git(root, 'status', '--porcelain') or mode not in ('verify', 'publish')):
        raise ValueError('交接摘要、工作区或来源异常')
    envelope = json.loads(payload)
    task = envelope['task']
    draft = core.validate_draft(task, envelope['draft'])
    files = core.files_mapping(draft['files'])
    if envelope['run'] != os.environ['GITHUB_RUN_ID'] or not safe(task, files, root):
        raise ValueError('不在本轮自动发布范围')
    delivery.apply_files({}, draft, root)
    delivery.verify_written(draft, root)
    defense.git(root, '--literal-pathspecs', 'add', '--', *files)
    defense.git(root, 'diff', '--cached', '--check')
    if set(defense.git(root, 'diff', '--cached', '--name-only', '-z').strip('\0').split('\0')) != set(files):
        raise ValueError('暂存范围不一致')
    if mode == 'verify':
        if task == AI:
            subprocess.run(['node', 'scripts/test_ai_navigation.mjs'], cwd=root, check=True)
        delivery.build(root, directory)
        delivery.verify_written(draft, root)
        with open(os.environ['GITHUB_OUTPUT'], 'a') as stream:
            stream.write(f'base={base}\n')
        return
    if base != os.environ['CHECKED_BASE']:
        raise ValueError('验证基线已变化')
    defense.git(root, '-c', 'user.name=github-actions[bot]', '-c',
                'user.email=41898282+github-actions[bot]@users.noreply.github.com',
                'commit', '-m', '更新' + TITLES.get(task, 'AI 编程与研发提效'),
                '-m', 'Research-Run: ' + envelope['run'])
    if defense.push_reviewed(root, base, draft):
        print('已入库', defense.git(root, 'rev-parse', 'HEAD'))


if __name__ == '__main__':
    run(sys.argv[1], ROOT, Path(os.environ['RUNNER_TEMP']) / 'reviewed')

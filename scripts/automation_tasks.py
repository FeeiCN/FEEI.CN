#!/usr/bin/env python3
"""Read documented automation prompts and validate/deliver actual run results."""
import argparse
import hashlib
from ipaddress import ip_address
import json
import os
from pathlib import Path
import re
import subprocess
import sys
from datetime import date, datetime, timedelta, timezone
from concurrent.futures import ThreadPoolExecutor
import gzip
from urllib.error import HTTPError, URLError
from urllib.parse import quote, unquote, urlparse
from urllib.request import Request, urlopen
from zoneinfo import ZoneInfo

import yaml
import task_registry
import private_archive
import reviewed_publication as publication
import prompt_audit
from prompt_parts import SKILLS, START, END, fragment
import personal_research
import continuous_improvement as goals
import defense_publication as defense
import security_knowledge as knowledge

ROOT = Path(__file__).resolve().parents[1]
BACKSTAGE = SKILLS.parent
COMMON = SKILLS / '自动化执行约定.md'
WRITING_TASKS = {'security-event-research', 'ai-security-frontier-research',
                 'ai-coding-rd-efficiency', defense.TASK}
RESEARCH_MIN_SOURCES = 2
RESEARCH = WRITING_TASKS | {'hk-ipo-alerts'}
REVIEW = RESEARCH | {'knowledge-base-governance'}
PERSONAL = {'personal-health-trend-research'}
READING = {'daily-reading-selection', 'weekly-reading-review'}
ONLINE_RESEARCH = REVIEW | goals.NEW | READING | {'personal-health-trend-research', personal_research.TASK}
SCHEMA = {
    'type': 'object', 'additionalProperties': False,
    'properties': {
        'status': {'type': 'string', 'enum': ['completed', 'no_update', 'blocked']},
        'report_markdown': {'type': 'string'},
        'sources': {'type': 'array', 'items': {'type': 'string'}},
        'artifacts': {'type': 'array', 'items': {'type': 'string'}},
        'audit': {
            'type': 'object', 'additionalProperties': False,
            'properties': {key: {'type': 'string'} for key in ['summary', 'data_cutoff', 'deduplication_reason']},
            'required': ['summary', 'data_cutoff', 'deduplication_reason'],
        },
    },
    'required': ['status', 'report_markdown', 'sources', 'artifacts', 'audit'],
}


def goal_schema():
    from conversation import FILE_SCHEMA
    return {**SCHEMA, 'required': [*SCHEMA['required'], 'files'],
            'properties': {**SCHEMA['properties'], 'files': {'type': 'array', 'items': FILE_SCHEMA}}}


def gh(*args):
    return subprocess.check_output(['gh', *args], text=True, stderr=subprocess.PIPE)


def tasks():
    return task_registry.tasks(ROOT)


def prompt(path, *, section=None, initial=False):
    path = Path(path)
    if path.is_absolute() or '..' in path.parts or not path.is_relative_to(BACKSTAGE):
        raise ValueError('提示词必须位于网站幕后目录')
    content = (ROOT / path).read_text()
    if initial and '<!-- task-prompt:initial:' in content:
        section = 'initial'
    if section is None and path != COMMON and path.is_relative_to(BACKSTAGE / 'SKILL') and path.suffix == '.md':
        if re.match(r'\A---[ \t]*(?:\n|$)', content):
            front_matter = re.match(r'\A---[ \t]*\n.*?\n---[ \t]*(?:\n|$)', content, re.S)
            if not front_matter:
                raise ValueError(f'{path}: SKILL front matter 未闭合')
            content = content[front_matter.end():]
        body = content.strip()
    else:
        return fragment(path, content, section)
    if not body:
        raise ValueError(f'{path}: 提示词为空')
    return body


def research_sources():
    return (f'任务结果为 completed 时，sources 至少包含 {RESEARCH_MIN_SOURCES} 个本轮实际核验的不同 URL。'
            '同一 URL 不重复计数，不用转载凑数。确实无法核足时返回 blocked 并说明缺口。')


def heading(body, title):
    sections = re.split(r'(?m)^## ', body)[1:]
    matches = [part.partition('\n')[2].strip() for part in sections if part.partition('\n')[0] == title]
    if len(matches) != 1 or not matches[0]:
        raise ValueError(f'章节缺失、为空或重复：{title}')
    return f'## {title}\n\n{matches[0]}'


def skill(name):
    return prompt(COMMON.parent / f'{name}.md')


def writing_quality():
    return '\n\n'.join([heading(skill('通用写作'), '写作原则'), heading(skill('去AI味'), '日常自检')])


def historical_prompt():
    return prompt(SKILLS / '安全知识自动更新与审稿.md', section='historical')


def security_prompt(lane, *, draft):
    guide = skill('安全知识自动更新与审稿')
    parts = [f'本轮唯一研究方向为{knowledge.LANES[lane]}。']
    if lane == knowledge.DEFAULT:
        if draft:
            parts.append(heading(guide, '架构研究记录'))
    else:
        rows = [line for line in heading(guide, '安全知识的发现与更新').splitlines()
                if f'`{lane}`' in line]
        if len(rows) != 1:
            raise ValueError(f'{lane} 的研究要求缺失或重复')
        if draft:
            instruction = rows[0].partition(f'`{lane}`')[2].strip(' |')
            if not instruction:
                raise ValueError(f'{lane} 缺少研究要求')
            parts.append(instruction)
    method, selection = knowledge.METHODS.get(lane, ('安全架构与防御研究', None))
    if not draft:
        section = '完成检查' if lane == 'security-event-alerts' else '成稿自检'
        if lane.startswith('security-knowledge-'):
            parts.append(prompt(SKILLS / '安全知识自动更新与审稿.md', section='review-' + lane))
        else:
            parts.append(heading(skill(method), section))
    else:
        if lane == 'ai-security-frontier-research':
            parts.append(heading(guide, 'AI 安全研究记录'))
        if lane in knowledge.METHODS:
            body = skill(method)
            if lane == 'security-event-alerts':
                body = body.split('## 交互请求中的提醒格式')[0].strip() + '\n\n' + heading(body, '完成检查')
            parts.append(body)
        if selection:
            parts.append(skill(selection))
        parts.append(heading(guide, '自动融入安全建设文章'))
    return '\n\n'.join(parts)


def task_prompt(t, *, lane=knowledge.DEFAULT):
    task, delivery = t['id'], t['delivery']
    sections = [delivery, 'personal-research'] if task == personal_research.TASK else ['investigate', delivery, 'result']
    if task in READING:
        sections.append('reading')
    if task == 'daily-reading-selection':
        sections.append('selection-credit')
    if task in WRITING_TASKS:
        sections.append('writing')
        if delivery == 'issue':
            sections.append('issue-writing')
    parts = [prompt(COMMON)]
    if task in ONLINE_RESEARCH:
        if task in PERSONAL or task == 'weekly-reading-review':
            sections.append(task)
        else:
            parts.append(prompt(COMMON, section='online-research'))
            if task != personal_research.TASK:
                sections.append('research-audit')
        if task != personal_research.TASK:
            sections.append('audit')
            if task not in WRITING_TASKS:
                sections.append('report')
    if delivery in ('reviewed', 'security-docs') and task != personal_research.TASK:
        sections.append('public-summary')
    parts.extend(prompt(COMMON, section=name) for name in sections)
    if task in RESEARCH:
        parts.append(research_sources())
    if task == defense.TASK:
        path = t['prompt_source']
        parts.append(prompt(path, section='principle'))
        if lane == knowledge.DEFAULT:
            source = prompt(path)
            parts.extend(heading(source, title) for title in ('选题与研究', '建设方法怎么写', '方案取舍', '成稿自检'))
        parts.append(security_prompt(lane, draft=True))
    else:
        parts.append(prompt(t['prompt_source'], initial=True))
    return '\n\n'.join(parts) + goals.instructions(task, prompt)


def runtime_inputs(task, lane):
    if task == personal_research.TASK:
        for name in ('baseline', 'forecast', 'boundary-trial'):
            yield 'research', name, personal_research.stage(name)
        return
    if task not in goals.GOALS:
        return
    target = goals.target(task, prompt)
    if task in WRITING_TASKS:
        from run_automation_task import review_input, revision_input
        yield 'draft', '初稿目标', goals.objective(target, 'draft')
        yield 'review', '首次审稿', review_input(0, '<稿件哈希>')
        yield 'review', '再次审稿', review_input(1, '<稿件哈希>', 0, 0)
        yield 'revise', '退修目标和意见', goals.objective(target, 'revise-1') + revision_input(
            0, 0, '<发布检查意见>' if task == defense.TASK else '')
        if lane == 'security-knowledge-integration':
            for phase in ('draft', 'review', 'revise'):
                yield phase, '历史议题', historical_prompt()
    else:
        yield 'improve', '首次目标', goals.objective(target, 'improve')
        retry = goals.objective(target, 'improve', 2)
        yield 'improve', '格式退回', retry + goals.correction('<候选>', code='<错误码>')
        yield 'improve', '内容退回', retry + goals.correction('<候选>', evidence='<复核意见>')
        yield 'goal-review', '候选复核', goals.review_input('<候选哈希>', '<候选>')


def prompt_routes(t):
    """Assemble the static inputs with the same loaders used by prepare and execute."""
    task = t['id']
    lanes = knowledge.LANES if task == defense.TASK else [task]
    for lane in lanes:
        base = task_prompt(t, lane=lane)
        if task in WRITING_TASKS:
            from run_automation_task import writing_instructions
            stages = writing_instructions(task, base, lane=lane)
            quality = writing_quality()
            for phase, body in stages.items():
                if body.count(quality) != int(phase != 'review'):
                    raise ValueError(f'{lane}/{phase} 写作自检缺失或重复')
        elif task == personal_research.TASK:
            stages = {name: personal_research.stage(name) for name in personal_research.STAGES}
            stages['research'] = base + '\n' + stages['research']
        elif task in goals.GOALS:
            stages = {'improve': base, 'goal-review': goal_review(task)}
        else:
            stages = {'task': base}
        if lane == 'security-knowledge-integration':
            stages['historical (条件追加)'] = historical_prompt()
        for phase, body in stages.items():
            prompt_audit.validate(lane, phase, body, ROOT / SKILLS)
        for phase, label, extra in runtime_inputs(task, lane):
            prompt_audit.validate(lane, phase, stages[phase] + '\n' + extra, ROOT / SKILLS)
        yield lane, stages


def goal_review(task):
    return goals.instructions(task, prompt, review=True).strip()


def check_lanes():
    data = yaml.safe_load((ROOT / knowledge.WORKFLOW).read_text())
    trigger = data.get('on', data.get(True))
    options = trigger['workflow_dispatch']['inputs']['lane']['options']
    routes = next(step['run'] for step in data['jobs']['route']['steps'] if step.get('id') == 'select')
    pairs = re.findall(r'"([^"]+)"\|([a-z-]+)\)\s+lane=([a-z-]+);', routes)
    if (sorted(options) != sorted(knowledge.LANES)
            or sorted(lane for _, lane, _ in pairs) != sorted(options)
            or any(lane != target for _, lane, target in pairs)
            or sorted(cron for cron, _, _ in pairs) != sorted(row['cron'] for row in trigger['schedule'])):
        raise ValueError('安全研究定时、手动与脚本方向不一致')


def show_prompts(selected, show, *, snapshot=False, compare=None):
    if snapshot:
        sizes = {lane: {phase: len(body) for phase, body in stages.items()}
                 for t in tasks() for lane, stages in prompt_routes(t)
                 if not selected or selected in (t['id'], lane)}
        if not sizes:
            raise ValueError('没有匹配的任务或研究方向')
        print(json.dumps(sizes, ensure_ascii=False, indent=2))
        return
    previous = json.loads(compare.read_text()) if compare else None
    workflow = yaml.safe_load((ROOT / '.github/workflows/automation-task.yml').read_text())
    model = next(step['env']['OPENAI_MODEL'] for job in workflow['jobs'].values()
                 for step in job['steps'] if 'OPENAI_MODEL' in step.get('env', {}))
    print(f'主模型 {model}。以下字符数仅统计静态指令，条件片段单列。')
    if not selected:
        index = (ROOT / 'AGENTS.md').read_text()
        unlisted = sorted(p.stem for p in (ROOT / SKILLS).glob('*.md') if f'`{p.stem}`' not in index)
        print('AGENTS.md 未索引的专项文档 ' + ('、'.join(unlisted) or '无'))
    count = 0
    for t in tasks():
        for lane, stages in prompt_routes(t):
            if selected and selected not in (t['id'], lane):
                continue
            count += 1
            names = [COMMON.stem, Path(t['prompt_source']).stem]
            if t['id'] in goals.GOALS:
                names.extend(['长期目标', '持续优化执行约定'])
            if t['id'] == defense.TASK:
                names.append('安全知识自动更新与审稿')
                names.extend(name for name in knowledge.METHODS.get(lane, ()) if name)
            if t['id'] in WRITING_TASKS:
                names.extend(['通用写作', '去AI味'])
            print(f"\n{lane} · {t['workflow']} → {t['delivery']}\n" + ' / '.join(names))
            if t['id'] == personal_research.TASK:
                print('  手动反证另选模型，定时反证沿用主模型。')
            for phase, body in stages.items():
                change = prompt_audit.delta(previous, lane, phase, len(body))
                print(f'  {phase}  {len(body)} 字符{change}')
                if show:
                    print(body)
            if previous is not None:
                for removed in previous.get(lane, {}).keys() - stages.keys():
                    print(f'  {removed}（已移除）')
            if show:
                for phase, label, extra in runtime_inputs(t['id'], lane):
                    print(f'  {phase} · {label}（运行时追加示例）\n{extra}')
    if not count:
        raise ValueError('没有匹配的任务或研究方向')


def channel(task):
    if task == defense.TASK:
        return defense.DELIVERY
    if task in private_archive.PRIVATE:
        return 'private'
    return 'reviewed' if task in publication.PUBLIC else 'issue'


def check():
    entries = tasks()
    if not entries or len({t['id'] for t in entries}) != len(entries):
        raise ValueError('任务 ID 为空或重复')
    if any(t['id'] in goals.GOALS for t in entries):
        if not goals.GOALS.issubset(t['id'] for t in entries):
            raise ValueError('长期目标缺少对应任务')
        check_lanes()
    route_count = 0
    for t in entries:
        if t['id'] in {'daily-personal-record', 'update-weight-wallpaper'}:
            raise ValueError('已停用的任务不能注册')
        if not isinstance(t['id'], str) or not re.fullmatch(r'[a-z][a-z0-9-]*', t['id']):
            raise ValueError('任务 ID 格式无效')
        if not isinstance(t['prompt_source'], str) or not t['prompt_source']:
            raise ValueError(f"{t['id']}: 缺少提示词路径")
        if t['delivery'] != channel(t['id']):
            raise ValueError(f"{t['id']}: 无效的交付类型")
        try:
            route_count += sum(1 for _ in prompt_routes(t))
        except (ValueError, OSError) as error:
            raise ValueError(f"{t['workflow']}: {t['prompt_source']}: {error}") from error
        variable = 'AUTOMATION_' + t['id'].upper().replace('-', '_')
        allowed = ["${{ vars." + variable + " == 'true' }}"]
        if t['id'] == defense.TASK:
            if t['workflow'] != knowledge.WORKFLOW:
                raise ValueError('自动入库只能由安全研究工作流调用')
            allowed = ["needs.route.outputs.lane != ''"]
        if t['id'] in goals.SHARED:
            if t['workflow'] != goals.WORKFLOW or len(t['schedule']) != 1:
                raise ValueError('持续优化调度必须唯一')
            allowed = ["${{ vars." + variable + " == 'true' && github.ref == 'refs/heads/main' && "
                       f"(github.event.schedule == '{t['schedule'][0]}' || "
                       f"(github.event_name == 'workflow_dispatch' && github.actor == github.repository_owner && inputs.goal == '{t['id']}')) " + "}}"]
        if t['condition'] not in allowed:
            raise ValueError(f"{t['id']}: 缺少对应的启用开关")
        if not t['schedule'] or not t['manual']:
            raise ValueError(f"{t['id']}: 缺少定时或手动触发入口")
    print(f'通过：{len(entries)} 项任务、{route_count} 条提示词路径和启用开关有效')


def destination(t):
    if t.get('id') == defense.TASK:
        if t['delivery'] != defense.DELIVERY:
            raise ValueError('安全架构与防御创新必须独立验证后交付')
    elif t['delivery'] != channel(t.get('id')):
        raise ValueError('任务交付渠道不一致')
    return os.environ['GITHUB_REPOSITORY']


def collect_personal_data(t, out):
    today = datetime.now(ZoneInfo('Asia/Shanghai')).date()
    if t['id'] == 'daily-personal-record' and os.environ.get('PERSONAL_DATE'):
        today = datetime.fromisoformat(os.environ['PERSONAL_DATE']).date()
    if t['id'] == 'update-weight-wallpaper':
        first = today.replace(month=1, day=1)
    elif t['id'] == 'personal-health-trend-research':
        first = today - timedelta(days=90)
    else:
        first = today - timedelta(days=7)
    dates = [first + timedelta(days=i) for i in range((today - first).days + 1)]
    folder = out / 'health'
    folder.mkdir()

    def fetch(date):
        relative = date.strftime('%Y/%m/%d.json')
        url = 'https://feei.cn/data/health/' + relative
        try:
            with urlopen(Request(url, headers={'User-Agent': 'FEEI-automation/1.0'}), timeout=30) as response:
                data = response.read(2_000_001)
            if len(data) > 2_000_000:
                return {'date': date.isoformat(), 'error': 'daily_index_too_large'}
            if data[:2] == b'\x1f\x8b':
                data = gzip.decompress(data)
            value = json.loads(data)
            if value.get('date') != date.isoformat() or value.get('version') != 5:
                return {'date': date.isoformat(), 'error': 'unsupported_or_mismatched_daily_index'}
            local = folder / f'{date.isoformat()}.json'
            local.write_text(json.dumps(value, ensure_ascii=False))
            return {'date': date.isoformat(), 'source': url, 'local': str(local.relative_to(ROOT)),
                    'sha256': hashlib.sha256(data).hexdigest()}
        except HTTPError as e:
            return {'date': date.isoformat(), 'error': f'HTTP_{e.code}'}
        except (URLError, OSError, ValueError):
            return {'date': date.isoformat(), 'error': 'network_or_json_error'}

    with ThreadPoolExecutor(max_workers=6) as pool:
        records = list(pool.map(fetch, dates))
    missing_months = sorted({r['date'][:7] for r in records if 'error' in r})
    for month in missing_months:
        url = f"https://feei.cn/data/health/{month.replace('-', '/')}.json"
        try:
            with urlopen(Request(url, headers={'User-Agent': 'FEEI-automation/1.0'}), timeout=30) as response:
                raw = response.read(20_000_001)
            if len(raw) > 20_000_000:
                continue
            if raw[:2] == b'\x1f\x8b':
                raw = gzip.decompress(raw)
            value = json.loads(raw)
            if not isinstance(value.get('data', {}).get('healthMetrics', {}).get('metrics'), list):
                continue  # Generated month caches are not an original measurement source.
            local = folder / f'{month}-legacy.json'
            local.write_bytes(raw)
            records.append({'month': month, 'format': 'legacy_original', 'source': url,
                            'local': str(local.relative_to(ROOT)), 'sha256': hashlib.sha256(raw).hexdigest()})
        except (HTTPError, URLError, OSError, ValueError, AttributeError):
            continue
    if t['id'] in {'daily-personal-record', 'personal-health-trend-research'}:
        from sleep_score_storage import validate_record

        def fetch_score(day):
            url = 'https://feei.cn/data/sleep-score/' + day.strftime('%Y/%m/%d.json')
            try:
                with urlopen(Request(url, headers={'User-Agent': 'FEEI-automation/1.0'}), timeout=30) as response:
                    raw = response.read(250_001)
                if len(raw) > 250_000:
                    raise ValueError('sleep_score_too_large')
                value = json.loads(raw)
                validate_record(value)
                if value['date'] != day.isoformat():
                    raise ValueError('sleep_score_date_mismatch')
                local = out / ('sleep-score-' + day.isoformat() + '.json')
                local.write_text(json.dumps(value, ensure_ascii=False))
                return {'date': day.isoformat(), 'kind': 'sleep_score', 'source': url,
                        'local': str(local.relative_to(ROOT)), 'sha256': hashlib.sha256(raw).hexdigest()}
            except (HTTPError, URLError, OSError, ValueError, KeyError, TypeError):
                return {'date': day.isoformat(), 'kind': 'sleep_score', 'source': url, 'error': 'network_or_invalid_sleep_score'}

        with ThreadPoolExecutor(max_workers=6) as pool:
            records.extend(pool.map(fetch_score, dates))
    if t['id'] == 'daily-personal-record':
        for relative in [f'reading/{today.year}.json', f'reading/weeks/{today.year}.json']:
            url = 'https://feei.cn/data/' + relative
            try:
                with urlopen(url, timeout=30) as response:
                    raw = response.read(10_000_001)
                if len(raw) > 10_000_000:
                    continue
                value = json.loads(raw)
                local = out / relative.replace('/', '-')
                local.write_text(json.dumps(value, ensure_ascii=False))
                records.append({'source': url, 'local': str(local.relative_to(ROOT)),
                                'sha256': hashlib.sha256(raw).hexdigest()})
            except (HTTPError, URLError, OSError, ValueError):
                records.append({'source': url, 'error': 'network_or_json_error'})
    (out / 'personal-data-index.json').write_text(json.dumps(records, ensure_ascii=False, indent=2))


def prepare(t, out):
    out.mkdir(parents=True, exist_ok=True)
    repo = destination(t)
    from scheduled_issue_review import read_task_history, related_task_history
    source = knowledge.lane() if t['id'] == defense.TASK else t['id']
    history = read_task_history(repo, source)
    related = related_task_history(repo, t['id'])
    previous = history['issues']
    if t.get('delivery') == 'reviewed':
        previous = publication.history(ROOT, t['id'], repo) + previous
    history_scope = history['scope']
    context = {
        'time_utc': datetime.now(timezone.utc).isoformat(),
        'timezone': 'Asia/Shanghai',
        'repository_root': str(ROOT),
        'schedule_timezone': 'UTC',
        'task_id': t['id'], 'schedule': t['schedule'],
        'history': [{'url': i['html_url'], 'title': i['title'], 'updated_at': i['updated_at']}
                    for i in previous],
        'history_scope': history_scope,
        'history_bodies': 'output/history.json',
        'history_comments_scope': history['comments_scope'],
        'history_errors': history['errors'],
        'schedule_check': json.loads((out / 'schedule-check.json').read_text()) if (out / 'schedule-check.json').exists() else None,
    }
    commit = subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=ROOT, text=True).strip()
    if t['id'] in goals.GOALS:
        context['source_base'] = f'https://github.com/{repo}/blob/{commit}/'
        context['goal_progress'] = goals.history(repo, t)
        if t['id'] == defense.TASK:
            context['security'] = knowledge.context(ROOT, context['goal_progress'])
            day = datetime.fromisoformat(context['time_utc']).astimezone(ZoneInfo('Asia/Shanghai')).date()
            pending = knowledge.pending_issue(repo, context['goal_progress'], day)
            if pending:
                (out / 'historical-issue.json').write_text(json.dumps(pending, ensure_ascii=False))
                context['security']['historical_issue'] = pending['number']
            context['schedule'] = [item for item in t['schedule']
                                   if item == (context['schedule_check'] or {}).get('trigger_schedule')]
    if t['id'] == 'site-improvement':
        slot = (context['schedule_check'] or {}).get('slot') or context['time_utc']
        day = datetime.fromisoformat(slot).astimezone(ZoneInfo(context['timezone'])).date()
        cycle, week = divmod(max(0, (day - date(2027, 1, 3)).days // 7), 5)
        context.update(research_week=week + 1, research_cycle=cycle + 1)
        context['related_proposals'] = {}
        for peer in ('site-experience', 'knowledge-base-governance', 'agent-improvement',
                     'decision-support', 'ai-coding-rd-efficiency'):
            history = read_task_history(repo, peer, comment_limit=0)
            context['related_proposals'][peer] = {
                'scope': history['scope'], 'errors': history['errors'],
                'recent': [{k: item[k] for k in ('title', 'html_url', 'state', 'updated_at')}
                           for item in history['issues'][:10]],
            }
    if t['id'] == personal_research.TASK:
        context['research'] = personal_research.plan(context['time_utc'], previous)
    elif t['id'] != 'decision-support':
        context['repository_activity'] = subprocess.check_output(
            ['git', 'log', '-25', '--format=%h %aI %s'], cwd=ROOT, text=True)
    if t['id'] in PERSONAL:
        context['personal_data_index'] = 'output/personal-data-index.json'
    if t['id'] in READING:
        context['related_task_history'] = 'output/related-history.json'
        context['history_search_urls'] = {
            task_id: f'https://github.com/{repo}/issues?q=' + quote(f'is:issue in:body "automation-task:{task_id}"')
            for task_id in [t['id'], *related]
        }
        context['reading_evidence_boundary'] = '推荐不等于读过；仅本人原话或明确证据支持理解与应用，机器人文字不能作为本人事实。'
        (out / 'related-history.json').write_text(json.dumps(related, ensure_ascii=False, indent=2))
    (out / 'context.md').write_text(json.dumps(context, ensure_ascii=False, indent=2))
    (out / 'history.json').write_text(json.dumps(previous, ensure_ascii=False))
    text = task_prompt(t, lane=source)
    (out / 'prompt.md').write_text(text)
    meta = {
        'task_id': t['id'], 'prompt_source': t['prompt_source'],
        'prompt_sha256': hashlib.sha256(text.encode()).hexdigest(),
        'commit': commit,
        'trigger_commit': os.environ.get('GITHUB_SHA', ''),
        'run_url': f"https://github.com/{os.environ['GITHUB_REPOSITORY']}/actions/runs/{os.environ['GITHUB_RUN_ID']}",
        'delivery_repository': repo, 'prepared_at': context['time_utc'],
        'schedule_check': json.loads((out / 'schedule-check.json').read_text()) if (out / 'schedule-check.json').exists() else None,
        'history_scope': history_scope, 'history_count': len(previous),
        'report_fingerprints': [digest for issue in previous for digest in
                                re.findall(r'<!-- report-sha256:([a-f0-9]{64}) -->', issue.get('body') or '')],
    }
    if t['id'] == defense.TASK:
        meta['historical_issue'] = context['security'].get('historical_issue')
        meta['published_fingerprints'] = [
            record['knowledge']['fingerprint'] for record in context['goal_progress']
            if record.get('knowledge', {}).get('published_commit')]
    (out / 'metadata.json').write_text(json.dumps(meta, ensure_ascii=False, indent=2))
    if t['id'] in goals.GOALS and os.environ.get('GITHUB_ACTIONS') == 'true':
        (Path(os.environ['RUNNER_TEMP']) / 'goal-input.json').write_text(json.dumps(meta))
    if t['id'] in PERSONAL:
        collect_personal_data(t, out)
    print(f"{t['id']}: 文档提示词已读取，历史结果 {len(previous)} 条")


def reading_review_preflight(out):
    context = json.loads((out / 'context.md').read_text())
    own = json.loads((out / 'history.json').read_text())
    related = json.loads((out / 'related-history.json').read_text())
    owner = os.environ['GITHUB_REPOSITORY'].split('/')[0]
    histories = [{'issues': own, 'errors': context['history_errors'],
                  'scope': context['history_scope']}, *related.values()]
    since = datetime.fromisoformat(context['time_utc'].replace('Z', '+00:00')) - timedelta(days=7)

    def recent(comment):
        stamp = comment.get('updatedAt') or comment.get('createdAt')
        try:
            return not stamp or datetime.fromisoformat(stamp.replace('Z', '+00:00')) >= since
        except (AttributeError, TypeError, ValueError):
            return True  # An undated comment still needs review.

    if any(comment.get('author', {}).get('login') == owner and comment.get('body', '').strip() and recent(comment)
           for history in histories for issue in history['issues'] for comment in issue.get('comments', [])):
        return None
    incomplete = any(history.get('errors') or 'incomplete' in history.get('scope', '')
                     or any(issue.get('comments_scope') == 'unavailable' for issue in history['issues'])
                     for history in histories)
    note = ('历史或评论读取不完整，无法确认是否有新的阅读反馈。' if incomplete else
            '近七天可见的阅读精选和回访中没有本人新增或更新的反馈，本周不生成阅读收获或催读报告。')
    return {
        'status': 'blocked' if incomplete else 'no_update', 'report_markdown': note,
        'sources': list(context['history_search_urls'].values()), 'artifacts': [],
        'audit': {'summary': note, 'data_cutoff': '历史检索截止：' + context['time_utc'],
                  'deduplication_reason': '没有可据以推进回访的本人反馈；机器人推荐不代表本人已读。'},
    }


def reading_full_text(result, report, out, files):
    path = out / 'reading-content.json'
    if path.resolve() not in files:
        raise ValueError('阅读精选必须交付 reading-content.json 全文文件，不能只有简介或链接')
    if path.stat().st_size > 2_000_000:
        raise ValueError('阅读全文文件超过大小限制')
    content = json.loads(path.read_text())
    required = {'title', 'author', 'source_url', 'rights_url', 'license', 'rights_evidence',
                'source_language', 'presentation', 'full_text_markdown', 'question'}
    if (not isinstance(content, dict) or set(content) != required
            or any(not isinstance(value, str) or not value.strip() for value in content.values())):
        raise ValueError('阅读全文缺少正文、作者、来源、授权依据或阅读问题')
    if content['license'] not in {'CC0-1.0', 'CC-BY-4.0', 'CC-BY-SA-4.0', 'public-domain'}:
        raise ValueError('阅读全文仅接收已核验允许转载和翻译的开放授权或公版作品')
    if content['presentation'] not in {'original', 'full_translation'}:
        raise ValueError('阅读内容必须是完整原文或完整译文')
    full_text = content['full_text_markdown'].strip()
    if re.fullmatch(r'(?:https?://\S+|\[[^\n]*\]\(https?://[^\n]+\))', full_text) or full_text == report.strip():
        raise ValueError('阅读全文不能由链接或重复的推荐简介代替')
    for key in ['source_url', 'rights_url']:
        if content[key] not in result['sources']:
            raise ValueError('阅读全文来源和授权依据必须列入本轮核验来源')
    label = '完整中文译文（AI 翻译）' if content['presentation'] == 'full_translation' else '完整原文'
    return (f"{report.rstrip()}\n\n## {label}\n\n{full_text}\n\n"
            f"## 读后想一想\n\n{content['question'].strip()}\n\n"
            f"原作：{content['title']}。作者：{content['author']}。原文语言：{content['source_language']}。"
            f"[原文]({content['source_url']}) · [授权依据]({content['rights_url']})。\n\n"
            f"授权：{content['license']}。{content['rights_evidence'].strip()}\n")


def validate_research_draft(report, files=None, *, defense_task=False):
    from scheduled_issue_review import draft_contents
    from conversation import target_path
    if files is None and not re.search(r'^## 完整待审稿\s*$', report, re.M):
        raise ValueError('研究文章必须以 ## 完整待审稿 展示逐文件完整版本，不能只交付正文')
    if files is None:
        contents = draft_contents(report)
    else:
        from conversation import files_mapping
        contents = files_mapping(files)
    articles = {name: content for name, content in contents.items()
                if name.startswith(('docs/', 'blog/')) and name.endswith(('.md', '.mdx'))}
    if not articles:
        raise ValueError('研究文章缺少逐文件完整版本，必须提供目标路径和完整文件')
    if any(name.startswith('.github/workflows/') for name in contents):
        raise ValueError('研究文章不能包含 workflow 修改')
    for name, content in articles.items():
        front = re.match(r'\A---\n(.*?)\n---\n', content, re.S)
        if not front:
            raise ValueError(f'{name}: 研究待审稿缺少完整 front matter')
        try:
            meta = yaml.safe_load(front[1])
        except yaml.YAMLError as error:
            raise ValueError(f'{name}: front matter 语法错误') from error
        # Some legacy chapter guides use their Markdown heading as the title.
        if (defense_task and isinstance(meta, dict) and 'title' not in meta
                and target_path(ROOT, name).is_file() and re.match(r'\s*# [^\n]+', content[front.end():])):
            meta['title'] = content[front.end():].strip().splitlines()[0][2:]
        required = ('slug', 'title', 'icon', 'description')
        if not isinstance(meta, dict) or any(
                not isinstance(meta.get(key), str) or not meta[key].strip() for key in required):
            raise ValueError(f'{name}: front matter 必须包含非空 slug、title、icon、description')
        if not content[front.end():].strip():
            raise ValueError(f'{name}: 研究待审稿缺少文章正文')


def external_source(url):
    parsed = urlparse(url)
    host = (parsed.hostname or '').lower().rstrip('.')
    if (not host or '.' not in host or parsed.username is not None or any(c.isspace() for c in url)
            or host.endswith(('.localhost', '.internal', '.local'))):
        return False
    try:
        return ip_address(host).is_global
    except ValueError:
        pass
    if any(host == site or host.endswith('.' + site) for site in ('feei.cn', 'wufeifei.com')):
        return False
    repo = os.getenv('GITHUB_REPOSITORY', 'FeeiCN/FEEI.CN').lower()
    path = unquote(parsed.path).lower().strip('/') + '/'
    if host in ('github.com', 'www.github.com', 'raw.githubusercontent.com', 'api.github.com'):
        if path.removeprefix('repos/').startswith(repo + '/'):
            return False
    return True


def validate_online_research(task, result, report, out):
    if task not in ONLINE_RESEARCH or result['status'] == 'blocked':
        return
    local_only = False
    if task == 'weekly-reading-review' and result['status'] == 'no_update':
        if result == reading_review_preflight(out):
            return
        links = json.loads((out / 'context.md').read_text())['history_search_urls'].values()
        local_only = bool(result['sources']) and set(result['sources']).issubset(links)
    if task in PERSONAL and any(url.startswith(('https://feei.cn/data/health/', 'https://feei.cn/data/sleep-score/'))
                                and url != 'https://feei.cn/data/health/' for url in result['sources']):
        raise ValueError('健康来源只列数据入口，不公开原始记录地址')
    if task in PERSONAL and result['sources'] == ['https://feei.cn/data/health/']:
        index = out / 'personal-data-index.json'
        if index.is_file() and any(row.get('local') and row.get('sha256') and not row.get('error')
                                   and row.get('source', '').startswith('https://feei.cn/data/health/')
                                   for row in json.loads(index.read_text())):
            local_only = True
        else:
            raise ValueError('缺少本轮有效的个人测量记录')
    external = [url for url in result['sources'] if external_source(url)]
    if not external and not local_only:
        raise ValueError('研究缺少本轮核验的站外原文')
    if task == personal_research.TASK:
        return  # The separate candidate and objection schemas are checked before rendering.
    summary = result['audit']['summary']
    fields = re.split(r'(检索|核验|融入)[：:]', summary.strip(), maxsplit=3)
    if (fields[0] or fields[1::2] != ['检索', '核验', '融入']
            or any(not value.strip(' ；;。\n\t') for value in fields[2::2])):
        raise ValueError('研究摘要须记录检索问题、核验发现和融入位置或无增量原因')
    if result['status'] == 'completed' and not local_only:
        if task in WRITING_TASKS:
            if 'files' in result:
                texts = [f['content'] for f in result['files'] if f['path'].endswith(('.md', '.mdx'))]
            else:
                from scheduled_issue_review import draft_contents
                texts = draft_contents(report).values()
            paragraphs = []
            for text in texts:
                body = re.sub(r'\A---\n.*?\n---\n', '', text, count=1, flags=re.S)
                for line in body.splitlines():
                    prose = re.sub(r'\[[^\]]*\]\(https?://[^)]*\)|https?://\S+', '', line)
                    if re.search(r'\w', prose) and not line.lstrip().startswith('#'):
                        paragraphs.append(line)
            report = '\n'.join(paragraphs)
        if not any(re.search(re.escape(url) + r'(?=$|[\s)>\]，。；、])', report) for url in external):
            raise ValueError('交付正文缺少与本轮站外来源对应的引用')


def validate_result(t, result, out):
    if set(result) not in (set(SCHEMA['required']), set(SCHEMA['required']) | {'files'}):
        raise ValueError('结果字段不符合 schema')
    if 'files' in result:
        from conversation import files_mapping, issue_paths
        proposed = files_mapping(result['files'])
        if proposed:
            issue_paths(list(proposed))
        if any(name.startswith('.github/workflows/') for name in proposed):
            raise ValueError('定时任务不能直接提议 workflow 写入；须由本人在会话中请求修改')
    status = result['status']
    if status not in SCHEMA['properties']['status']['enum']:
        raise ValueError('无效的任务状态')
    report = result['report_markdown']
    if not isinstance(report, str) or not report.strip():
        raise ValueError(f'{status}: 缺少执行结果正文')
    audit = result['audit']
    if (not isinstance(audit, dict) or set(audit) != {'summary', 'data_cutoff', 'deduplication_reason'}
            or any(not isinstance(value, str) or not value.strip() for value in audit.values())):
        raise ValueError('缺少检查摘要、数据截止时间或去重说明')
    if not isinstance(result['sources'], list) or not isinstance(result['artifacts'], list):
        raise ValueError('来源和附件必须是数组')
    for url in result['sources']:
        if not isinstance(url, str) or urlparse(url).scheme not in {'https', 'http'} or not urlparse(url).netloc:
            raise ValueError('无效的来源 URL')
    if status == 'completed' and t['id'] in RESEARCH and len(
            {url.split('#', 1)[0] for url in result['sources']}) < RESEARCH_MIN_SOURCES:
        raise ValueError(f'研究结果缺少至少 {RESEARCH_MIN_SOURCES} 个不同的本轮核验来源')
    if status == 'no_update' and not result['sources']:
        raise ValueError('无更新结果必须记录实际检查的来源')
    files = []
    for name in result['artifacts']:
        if not isinstance(name, str):
            raise ValueError('附件路径必须为字符串')
        path = Path(name)
        target = (ROOT / path).resolve()
        if (path.is_absolute() or '..' in path.parts or not target.is_relative_to(out.resolve())
                or path.name in {'prompt.md', 'context.md', 'history.json', 'metadata.json', 'result.json'}):
            raise ValueError('附件必须是 output/ 内生成的交付文件')
        if not target.is_file() or target.stat().st_size == 0 or (ROOT / path).is_symlink():
            raise ValueError('交付附件不存在、为空或是链接')
        files.append(target)
    if t['id'] in goals.NEW:
        goals.validate(t['id'], result, ROOT)
    if t['id'] == defense.TASK and status == 'completed':
        if not result.get('files'):
            raise ValueError('安全建设研究文章必须交付逐文件版本')
        defense.check_paths(ROOT, proposed)
    if t['id'] in WRITING_TASKS and status == 'completed':
        validate_research_draft(report, result.get('files'), defense_task=t['id'] == defense.TASK)
    if t['id'] == 'daily-reading-selection' and status == 'completed':
        report = reading_full_text(result, report, out, files)
    if t['id'] == 'knowledge-base-governance' and status == 'completed':
        from scheduled_issue_review import draft_contents
        for name, proposed in draft_contents(report).items():
            path = ROOT / name
            if not path.resolve().is_relative_to(ROOT.resolve()) or path.is_symlink():
                raise ValueError('治理待审稿不能引用仓库外文件或符号链接')
            if not path.is_file():
                continue
            original = path.read_text()
            front = re.match(r'\A---\n(.*?)\n---(?:\n|$)', original, re.S)
            meta = yaml.safe_load(front[1]) if front else {}
            badge = meta.get('sidebar_badge') if isinstance(meta, dict) else None
            if isinstance(badge, dict) and badge.get('text') == '演讲' and proposed != original:
                raise ValueError('演讲快照必须保留原文件；当前观点请另建文章，不在历史页添加说明')
    if t['id'] == 'update-weight-wallpaper' and status == 'completed':
        from PIL import Image
        image = (out / 'wallpaper.png').resolve()
        if image not in files or (out / 'wallpaper.svg').resolve() not in files:
            raise ValueError('壁纸交付必须包含 PNG 和 SVG')
        with Image.open(image) as img:
            if img.size != (1320, 2868):
                raise ValueError('壁纸尺寸必须为 1320×2868')
    validate_online_research(t['id'], result, report, out)
    return status, report


def issue_title(report, fallback, files=None):
    heading = re.search(r'^# ([^\n]+)', report, re.M)
    title = heading[1].strip() if heading else fallback
    if not heading and files:
        front = re.match(r'\A---\n(.*?)\n---\n', files[0]['content'], re.S)
        meta = yaml.safe_load(front[1]) if front else {}
        if isinstance(meta, dict) and isinstance(meta.get('title'), str) and meta['title'].strip():
            title = meta['title'].strip()
    title = re.sub(r'^(?:\[(?:自动任务|completed|blocked|no_update)\]\s*)+', '', title, flags=re.I)
    title = re.sub(r'\s*[·｜|]\s*\d{4}-\d{2}-\d{2}(?:[ T].*)?$', '', title)
    return title[:200].strip() or fallback


def deliver(t, out):
    result = json.loads((out / 'result.json').read_text())
    if t['id'] in goals.GOALS and os.environ.get('GITHUB_ACTIONS') == 'true':
        meta = json.loads((Path(os.environ['RUNNER_TEMP']) / 'goal-input.json').read_text())
        if meta['task_id'] != t['id'] or any((out / name).is_symlink() for name in ('report.md', 'metadata.json', 'result.json')):
            raise ValueError('目标任务或交付路径发生变化')
    else:
        meta = json.loads((out / 'metadata.json').read_text())
    if t['id'] == personal_research.TASK:
        agenda = personal_research.plan(meta['prepared_at'], json.loads((out / 'history.json').read_text()))
        result = personal_research.public_result(result, meta['prepared_at'], agenda)
        meta['run_url'] = f"https://github.com/{destination(t)}/actions/runs/{os.environ['GITHUB_RUN_ID']}"
        meta['prompt_sha256'] = hashlib.sha256(task_prompt(t).encode()).hexdigest()
        meta['commit'] = subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=ROOT, text=True).strip()
    status, report = validate_result(t, result, out)
    # Verify destination again immediately before publishing.
    repo = destination(t)
    if meta['delivery_repository'] != repo:
        raise ValueError('交付目的地发生变化')
    if t.get('delivery') == 'reviewed' and re.search(
            r'-----BEGIN [^-]*PRIVATE KEY|\b(?:github_pat_|gh[pousr]_|sk-)[\w-]{16,}',
            json.dumps(result, ensure_ascii=False).replace('](/sk-telecom-usim-data-theft-incident)', '](/incident)')):
        raise ValueError('可能包含敏感信息，停止交付')
    if t['id'] == 'hk-ipo-alerts':
        missing = [url for url in dict.fromkeys(result['sources']) if url not in report]
        if missing:
            links = [f'- [来源 {index} · {urlparse(url).hostname}](<{url}>)'
                     for index, url in enumerate(missing, 1)]
            report += '\n\n<details>\n<summary>核验来源</summary>\n\n' + '\n'.join(links) + '\n\n</details>'
    if t['id'] == 'daily-personal-record':
        import daily_personal_record as daily
        number, target = os.environ.get('PERSONAL_ISSUE', ''), os.environ.get('PERSONAL_DATE', '')
        if not re.fullmatch(r'[1-9][0-9]*', number) or not re.fullmatch(r'\d{4}-\d{2}-\d{2}', target):
            raise ValueError('每日记录缺少固定日期或原 Issue，停止交付，不另建 Issue 或评论')
        day = datetime.fromisoformat(target).date()
        issue = daily.find_issue(repo, day)
        if not issue or str(issue['number']) != os.environ['PERSONAL_ISSUE']:
            raise ValueError('当天个人记录 Issue 已改变，停止交付')
        if status != 'no_update':
            marker = f'<!-- daily-personal-clues:{day} -->'
            daily.publish_section(repo, issue, marker, f'<!-- daily-clues-status:{status} -->\n\n## 自动线索\n\n' + report)
        meta.update(status=status, issue_url=issue['html_url'])
        (out / 'metadata.json').write_text(json.dumps(meta, ensure_ascii=False, indent=2))
        (out / 'report.md').write_text(report)
        summary = os.environ.get('GITHUB_STEP_SUMMARY')
        if summary:
            with open(summary, 'a') as stream:
                stream.write(f'个人记录：{issue["html_url"]} · {status}。线索已在原议题交付。\n')
        if status == 'blocked':
            raise ValueError('个人记录采集受阻，原 Issue 保持可补充状态')
        return
    if t['id'] == defense.TASK:
        defense.deliver(result, meta, out, ROOT)
        return
    if t['id'] in private_archive.PRIVATE:
        if status == 'completed' and os.getenv('GOAL_PREVIEW') != 'true':
            private_archive.seal(t['id'], [dict(body=report)])
        (out / 'metadata.json').write_text(json.dumps(dict(task_id=t['id'], status=status)))
        if status == 'blocked':
            raise ValueError('私有任务缺少必要条件，未公开正文')
        return
    marker = f"<!-- automation-task:{t['id']} -->"
    digest = (hashlib.sha256(json.dumps({'report': report, 'files': result['files']}, ensure_ascii=False, sort_keys=True).encode()).hexdigest()
              if 'files' in result else hashlib.sha256(report.encode()).hexdigest())
    fingerprint = f'<!-- report-sha256:{digest} -->'
    reply_to = meta.get('reply_to')
    if reply_to:
        from scheduled_issue_review import wallpaper_request
        if t['id'] != 'update-weight-wallpaper' or wallpaper_request(
                repo, reply_to['issue'], reply_to['comment_id'], reply_to['request_digest']) != reply_to:
            raise ValueError('壁纸原 Issue 或本人意见已变化，停止交付')
    duplicated = not reply_to and digest in meta.get('report_fingerprints', [])
    schedule = meta.get('schedule_check') or {}
    expired = bool(schedule.get('expires_at') and datetime.now(timezone.utc) > datetime.fromisoformat(schedule['expires_at']))
    if expired:
        status = 'no_update'
        result['audit']['summary'] = '研究完成时已超过提醒窗口，未发送过期提醒；本轮成果仅保存在附件。'
        meta['delivery_status'] = 'expired'
    body = (f"{marker}\n{fingerprint}\n<!-- status:{status} -->\n\n{report}\n\n---\n"
            f"运行：[Actions]({meta['run_url']}) · 提示词 `{meta['prompt_sha256'][:12]}` · "
            f"commit `{meta['commit'][:8]}`\n")
    if t['id'] == 'update-weight-wallpaper':
        body += '\n数据同步后，回复“重做壁纸”即可。\n'
    elif t['id'] == personal_research.TASK:
        body += '\n只在此补充适合公开的证据或更正。研究结果不构成交易建议。\n'
    preview = os.getenv('GOAL_PREVIEW') == 'true'
    if t.get('delivery') == 'reviewed' and status == 'completed' and not duplicated and not preview:
        queued = publication.seal(t['id'], result, meta, digest, out, ROOT)
        if queued:
            meta.update(status=status, duplicate=False, delivery_status='pending_verification',
                        audit=result['audit'], source_count=len(set(result['sources'])))
            (out / 'metadata.json').write_text(json.dumps(meta, ensure_ascii=False))
            (out / 'report.md').write_text(report)
            if goals.checkpoint(t['id'], meta):
                with open(os.environ['GITHUB_OUTPUT'], 'a') as handle:
                    handle.write('goal_record=true\n')
            return
        if t['id'] in ('personal-research', 'decision-support'):
            raise ValueError('公开范围校验未通过，不交付正文')
    if status == 'completed' and result.get('files'):
        import conversation
        session_id = repo + '/reports/' + t['id'] + '/' + digest
        request = {'id': 'report:' + digest, 'author': {'login': 'github-actions[bot]'},
                   'body': report, 'createdAt': ''}
        context = {'session_id': session_id, 'request': request, 'source_run': str(os.environ['GITHUB_RUN_ID'])}
        response = {'action': 'revise', 'message': report, 'files': result['files'], 'draft_id': '',
                    'quote': '', 'has_changes': True, 'risk': 'medium', 'verification': ['写入前核对目标基线并执行文档检查和生产构建']}
        contents = conversation.files_mapping(result['files'])
        draft = conversation.draft_version(session_id, result['files'], conversation.git_baselines(meta['commit'], contents, ROOT), meta['commit'])
        body = conversation.render_turn(context, response, draft, header=marker + '\n' + fingerprint + '\n<!-- status:completed -->',
                                        footer=f"运行：[Actions]({meta['run_url']}) · commit `{meta['commit'][:8]}`")
    elif status == 'completed' and t['id'] in REVIEW:
        from scheduled_issue_review import seal_report
        body = seal_report(body, issue_title(report, t['title']), meta['commit'])
    preview = t['id'] in goals.GOALS and os.getenv('GOAL_PREVIEW') == 'true'
    if preview:
        meta['delivery_status'] = 'preview'
    if t['id'] in goals.NEW and len(body.encode('utf-8')) > 65000:
        raise ValueError('结果超过交付上限')
    if status != 'no_update' and not duplicated and not expired and not preview:
        if t['id'] == 'update-weight-wallpaper' and status == 'completed':
            artifact_id = os.environ.get('WALLPAPER_ARTIFACT_ID', '')
            run_id = os.environ.get('GITHUB_RUN_ID', '')
            if not re.fullmatch(r'[1-9][0-9]*', artifact_id) or not re.fullmatch(r'[1-9][0-9]*', run_id):
                raise ValueError('缺少已上传的 Actions 壁纸附件 ID 或运行 ID')
            download = f'https://github.com/{repo}/actions/runs/{run_id}/artifacts/{artifact_id}'
            body += (f'\n[下载壁纸 PNG、SVG]({download})（需登录 GitHub，保留 30 天；'
                     '过期或运行被删除后请重新生成）。不长期存图。\n')
        if len(body.encode('utf-8')) > 65000:
            raise ValueError('结果超过 Issue 正文限制，需整理完整交付方式后重试')
        (out / 'report.md').write_text(body)
        if reply_to:
            body = f"<!-- automation-wallpaper:request:{reply_to['comment_id']} -->\n\n" + body
            (out / 'report.md').write_text(body)
            gh('issue', 'comment', reply_to['issue'], '--repo', repo, '--body-file', str(out / 'report.md'))
            url = f"https://github.com/{repo}/issues/{reply_to['issue']}"
        else:
            task_label = f"任务：{t['title']}"
            state_label = '待补充' if status == 'blocked' else ('待审阅' if t['id'] in REVIEW or t['id'] in goals.NEW else '已交付')
            for name, color in [(task_label, 'd4c5f9'), (state_label, 'fbca04' if status == 'blocked' else 'c2e0c6')]:
                gh('label', 'create', name, '--repo', repo, '--color', color, '--force')
            url = gh('issue', 'create', '--repo', repo, '--title', issue_title(report, t['title'], result.get('files')),
                     '--assignee', repo.split('/')[0], '--label', task_label, '--label', state_label,
                     '--body-file', str(out / 'report.md')).strip()
        meta['issue_url'] = url
    else:
        (out / 'report.md').write_text(body)
    meta['status'] = status
    meta['duplicate'] = duplicated
    meta['audit'] = result['audit']
    meta['sources'] = result['sources']
    meta['source_count'] = len(set(result['sources']))
    if goals.checkpoint(t['id'], meta):
        with open(os.environ['GITHUB_OUTPUT'], 'a') as handle:
            handle.write('goal_record=true\n')
    (out / 'metadata.json').write_text(json.dumps(meta, ensure_ascii=False, indent=2))
    summary = os.environ.get('GITHUB_STEP_SUMMARY')
    if summary:
        with open(summary, 'a') as f:
            if preview:
                f.write('仅预览，未发 Issue 或保存长期进度。\n\n')
            f.write(f"任务 `{t['id']}`：`{status}`。提示词摘要 `{meta['prompt_sha256'][:12]}`。\n")
            f.write(f"\n{result['audit']['summary']}\n\n数据截止：{result['audit']['data_cutoff']}。"
                    f"核验来源：{meta['source_count']} 个。历史：{meta.get('history_count', 0)} 条。\n\n"
                    f"去重说明：{result['audit']['deduplication_reason']}\n")
    print(f"{t['id']}: {status}")
    if status == 'blocked':
        raise ValueError('任务受阻，已记录到指定审阅渠道；不能标为成功')


def render_wallpaper(t, out):
    if t['id'] != 'update-weight-wallpaper':
        raise ValueError('固定壁纸渲染仅供 update-weight-wallpaper 使用')
    result = json.loads((out / 'result.json').read_text())
    if result['status'] != 'completed':
        meta = json.loads((out / 'metadata.json').read_text())
        if result['status'] == 'no_update' and meta.get('reply_to'):
            raise ValueError('本人明确要求重做壁纸，不能用 no_update 跳过交付')
        return
    from render_weight_wallpaper import normalize, render
    data = json.loads((out / 'wallpaper-data.json').read_text())
    state = normalize(data, datetime.now(ZoneInfo('Asia/Shanghai')).date())
    render(data, out)
    recent = [(day, weight) for day, weight in state['weights'].items()
              if day >= state['as_of'] - timedelta(days=6)]
    target = state['target'] or 140
    report = (f"壁纸已生成：PNG 1320×2868，SVG 使用相同固定版式。\n\n"
              f"最新称重为 **{state['latest']:%Y-%m-%d} 的 {state['current']:.1f} 市斤**，"
              f"阶段目标 **{target} 市斤**，当前高于目标 **{max(0, state['current'] - target):.1f} 市斤**。")
    if len(recent) > 1:
        report += f"近七个自然日有 {len(recent)} 天称重，首末变化 **{recent[-1][1] - recent[0][1]:+.1f} 市斤**。"
    else:
        report += f"近七个自然日有 {len(recent)} 天称重，不足以判断趋势。"
    report += (f"\n\n本周一至昨天已记录 {state['exercise_days']} 天运动，"
               f"其中达到30分钟的有 {state['exercise_successes']} 天；缺测保留间隔，不补零。")
    if state['latest'] < state['as_of']:
        report += '今天暂无称重，请称量并同步。'
    result['report_markdown'] = report
    result['audit']['summary'] = report
    result['audit']['data_cutoff'] = state['latest'].isoformat()
    result['artifacts'] = ['output/wallpaper.png', 'output/wallpaper.svg']
    validate_result(t, result, out)
    (out / 'result.json').write_text(json.dumps(result, ensure_ascii=False))


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('command', choices=['check', 'prepare', 'deliver', 'prompts'])
    parser.add_argument('--task')
    parser.add_argument('--show', action='store_true', help='显示静态提示词正文')
    options = parser.add_mutually_exclusive_group()
    options.add_argument('--snapshot', action='store_true', help='输出各阶段字符数 JSON')
    options.add_argument('--compare', type=Path, help='与此前的字符数 JSON 比较')
    args = parser.parse_args()
    os.chdir(ROOT)
    if args.command == 'prompts':
        show_prompts(args.task, args.show, snapshot=args.snapshot, compare=args.compare)
        return
    if args.command == 'check':
        check()
        return
    t = next((t for t in tasks() if t['id'] == args.task), None)
    if t is None:
        raise ValueError('任务不存在')
    for key, env in [('prompt_source', 'TASK_PROMPT_SOURCE'), ('delivery', 'TASK_DELIVERY')]:
        if os.environ.get(env) != t[key]:
            raise ValueError(f'执行参数 {env} 与任务 workflow 不一致')
    out = ROOT / 'output'
    {'prepare': prepare, 'deliver': deliver}[args.command](t, out)


if __name__ == '__main__':
    try:
        main()
    except (ValueError, OSError, KeyError, subprocess.CalledProcessError) as e:
        # Never dump subprocess stderr, prompts, health data, or credentials into logs.
        print(f'自动任务失败：{type(e).__name__}: ' + (str(e) if isinstance(e, ValueError) else '请核对配置或服务状态'), file=sys.stderr)
        sys.exit(1)

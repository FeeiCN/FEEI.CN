"""Publish only fixed labels and run metadata. Never copy titles, logs or job inputs."""
import io
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import time
from datetime import datetime, timedelta, timezone
if __package__:
    from .automation_schedule import latest_slot
else:
    from automation_schedule import latest_slot
from zipfile import ZipFile, BadZipFile

ROOT = Path(__file__).resolve().parents[1]
REPO = 'FeeiCN/FEEI.CN'
SHARED = {'automation-task', 'private-archive', 'reviewed-publication'}
PRIVATE = {'private-archive', 'daily-reading-selection', 'weekly-reading-review', 'macnimi-data-sync',
           'personal-health-trend-research', 'import-sleep-score', 'sync-weread-data', 'sync-weread-highlights',
           'sync-llm-usage', 'fetch-issue-url', 'history-life-journey', 'codex-issue-driver', 'hk-ipo-alerts'}
RESEARCH = {'security-research', 'continuous-improvement', 'personal-research', 'knowledge-base-governance'}
LANES = {
    'security-architecture-defense': '安全架构与防御创新', 'security-event-alerts': '安全事件动态提醒',
    'security-event-research': '安全事件研究复盘', 'security-vulnerability-research': '重大漏洞研究分析',
    'ai-security-frontier-research': 'AI 安全前沿研究', 'security-knowledge-discovery': '安全知识发现',
    'security-knowledge-integration': '安全知识联动更新', 'security-knowledge-audit': '安全知识复查',
    'security-knowledge-evolution': '安全研究月度复盘',
}
GOALS = ['个人决策支持', '站点体验优化', 'Agent持续优化', '外部优秀实践研究与站点改进', 'AI 编程与研发提效']
SYNC = {'同步 health': '健康同步', '同步 account-assets': '资产同步', '同步 hk-ipo': '港股同步'}
STATES = {'success': '成功', 'failure': '失败', 'timed_out': '超时', 'cancelled': '取消',
          'skipped': '跳过', 'neutral': '中性', 'action_required': '等待处理', 'stale': '已过期',
          'in_progress': '运行中', 'queued': '排队中', 'pending': '排队中', 'waiting': '等待中',
          'startup_failure': '启动失败', 'requested': '排队中'}
ERRORS = {'失败', '超时', '启动失败', '等待处理', '已过期', '受阻'}
STEPS = {'checkout': '检出代码', 'install dependencies': '安装依赖', 'setup node': '准备环境',
         'setup ssh': '建立部署连接', 'deploy on server': '服务器部署', 'type check': '类型检查',
         'execute task': '执行任务', 'build': '构建', 'verify': '验证', 'publish': '发布',
         '审稿': '审稿', '验证': '验证', '推送': '推送', '构建': '构建', '同步': '同步', '检查': '检查'}


def catalog():
    result = {}
    for file in sorted((ROOT / '.github/workflows').glob('*.y*ml')):
        name = re.search(r'^name:\s*(.+)$', file.read_text(), re.M)
        result[file.stem] = name[1].strip("'\"") if name else file.stem
    return result


def lanes():
    source = (ROOT / '.github/workflows/security-research.yml').read_text()
    return {**LANES, **{cron: LANES[key] for cron, key in re.findall(r'"([0-9 *]+)"\|([\w-]+)\)', source) if key in LANES}}


def plans(workflows, now):
    """Calculate independent schedules from the actual routing conditions."""
    routes = lanes()
    result = []
    for key, title in workflows.items():
        if key in SHARED:
            continue
        source = (ROOT / '.github/workflows' / (key + '.yml')).read_text()
        expressions = re.findall(r"""^\s*-\s*cron:\s*['"]([^'"]+)['"]""", source, re.M)
        groups = {title: expressions}
        if key == 'security-research':
            groups = {routes[cron]: [cron] for cron in expressions}
        elif key == 'continuous-improvement':
            groups = {goal: [cron] for goal, cron in re.findall(
                r"^    name: ([^\n]+)\n    if:.*?github\.event\.schedule == '([^']+)'", source, re.M | re.S)}
        elif key == 'macnimi-data-sync':
            groups = {SYNC['同步 ' + task]: [cron] for cron, task in re.findall(
                r"'([0-9 *]+)': '(health|account-assets)'", source)}
            groups[SYNC['同步 hk-ipo']] = []
        for name, crons in groups.items():
            plan = dict(key=key, name=name)
            if crons:
                previous = latest_slot(crons, now)
                plan['next'] = latest_slot(crons, now, future=True).isoformat()
                plan['lateBefore'] = latest_slot(crons, previous - timedelta(seconds=1)).isoformat()
            result.append(plan)
    return result


def api(path, binary=False):
    for attempt in range(3):
        result = subprocess.run(['gh', 'api', 'repos/' + REPO + '/actions/' + path],
                                capture_output=True, timeout=45)
        if not result.returncode:
            return result.stdout if binary else json.loads(result.stdout)
        if attempt < 2:
            time.sleep(2 ** attempt)
    raise RuntimeError('GitHub 状态接口暂不可用')


def outcome(run):
    rid = run['id']
    name = f"workflow-status-{rid}-execute-{run['run_attempt']}-0"
    artifacts = api(f'runs/{rid}/artifacts?per_page=100')['artifacts']
    for item in artifacts:
        if item['name'] != name or item['expired'] or item['size_in_bytes'] > 65536:
            continue
        with ZipFile(io.BytesIO(api(f"artifacts/{int(item['id'])}/zip", True))) as archive:
            files = archive.infolist()
            if len(files) != 1 or files[0].file_size > 65536:
                return
            data = json.loads(archive.read(files[0]))
            if (str(data.get('run_id')) == str(rid) and str(data.get('run_attempt')) == str(run['run_attempt'])
                    and data.get('repository') == REPO and data.get('phase') == 'finished'):
                return {'no_update': '无更新', 'blocked': '受阻', 'skipped': '跳过'}.get(data.get('state'))


def state(item):
    return STATES.get(item.get('conclusion') or item.get('status'), '未知')


def summarize(key, run, jobs, routes, result=None):
    status = state(run)
    names = [job['name'] for job in jobs if state(job) != '跳过']
    row = dict(key=key, at=run['created_at'], updated=run['updated_at'], status=status,
               attempts=int(run['run_attempt']), trigger={'schedule': '定时', 'workflow_dispatch': '手动', 'workflow_run': '联动',
               'push': '提交', 'pull_request': '拉取请求'}.get(run['event'], '事件触发'))
    if key not in PRIVATE:
        row['id'] = str(int(run['id']))
    if key == 'security-research':
        row['task'] = routes.get(run.get('display_title', '').split(' · ')[-1])
        if status == '成功' and names == ['route']:
            row['status'] = '跳过'
    if key == 'continuous-improvement':
        row['task'] = next((goal for goal in GOALS if any(n.split(' / ')[0] == goal for n in names)), None)
    if key == 'macnimi-data-sync':
        row['parts'] = {SYNC[j['name']]: state(j) for j in jobs if j['name'] in SYNC}
        row['task'] = '、'.join(row['parts'])
    if key in RESEARCH and status == '成功' and result:
        row['status'] = result
    if key == 'check':
        deploy = next((j for j in jobs if j['name'] == 'publish / deploy'), None)
        if deploy:
            row['deploy'] = state(deploy)
    if status in ERRORS and key not in PRIVATE:
        failed = [j for j in jobs if state(j) in ERRORS]
        step = next((s['name'].lower() for j in failed for s in j.get('steps', []) if state(s) in ERRORS), '')
        row['stage'] = next((label for term, label in STEPS.items() if term in step), '作业执行')
    if row['attempts'] > 1:
        row['auto'] = (run.get('triggering_actor') or {}).get('login') == 'github-actions[bot]'
    return row


def collect():
    workflows, routes = catalog(), lanes()
    rows, missing = [], []
    midnight = (datetime.now(timezone.utc) + timedelta(hours=8)).replace(
        hour=0, minute=0, second=0, microsecond=0) - timedelta(hours=8)
    for key in workflows:
        if key in SHARED:
            continue
        size = 30 if key in {'continuous-improvement', 'security-research'} else 12
        if key == 'activity-feed':
            size += 1
        try:
            runs = api(f'workflows/{key}.yml/runs?per_page={size}')['workflow_runs']
            if len(runs) == size and datetime.fromisoformat(runs[-1]['created_at'].replace('Z', '+00:00')) >= midnight:
                recent = api(f'workflows/{key}.yml/runs?per_page=100')['workflow_runs']
                runs = [run for i, run in enumerate(recent) if i < size or
                        datetime.fromisoformat(run['created_at'].replace('Z', '+00:00')) >= midnight]
        except (RuntimeError, subprocess.TimeoutExpired):
            missing.append(key)
            continue
        for run in runs:
            if str(run['id']) == os.getenv('GITHUB_RUN_ID'):
                continue
            jobs, result = [], None
            try:
                if key in RESEARCH | {'check', 'macnimi-data-sync'} or (key not in PRIVATE and state(run) in ERRORS):
                    jobs = api(f"runs/{run['id']}/jobs?per_page=100")['jobs']
                if key in RESEARCH and state(run) == '成功' and not any(
                        'publish' in j['name'] and state(j) == '成功' for j in jobs):
                    result = outcome(run)
            except (RuntimeError, subprocess.TimeoutExpired, BadZipFile, ValueError, KeyError):
                if key not in missing:
                    missing.append(key)
            rows.append(summarize(key, run, jobs, routes, result))
    if not rows or len(missing) > len(workflows) // 2:
        raise RuntimeError('保留上次快照，当前状态不完整')
    rows.sort(key=lambda r: r['at'], reverse=True)
    now = datetime.now(timezone.utc)
    return dict(generated=now.isoformat(), plans=plans(workflows, now), workflows=workflows, missing=missing,
                shared=sorted(SHARED), private=sorted(PRIVATE), tasks=[*LANES.values(), *GOALS, *SYNC.values()], rows=rows)


if __name__ == '__main__':
    snapshot = collect()
    Path(sys.argv[1]).write_text(json.dumps(snapshot, ensure_ascii=False, separators=(',', ':')))
    print('工作流', len(snapshot['workflows']), '运行', len(snapshot['rows']), '缺失', snapshot['missing'])

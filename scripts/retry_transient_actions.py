"""Retry only the latest trusted scheduled attempt before it reached a write step."""
from datetime import datetime, timedelta, timezone
import os
import re

from actions_failure_diagnosis import eligible, gh

TASKS = {'security-research', 'daily-reading-selection', 'weekly-reading-review',
         'personal-research', 'personal-health-trend-research', 'knowledge-base-governance',
         'continuous-improvement', 'sync-weread-highlights', 'check'}
STEPS = {'Checkout', 'Setup Node.js', 'Install dependencies', 'Install task dependencies',
         'Install executor', 'Read documented prompt and previous results', 'Execute task',
         '核对划线并加密', '私有目录解密、去重并回读'}
TRANSIENT = re.compile(r'(?i)\b(?:ETIMEDOUT|ECONNRESET|EAI_AGAIN|ENETUNREACH|'
                       r'connection reset by peer|temporary failure in name resolution|'
                       r'too many requests|rate_limit_exceeded|bad gateway|service unavailable|'
                       r'gateway timeout|HTTP(?:/\d(?:\.\d)?)? (?:429|502|503|504))\b')


def retryable(run, repo, now):
    return (eligible(run, repo) and run.get('event') == 'schedule' and run.get('run_attempt') == 1
            and run['path'] in {f'.github/workflows/{name}.yml' for name in TASKS}
            and now - timedelta(hours=7) <= datetime.fromisoformat(run['created_at'].replace('Z', '+00:00')) <= now)


def retry(repo, run):
    url = f"repos/{repo}/actions/runs/{run['id']}"
    jobs = gh(url + '/jobs?per_page=100')
    failed = [j for j in jobs['jobs'] if j['conclusion'] == 'failure']
    if len(failed) != 1 or jobs['total_count'] != len(jobs['jobs']):
        return False
    steps = [s['name'] for s in failed[0]['steps'] if s['conclusion'] == 'failure']
    if len(steps) != 1 or steps[0] not in STEPS:
        return False
    log = gh(f"repos/{repo}/actions/jobs/{failed[0]['id']}/logs", raw=True)
    if not TRANSIENT.search(log[-32000:]):
        return False
    fresh = gh(url)
    if not retryable(fresh, repo, datetime.now(timezone.utc)) or fresh['head_sha'] != run['head_sha']:
        return False
    gh(url + '/rerun-failed-jobs', method='POST', raw=True)
    print('已重试失败作业', run['id'])
    return True


def main():
    repo = os.environ['GITHUB_REPOSITORY']
    now = datetime.now(timezone.utc)
    seen = set()
    for run in gh(f'repos/{repo}/actions/runs?branch=main&per_page=100')['workflow_runs']:
        path = run['path']
        if path in seen:
            continue
        seen.add(path)
        if not retryable(run, repo, now):
            continue
        if run['head_sha'] != os.environ['GITHUB_SHA']:
            diff = gh(f"repos/{repo}/compare/{run['head_sha']}...{os.environ['GITHUB_SHA']}")
            files = diff.get('files', [])
            if (diff['status'] != 'ahead' or not 0 < len(files) < 300 or path.endswith('/check.yml')
                    or any(not f['filename'].startswith(('static/data/', 'docs/')) for f in files)):
                continue
        try:
            retry(repo, run)
        except RuntimeError:
            print('无法核验或重试，保留原诊断', run['id'])


if __name__ == '__main__':
    main()

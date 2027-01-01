"""Rebuild the agenda from visible, reviewed research results, oldest first."""
from datetime import date, timedelta
from statistics import mean
import re

from .lab import fmt, number

START = date(2027, 1, 1)
TSMC = 'tsmc-guidance'
WINDOW = ('2026Q4', '2027Q1', '2027Q2', '2027Q3')
SEED = {'period': WINDOW[0], 'unit': '十亿美元', 'baseline': '53.3', 'estimate': '54.3',
        'due': '2027-01-15'}
STAGES = ('需求', '替代', '切换', '原型', '复用', '付费', '续费', '覆盖成本')
DECISIONS = ('继续', '调整', '搁置', '停止')
CYCLES = ('周', '月', '季', '年')


def calendar(today):
    week = today - timedelta(days=(today.weekday() + 1) % 7)
    quarter = today.replace(month=(today.month - 1) // 3 * 3 + 1, day=1)
    starts = (week, today.replace(day=1), quarter, today.replace(month=1, day=1))
    return {name: d.isoformat() for name, d in zip(CYCLES, starts)
            if d >= START and not (name in ('季', '年') and d == START)}


def record_forecast(book, topic, lock, day):
    key = topic + '/' + lock['period']
    if (key in book or not re.fullmatch('[0-9]{4}(?:Q[1-4]|-(?:0[1-9]|1[0-2]))', lock['period'])
            or date.fromisoformat(lock['due']) <= day or number(lock['baseline']) == number(lock['estimate'])):
        raise ValueError('invalid_prediction_lock')
    if any(k.startswith(topic + '/') and ('actual' not in v or v['unit'] != lock['unit']
                                       or v['period'] >= lock['period']) for k, v in book.items()):
        raise ValueError('inconsistent_prediction_series')
    if topic == TSMC:
        done = sum(k.startswith(TSMC + '/') and 'actual' in v for k, v in book.items())
        if not done and lock != SEED:
            raise ValueError('invalid_guidance_seed')
        if (done >= len(WINDOW) or lock['period'] != WINDOW[done] or lock['unit'] != SEED['unit']
                or not 0 < number(lock['baseline']) < number(lock['estimate'])):
            raise ValueError('invalid_guidance_window')
    book[key] = dict(lock, locked=day.isoformat())


def settle(book, topic, outcome, day):
    key = topic + '/' + outcome['period']
    row = book.get(key)
    disclosed = date.fromisoformat(outcome['disclosed'])
    if (not row or 'actual' in row or not date.fromisoformat(row['locked']) < disclosed <= day
            or day < date.fromisoformat(row['due'])):
        raise ValueError('invalid_prediction_outcome')
    actual = number(outcome['actual'])
    if topic == TSMC and actual <= 0:
        raise ValueError('invalid_actual_revenue')
    row.update(outcome, settled=day.isoformat())
    rows = [v for k, v in book.items() if k.startswith(topic + '/') and 'actual' in v]
    errors = [[abs(number(r[field]) - number(r['actual'])) for field in ('baseline', 'estimate')] for r in rows]
    a, b = errors[-1]
    result = (f'当期绝对误差为对照 {fmt(a)}、预测 {fmt(b)} {row["unit"]}。'
              f'累计 {len(rows)} 期，预测胜 {sum(y < x for x, y in errors)}，'
              f'平 {sum(y == x for x, y in errors)}，负 {sum(y > x for x, y in errors)}。')
    if topic == TSMC:
        mid, high = [mean(pair[i] * 100 / number(r['actual']) for r, pair in zip(rows, errors)) for i in (0, 1)]
        result += (f'样本外平均绝对百分比误差为中点 {fmt(mid)}%、上限 {fmt(high)}%。'
                   f'当季{"超过" if actual > number(row["estimate"]) else "未超过"}上限。')
        if len(rows) == len(WINDOW):
            result += '仅新增四季支持。' if high < mid else '停止外推上限更准确的假设。'
    return result


def rebuild(issues, day):
    today = date.fromisoformat(day)
    topics, book, completed, experiments = {}, {}, {}, []
    events = []
    # The original 24-quarter report predates the machine-readable follow-ups.
    if any('研究实验 · `tsmc-guidance` · ' in i['body'] and '**研究跟踪**' not in i['body'] for i in issues):
        record_forecast(book, TSMC, SEED, START)
        topics[TSMC] = dict(date=START.isoformat(), due=SEED['due'], decision='继续', stage='无')
    for issue in sorted(issues, key=lambda i: (i.get('created_at') or '', i['html_url'])):
        body = issue['body']
        for cycle, start in re.findall(r'^\*\*([周月季年])复核\*\* (\d{4}-\d\d-\d\d) · ', body, re.M):
            completed[cycle] = max(completed.get(cycle, ''), start)
        experiments.extend(re.findall(r'^\*\*配对样本\*\* (.+)$', body, re.M))
        for section in re.split(r'^\*\*研究跟踪\*\* ', body, flags=re.M)[1:]:
            topic, created, due, decision, stage = section.splitlines()[0].split(' · ')
            when = date.fromisoformat(created)
            if (when > today or decision not in DECISIONS or stage not in (*STAGES, '无')
                    or not re.fullmatch('[a-z][a-z0-9-]{1,48}', topic)):
                raise ValueError('invalid_public_history')
            if due != '无':
                date.fromisoformat(due)
            prior = topics.get(topic, {})
            if stage == '无':
                stage = prior.get('stage', '无')
            topics[topic] = dict(date=created, due=due, decision=decision, stage=stage)
            events.append((created, topic, decision, stage))
            for kind, line in re.findall(r'^\*\*(核算实际|锁定预测)\*\* (.+)$', section, re.M):
                if kind == '核算实际':
                    period, actual, disclosed = line.split(' · ')
                    settle(book, topic, dict(period=period, actual=actual, disclosed=disclosed), when)
                elif kind == '锁定预测':
                    period, unit, base, estimate, target = line.split(' · ')
                    record_forecast(book, topic, dict(period=period, unit=unit, baseline=base,
                                                      estimate=estimate, due=target), when)
    cycles = {k: v for k, v in calendar(today).items() if completed.get(k, '') < v}
    due = {k.split('/')[0] for k, v in book.items() if 'actual' not in v and v['due'] <= day}
    active, paused = [], []
    for topic, item in sorted(topics.items(), key=lambda x: x[1]['due']):
        if item['decision'] == '停止':
            continue
        if item['due'] <= day:
            due.add(topic)
        if item['stage'] != '无':
            stale = (today - date.fromisoformat(item['date'])).days >= 14
            if stale or item['decision'] == '搁置':
                paused.append(topic)
            else:
                active.append(topic)
    coverage = {}
    for cycle, start in cycles.items():
        end = date.fromisoformat(start)
        if cycle == '周':
            begin = end - timedelta(days=7)
        elif cycle == '年':
            begin = end.replace(year=end.year - 1)
        else:
            months = 3 if cycle == '季' else 1
            begin = date(end.year - (end.month <= months), (end.month - months - 1) % 12 + 1, 1)
        since = completed.get(cycle, max(START, begin).isoformat())
        period = [e for e in events if since <= e[0] < start]
        scored = [r for r in book.values() if since <= r.get('settled', '') < start]
        wins, ties = 0, 0
        for row in scored:
            base, trial, actual = (number(row[k]) for k in ('baseline', 'estimate', 'actual'))
            wins += abs(trial - actual) < abs(base - actual)
            ties += abs(trial - actual) == abs(base - actual)
        coverage[cycle] = dict(since=since, until_exclusive=start, topics=len({e[1] for e in period}),
                               stopped=len({e[1] for e in period if e[2] == '停止'}),
                               paid_evidence=len({e[1] for e in period if e[3] in STAGES[5:]}),
                               wins=wins, ties=ties, losses=len(scored)-wins-ties)
    return {'date': day, 'cycles': cycles, 'coverage': coverage, 'weekly_review': '周' in cycles,
            'monthly_prototype': '月' in cycles, 'topics': topics, 'due': sorted(due),
            'predictions': book, 'active': active, 'paused': paused, 'experiments': experiments}

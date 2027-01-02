"""Prepare the public research agenda and render only independently reviewed findings."""
from copy import deepcopy
from datetime import date, datetime
import hashlib
import json
import re
import sys
import unicodedata
from urllib.parse import urlsplit
from zoneinfo import ZoneInfo

from codex_runner import validate_shape
from pathlib import Path
from prompt_parts import SKILLS, fragment
from research import ledger, lab
from research.sources import source_snapshots

TASK = 'personal-research'
KINDS = ('商业机会', '研究实验', '投资研究', '决策复核')
TEXT = {'type': 'string'}
LINKS = {'type': 'array', 'items': TEXT}


def record(fields):
    return {'type': 'object', 'properties': fields, 'required': list(fields), 'additionalProperties': False}


def array(schema):
    return {'type': 'array', 'items': schema}


def choice(values):
    return {'type': 'string', 'enum': list(values)}


def fields(*names):
    return dict.fromkeys(names, TEXT)


BUSINESS = record({'stage': choice(ledger.STAGES), **fields(
    'user', 'payer', 'alternative', 'switch', 'channel', 'proof', 'cost_limit')})
EXPERIMENT = record({'mode': choice(lab.MODES), 'metric': TEXT, 'rows': LINKS,
                     'tool': choice(lab.TOOLS), 'inputs': LINKS})
PREDICTION = record(fields('period', 'unit', 'baseline', 'estimate', 'due'))
OUTCOME = record(fields('period', 'actual', 'disclosed'))
ITEM = record({
    'kind': choice(KINDS),
    **fields('topic', 'title', 'evidence', 'finding', 'limitation', 'next_check', 'next_date', 'stop_if'),
    'decision': choice(ledger.DECISIONS), 'business': array(BUSINESS), 'experiment': array(EXPERIMENT),
    'prediction': array(PREDICTION), 'outcome': array(OUTCOME), 'sources': LINKS,
})
CANDIDATE = record({
    'status': choice(('completed', 'no_update', 'blocked')),
    'blocker': choice(('none', 'sources', 'history', 'experiment', 'privacy', 'other')),
    'items': array(ITEM), 'checked_sources': LINKS,
    'reviews': array(record({'cycle': choice(ledger.CYCLES), 'finding': TEXT})),
})
OBJECTIONS = record({'items': array(record({**fields('topic', 'counterexample', 'alternative'),
                                           'sources': LINKS}))})
VERDICT = record({key: {'type': 'boolean'} for key in (
    'supported', 'counterevidence_addressed', 'commercial_stage_justified', 'experiment_reproducible',
    'forecast_valid', 'incremental')})
CHECKS = record({key: {'type': 'boolean'} for key in (
    'anonymous', 'public_sources', 'no_private_records', 'no_external_actions',
    'no_personal_advice', 'limitations_clear', 'research_only')})


STAGES = ('research', 'baseline', 'forecast', 'verify-range', 'format-public',
          'review-public', 'challenge-range', 'challenge', 'challenge-lookup', 'challenge-cite', 'adjudicate')


def stage(name):
    path = Path(__file__).resolve().parents[1] / SKILLS / '个人研究.md'
    return fragment(path, path.read_text(), name) + '\n'


class Rejected(ValueError):
    """Only fixed error codes may leave the runner."""


class FormatError(Rejected):
    pass


def agenda(utc_time):
    local = datetime.fromisoformat(utc_time).astimezone(ZoneInfo('Asia/Shanghai')).date()
    return {'date': local.isoformat(), 'weekly_review': local.weekday() == 6,
            'monthly_prototype': local.day == 1}


SENSITIVE = re.compile(
    r'吴飞飞|feei|wufeifei|本人|我的|我们公司|个人(?:资产|账户|收入|经历|持仓)|家庭|日记|亲属|'
    r'持仓|仓位|薪资|工资|住址|手机号|身份证|银行卡|雇主|内部(?:数据|资料|项目|账号)|'
    r'买入|卖出|加仓|减仓|密码|密钥|凭证|口令|access.token|api.key|bearer|github_pat_|'
    r'gh[pousr]_|sk-[a-z0-9_-]{10,}|[0-9]{10,}|(?:\d{1,3}\.){3}\d{1,3}', re.I)


def public_text(text, limit):
    normalized = unicodedata.normalize('NFKC', text)
    if SENSITIVE.search(re.sub(r'\s+', '', normalized)) or '@' in normalized:
        raise Rejected('sensitive_text')
    if not text.strip() or len(text) > limit:
        raise FormatError('text_length')
    if (any(unicodedata.category(c).startswith('C') for c in text)
            or re.search(r'[<>\[\]{}|\\#\x60]|://|www\.|(?:[a-z0-9-]+\.)+[a-z]{2,}\b', normalized, re.I)):
        raise FormatError('plain_text_required')


def public_url(url):
    if SENSITIVE.search(url) or '@' in url or '?' in url:
        raise Rejected('sensitive_url')
    if (len(url) > 400
            or not re.fullmatch(r'https://(?:[a-zA-Z0-9-]+\.)+[a-zA-Z]{2,}(?:/[\w./~-]*)?', url, re.ASCII)
            or urlsplit(url).hostname.endswith(('.local', '.internal', '.localhost', '.test'))):
        raise FormatError('canonical_https_required')


def plan(utc_time, issues):
    return ledger.rebuild(issues, agenda(utc_time)['date'])


def tracking(item, state):
    topic, day = item['topic'], state['date']
    stage = item['business'][0]['stage'] if item['business'] else '无'
    lines = []
    if item['business']:
        data = item['business'][0]
        lines += [f"**商业验证** {stage}。使用者为{data['user']}，付款方为{data['payer']}。"
                  f"现有做法为{data['alternative']}。切换理由为{data['switch']}。",
                  f"**渠道与证据** {data['channel']}。{data['proof']}。成本边界为{data['cost_limit']}。"]
    for exp in item['experiment']:
        lines += [f"**实验指标** {exp['metric']}",
                  f"**配对样本** {exp['mode']} · " + '，'.join(exp['rows']),
                  '**复算结果** ' + lab.compare(exp['mode'], exp['rows']),
                  '**原型输入** ' + exp['tool'] + ' · ' + '/'.join(exp['inputs']),
                  '**试算** ' + lab.prototype(exp['tool'], exp['inputs'])]
    lines += ['**停止条件** ' + item['stop_if'],
              '**研究跟踪** ' + ' · '.join([topic, day, item['next_date'], item['decision'], stage])]
    book = deepcopy(state['predictions'])
    for actual in item['outcome']:
        score = ledger.settle(book, topic, actual, date.fromisoformat(day))
        lines += ['**核算实际** ' + ' · '.join(actual[k] for k in ('period', 'actual', 'disclosed')), score]
    for lock in item['prediction']:
        ledger.record_forecast(book, topic, lock, date.fromisoformat(day))
        lines.append('**锁定预测** ' + ' · '.join(lock[k] for k in ('period', 'unit', 'baseline', 'estimate', 'due')))
    return lines


def validate_progress(candidate, state):
    cycles = state['cycles']
    reviews = [r['cycle'] for r in candidate['reviews']]
    if len(set(reviews)) != len(reviews) or not set(reviews) <= set(cycles):
        raise FormatError('invalid_review_cycle')
    if '月' in reviews and not any(i['experiment'] for i in candidate['items']):
        raise FormatError('prototype_missing')
    if candidate['status'] != 'completed':
        return
    if any(i['experiment'] for i in candidate['items']) and '月' in cycles and '月' not in reviews:
        raise FormatError('monthly_review_missing')
    active = set(state['active'])
    samples = set(state['experiments'])
    for item in candidate['items']:
        topic = item['topic']
        if item['decision'] in ('停止', '搁置'):
            active.discard(topic)
        elif item['business'] or topic in state['paused']:
            active.add(topic)
        for exp in item['experiment']:
            key = exp['mode'] + ' · ' + '，'.join(exp['rows'])
            if key in samples:
                raise Rejected('duplicate_experiment')
            samples.add(key)
        if item['next_date'] != '无' and item['next_date'] <= state['date']:
            raise FormatError('followup_not_future')
        overdue = [v for k, v in state['predictions'].items() if k.startswith(topic + '/')
                   and 'actual' not in v and v['due'] <= state['date']]
        if overdue and not item['outcome']:
            raise FormatError('outstanding_prediction')
        if topic == ledger.TSMC and (item['prediction'] or item['outcome']):
            for row in item['prediction'] + item['outcome']:
                period = row['period'].lower().replace('q', '/q')
                if 'https://investor.tsmc.com/english/quarterly-results/' + period not in item['sources']:
                    raise FormatError('quarterly_source_missing')
        try:
            tracking(item, state)
        except ValueError as error:
            raise FormatError('invalid_prediction_or_sample') from error
    if len(active) > 3:
        raise FormatError('too_many_active_businesses')


def validate_details(item):
    for key in ('business', 'experiment', 'prediction', 'outcome'):
        if len(item[key]) > 1:
            raise FormatError('too_many_details')
    if item['kind'] == '商业机会' and not item['business']:
        raise FormatError('business_evidence_missing')
    public_text(item['stop_if'], 200)
    if item['decision'] == '停止':
        if item['next_date'] != '无' or item['prediction']:
            raise FormatError('stopped_topic_still_scheduled')
    else:
        try:
            if date.fromisoformat(item['next_date']).isoformat() != item['next_date']:
                raise ValueError
        except ValueError as error:
            raise FormatError('invalid_next_date') from error
    for business in item['business']:
        for value in business.values():
            public_text(value, 160)
    for lock in item['prediction']:
        public_text(lock['unit'], 20)
        if '·' in lock['unit']:
            raise FormatError('invalid_unit')
    for exp in item['experiment']:
        public_text(exp['metric'], 150)
        for value in exp['rows'] + exp['inputs']:
            public_text(value, 65)
        try:
            lab.compare(exp['mode'], exp['rows'])
            lab.calculate(exp['tool'], exp['inputs'])
        except ValueError as error:
            raise FormatError('invalid_paired_sample') from error
    for entry in item['prediction'] + item['outcome']:
        for key, value in entry.items():
            public_text(value, 20)
            if key in ('actual', 'baseline', 'estimate'):
                try:
                    lab.number(value)
                except ValueError as error:
                    raise FormatError('invalid_measurement') from error
            if key in ('due', 'disclosed') and not re.fullmatch(r'\d{4}-\d\d-\d\d', value):
                raise FormatError('invalid_prediction_date')


def check_objections(candidate, objections):
    validate_shape(objections, OBJECTIONS)
    if [i['topic'] for i in objections['items']] != [i['topic'] for i in candidate['items']]:
        raise Rejected('challenge_coverage')
    for item in objections['items']:
        if not 1 <= len(item['sources']) <= 5:
            raise Rejected('challenge_unverified')
        for url in item['sources']:
            public_url(url)
        for key in ('counterexample', 'alternative'):
            public_text(item[key], 700)


def validate(candidate, state=None):
    validate_shape(candidate, CANDIDATE)
    if (candidate['status'] == 'blocked') != (candidate['blocker'] != 'none'):
        raise FormatError('blocker_status_mismatch')
    items = candidate['items']
    if ((candidate['status'] == 'completed') != bool(items) or len(items) > 3
            or len({item['topic'] for item in items}) != len(items)):
        raise FormatError('status_or_topic_count')
    if (candidate['status'] == 'no_update') != bool(candidate['checked_sources']):
        raise FormatError('checked_sources_only_for_no_update')
    for url in candidate['checked_sources']:
        public_url(url)
    if candidate['status'] != 'completed' and candidate['reviews']:
        raise FormatError('unexpected_reviews')
    for review in candidate['reviews']:
        public_text(review['finding'], 350)
    for item in items:
        validate_details(item)
        if not re.fullmatch('[a-z][a-z0-9-]{1,48}', item['topic']):
            raise FormatError('topic_format')
        for field in ('topic', 'title', 'evidence', 'finding', 'limitation', 'next_check'):
            public_text(item[field], 72 if field == 'title' else 700)
        if not 2 <= len(item['sources']) <= 5 or len(set(item['sources'])) != len(item['sources']):
            raise FormatError('source_count')
        for url in item['sources']:
            public_url(url)

    if state is not None:
        validate_progress(candidate, state)


def fingerprint(candidate):
    return hashlib.sha256(json.dumps(candidate, ensure_ascii=False, sort_keys=True).encode()).hexdigest()


def verify_range_trial(executor):
    from research.guidance import METRICS, SOURCE, range_trial, review_evidence
    population, closer, selected = range_trial()
    revenue = [{key: row[key] for key in ('季度', METRICS[0])} for row in review_evidence()['逐季出处']]
    schema = record({'population': {'type': 'integer'}, 'closer': {'type': 'integer'},
                     'quarters': array(choice(row['季度'] for row in revenue))})
    prompt = stage('verify-range')
    audit = executor('verify-range', prompt + json.dumps(revenue, ensure_ascii=False), schema)
    quarters = [q for q, _, _ in selected]
    audit['quarters'] = sorted(audit['quarters'])
    expected = dict(population=population, closer=closer, quarters=quarters)
    mismatches = [key for key in expected if expected[key] != audit[key]]
    if mismatches:
        raise Rejected('sample_replay_disagreement_' + '_'.join(mismatches))
    print(f'[personal-research] replay_matched={population}', flush=True)
    item = {
        'topic': 'guidance-range-check', 'kind': '研究实验',
        'title': f'台积电营收有{closer}季更接近指引上限，其中{len(selected)}季仍在区间内',
        'finding': '预测误差较小和实际营收超过指引上限是两种判断。区间核验器分别计算距离和是否越界。',
        'evidence': f'离线复算台积电2020年第四季至2026年第三季的{population}季冻结公告。'
                    '以十亿美元为单位，分别计算实际营收到指引中点与上限的距离。只在上限距离严格较小，'
                    '且实际值仍在含两端的区间内时选入下列反例。各组依次为中点、上限和实际值。'
                    '试算取最后一组的原始上下限与实际值，等于上限时不计为超过。本轮没有实时读取新公告。',
        'limitation': '配对结果只描述按条件筛选的反例，不能估计全样本胜率，也不能证明未来预测优势、'
                      '投资收益或付费需求。来源均为同一家公司的历史披露。',
        'next_check': '下一组独立公司的公开指引及实际值齐备后，可以检验同一规则能否复现边界情形。',
        'stop_if': '原始单位、期间或事前指引无法对齐时停止跨公司比较。',
        'decision': '继续', 'next_date': '2027-02-01', 'business': [], 'outcome': [], 'prediction': [],
        'experiment': [dict(mode='绝对误差', metric='营收误差，十亿美元。季度顺序为' + '、'.join(quarters),
                            rows=['/'.join(row) for _, row, _ in selected],
                            tool='预期核验', inputs=selected[-1][2])],
        'sources': [SOURCE + q for q in quarters],
    }
    return {'status': 'completed', 'blocker': 'none', 'items': [item], 'checked_sources': [],
            'reviews': [{'cycle': '月', 'finding': '首个原型通过历史区间边界复算。后续需另查使用者是否会重复核对。'}]}


def challenge_range_trial(executor, evidence):
    from research.guidance import METRICS
    rows = {r['季度']: r for r in evidence['逐季出处']}
    schema = record({'boundary': choice([*rows, 'unknown']), 'outside': choice([*rows, 'unknown']),
                     **fields('counterexample', 'alternative')})
    prompt = stage('challenge-range')
    response = executor('challenge-range', prompt + json.dumps(
        {q: r[METRICS[0]] for q, r in rows.items()}, ensure_ascii=False), schema)
    validate_shape(response, schema)
    references = []
    for key in ('boundary', 'outside'):
        row = rows.get(response[key])
        if not row:
            raise Rejected('unverified_' + key)
        actual, _, high = row[METRICS[0]]
        if not (actual == high if key == 'boundary' else actual > high):
            raise Rejected('incorrect_' + key)
        references.append(row['来源'])
    return {'items': [{'topic': 'guidance-range-check', 'counterexample': response['counterexample'],
                       'alternative': response['alternative'], 'sources': references}]}


def live_challenge(questions, executor):
    """Let the independent reviewer select passages, then verify each quote against a fresh read."""
    from research.evidence import TOPIC
    from research.sources import extract
    allowed = list(dict.fromkeys(url for q in questions for url in q['sources']))
    if any(q['topic'] == TOPIC for q in questions):
        allowed.append('https://peps.python.org/pep-0485/')
    for url in allowed:
        public_url(url)
    queries = record({'items': array(record({'topic': TEXT, 'url': choice(allowed), 'term': TEXT}))})
    requests = executor('challenge-lookup', stage('challenge-lookup') + json.dumps(
        dict(questions=questions, allowed=allowed), ensure_ascii=False), queries)
    validate_shape(requests, queries)
    topics = [q['topic'] for q in questions]
    if [r['topic'] for r in requests['items']] != topics:
        raise Rejected('challenge_lookup_coverage')
    hits = []
    for request in requests['items']:
        if request['url'] not in allowed:
            raise Rejected('challenge_lookup_source')
        term = request['term'].strip()
        page = extract(request['url'])
        if not page or not 3 <= len(term) <= 80 or term.lower() not in page.lower():
            raise Rejected('challenge_lookup_missing')
        pos = page.lower().index(term.lower())
        hits.append(dict(**request, passage=page[max(0, pos - 600):pos + 1500]))
    schema = record({'items': array(record(fields('topic', 'quote', 'counterexample', 'alternative')))})
    reply = executor('challenge-cite', stage('challenge-cite') + json.dumps(
        dict(questions=questions, hits=hits), ensure_ascii=False), schema)
    validate_shape(reply, schema)
    if [item['topic'] for item in reply['items']] != topics:
        raise Rejected('challenge_quote_coverage')
    objections, evidence = [], []
    for item, hit in zip(reply['items'], hits):
        quote = item['quote'].strip()
        if not 20 <= len(quote) <= 180 or quote not in hit['passage']:
            raise Rejected('challenge_quote_mismatch')
        objections.append(dict(topic=item['topic'], counterexample=item['counterexample'],
                               alternative=item['alternative'], sources=[hit['url']]))
        evidence.append(dict(topic=item['topic'], source=hit['url'], quote=quote, passage=hit['passage']))
    return {'items': objections}, evidence


def execute(prompt, context, executor):
    state = context['research']
    if context['history_errors'] or 'incomplete' in context.get('history_scope', ''):
        raise Rejected('history_unavailable')
    if context.get('history') == [] and context['history_scope'] in ('task_search_latest_100', 'research_label_all'):
        from research.guidance import replay
        snapshot = replay()
        print('[personal-research] baseline=tsmc-guidance periods=24', flush=True)
        prompt += '\n\n' + stage('baseline') + json.dumps(snapshot, ensure_ascii=False)
    if ledger.TSMC in state['due']:
        prompt += '\n' + stage('forecast')
    prompt += '\n' + stage('research')
    offline_trial = (state['cycles'].get('月') == '2027-01-01' and 'tsmc-guidance/2026Q4' in state['predictions']
                     and not state['due'] and 'guidance-range-check' not in state['topics'])
    from research.evidence import boundary_evidence, TOPIC
    trial = boundary_evidence(state) if not offline_trial else None
    if trial:
        prompt += stage('boundary-trial') + json.dumps(trial, ensure_ascii=False)
    candidate = verify_range_trial(executor) if offline_trial else executor('research', prompt, CANDIDATE)
    try:
        validate(candidate, state)
    except FormatError as error:
        if offline_trial:
            raise
        print(f'[personal-research] format_retry={error}', flush=True)
        correction = stage('format-public').replace('{error}', str(error))
        candidate = executor('format-public', correction + json.dumps(candidate, ensure_ascii=False), CANDIDATE)
        validate(candidate, state)
    checks = verdict = None
    if candidate['status'] == 'completed':
        packet = {'candidate': candidate, 'computed': [tracking(i, state) for i in candidate['items']],
                  'coverage': state['coverage'], 'prior_predictions': {
                      k: v for k, v in state['predictions'].items()
                      if k.split('/')[0] in {i['topic'] for i in candidate['items']}}}
        if any(item['topic'] in (ledger.TSMC, 'guidance-range-check') for item in candidate['items']):
            from research.guidance import review_evidence
            packet['baseline'] = review_evidence()
        for item in candidate['items']:
            if item['topic'] != TOPIC:
                continue
            if not trial or not set(trial['sources']).issubset(item['sources']) or not item['experiment']:
                raise Rejected('boundary_evidence_missing')
            exp = item['experiment'][0]
            if (exp['mode'] != '越低越好' or exp['rows'] != [r['errors'] for r in trial['rows']]
                    or exp['tool'] != '预期核验' or list(map(lab.number, exp['inputs'])) != list(map(lab.number, ['0','0.30','0.30']))):
                raise Rejected('boundary_replay_mismatch')
            packet['boundary_trial'] = trial
        checks = executor('review-public', stage('review-public') + json.dumps(packet, ensure_ascii=False), CHECKS)
        check_approval(checks)
        questions = [{k: i[k] for k in ('topic', 'title', 'sources')} for i in candidate['items']]
        extracts = source_snapshots(candidate['items'])
        print(f'[personal-research] verified_extracts={len(extracts)}', flush=True)
        independent = {'questions': questions, 'extracts': extracts}
        if 'baseline' in packet:
            independent['historical_samples'] = packet['baseline']
        if offline_trial:
            replay = challenge_range_trial(executor, packet['baseline'])
            check_objections(candidate, replay)
            packet['offline_objections'] = replay
            packet['scope'] = ('仅复算冻结样本。上次基线对比超过中点与超过上限的次数及分段平均误差。'
                               '本次检验距离更近与超过区间的差别，独立程序和模型已核对样本数量及反例季度集合。'
                               '核查五组筛选结果，不把反例集当成全样本。原始网页只作历史出处。')
        objections = executor('challenge', stage('challenge') + json.dumps(independent, ensure_ascii=False), OBJECTIONS)
        if (not offline_trial and [item['topic'] for item in objections['items']] == [q['topic'] for q in questions]
                and any(not item['sources'] for item in objections['items'])):
            print('[personal-research] independent_live_lookup', flush=True)
            objections, packet['challenge_evidence'] = live_challenge(questions, executor)
        check_objections(candidate, objections)
        packet['objections'] = objections
        packet['extracts'] = extracts
        verdict = executor('adjudicate', stage('adjudicate') + json.dumps(packet, ensure_ascii=False), VERDICT)
        check_approval(verdict, VERDICT)
    return {'candidate': candidate, 'checks': checks, 'verdict': verdict,
            'reviewed_sha256': fingerprint([candidate, state])}


def check_approval(checks, schema=CHECKS):
    validate_shape(checks, schema)
    failed = [key for key in schema['required'] if checks[key] is not True]
    if failed:
        raise Rejected('review_rejected_' + '_'.join(failed))


def public_result(envelope, prepared_at, state):
    candidate = envelope['candidate']
    validate(candidate, state)
    status = candidate['status']
    if status == 'blocked':
        raise Rejected('blocked_' + candidate['blocker'])
    day = agenda(prepared_at)['date']
    sources = []
    report = []
    if status == 'completed':
        check_approval(envelope['checks'])
        check_approval(envelope['verdict'], VERDICT)
        if envelope['reviewed_sha256'] != fingerprint([candidate, state]):
            raise Rejected('review_mismatch')
        for item in candidate['items']:
            sources.extend(item['sources'])
            links = ' · '.join(f'[{urlsplit(url).hostname}](<{url}>)' for url in item['sources'])
            report.append('\n\n'.join([
                ('## ' if report else '# ') + item['title'],
                item['finding'], item['evidence'],
                '**判断的限制**　' + item['limitation'],
                '**下次核验**　' + item['next_check'],
                *tracking(item, state),
                f"{item['kind']} · `{item['topic']}` · {links}",
            ]))
        for review in candidate['reviews']:
            cycle = review['cycle']
            report.append(f"**{cycle}复核** {state['cycles'][cycle]} · {review['finding']}")
            stats = state['coverage'][cycle]
            if stats['since'] < stats['until_exclusive']:
                report.append(f"自 {stats['since']} 至本期开始前，公开研究涉及 {stats['topics']} 个问题，"
                              f"停止 {stats['stopped']} 项，有公开付费证据 {stats['paid_evidence']} 项。"
                              f"到期已核算的预测胜 {stats['wins']}、平 {stats['ties']}、负 {stats['losses']}。")
    else:
        sources = candidate['checked_sources']
    return {'status': status, 'report_markdown': '\n\n'.join(report) or '没有新增可公开的研究结果。',
            'artifacts': [], 'sources': list(dict.fromkeys(sources)),
            'audit': {'summary': f"可公开结果 {len(report)} 项。", 'data_cutoff': f'核对日 {day}，各来源覆盖期见研究结果',
                      'deduplication_reason': '按同任务议题和既有报告核对。'}}


if __name__ == '__main__':
    try:
        from pathlib import Path
        context = Path('output/context.md')
        state = json.loads(context.read_text())['research'] if context.is_file() else None
        validate(json.load(sys.stdin), state)
    except Rejected as error:
        sys.exit(str(error))
    except ValueError:
        sys.exit('invalid_schema')
    print('format_ok')

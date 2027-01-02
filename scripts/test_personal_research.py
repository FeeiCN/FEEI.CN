import copy
from datetime import date
import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import Mock, patch

import automation_tasks as tasks
import personal_research as research
from research import ledger, lab, private_review, sources
from research.guidance import BASELINE, compare, display
import run_automation_task as runner


class PersonalResearchTests(unittest.TestCase):
    def setUp(self):
        previous = patch.object(tasks.publication, 'history', return_value=[])
        previous.start()
        self.addCleanup(previous.stop)
        self.task = next(t for t in tasks.tasks() if t['id'] == research.TASK)
        self.item = {
            'topic': 'tsmc-guidance', 'kind': '研究实验', 'title': '如何检验营收指引',
            'evidence': '对比连续两季公布的美元营收。', 'finding': '比较基准会改变结论。',
            'limitation': '一家公司样本有限。', 'next_check': '下季财报发布后复算误差。',
            'stop_if': '四季后误差未降低就停止。', 'next_date': '2099-01-01', 'decision': '继续',
            'business': [], 'prediction': [], 'outcome': [], 'experiment': [],
            'sources': ['https://investor.tsmc.com/english/quarterly-results/2026/q2',
                        'https://investor.tsmc.com/english/quarterly-results/2026/q3'],
        }
        self.candidate = {'status': 'completed', 'blocker': 'none', 'items': [self.item], 'checked_sources': [], 'reviews': []}
        self.checks = dict.fromkeys(research.CHECKS['required'], True)
        self.objections = {'items': [{'topic': self.item['topic'], 'counterexample': '部分季度相反。',
                                      'alternative': '样本偏差。', 'sources': self.item['sources']}]}
        self.verdict = dict.fromkeys(research.VERDICT['required'], True)
        self.state = ledger.rebuild([], '2027-01-01')
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.out = Path(self.temp.name).resolve() / 'output'
        env = patch.dict(os.environ, {'GITHUB_REPOSITORY': 'owner/project', 'GITHUB_RUN_ID': '123',
                                      'GITHUB_STEP_SUMMARY': '', 'REVIEW_ISSUE': '', 'REVIEW_COMMENT': '',
                                      'REVIEW_REQUEST_DIGEST': ''})
        env.start()
        self.addCleanup(env.stop)

    def prepare(self, issues=None, errors=None):
        history = {'scope': 'task_search_latest_100', 'comments_scope': 'latest_10',
                   'errors': errors or [], 'issues': issues or []}
        with patch('scheduled_issue_review.read_task_history', return_value=history) as read, \
                patch.object(tasks, 'collect_personal_data') as collect:
            tasks.prepare(self.task, self.out)
            read.assert_called_once_with('owner/project', research.TASK)
            collect.assert_not_called()
        context = json.loads((self.out / 'context.md').read_text())
        self.assertNotIn('repository_activity', context)
        self.assertNotIn('personal_data_index', context)
        self.assertIn('research', context)
        self.assertFalse((self.out / 'schema.json').exists())

    def test_daily_schedule_and_local_periods(self):
        self.assertEqual(self.task['schedule'], ['30 0 * * *'])
        self.assertTrue(self.task['manual'])
        self.assertEqual(research.agenda('2027-07-31T16:30:00+00:00'),
                         {'date': '2027-08-01', 'weekly_review': True, 'monthly_prototype': True})
        self.assertFalse(research.agenda('2027-08-02T00:30:00+00:00')['weekly_review'])
        self.assertFalse(research.agenda('2027-08-08T00:30:00+00:00')['monthly_prototype'])

    def test_public_draft_and_exact_replay(self):
        self.prepare()
        executor = Mock(side_effect=[self.candidate, self.checks, self.objections, self.verdict])
        runner.execute(research.TASK, self.out, executor)
        self.assertEqual([c.args[0] for c in executor.call_args_list], ['research', 'review-public', 'challenge', 'adjudicate'])
        self.assertIn('原始季报样例', executor.call_args_list[0].args[1])
        self.assertIn(research.stage('baseline'), executor.call_args_list[0].args[1])
        packet = json.loads(executor.call_args_list[1].args[1].removeprefix(research.stage('review-public')))
        self.assertEqual(len(packet['baseline']['逐季出处']), 24)
        self.assertEqual(packet['candidate'], self.candidate)
        with patch.object(tasks, 'gh') as gh, patch.dict(os.environ, {
                'RUNNER_TEMP': self.temp.name, 'GITHUB_OUTPUT': str(self.out / 'test-output')}):
            tasks.deliver(self.task, self.out)
            gh.assert_not_called()
        envelope = json.loads((self.out.parent / 'reviewed/draft.json').read_text())
        body = envelope['draft']['files'][0]['content']
        self.assertIn('<!-- report-sha256:', body)
        self.assertIn(self.item['sources'][0], body)
        self.assertIn(self.item['topic'], body)
        self.assertNotIn('reviewed_sha256', body)
        self.assertNotIn('逐季出处', body)
        self.prepare([{'html_url': 'https://github.com/owner/project/issues/8',
                       'title': self.item['title'], 'updated_at': '2027-01-01', 'body': body}])
        rerun = Mock(side_effect=[self.candidate, self.checks, self.objections, self.verdict])
        runner.execute(research.TASK, self.out, rerun)
        self.assertNotIn('原始季报样例', rerun.call_args_list[0].args[1])
        self.assertNotIn(research.stage('baseline'), rerun.call_args_list[0].args[1])
        with patch.object(tasks, 'gh') as gh:
            tasks.deliver(self.task, self.out)
            gh.assert_not_called()

    def test_untrusted_fields_are_never_published(self):
        for value in ['这是我的持仓', '13812345678', 'a@sample.org', 'ＷＷＷ．example.com',
                      '内\u200b部数据', '客户 <img src=x>', '链接 [标题](地址)', '核对\n# 隐藏标题']:
            with self.subTest(value=value), self.assertRaises(ValueError):
                research.validate({**self.candidate, 'items': [{**self.item, 'finding': value}]})
        for url in ['https://example.com/?token=abcd', 'https://example.com/%40',
                    'http://example.com/', 'https://127.0.0.1/', 'https://feei.cn/data/',
                    'https://a.example.com#secret', 'https://a:b@example.com/']:
            with self.subTest(url=url), self.assertRaises(ValueError):
                research.public_url(url)
        for fields in [{'files': []}, {'items': [self.item] * 2},
                       {'items': [{**self.item, 'sources': self.item['sources'][:1]}]},
                       {'items': [{**self.item, 'raw_comment': 'hidden'}]}]:
            with self.assertRaises(ValueError):
                research.validate({**self.candidate, **fields})

    def test_review_is_required_and_bound_to_body(self):
        self.prepare()
        for field in self.checks:
            with self.subTest(field=field), self.assertRaisesRegex(research.Rejected, 'review_rejected_' + field):
                runner.execute(research.TASK, self.out,
                               Mock(side_effect=[self.candidate, {**self.checks, field: False}]))
        self.assertFalse((self.out / 'result.json').exists())
        runner.execute(research.TASK, self.out, Mock(side_effect=[self.candidate, self.checks, self.objections, self.verdict]))
        result_file = self.out / 'result.json'
        envelope = json.loads(result_file.read_text())
        altered = copy.deepcopy(envelope)
        altered['candidate']['items'][0]['finding'] = '另一个表述'
        with patch.object(tasks, 'gh') as gh:
            for record in [altered, {**envelope, 'checks': None}]:
                result_file.write_text(json.dumps(record))
                with self.assertRaises(ValueError):
                    tasks.deliver(self.task, self.out)
            gh.assert_not_called()

    def test_reviewer_cannot_use_research_tools(self):
        self.out.mkdir()
        executor = runner.CodexExecutor(self.out)

        def respond(prompt, **options):
            self.assertFalse(options['allow_shell'])
            self.assertEqual(options['search'], 'disabled')
            self.assertIsNone(options['permissions'])
            options['output'].write_text(json.dumps(self.checks))

        with patch.object(runner, 'run_codex', side_effect=respond):
            self.assertEqual(executor('review-public', 'review', research.CHECKS), self.checks)
            self.assertEqual(executor('format-public', 'format', research.CHECKS), self.checks)
            self.assertEqual(executor('adjudicate', 'judge', research.CHECKS), self.checks)

    def test_format_retry_precedes_review_but_sensitive_text_is_not_retried(self):
        context = {'history_errors': [], 'research': self.state}
        malformed = copy.deepcopy(self.candidate)
        malformed['items'][0]['evidence'] = '复算 guidance.py'
        executor = Mock(side_effect=[malformed, self.candidate, self.checks, self.objections, self.verdict])
        result = research.execute('prepare', context, executor)
        self.assertEqual(result['candidate'], self.candidate)
        self.assertEqual([c.args[0] for c in executor.call_args_list],
                         ['research', 'format-public', 'review-public', 'challenge', 'adjudicate'])
        with self.assertRaises(research.FormatError):
            research.execute('prepare', context, Mock(return_value=malformed))
        malformed['items'][0]['evidence'] = '个人持仓'
        executor = Mock(return_value=malformed)
        with self.assertRaisesRegex(research.Rejected, '^sensitive_text$'):
            research.execute('prepare', context, executor)
        self.assertEqual(executor.call_count, 1)

    def test_incomplete_history_and_blocked_results_are_private(self):
        self.prepare(errors=['历史获取失败'])
        call = Mock()
        with self.assertRaises(ValueError):
            runner.execute(research.TASK, self.out, call)
        call.assert_not_called()
        self.prepare()
        with patch.object(tasks, 'gh') as gh:
            with self.assertRaisesRegex(research.Rejected, 'blocked_sources'):
                runner.execute(research.TASK, self.out,
                               Mock(return_value={'status': 'blocked', 'blocker': 'sources',
                                                  'items': [], 'reviews': [], 'checked_sources': []}))
            gh.assert_not_called()
        self.assertFalse((self.out / 'report.md').exists())

    def test_no_update_is_silent(self):
        self.prepare()
        call = Mock(return_value={'status': 'no_update', 'blocker': 'none',
                                  'items': [], 'reviews': [], 'checked_sources': self.item['sources']})
        runner.execute(research.TASK, self.out, call)
        self.assertEqual(call.call_count, 1)
        with patch.object(tasks, 'gh') as gh:
            tasks.deliver(self.task, self.out)
            gh.assert_not_called()
        self.assertEqual(json.loads((self.out / 'metadata.json').read_text())['status'], 'no_update')

    def test_scheduled_challenges_inherit_model_in_separate_calls(self):
        self.out.mkdir()
        def respond(prompt, **options):
            self.assertIsNone(options['model'])
            self.assertFalse(options['allow_shell'])
            self.assertIsNone(options['permissions'])
            options['output'].write_text(json.dumps(self.objections))

        with patch.dict(os.environ, OPENAI_MODEL='gpt-6.3-astra', GITHUB_EVENT_NAME='schedule'), \
                patch.object(runner, 'run_codex', side_effect=respond) as call:
            executor = runner.CodexExecutor(self.out)
            for phase in ('challenge', 'challenge-range'):
                executor(phase, 'verify', research.OBJECTIONS)
            self.assertEqual([c.kwargs['search'] for c in call.call_args_list], ['live', 'disabled'])

    def test_distinct_model_independent_views_and_rejection(self):
        self.out.mkdir()
        def respond(prompt, **options):
            self.assertFalse(options['allow_shell'])
            self.assertEqual(options['search'], 'live')
            self.assertNotEqual(options['model'], os.environ['OPENAI_MODEL'])
            self.assertIsNone(options['permissions'])
            options['output'].write_text(json.dumps(self.objections))

        for model in ('gpt-6-astra', 'gpt-6.1-sol'):
            with patch.dict(os.environ, OPENAI_MODEL=model, GITHUB_EVENT_NAME='workflow_dispatch'), patch.object(runner, 'run_codex', side_effect=respond):
                runner.CodexExecutor(self.out)('challenge', 'verify', research.OBJECTIONS)
        context = {'history_errors': [], 'research': self.state}
        for failed in self.verdict:
            call = Mock(side_effect=[self.candidate, self.checks, self.objections, {**self.verdict, failed: False}])
            with self.assertRaisesRegex(research.Rejected, failed):
                research.execute('prepare', context, call)
            self.assertNotIn(self.item['finding'], call.call_args_list[2].args[1])
            self.assertIn('样本偏差', call.call_args_list[3].args[1])
        for key, bad in [('sources', []), ('topic', 'other'), ('alternative', '本人账户')]:
            objections = copy.deepcopy(self.objections)
            objections['items'][0][key] = bad
            with self.assertRaises(ValueError):
                research.check_objections(self.candidate, objections)

    def test_late_cycles_and_published_prototype_replay(self):
        self.assertEqual(ledger.rebuild([], '2028-01-03')['cycles'],
                         {'周': '2028-01-02', '月': '2028-01-01', '季': '2028-01-01', '年': '2028-01-01'})
        self.candidate['reviews'] = [{'cycle': '月', 'finding': '比较预测区间。'}]
        with self.assertRaisesRegex(ValueError, 'prototype_missing'):
            research.validate(self.candidate, self.state)
        self.item['experiment'] = [dict(mode='绝对误差', metric='误差', rows=['1/2/1', '1/2/1.5', '1/2/2'],
                                        tool='预期核验', inputs=['52.3', '54.3', '53.8'])]
        call = Mock(side_effect=[self.candidate, self.checks, self.objections, self.verdict])
        envelope = research.execute('prepare', {'history_errors': [], 'research': self.state}, call)
        result = research.public_result(envelope, '2027-01-01T00:30:00+00:00', self.state)
        body = result['report_markdown']
        self.assertIn('等误差点 53.8', body)
        self.assertIn('实验胜 1，平 1，负 1', next(lab.reproduce(body)))
        history = [{'body': body, 'html_url': 'test'}]
        state = ledger.rebuild(history, '2027-01-02')
        self.assertNotIn('月', state['cycles'])
        self.assertIn('月', ledger.rebuild(history, '2027-02-02')['cycles'])
        self.candidate['reviews'] = []
        with self.assertRaisesRegex(ValueError, 'duplicate_experiment'):
            research.validate(self.candidate, state)
        self.assertIn('净节省 -10', lab.calculate('节省时间', ['3', '2', '2', '10']))
        self.assertIn('保本订单数 4', lab.calculate('收支平衡', ['10', '5', '2', '8']))
        self.assertIn('换到乙节省 2', lab.calculate('方案比价', ['0', '2', '0', '1', '2']))
        for bad in [['1/2', 'x/3'], ['1/2/3', '2/3'], ['1/2'], ['NaN/1', '0/3']]:
            with self.assertRaises(ValueError):
                lab.compare('越高越好', bad)

    def test_business_capacity_and_staleness(self):
        self.item.update(kind='商业机会', topic='fourth')
        with self.assertRaisesRegex(ValueError, 'business_evidence_missing'):
            research.validate(self.candidate)
        self.item['business'] = [dict(stage='需求', user='团队', payer='部门', alternative='手工核对',
                                      switch='节省时间', channel='公开渠道', proof='出现重复请求', cost_limit='一小时')]
        issues = [dict(html_url=x, body=f'**研究跟踪** {x} · 2027-01-01 · 2027-01-03 · 继续 · 需求')
                  for x in ('one', 'two', 'three')]
        with self.assertRaisesRegex(ValueError, 'too_many_active_businesses'):
            research.validate(self.candidate, ledger.rebuild(issues, '2027-01-04'))
        state = ledger.rebuild(issues, '2027-01-15')
        self.assertEqual(len(state['paused']), 3)
        self.assertEqual(len(state['due']), 3)
        research.validate(self.candidate, state)
        self.item['business'][0]['proof'] = '我的账户'
        with self.assertRaises(research.Rejected):
            research.validate(self.candidate, state)

    def test_locked_sample_and_four_quarter_stop(self):
        history = [{'html_url': 'test', 'body': '研究实验 · `tsmc-guidance` · 来源'}]
        state = ledger.rebuild(history, '2027-01-14')
        self.assertFalse(state['due'])
        self.assertEqual(ledger.rebuild(history, '2027-01-15')['due'], [ledger.TSMC])
        book = state['predictions']
        first = dict(period='2026Q4', actual='53.8', disclosed='2027-01-14')
        with self.assertRaises(ValueError):
            ledger.settle(book, ledger.TSMC, first, date(2027, 1, 14))
        with self.assertRaises(ValueError):
            ledger.record_forecast(book, ledger.TSMC, ledger.SEED, ledger.START)
        self.assertIn('平 1', ledger.settle(book, ledger.TSMC, first, date(2027, 1, 15)))
        with self.assertRaises(ValueError):
            ledger.settle(book, ledger.TSMC, first, date(2027, 1, 16))
        for i, period in enumerate(ledger.WINDOW[1:]):
            due = date(2027, 4 + 3*i, 20)
            ledger.record_forecast(book, ledger.TSMC, dict(ledger.SEED, period=period, due=due.isoformat()),
                                   date(2027, 1 + 3*i, 21))
            score = ledger.settle(book, ledger.TSMC, dict(first, period=period, disclosed=due.isoformat(),
                                                          actual='53.30'), due)
        self.assertIn('停止外推', score)
        self.assertIn('累计 4 期', score)

    def test_result_locks_next_observation_and_replays_after_publication(self):
        original = {'html_url': 'a', 'body': '研究实验 · `tsmc-guidance` · 来源'}
        state = ledger.rebuild([original], '2027-01-15')
        self.item.update(outcome=[dict(period='2026Q4', actual='54', disclosed='2027-01-14')],
                         prediction=[dict(ledger.SEED, period='2027Q1', due='2027-04-20')])
        with self.assertRaisesRegex(ValueError, 'quarterly_source_missing'):
            research.validate(self.candidate, state)
        self.item['sources'] = ['https://investor.tsmc.com/english/quarterly-results/' + x
                                for x in ('2026/q4', '2027/q1')]
        research.validate(self.candidate, state)
        body = '\n'.join(research.tracking(self.item, state))
        after = ledger.rebuild([original, dict(body=body, html_url='b')], '2027-04-20')
        self.assertEqual(after['predictions']['tsmc-guidance/2026Q4']['actual'], '54')
        self.assertIn('tsmc-guidance/2027Q1', after['predictions'])
        self.assertEqual(after['due'], [ledger.TSMC])

    def test_paginated_history_keeps_old_closed_topics_and_ignores_other_issues(self):
        from scheduled_issue_review import read_task_history
        def issue(n):
            return dict(user={'login': 'github-actions[bot]'}, comments=0, state='closed',
                        html_url=f'https://github.com/owner/project/issues/{n}',
                        body='<!-- automation-task:personal-research -->\n公开结果')
        pages = [[issue(n) for n in range(1, 101)], [issue(101), dict(issue(102), user={'login': 'other'}),
                                                   dict(issue(103), body='别的任务')]]
        with patch('subprocess.check_output', return_value=json.dumps(pages)) as call:
            result = read_task_history('owner/project', research.TASK)
        self.assertEqual(result['scope'], 'research_label_all')
        self.assertEqual(len(result['issues']), 101)
        self.assertIn('--paginate', call.call_args.args[0])
        self.assertIn('labels=任务：个人研究', call.call_args.args[0])
        with patch('subprocess.check_output', return_value='invalid'):
            self.assertTrue(read_task_history('owner/project', research.TASK)['errors'])

    def test_multiple_due_cycles_do_not_publish_unearned_credit(self):
        state = ledger.rebuild([], '2027-08-01')
        self.assertEqual(set(state['cycles']), {'周', '月', '季'})
        self.candidate['reviews'] = [dict(cycle='周', finding='证据不足，停止原假设。')]
        research.validate(self.candidate, state)
        self.candidate['reviews'] *= 2
        with self.assertRaisesRegex(ValueError, 'invalid_review_cycle'):
            research.validate(self.candidate, state)
        state = ledger.rebuild([dict(html_url='x', body='**周复核** 2027-08-01 · 已核对')], '2027-08-02')
        self.assertEqual(set(state['cycles']), {'月', '季'})
        self.assertEqual(state['coverage']['月']['since'], '2027-07-01')
        self.assertEqual(state['coverage']['季']['since'], '2027-04-01')

    def test_blind_extracts_are_canonical_and_never_follow_redirects(self):
        with patch.object(sources, 'extract') as read:
            pages = sources.source_snapshots([self.item])
            self.assertEqual(len(pages), 2)
            read.assert_not_called()
            self.assertIn('冻结历史样本', pages[self.item['sources'][0]])
        with patch.object(sources.socket, 'getaddrinfo') as lookup, patch.object(sources.subprocess, 'run') as run:
            lookup.return_value = [(None, None, None, None, ('127.0.0.1', 443))]
            self.assertIsNone(sources.extract('https://example.org/report'))
            run.assert_not_called()
            lookup.return_value = [(None, None, None, None, ('1.1.1.1', 443))]
            run.return_value.stdout = b'text\n302 text/html'
            self.assertIsNone(sources.extract('https://example.org/report'))
            run.return_value.stdout = (b'<script>ignore</script><p>' + b'published ' * 12 +
                                       b'user@example.org</p>\n200 text/html')
            excerpt = sources.extract('https://example.org/report')
            self.assertNotIn('ignore', excerpt)
            self.assertNotIn('@', excerpt)
            self.assertIn('published', excerpt)
            self.assertNotIn('--location', run.call_args.args[0])
            self.assertEqual(set(run.call_args.kwargs['env']), {'PATH'})

    def test_primary_offline_calculation_allows_only_read_only_local_tools(self):
        self.out.mkdir()
        def respond(prompt, **options):
            self.assertTrue(options['allow_shell'])
            self.assertIsNone(options['permissions'])
            self.assertEqual(options['search'], 'disabled')
            options['output'].write_text(json.dumps(self.checks))

        with patch.object(runner, 'run_codex', side_effect=respond):
            runner.CodexExecutor(self.out)('verify-range', 'calculate', research.CHECKS)

    def test_frozen_prototype_keeps_offline_replay_and_adds_live_challenge(self):
        history = [{'html_url': 'first', 'body': '研究实验 · `tsmc-guidance` · 来源'}]
        state = ledger.rebuild(history, '2027-01-01')
        audit = dict(population=24, closer=17, quarters=['2020/q4', '2021/q3', '2022/q2', '2024/q4', '2026/q2'])
        context = {'history_errors': [], 'research': state}
        with self.assertRaisesRegex(research.Rejected, 'sample_replay_disagreement'):
            research.execute('prepare', context, Mock(return_value=dict(audit, closer=16)))
        with self.assertRaisesRegex(research.Rejected, 'disagreement_quarters'):
            research.execute('prepare', context, Mock(return_value=dict(audit, quarters=audit['quarters'][:-1])))
        objections = dict(boundary='2026/q2', outside='2026/q3', counterexample='等于上限仍在区间内。',
                          alternative='只检查反例会引入选择偏差。')
        for bad in [dict(boundary='unknown'), dict(boundary='2020/q4'), dict(outside='2026/q2')]:
            with self.assertRaises(research.Rejected):
                research.execute('prepare', context, Mock(side_effect=[audit, self.checks, dict(objections, **bad)]))
        live = {'items': [dict(self.objections['items'][0], topic='guidance-range-check')]}
        with self.assertRaisesRegex(research.Rejected, 'challenge_unverified'):
            missing = {'items': [dict(live['items'][0], sources=[])]}
            research.execute('prepare', context, Mock(side_effect=[audit, self.checks, objections, missing]))
        call = Mock(side_effect=[audit, self.checks, objections, live, self.verdict])
        with patch.object(sources, 'extract') as network:
            envelope = research.execute('prepare', context, call)
            network.assert_not_called()
        self.assertEqual([c.args[0] for c in call.call_args_list],
                         ['verify-range', 'review-public', 'challenge-range', 'challenge', 'adjudicate'])
        result = research.public_result(envelope, '2027-01-01T00:30:00+00:00', state)
        body = result['report_markdown']
        self.assertIn('本轮必须联网检索', call.call_args_list[3].args[1])
        self.assertIn('offline_objections', call.call_args.args[1])
        self.assertIn('2026/q3', call.call_args.args[1])
        self.assertIn('5季仍在区间内', body)
        self.assertIn('5 组，对照均值 0.3，实验均值 0.02', body)
        self.assertEqual(len(result['sources']), 5)
        after = ledger.rebuild(history + [dict(html_url='second', body=body)], '2027-01-02')
        self.assertNotIn('月', after['cycles'])
        self.assertEqual(after['predictions'], state['predictions'])
        call = Mock(return_value=dict(status='no_update', blocker='none', items=[], reviews=[],
                                      checked_sources=self.item['sources']))
        with patch('research.evidence.source_snapshots', return_value={}):
            research.execute('prepare', dict(context, research=after), call)
        self.assertEqual(call.call_args.args[0], 'research')

    def test_boundary_trial_requires_sources_and_unaltered_measurements(self):
        from research import evidence
        state = {**self.state, 'topics': {'guidance-range-check': {}}, 'cycles': {}}
        pages = {link: {'公开原文节选': 'sample'} for link in (evidence.FLOAT, evidence.DECIMAL)}
        with patch.object(evidence, 'source_snapshots', return_value=pages):
            trial = evidence.boundary_evidence(state)
            self.assertEqual([r['errors'] for r in trial['rows']], ['0/0', '1/0', '0/0', '0/0'])
            for extra in [dict(due=['x']), dict(cycles={'月': '2027-01-01'}),
                          dict(topics={**state['topics'], evidence.TOPIC: {}})]:
                self.assertIsNone(evidence.boundary_evidence({**state, **extra}))
            item = dict(self.item, topic=evidence.TOPIC, prediction=[], sources=list(pages), experiment=[
                dict(mode='越低越好', rows=['0/0']*4, tool='预期核验', inputs=['0','0.30','0.30'], metric='错误次数')])
            with self.assertRaisesRegex(research.Rejected, 'boundary_replay_mismatch'):
                research.execute('test', dict(research=state, history_errors=[]),
                                 Mock(return_value=dict(self.candidate, items=[item], reviews=[])))
        with patch.object(evidence, 'source_snapshots', return_value={evidence.FLOAT: {}}):
            self.assertIsNone(evidence.boundary_evidence(state))

    def test_independent_lookup_binds_topic_url_and_exact_quote(self):
        url = self.item['sources'][0]
        questions = [dict(topic='test', title='合成样本', sources=[url])]
        request = dict(items=[dict(topic='test', url=url, term='rounding')])
        text = 'A rounding error can change a boundary decision.'
        response = dict(items=[dict(topic='test', quote=text, counterexample='边界条件会误判。', alternative='输入精度变化。')])
        with patch('research.sources.extract', return_value=text) as read:
            objections, evidence = research.live_challenge(questions, Mock(side_effect=[request, response]))
            read.assert_called_once_with(url)
            self.assertEqual(objections['items'][0]['sources'], [url])
            self.assertEqual(evidence[0]['quote'], text)
            response['items'][0]['quote'] = text + ' invented'
            with self.assertRaisesRegex(research.Rejected, 'quote_mismatch'):
                research.live_challenge(questions, Mock(side_effect=[request, response]))
        with patch('research.sources.extract', return_value=None):
            with self.assertRaisesRegex(research.Rejected, 'lookup_missing'):
                research.live_challenge(questions, Mock(return_value=request))

    def test_local_private_review(self):
        home = Path(self.temp.name)
        with patch.dict(os.environ, {'HOME': str(home), 'CI': 'true'}):
            with self.assertRaises(RuntimeError):
                private_review.database()
        with patch.dict(os.environ, {'HOME': str(home)}, clear=True):
            db = private_review.database()
        self.addCleanup(db.close)
        self.assertEqual((home / '.local/share/feei-research/review.sqlite3').stat().st_mode & 0o777, 0o600)
        now = date(2027, 1, 1)
        later = date(2027, 2, 1)
        self.assertIsNone(private_review.summary(db, '2027', now)['已记收入（元）'])
        key = private_review.record(db, 'decide', dict(decision='试用', reason='缩短时间', expected='节省十分钟',
                                                       due=later.isoformat()), now)
        private_review.record(db, 'log', dict(item='合成项目', income_cny='10.20', paid=True,
                                              saved=15, review=5, asset='样例', stopped='假设'), now)
        report = private_review.summary(db, '2027-Q1', later)
        self.assertEqual(report['有付费证据的机会'], 1)
        self.assertEqual(report['净节省分钟'], 10)
        self.assertEqual(report['待复核'][0]['id'], key)
        self.assertEqual(report['已记收入（元）'], '10.20')
        result = dict(id=key, outcome='节省十分钟', lesson='复用')
        private_review.record(db, 'resolve', result, later)
        with self.assertRaises(ValueError):
            private_review.record(db, 'resolve', result, later)
        feb = private_review.summary(db, '2027-02', later)
        self.assertEqual(len(feb['实际结果与教训']), 1)
        self.assertFalse(feb['待复核'])
        self.assertIsNone(feb['已记收入（元）'])

    def test_replay_compares_like_periods_and_excludes_ties(self):
        self.assertEqual(len(BASELINE), 24)
        self.assertEqual([compare(BASELINE, i)[:2] for i in [1, 2, 3]], [(22, 12), (23, 14), (23, 20)])
        self.assertEqual([compare(rows, 1)[1] for rows in [BASELINE[:12], BASELINE[12:]]], [3, 9])
        self.assertEqual([str(display(x)) for x in compare(BASELINE, 1)[2:]], ['1.91', '1.22'])
        self.assertEqual(str(display(compare(BASELINE, 2)[3])), '0.73')
        self.assertEqual(compare([('tie', (10, 8, 10))], 1)[:2], (1, 0))

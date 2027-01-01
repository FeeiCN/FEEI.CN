import copy
import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import Mock, patch

import automation_tasks as tasks
import personal_research as research
from research.guidance import BASELINE, compare, display
import run_automation_task as runner


class PersonalResearchTests(unittest.TestCase):
    def setUp(self):
        self.task = next(t for t in tasks.tasks() if t['id'] == research.TASK)
        self.item = {
            'topic': 'tsmc-guidance', 'kind': '研究实验', 'title': '如何检验营收指引',
            'evidence': '对比连续两季公布的美元营收。', 'finding': '比较基准会改变结论。',
            'limitation': '一家公司样本有限。', 'next_check': '下季财报发布后复算误差。',
            'sources': ['https://investor.tsmc.com/english/quarterly-results/2026/q2',
                        'https://investor.tsmc.com/english/quarterly-results/2026/q3'],
        }
        self.candidate = {'status': 'completed', 'blocker': 'none', 'items': [self.item], 'checked_sources': []}
        self.checks = dict.fromkeys(research.CHECKS['required'], True)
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
        self.assertEqual(json.loads((self.out / 'schema.json').read_text()), research.CANDIDATE)

    def test_daily_schedule_and_local_periods(self):
        self.assertEqual(self.task['schedule'], ['30 0 * * *'])
        self.assertTrue(self.task['manual'])
        self.assertEqual(research.agenda('2027-07-31T16:30:00+00:00'),
                         {'date': '2027-08-01', 'weekly_review': True, 'monthly_prototype': True})
        self.assertFalse(research.agenda('2027-08-02T00:30:00+00:00')['weekly_review'])
        self.assertFalse(research.agenda('2027-08-08T00:30:00+00:00')['monthly_prototype'])

    def test_public_issue_and_exact_replay(self):
        self.prepare()
        executor = Mock(side_effect=[self.candidate, self.checks])
        runner.execute(research.TASK, self.out, executor)
        self.assertEqual([c.args[0] for c in executor.call_args_list], ['research', 'review-public'])
        self.assertIn('原始季报样例', executor.call_args_list[0].args[1])
        packet = json.loads(executor.call_args_list[1].args[1].removeprefix(research.REVIEW))
        self.assertEqual(len(packet['baseline']['逐季出处']), 24)
        self.assertEqual(packet['candidate'], self.candidate)
        with patch.object(tasks, 'gh', return_value='https://github.com/owner/project/issues/8') as gh:
            tasks.deliver(self.task, self.out)
            args = gh.call_args.args
            self.assertEqual(args[:2], ('issue', 'create'))
            self.assertEqual(args[args.index('--assignee') + 1], 'owner')
        body = (self.out / 'report.md').read_text()
        self.assertIn('<!-- automation-task:personal-research -->', body)
        self.assertIn(self.item['sources'][0], body)
        self.assertIn(self.item['topic'], body)
        self.assertNotIn('reviewed_sha256', body)
        self.assertNotIn('逐季出处', body)
        self.prepare([{'html_url': 'https://github.com/owner/project/issues/8',
                       'title': self.item['title'], 'updated_at': '2027-01-01', 'body': body}])
        rerun = Mock(side_effect=[self.candidate, self.checks])
        runner.execute(research.TASK, self.out, rerun)
        self.assertNotIn('原始季报样例', rerun.call_args_list[0].args[1])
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
        runner.execute(research.TASK, self.out, Mock(side_effect=[self.candidate, self.checks]))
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

    def test_format_retry_precedes_review_but_sensitive_text_is_not_retried(self):
        context = {'history_errors': []}
        malformed = copy.deepcopy(self.candidate)
        malformed['items'][0]['evidence'] = '复算 guidance.py'
        executor = Mock(side_effect=[malformed, self.candidate, self.checks])
        result = research.execute('prepare', context, executor)
        self.assertEqual(result['candidate'], self.candidate)
        self.assertEqual([c.args[0] for c in executor.call_args_list],
                         ['research', 'format-public', 'review-public'])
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
                                                  'items': [], 'checked_sources': []}))
            gh.assert_not_called()
        self.assertFalse((self.out / 'report.md').exists())

    def test_no_update_is_silent(self):
        self.prepare()
        call = Mock(return_value={'status': 'no_update', 'blocker': 'none',
                                  'items': [], 'checked_sources': self.item['sources']})
        runner.execute(research.TASK, self.out, call)
        self.assertEqual(call.call_count, 1)
        with patch.object(tasks, 'gh') as gh:
            tasks.deliver(self.task, self.out)
            gh.assert_not_called()
        self.assertEqual(json.loads((self.out / 'metadata.json').read_text())['status'], 'no_update')

    def test_replay_compares_like_periods_and_excludes_ties(self):
        self.assertEqual(len(BASELINE), 24)
        self.assertEqual([compare(BASELINE, i)[:2] for i in [1, 2, 3]], [(22, 12), (23, 14), (23, 20)])
        self.assertEqual([compare(rows, 1)[1] for rows in [BASELINE[:12], BASELINE[12:]]], [3, 9])
        self.assertEqual([str(display(x)) for x in compare(BASELINE, 1)[2:]], ['1.91', '1.22'])
        self.assertEqual(str(display(compare(BASELINE, 2)[3])), '0.73')
        self.assertEqual(compare([('tie', (10, 8, 10))], 1)[:2], (1, 0))

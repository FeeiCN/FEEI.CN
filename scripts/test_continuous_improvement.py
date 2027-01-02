import hashlib
import io
import json
import os
from pathlib import Path
import re
import tempfile
import unittest
from unittest.mock import patch
import zipfile

import automation_tasks as tasks
import continuous_improvement as goals
import run_automation_task as runner
import scheduled_issue_review as issues


class ContinuousImprovementTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name).resolve()
        self.out = self.root / 'output'
        self.out.mkdir()
        env = patch.dict(os.environ, {'GITHUB_REPOSITORY': 'owner/site', 'GITHUB_RUN_ID': '91',
                                     'GITHUB_ACTIONS': 'true', 'RUNNER_TEMP': str(self.root),
                                     'GITHUB_OUTPUT': str(self.root / 'outputs')}, clear=True)
        env.start()
        self.addCleanup(env.stop)
        self.task = {'id': 'site-experience', 'workflow': goals.WORKFLOW, 'title': '站点体验优化',
                     'schedule': ['17 2 * * 3'], 'delivery': 'reviewed',
                     'prompt_source': str(goals.SKILLS / '站点体验优化.md')}
        self.result = {'status': 'completed', 'report_markdown': '# 返回搜索结果\n\n模拟案例。[依据](https://example.org/search)',
                       'sources': ['https://example.org/search'], 'files': [], 'artifacts': [],
                       'audit': {'summary': '检索：返回位置；核验：宽屏对照；融入：下次复测窄屏', 'data_cutoff': '2027-01-01',
                                 'deduplication_reason': '首次检查'}}
        self.commit = 'a' * 40

    def test_distinct_goals_use_registered_schedules_and_only_one_prompt(self):
        tasks.check()
        catalog = {t['id']: t for t in tasks.tasks()}
        registered = issues.registered_tasks()
        schedules = set()
        for task in goals.GOALS:
            self.assertEqual(registered[task], catalog[task]['workflow'])
            slots = catalog[task]['schedule']
            self.assertEqual(len(slots), 9 if task == 'security-architecture-defense' else 1)
            for slot in slots:
                key = (catalog[task]['workflow'], slot)
                self.assertNotIn(key, schedules)
                schedules.add(key)
            text = goals.instructions(task, tasks.prompt)
            self.assertEqual(text.count('## 本轮长期目标'), 1)
            self.assertIn('goal_progress', text)
            self.assertNotIn('<!-- goal:', text)
            self.assertNotIn('<!-- task-prompt:', text)
            self.assertEqual('artifacts 固定填空数组' in text, task in goals.NEW)
            self.assertEqual('不添加 files 字段' in text, task == 'knowledge-base-governance')
            self.assertEqual('初稿及每次修订后' in text, task in tasks.WRITING_TASKS)
            self.assertEqual('候选由独立会话离线复核' in text, task not in tasks.WRITING_TASKS)
        self.assertEqual(len(schedules), len(goals.GOALS) + 8)
        self.assertEqual(goals.instructions('personal-research', tasks.prompt), '')

    def test_bad_goal_registry_cannot_run(self):
        for text in ['## 缺失', '## X\n<!-- goal:site-experience -->\nY\n' * 2]:
            with self.assertRaises(ValueError):
                goals.instructions('site-experience', lambda _: text)

    def test_site_improvement_uses_weekly_slot_and_only_public_peer_titles(self):
        task = next(t for t in tasks.tasks() if t['id'] == 'site-improvement')
        self.assertEqual(task['schedule'], ['17 2 * * 0'])
        self.assertEqual(task['workflow'], goals.WORKFLOW)
        workflow = tasks.yaml.safe_load((tasks.ROOT / goals.WORKFLOW).read_text())
        dispatch = workflow[True]['workflow_dispatch']['inputs']
        self.assertIn(task['id'], dispatch['goal']['options'])
        self.assertIs(dispatch['preview']['default'], True)
        peer = {'title': '返回原位置', 'html_url': 'https://github.com/owner/site/issues/3',
                'updated_at': '2027-01-01', 'state': 'open', 'body': '不复制正文', 'comments': ['不复制评论']}
        def read(repo, name, comment_limit=10):
            if name != task['id']:
                self.assertEqual(comment_limit, 0)
            return {'issues': [] if name == task['id'] else [peer], 'scope': 'partial',
                    'comments_scope': 'empty', 'errors': ['读取不完整']}

        for slot, week in [('2027-01-03T02:17:00+00:00', 1), ('2027-01-16T16:00:00+00:00', 3),
                           ('2027-02-07T02:17:00+00:00', 1), ('2027-03-14T02:17:00+00:00', 1)]:
            (self.out / 'schedule-check.json').write_text(json.dumps({'slot': slot}))
            with patch.object(issues, 'read_task_history', side_effect=read), \
                    patch.object(goals, 'history', return_value=[]), \
                    patch.object(tasks.subprocess, 'check_output', return_value=self.commit):
                tasks.prepare(task, self.out)
            context = json.loads((self.out / 'context.md').read_text())
            self.assertEqual(context['research_week'], week)
            self.assertEqual(context['research_cycle'], int(slot[5:7]))
            related = context['related_proposals']
            self.assertEqual(related['site-experience']['recent'][0]['title'], peer['title'])
            self.assertEqual(related['knowledge-base-governance']['errors'], ['读取不完整'])
            self.assertNotIn('不复制', str(related))
            self.assertNotIn('personal-research', related)
            self.assertIn('--output-cache', (self.out / 'prompt.md').read_text())

    def test_site_improvement_requires_external_and_current_repository_evidence(self):
        self.task['id'] = 'site-improvement'
        local = f'https://github.com/owner/site/blob/{self.commit}/scripts/automation_tasks.py#L10'
        external = 'https://github.com/example/other/issues/1'
        with patch.object(goals.subprocess, 'check_output', return_value=self.commit):
            for status in ['completed', 'no_update']:
                self.result['status'] = status
                for invalid in [[external], [local], [local, 'https://feei.cn/about/'],
                                [local, 'https://github.com/owner/site/issues/9'],
                                [external, local.replace(self.commit, 'main')],
                                [external, local.replace('automation_tasks.py', 'absent.md')]]:
                    with self.subTest(status=status, sources=invalid), self.assertRaisesRegex(ValueError, '外部原始来源'):
                        tasks.validate_result(self.task, {**self.result, 'sources': invalid}, self.out)
                self.result['sources'] = [external, local]
                self.result['report_markdown'] = f'模拟案例。[依据]({external})'
                tasks.validate_result(self.task, self.result, self.out)
            self.deliver().assert_not_called()
            self.result['status'] = 'completed'
            self.assertEqual(self.run_goal([True]), self.result)
            self.assertEqual(self.calls, ['improve', 'goal-review'])
            self.deliver(repeated=True).assert_not_called()
            with patch.object(tasks.publication, 'seal', return_value=True) as seal:
                self.deliver().assert_not_called()
                seal.assert_called_once()
            self.result['files'] = [{'path': 'src/A.tsx', 'content': 'candidate\n'}]
            with self.assertRaisesRegex(ValueError, '超出目标范围'):
                tasks.validate_result(self.task, self.result, self.out)
        tasks.validate_result(self.task, {**self.result, 'status': 'blocked', 'sources': [], 'files': []}, self.out)

    def test_cold_start_without_issue_can_prepare_and_load_prior_silent_run(self):
        history = {'issues': [], 'scope': 'empty', 'comments_scope': 'empty', 'errors': []}
        for past in [[], [{'status': 'no_update', 'summary': '下次复查'}]]:
            with patch.object(issues, 'read_task_history', return_value=history), \
                    patch.object(goals, 'history', return_value=past), \
                    patch.object(tasks.subprocess, 'check_output', return_value=self.commit):
                tasks.prepare(self.task, self.out)
            context = json.loads((self.out / 'context.md').read_text())
            self.assertEqual(context['goal_progress'], past)
            self.assertEqual(context['history'], [])
            self.assertEqual(context['source_base'], 'https://github.com/owner/site/blob/' + self.commit + '/')
            prompt = (self.out / 'prompt.md').read_text()
            self.assertIn('本轮长期目标 · 站点体验', prompt)
            self.assertNotIn('本轮长期目标 · 个人决策质量', prompt)
            self.assertFalse((self.out / 'schema.json').exists())

    def test_every_goal_gets_a_source_base_bound_to_the_checkout(self):
        history = {'issues': [], 'scope': 'empty', 'comments_scope': 'empty', 'errors': []}
        catalog = {t['id']: t for t in tasks.tasks()}
        with patch.object(issues, 'read_task_history', return_value=history), \
                patch.object(goals, 'history', return_value=[]), \
                patch.object(tasks.knowledge, 'context', return_value={}), \
                patch.object(tasks.subprocess, 'check_output', return_value=self.commit):
            for task in goals.GOALS:
                with self.subTest(task=task):
                    tasks.prepare(catalog[task], self.out)
                    context = json.loads((self.out / 'context.md').read_text())
                    self.assertEqual(context['source_base'], f'https://github.com/owner/site/blob/{self.commit}/')

    def test_objective_respects_phase_status(self):
        for phase in ('draft', 'improve'):
            self.assertIn('no_update', goals.objective('目标', phase))
        for phase in ('revise-1', 'revise-2'):
            self.assertNotIn('no_update', goals.objective('目标', phase))
        self.assertIsNone(goals.objective('目标', 'review-0'))

    def run_goal(self, decisions, unsafe=False, wrong=False):
        (self.out / 'prompt.md').write_text('goal')
        self.calls = []
        def execute(phase, prompt, schema):
            self.calls.append(phase)
            if phase == 'improve':
                if len(self.calls) > 1:
                    self.assertIn('补充反例', prompt)
                return self.result
            self.assertIn('本轮只做独立复核', prompt)
            self.assertIn('禁止联网', prompt)
            self.assertIn('仓库只读', prompt)
            self.assertIn('本轮长期目标', prompt)
            self.assertNotIn('submit_goal_result', prompt)
            self.assertNotIn('选择一个值得做的问题', prompt)
            digest = re.search(r'candidate_sha256=([0-9a-f]+)', prompt)[1]
            return {'candidate_sha256': 'wrong' if wrong else digest, 'passed': decisions.pop(0),
                    'safe_to_publish': not unsafe, 'evidence': '补充反例'}
        return runner.execute(self.task['id'], self.out, execute)

    def test_governance_keeps_existing_schema_and_requires_independent_review(self):
        self.task['id'] = 'knowledge-base-governance'
        self.result.pop('files')
        self.result['status'] = 'no_update'
        self.assertEqual(self.run_goal([True]), self.result)
        self.assertEqual(self.calls, ['improve', 'goal-review'])

    def test_revision_is_reviewed_again_before_delivery(self):
        self.assertEqual(self.run_goal([False, True]), self.result)
        self.assertEqual(self.calls, ['improve', 'goal-review'] * 2)
        self.assertEqual(json.loads((self.out / 'result.json').read_text()), self.result)

    def test_no_release_on_mismatched_unsafe_or_rejected_result(self):
        for decisions, options in [([True], {'wrong': True}), ([True], {'unsafe': True}), ([False, False], {})]:
            with self.assertRaises(ValueError):
                self.run_goal(decisions, **options)
            self.assertFalse((self.out / 'result.json').exists())
            self.assertEqual(len(self.calls), 2 if options else 4)

    def test_one_format_correction_still_needs_review(self):
        candidate = {**self.result, 'sources': ['docs/page.md']}
        (self.out / 'prompt.md').write_text('goal')
        calls = []

        def execute(phase, prompt, schema):
            calls.append(phase)
            if len(calls) == 1:
                return candidate
            if len(calls) == 2:
                self.assertIn('invalid_url', prompt)
                return self.result
            return {'candidate_sha256': re.search(r'candidate_sha256=([0-9a-f]+)', prompt)[1],
                    'passed': True, 'safe_to_publish': True, 'evidence': '已核对'}

        self.assertEqual(runner.execute(self.task['id'], self.out, execute), self.result)
        self.assertEqual(calls, ['improve', 'improve', 'goal-review'])

    def test_scope_and_status(self):
        for task, name in [('site-experience', 'src/Button.tsx'), ('agent-improvement', 'scripts/test_example.py')]:
            self.result['files'] = [{'path': name, 'content': 'candidate\n'}]
            tasks.validate_result({'id': task}, self.result, self.out)
            with self.assertRaises(ValueError):
                tasks.validate_result({'id': 'decision-support'}, self.result, self.out)
        for name in ['.github/workflows/check.yml', 'AGENTS.md', 'static/data/index.json',
                     'scripts/continuous_improvement.py', str(goals.SKILLS / '长期目标.md')]:
            self.result['files'][0]['path'] = name
            with self.assertRaises(ValueError):
                tasks.validate_result({'id': 'agent-improvement'}, self.result, self.out)
        self.result['files'][0]['path'] = 'src/A.tsx'
        self.result['status'] = 'no_update'
        with self.assertRaises(ValueError):
            self.run_goal([])

    def deliver(self, repeated=False):
        meta = {'task_id': self.task['id'], 'delivery_repository': 'owner/site', 'run_url': 'https://github.com/owner/site/actions/runs/91',
                'prompt_sha256': 'b' * 64, 'commit': self.commit}
        if repeated:
            data = {'report': self.result['report_markdown'], 'files': []}
            meta['report_fingerprints'] = [hashlib.sha256(json.dumps(data, sort_keys=True, ensure_ascii=False).encode()).hexdigest()]
        (self.out / 'result.json').write_text(json.dumps(self.result))
        (self.root / 'goal-input.json').write_text(json.dumps(meta))
        (self.out / 'metadata.json').write_text('{}')
        with patch.object(tasks, 'gh', return_value='https://github.com/owner/site/issues/27') as api:
            tasks.deliver(self.task, self.out)
        return api

    def test_preview_neither_publishes_nor_advances_goal(self):
        os.environ['GOAL_PREVIEW'] = 'true'
        for task_id in goals.NEW:
            self.task['id'] = task_id
            self.result['report_markdown'] = '模拟案例。[依据](https://example.org/original)'
            self.result['sources'] = ['https://example.org/original',
                                      f'https://github.com/owner/site/blob/{self.commit}/scripts/automation_tasks.py']
            with patch.object(goals.subprocess, 'check_output', return_value=self.commit):
                self.deliver().assert_not_called()
            self.assertFalse((self.root / 'goal-record').exists())
        self.result['status'] = 'blocked'
        for task_id in ('knowledge-base-governance', 'ai-coding-rd-efficiency'):
            self.task['id'] = task_id
            with self.assertRaisesRegex(ValueError, '任务受阻'):
                self.deliver()
            meta = json.loads((self.out / 'metadata.json').read_text())
            self.assertEqual(meta['delivery_status'], 'preview')
            self.assertNotIn('issue_url', meta)
            self.assertFalse((self.root / 'goal-record').exists())

    def test_out_of_scope_issue_is_automatic_and_exact_repeat_is_silent(self):
        self.deliver(repeated=True).assert_not_called()
        with patch.object(tasks.publication, 'seal', return_value=False):
            api = self.deliver()
        self.assertEqual(api.call_args.args[:2], ('issue', 'create'))
        self.assertIn('待审阅', api.call_args.args)
        self.assertIn('owner', api.call_args.args)
        self.assertIn('goal_record=true', (self.root / 'outputs').read_text())

    def test_silent_progress_round_trip_and_origin_check(self):
        self.result['status'] = 'no_update'
        self.deliver().assert_not_called()
        record = (self.root / 'goal-record/progress.json').read_bytes()
        self.assertNotIn('report_markdown', json.loads(record))
        self.assertEqual(json.loads(record)['status'], 'no_update')
        stream = io.BytesIO()
        with zipfile.ZipFile(stream, 'w') as archive:
            archive.writestr('progress.json', record)
        artifact = {'name': 'goal-site-experience', 'workflow_run': {'id': 91}, 'expired': False,
                    'id': 7, 'size_in_bytes': len(record), 'created_at': '2027-01-01'}
        listing = json.dumps({'artifacts': [artifact]})
        run = {'path': goals.WORKFLOW, 'head_branch': 'main', 'event': 'schedule',
               'head_repository': {'full_name': 'owner/site'}, 'status': 'completed'}
        os.environ['GITHUB_RUN_ID'] = '92'
        with patch.object(goals, 'api', side_effect=[listing, json.dumps(run), stream.getvalue()]):
            self.assertEqual(goals.history('owner/site', self.task), [json.loads(record)])
        for changed in [{'head_branch': 'other'}, {'event': 'pull_request'}, {'path': 'other.yml'},
                        {'head_repository': {'full_name': 'other/site'}}]:
            with patch.object(goals, 'api', side_effect=[listing, json.dumps({**run, **changed})]):
                self.assertEqual(goals.history('owner/site', self.task), [])
        artifact['workflow_run']['id'] = 93
        with patch.object(goals, 'api', side_effect=[json.dumps({'artifacts': [artifact]}), json.dumps(run), stream.getvalue()]):
            with self.assertRaises(ValueError):
                goals.history('owner/site', self.task)

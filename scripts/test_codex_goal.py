import io
import json
import os
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import patch

import automation_tasks as tasks
import codex_goal
import codex_runner
import continuous_improvement as goals
import run_automation_task as runner


class NativeGoalTests(unittest.TestCase):
    def setUp(self):
        self.request = {'cli_version': '1.2.3', 'model': 'configured', 'profile': 'automation', 'objective': '核实验收条件',
                        'schema': runner.object_schema({'value': runner.TEXT}), 'max_bytes': 1000}
        self.started = {'id': 2, 'result': {
            'thread': {'id': 'thread'}, 'model': 'configured', 'cwd': str(Path.cwd()),
            'approvalPolicy': 'never', 'activePermissionProfile': {'id': 'automation'},
            'sandbox': {'type': 'workspaceWrite', 'writableRoots': [str(Path.cwd() / 'output')],
                        'excludeTmpdirEnvVar': True, 'excludeSlashTmp': True}}}
        self.opening = [{'id': 1, 'result': {}}, self.started, self.state(3, 'active')]
        self.submit = {'method': 'item/tool/call', 'id': 0, 'params': {
            'threadId': 'thread', 'turnId': 'turn', 'tool': 'submit_goal_result', 'arguments': {'value': 'ok'}}}
        self.evidence = {}
        self.sent = io.StringIO()

    def state(self, number, status):
        return {'id': number, 'result': {'goal': {'threadId': 'thread', 'objective': self.request['objective'],
                                                 'status': status, 'tokensUsed': 42, 'timeUsedSeconds': 9}}}

    def event(self, status, turn='turn'):
        return {'method': 'turn/started' if status == 'inProgress' else 'turn/completed',
                'params': {'threadId': 'thread', 'turn': {'id': turn, 'status': status}}}

    def drive(self, *messages):
        lines = map(json.dumps, [*self.opening, self.event('inProgress'), *messages])
        return codex_goal.drive(lines, self.sent, self.request, self.evidence)

    def test_automatic_continuation_reads_back_the_same_goal_and_accepts_latest_valid_result(self):
        invalid = {**self.submit, 'params': {**self.submit['params'], 'arguments': {}}}
        result = self.drive(self.event('completed'), self.state(4, 'active'), self.event('inProgress'),
                            invalid, self.submit, self.event('completed'), self.state(5, 'complete'))
        self.assertEqual(json.loads(result[0]), {'value': 'ok'})
        calls = [json.loads(line) for line in self.sent.getvalue().splitlines()]
        self.assertEqual(calls[0]['params']['clientInfo'], {'name': 'codex_exec', 'version': '1.2.3'})
        self.assertEqual([c['method'] for c in calls if 'method' in c],
                         ['initialize', 'initialized', 'thread/start', 'thread/goal/set',
                          'thread/goal/get', 'thread/goal/get'])
        self.assertEqual(calls[2]['params']['dynamicTools'][0]['inputSchema'], self.request['schema'])
        self.assertEqual(calls[3]['params']['objective'], self.request['objective'])
        self.assertEqual([c['result']['success'] for c in calls if 'result' in c], [False, True])
        self.assertEqual(self.evidence['turns'], 2)
        self.assertEqual(self.evidence['status'], 'complete')
        self.assertNotIn('核验', json.dumps(self.evidence, ensure_ascii=False))

    def test_correction_resumes_the_bound_thread_and_counts_only_new_usage(self):
        self.request['resume_id'] = 'thread'
        prior = {**self.state(3, 'complete')['result']['goal'], 'objective': '上轮调查'}
        self.opening.insert(2, {'method': 'thread/goal/updated', 'params': {'threadId': 'thread', 'goal': prior}})
        final = self.state(4, 'complete')
        final['result']['goal'].update(tokensUsed=100, timeUsedSeconds=20)
        self.drive(self.submit, self.event('completed'), final)
        call = json.loads(self.sent.getvalue().splitlines()[2])
        self.assertEqual(call['method'], 'thread/resume')
        self.assertEqual(call['params']['threadId'], 'thread')
        self.assertEqual((self.evidence['tokens'], self.evidence['seconds']), (58, 11))
        self.request['resume_id'] = 'other'
        with self.assertRaises(ValueError):
            self.drive(self.submit, self.event('completed'), final)

    def test_finished_turn_or_submitted_candidate_alone_is_insufficient(self):
        for status in ['active', 'paused', 'blocked', 'usageLimited', 'budgetLimited']:
            with self.subTest(status=status), self.assertRaises(ValueError):
                self.drive(self.submit, self.event('completed'), self.state(4, status))
        with self.assertRaises(ValueError):
            self.drive(self.event('completed'), self.state(4, 'complete'))
        with self.assertRaises(ValueError):
            self.drive(self.submit, self.event('failed'), self.state(4, 'complete'))
        with self.assertRaises(ValueError):
            self.drive(self.submit, self.event('completed'), self.event('inProgress', 'next'),
                       self.state(4, 'complete'))

    def test_only_confirmed_transient_failures_before_work_are_retryable(self):
        blocked = {'method': 'thread/goal/updated', 'params': {
            'threadId': 'thread', 'goal': {**self.state(3, 'blocked')['result']['goal'], 'tokensUsed': 0}}}
        failed = self.event('failed')
        for code in (401, 403, 429, 503):
            failed['params']['turn']['error'] = {
                'codexErrorInfo': {'httpConnectionFailed': {'httpStatusCode': code}},
                'message': 'private details', 'additionalDetails': 'private details'}
            self.evidence = {}
            with self.assertRaises(codex_goal.StartUnavailable if code == 503 else ValueError):
                self.drive(blocked, failed)
            self.assertEqual(self.evidence['http_status'], code)
            self.assertNotIn('private', json.dumps(self.evidence))
        with self.assertRaises(ValueError):
            self.drive(self.submit, blocked, failed)
        self.evidence = {}
        with self.assertRaises(ValueError):
            self.drive(failed)  # The initial state already has usage.
        with self.assertRaises(ValueError):
            self.drive(blocked, self.event('completed'))

    def test_startup_recovery_is_bounded_and_keeps_first_error(self):
        with tempfile.TemporaryDirectory() as folder:
            request = {**self.request, 'directory': folder, 'session': folder}
            def fail(*args):
                args[-1].update(status='blocked', turns=0, error_code='serverOverloaded')
                raise codex_goal.StartUnavailable()
            with patch.object(codex_goal.sys, 'stdin', io.StringIO(json.dumps(request))), \
                    patch.object(codex_goal.subprocess, 'Popen'), patch.object(codex_goal.time, 'sleep') as wait, \
                    patch.object(codex_goal, 'drive', side_effect=fail) as drive:
                with self.assertRaises(codex_goal.StartUnavailable):
                    codex_goal.main()
            wait.assert_called_once_with(10)
            self.assertEqual(drive.call_count, 2)
            evidence = json.loads((Path(folder) / 'evidence.json').read_text())
            self.assertEqual(evidence['startup_retry']['error_code'], 'serverOverloaded')
            self.assertFalse((Path(folder) / 'candidate.json').exists())

    def test_refuses_replaced_goal_unrelated_tool_and_permission_drift(self):
        for key in ('threadId', 'objective'):
            changed = self.state(4, 'complete')
            changed['result']['goal'][key] = 'other'
            with self.assertRaises(ValueError):
                self.drive(self.submit, self.event('completed'), changed)
        for key in ('threadId', 'turnId', 'tool'):
            with self.assertRaises(ValueError):
                self.drive({**self.submit, 'params': {**self.submit['params'], key: 'other'}},
                           self.event('completed'), self.state(4, 'complete'))
        self.started['result']['sandbox']['writableRoots'] = [str(Path.cwd())]
        with self.assertRaises(ValueError):
            self.drive(self.submit, self.event('completed'), self.state(4, 'complete'))

    def test_all_targets_use_native_work_and_separate_exec_reviews(self):
        for task in goals.GOALS:
            section = goals.target(task, tasks.prompt)
            phases = ('draft', 'revise-1', 'revise-2') if task in tasks.WRITING_TASKS else ('improve',)
            for phase in phases:
                objective = goals.objective(section, phase)
                if phase.startswith('revise-'):
                    self.assertNotIn(section, objective)
                    self.assertIn('output/writing/goal.json', objective)
                    self.assertIn('沿用当前稿件的选题', objective)
                else:
                    self.assertNotIn(section, objective)
                    self.assertIn('output/goal-task.md', objective)
                    self.assertEqual(goals.instructions(task, tasks.prompt).count(section), 1)
                self.assertIn('submit_goal_result', objective)
                self.assertLessEqual(len(objective), 4000)
            self.assertIn('同一候选', goals.objective(section, 'improve', 2))
            for phase in ('review-0', 'goal-review'):
                self.assertIsNone(goals.objective(section, phase))
        self.assertIsNone(goals.objective(goals.target('security-event-research', tasks.prompt), 'draft'))

    def test_runner_preserves_configuration_and_cleans_private_thread(self):
        with tempfile.TemporaryDirectory() as folder, patch.dict(os.environ, {
                'GITHUB_ACTIONS': 'false', 'OPENAI_MODEL': 'configured', 'RUNNER_TEMP': folder,
                'GITHUB_STEP_SUMMARY': '', 'AUTOMATION_PERMISSION_CONFIG': '{extends=":read-only"}'}):
            out = Path(folder).resolve() / 'output'
            out.mkdir()
            def simulate(command, **kwargs):
                self.assertIn('app-server', command)
                self.assertIn('features.goals=true', command)
                self.assertIn('approval_policy="never"', command)
                self.assertIn('permissions.automation={extends=":read-only"}', command)
                self.assertIn('AUTOMATION_*', ' '.join(command))
                self.assertIn('OPENAI_*', ' '.join(command))
                self.assertEqual((out / 'goal-task.md').read_text(), '阶段要求')
                request = json.loads(kwargs['input'])
                self.assertIn('本轮长期目标', request['objective'])
                self.assertEqual(request['cli_version'], '2.3.4')
                self.private = Path(request['directory'])
                (self.private / 'candidate.json').write_text('{"value":"ok"}')
                (self.private / 'evidence.json').write_text('{"status":"complete","turns":2}')
                return subprocess.CompletedProcess(command, 0)

            with patch.object(codex_runner, 'run_process', side_effect=simulate), \
                    patch.object(codex_runner, 'cli_version', return_value='codex-cli 2.3.4'):
                execute = runner.CodexExecutor(out, target=goals.target('decision-support', tasks.prompt))
                self.assertEqual(execute('improve', '阶段要求', self.request['schema']), {'value': 'ok'})
            self.assertFalse(self.private.exists())
            receipt = json.loads(next((Path(folder) / 'codex-executions').glob('*.json')).read_text())
            self.assertEqual(receipt['native_goal']['turns'], 2)
            self.assertEqual(receipt['mode'], 'goal')

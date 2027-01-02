import copy
import json
from pathlib import Path
import subprocess
import tempfile
import codex_runner as runner
import unittest
from unittest.mock import patch

import automation_tasks
import run_automation_task as writing


class WritingLoopTests(unittest.TestCase):
    def setUp(self):
        env = patch.dict('os.environ', {'GITHUB_ACTIONS': 'false', 'GITHUB_STEP_SUMMARY': ''})
        env.start()
        self.addCleanup(env.stop)
        stage_document = (writing.ROOT / writing.COMMON).read_text()
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name).resolve()
        self.out = self.root / 'output'
        self.out.mkdir()
        (self.out / 'prompt.md').write_text('documented task instructions')
        document = self.root / writing.COMMON
        document.parent.mkdir(parents=True)
        document.write_text(stage_document)
        for name in ('通用写作', '去AI味', '安全知识自动更新与审稿', '安全架构与防御研究'):
            path = writing.COMMON.parent / f'{name}.md'
            (self.root / path).write_text((writing.ROOT / path).read_text())
        for module in (writing, automation_tasks):
            override = patch.object(module, 'ROOT', self.root)
            override.start()
            self.addCleanup(override.stop)
        self.result = {
            'status': 'completed', 'report_markdown': (
                '# 一个问题\n\n## 完整待审稿\n### docs/一个问题.md\n````markdown\n'
                '---\nslug: /one-question\ntitle: 一个问题\nicon: book-icon\n'
                'description: 解释一个问题的原因。\n---\n有来源的完整初稿。[原文](https://example.com/a)\n````\n'),
            'sources': ['https://example.com/a', 'https://example.com/b'], 'artifacts': [],
            'audit': {'summary': '检索：事件原文；核验：两份来源一致；融入：正文补充适用条件', 'data_cutoff': '2026-11-07', 'deduplication_reason': '包含新增分析'},
        }
        self.brief = {'reader': '工程师', 'question': '为什么失效', 'takeaway': '理解机制', 'scope': '一个案例'}
        self.calls = []

    def draft(self, result=None):
        return {'brief': self.brief, 'result': copy.deepcopy(result or self.result)}

    def review(self, result=None, category=None, priority='improve'):
        return {
            'draft_sha256': writing.digest(result or self.result),
            'checks': {key: {'passed': key != category, 'evidence': '按正文与原始来源逐项核对'}
                       for key in writing.CHECKS},
            'findings': ([{'id': 'R1', 'category': category, 'priority': priority,
                           'location': '第二段', 'problem': '术语没有解释',
                           'requested_change': '用具体例子解释', 'acceptance': '能够区分两个动作'}]
                         if category else []),
            'summary': '已按写作目标复核',
        }

    def executor(self, *responses):
        sequence = iter(responses)

        def call(phase, prompt, schema):
            self.calls.append((phase, prompt))
            result = next(sequence)
            if isinstance(result, Exception):
                raise result
            return copy.deepcopy(result)
        return call

    def reading_history(self, comments=None, errors=None):
        (self.out / 'context.md').write_text(json.dumps({
            'history_errors': [], 'history_scope': 'task_search_latest_100',
            'history_search_urls': {'weekly-reading-review': 'https://github.com/owner/repo/issues?q=weekly',
                                    'daily-reading-selection': 'https://github.com/owner/repo/issues?q=daily'},
            'time_utc': '2026-11-07T12:00:00Z',
        }))
        (self.out / 'history.json').write_text('[]')
        (self.out / 'related-history.json').write_text(json.dumps({'daily-reading-selection': {
            'issues': [{'body': '已为你推荐文章', 'comments': comments or [],
                        'comments_scope': 'all_owner_and_bot_comments'}],
            'scope': 'task_search_latest_100', 'errors': errors or [],
        }}))

    def test_reading_review_without_owner_feedback_skips_model(self):
        self.reading_history([{'author': {'login': 'github-actions[bot]'}, 'body': '你已掌握这个知识'},
                              {'author': {'login': 'outsider'}, 'body': '我读完了'}])
        with patch.dict('os.environ', {'GITHUB_REPOSITORY': 'owner/repo'}):
            result = writing.execute('weekly-reading-review', self.out, self.executor())
        self.assertEqual(result['status'], 'no_update')
        self.assertEqual(self.calls, [])
        self.assertEqual(json.loads((self.out / 'result.json').read_text()), result)

    def test_reading_review_filters_old_feedback_but_keeps_recent_edits(self):
        comment = {'author': {'login': 'owner'}, 'body': '已读', 'createdAt': '2026-10-14T00:00:00Z'}
        with patch.dict('os.environ', {'GITHUB_REPOSITORY': 'owner/repo'}):
            self.reading_history([comment])
            result = writing.execute('weekly-reading-review', self.out, self.executor())
            self.assertEqual(result['status'], 'no_update')
            self.assertEqual(self.calls, [])
            self.reading_history([{**comment, 'updatedAt': '2026-11-06T10:00:00Z'}])
            self.assertIsNone(writing.reading_review_preflight(self.out))
            checked = {**self.result, 'status': 'no_update', 'sources': result['sources']}
            writing.validate_result({'id': 'weekly-reading-review'}, checked, self.out)
            with self.assertRaisesRegex(ValueError, '站外原文'):
                writing.validate_result({'id': 'weekly-reading-review'}, {**checked, 'status': 'completed'}, self.out)

    def test_reading_review_missing_history_is_blocked_instead_of_assuming_no_feedback(self):
        self.reading_history(errors=['评论读取失败'])
        with patch.dict('os.environ', {'GITHUB_REPOSITORY': 'owner/repo'}):
            result = writing.execute('weekly-reading-review', self.out, self.executor())
        self.assertEqual(result['status'], 'blocked')
        self.assertEqual(self.calls, [])

    def test_reading_review_with_owner_comment_lets_model_interpret_actual_meaning(self):
        self.reading_history([{'author': {'login': 'owner'}, 'body': '我没读完，这段不太懂'}])
        result = {**self.result, 'status': 'no_update'}
        with patch.dict('os.environ', {'GITHUB_REPOSITORY': 'owner/repo'}):
            actual = writing.execute('weekly-reading-review', self.out, self.executor(result))
        self.assertEqual(actual, result)
        self.assertEqual(len(self.calls), 1)

    def execute(self, *responses):
        return writing.execute('security-event-research', self.out, self.executor(*responses))

    def goal(self):
        return json.loads((self.out / 'writing/goal.json').read_text())

    def test_ready_first_draft_stops_without_unnecessary_rewrite(self):
        result = self.execute(self.draft(), self.review())
        self.assertEqual(result['status'], 'completed')
        self.assertEqual([phase for phase, _ in self.calls], ['draft', 'review-0'])
        self.assertEqual(self.goal()['selected_version'], 0)
        self.assertIn('1 次模型审稿、0 轮修订', result['audit']['summary'])

    def test_typed_file_content_is_reviewed_and_file_only_changes_change_digest(self):
        result = writing.with_files(self.result)
        result['report_markdown'] = '完整待审稿，尚未写入 FEEI.CN。'
        actual = self.execute(self.draft(result), self.review(result))
        self.assertEqual(actual['files'], result['files'])
        self.assertIn('有来源的完整初稿', (self.out / 'writing/draft-0.md').read_text())
        changed = copy.deepcopy(result)
        changed['files'][0]['content'] += '补充证据。\n'
        self.assertNotEqual(writing.digest(result), writing.digest(changed))

    def test_incomplete_initial_file_contract_stops_before_review(self):
        draft = self.draft()
        draft['result']['report_markdown'] = '# 一个问题\n完整正文，尚未展示文件。'
        with self.assertRaisesRegex(ValueError, '逐文件完整版本'):
            self.execute(draft)
        self.assertEqual([phase for phase, _ in self.calls], ['draft'])
        self.assertEqual(self.goal()['state'], 'failed')

    def test_nested_audit_labels_do_not_shift_sections(self):
        fields = {'检索': '检索：公告；交叉核验：时间', '核验': '核验: 影响', '融入': '正文'}
        summary = writing.format_audit_summary(fields)
        self.result['audit']['summary'] = summary
        automation_tasks.validate_result({'id': 'ai-coding-rd-efficiency'}, self.result, self.out)
        self.assertEqual(summary, '检索：公告；交叉核验 ：时间；核验：影响；融入：正文')
        with self.assertRaises(ValueError):
            writing.format_audit_summary({**fields, '核验': '核验：'})

    def test_executor_uses_only_the_current_stage_schema(self):
        candidate = writing.with_files(self.result)
        responses = {'draft': self.draft(candidate), 'review-0': self.review(candidate, 'logic'),
                     'revise-1': {**candidate, 'status': 'blocked', 'files': []}}
        def complete(prompt, *, stage, output, schema, **kwargs):
            self.assertEqual(schema, self.out / 'stage-schema.json')
            self.assertFalse((self.out / 'schema.json').exists())
            current = json.loads(schema.read_text())
            if stage == 'draft':
                self.assertEqual(current['properties']['result']['properties']['audit']['properties']['summary']['required'],
                                 ['检索', '核验', '融入'])
                self.assertIn('no_update', current['properties']['result']['properties']['status']['enum'])
            elif stage == 'review-0':
                self.assertNotIn('status', current['properties'])
                self.assertIn('findings', current['properties'])
            else:
                self.assertEqual(current['properties']['status']['enum'], ['completed', 'blocked'])
                with self.assertRaisesRegex(ValueError, '枚举'):
                    writing.validate_shape({**candidate, 'status': 'no_update'}, current)
            value = copy.deepcopy(responses[stage])
            if stage in ('draft', 'revise-1'):
                result = value['result'] if stage == 'draft' else value
                result['audit']['summary'] = {'融入': '修改正文', '核验': '核验原文', '检索': '公开来源'}
            output.write_text(json.dumps(value))
        with patch.dict('os.environ', {'AUTOMATION_PERMISSION_CONFIG': 'test'}), \
                patch.object(writing, 'run_codex', side_effect=complete) as call:
            result = writing.execute('ai-coding-rd-efficiency', self.out, writing.CodexExecutor(self.out))
        self.assertEqual(call.call_count, 3)
        self.assertEqual(result['status'], 'blocked')
        draft = json.loads((self.out / 'writing/draft-0.json').read_text())
        self.assertEqual(draft['audit']['summary'], '检索：公开来源；核验：核验原文；融入：修改正文')
        self.assertEqual(writing.SCHEMA['properties']['audit']['properties']['summary']['type'], 'string')

    def test_revision_cannot_drop_approved_file_contract(self):
        revised = copy.deepcopy(self.result)
        revised['report_markdown'] = '# 一个问题\n修订的完整正文，缺少目标文件。'
        with self.assertRaisesRegex(ValueError, '逐文件完整版本'):
            self.execute(self.draft(), self.review(category='readability'), revised)
        self.assertEqual([phase for phase, _ in self.calls], ['draft', 'review-0', 'revise-1'])
        self.assertEqual(self.goal()['state'], 'failed')

    def test_stage_notice_is_fixed_before_review_hash_and_preserves_article_quotes(self):
        raw = copy.deepcopy(self.result)
        raw['report_markdown'] = ('完整修订稿，待后续模型复核，尚未写入 FEEI.CN。\n\n' +
                                  raw['report_markdown'] + '\n\n引用原话：“待后续模型复核”。')
        expected = raw['report_markdown'].replace('完整修订稿，待后续模型复核', '完整修订稿，待本人审阅', 1)
        def call(phase, prompt, schema):
            if phase == 'draft':
                return self.draft(raw)
            current = json.loads((self.out / 'writing/draft-0.json').read_text())
            self.assertEqual(current['report_markdown'], expected)
            return self.review(current)
        result = writing.execute('security-event-research', self.out, call)
        stored = json.loads((self.out / 'writing/draft-0.json').read_text())
        reviewed = json.loads((self.out / 'writing/review-0.json').read_text())
        self.assertEqual(result['report_markdown'], expected)
        self.assertEqual(writing.digest(result), reviewed['draft_sha256'])
        self.assertEqual(writing.digest(stored), reviewed['draft_sha256'])

    def test_revision_is_reviewed_and_all_versions_remain_available(self):
        revised = copy.deepcopy(self.result)
        revised['report_markdown'] += '\n\n具体解释和例子。'
        result = self.execute(self.draft(), self.review(category='readability'), revised, self.review(revised))
        self.assertEqual(result['report_markdown'], revised['report_markdown'])
        self.assertEqual(self.goal()['selected_version'], 1)
        self.assertIn(self.result['report_markdown'], (self.out / 'writing/draft-0.md').read_text())
        self.assertTrue((self.out / 'writing/review-1.json').is_file())
        self.assertIn('review-0.json', self.calls[2][1])

    def test_stages_keep_task_criteria_without_restarting_selection(self):
        for task in ('security-architecture-defense', 'ai-coding-rd-efficiency'):
            with self.subTest(task=task):
                phases = writing.writing_instructions(task, '调查和选题要求', lane='security-architecture-defense')
                self.assertIn('调查和选题要求', phases['draft'])
                for phase in ('review', 'revise'):
                    self.assertNotIn('调查和选题要求', phases[phase])
                    self.assertIn('仓库只读', phases[phase])
                    self.assertIn('output/writing/goal.json', phases[phase])
                    self.assertEqual('未经实测不能声称已提效' in phases[phase], task == 'ai-coding-rd-efficiency')
                self.assertEqual('integration' in phases['review'], task == 'security-architecture-defense')
                self.assertNotIn('integration', phases['revise'])
                self.assertNotIn('result.files', phases['review'])
                self.assertIn('findings 返回空数组', phases['review'])
                self.assertNotIn('no_update', phases['revise'])
                self.assertIn('融入：具体位置', phases['revise'])
                self.assertIn('独立检索并打开一手来源', phases['review'])

    def test_withdrawn_cause_does_not_require_another_experiment(self):
        original = copy.deepcopy(self.result)
        original['report_markdown'] = original['report_markdown'].replace(
            '有来源的完整初稿。', 'S3 删除请求返回 403，因此确认是法律保全导致。')
        first = self.review(original, 'facts', 'blocking')
        first['findings'][0].update(problem='现有证据不能区分拒绝原因', requested_change='撤回归因或补充对照',
                                    acceptance='结论不超出证据范围')
        revised = copy.deepcopy(original)
        revised['report_markdown'] = revised['report_markdown'].replace('因此确认是法律保全导致', '原因未验证')
        second = self.review(revised, 'facts', 'optional')
        second['checks']['facts']['passed'] = True
        second['findings'][0].update(problem='进一步研究可区分拒绝原因', requested_change='可补充开关对照',
                                     acceptance='不影响当前结论')
        result = self.execute(self.draft(original), first, revised, second)
        self.assertEqual(result['status'], 'completed')
        self.assertEqual([phase for phase, _ in self.calls], ['draft', 'review-0', 'revise-1', 'review-1'])
        for _, text in self.calls[1:]:
            self.assertNotIn('documented task instructions', text)
            self.assertNotIn('S3', text)
            self.assertNotIn('403', text)
        self.assertIn('撤回归因后', self.calls[-1][1])
        self.assertIn('review-0.json', self.calls[-1][1])
        self.assertIn('draft-1.json', self.calls[-1][1])

    def test_limit_does_not_publish_unresolved_draft(self):
        first, second = copy.deepcopy(self.result), copy.deepcopy(self.result)
        first['report_markdown'] += '\n第一次修改。'
        second['report_markdown'] += '\n第二次修改。'
        result = self.execute(self.draft(), self.review(category='facts', priority='blocking'),
                              first, self.review(first, 'facts', 'blocking'),
                              second, self.review(second, 'facts', 'blocking'))
        self.assertEqual(len(self.calls), 6)
        self.assertEqual(result['status'], 'blocked')
        self.assertIn('达到两轮修订上限', result['report_markdown'])
        self.assertIsNone(self.goal()['selected_version'])
        self.assertTrue((self.out / 'writing/draft-2.md').is_file())

    def test_regression_uses_previous_baseline_for_next_revision(self):
        bad, good = copy.deepcopy(self.result), copy.deepcopy(self.result)
        bad['report_markdown'] = bad['report_markdown'].replace('有来源的完整初稿。', '丢失证据的修改。')
        good['report_markdown'] += '\n解释得到改进，保留原始证据。'
        result = self.execute(self.draft(), self.review(category='readability'),
                              bad, self.review(bad, 'preservation', 'blocking'), good, self.review(good))
        self.assertEqual(result['report_markdown'], good['report_markdown'])
        self.assertIn('编辑基线为 output/writing/draft-0.json', self.calls[4][1])

    def test_rejected_draft_has_a_safe_diagnostic_without_content(self):
        draft = self.draft()
        draft['result']['sources'] = ['private-value']
        with self.assertRaises(ValueError):
            writing.execute('ai-coding-rd-efficiency', self.out, self.executor(draft))
        goal = json.loads((self.out / 'writing/goal.json').read_text())
        receipt = goal['validation_error']
        self.assertEqual((receipt['stage'], receipt['rule']), ('draft', 'validate_result'))
        self.assertGreater(receipt['line'], 0)
        self.assertNotIn('private-value', json.dumps(receipt))
        self.assertFalse((self.out / 'result.json').exists())

    def test_stale_review_is_rejected(self):
        review = self.review()
        review['draft_sha256'] = 'stale'
        with self.assertRaisesRegex(writing.ReviewValidationError, '绑定'):
            writing.review_ready(review, self.result)

    def test_failed_check_requires_specific_actionable_finding(self):
        review = self.review()
        review['checks']['facts']['passed'] = False
        with self.assertRaisesRegex(writing.ReviewValidationError, '具体修改意见'):
            writing.review_ready(review, self.result)

    def test_cross_field_review_errors_have_stable_codes(self):
        cases = [
            ('review_draft_hash_mismatch', lambda value: value.update(draft_sha256='stale')),
            ('review_finding_id_duplicate', lambda value: value['findings'].extend([
                copy.deepcopy(value['findings'][0])])),
            ('review_failed_check_missing_finding', lambda value: value['checks']['facts'].update(passed=False)),
        ]
        for code, mutate in cases:
            with self.subTest(code=code):
                value = self.review(category='readability')
                mutate(value)
                with self.assertRaises(writing.ReviewValidationError) as caught:
                    writing.review_ready(value, self.result)
                self.assertEqual(caught.exception.code, code)

    def test_invalid_review_is_preserved_and_retried_with_same_stage_feedback(self):
        invalid = self.review(category='readability')
        invalid['findings'].append(copy.deepcopy(invalid['findings'][0]))
        valid = self.review()
        result = self.execute(self.draft(), invalid, valid)
        self.assertEqual(result['status'], 'completed')
        self.assertEqual([phase for phase, _ in self.calls], ['draft', 'review-0', 'review-0'])
        self.assertTrue((self.out / 'writing/review-0-invalid-1.json').is_file())
        self.assertTrue((self.out / 'writing/review-0.json').is_file())
        self.assertIn('review-0-invalid-1.json', self.calls[2][1])
        self.assertIn('review_finding_id_duplicate', self.calls[2][1])

    def test_second_invalid_review_blocks_and_preserves_both_results(self):
        invalid = self.review(category='readability')
        invalid['findings'].append(copy.deepcopy(invalid['findings'][0]))
        second = copy.deepcopy(invalid)
        result = self.execute(self.draft(), invalid, second)
        self.assertEqual(result['status'], 'blocked')
        self.assertIn('review_finding_id_duplicate', result['report_markdown'])
        self.assertTrue((self.out / 'writing/review-0-invalid-1.json').is_file())
        self.assertTrue((self.out / 'writing/review-0-invalid-2.json').is_file())

    def test_optional_preference_does_not_force_another_revision(self):
        review = self.review(category='readability', priority='optional')
        review['checks']['readability']['passed'] = True
        self.assertEqual(self.execute(self.draft(), review)['status'], 'completed')
        self.assertEqual(len(self.calls), 2)

    def test_unchanged_revision_stops_and_saves_attempt(self):
        result = self.execute(self.draft(), self.review(category='readability'), self.result)
        self.assertEqual(result['status'], 'blocked')
        self.assertEqual(self.goal()['state'], 'stalled')
        self.assertEqual(len(self.calls), 3)
        self.assertTrue((self.out / 'writing/draft-1.md').is_file())

    def test_no_update_does_not_trigger_review(self):
        no_update = copy.deepcopy(self.result)
        no_update['status'] = 'no_update'
        self.assertEqual(self.execute(self.draft(no_update))['status'], 'no_update')
        self.assertEqual(len(self.calls), 1)

    def test_timeout_keeps_draft_but_never_claims_completion(self):
        result = self.execute(self.draft(), subprocess.TimeoutExpired('codex', 30), subprocess.TimeoutExpired('codex', 30))
        self.assertEqual(result['status'], 'blocked')
        self.assertTrue((self.out / 'writing/draft-0.md').is_file())
        self.assertIn('时间预算', self.goal()['stop_reason'])
        self.assertEqual(self.goal()['active_phase'], 'review-0')
        self.assertEqual(self.goal()['phase_runs'][-1]['status'], 'timed_out')
        self.assertEqual(self.goal()['phase_runs'][-1]['timeout_seconds'], 30)
        self.assertIn('review-0', result['report_markdown'])
        self.assertIn('一个问题', result['report_markdown'])

    def test_revision_timeout_preserves_review_findings_in_blocked_report(self):
        result = self.execute(self.draft(), self.review(category='facts', priority='blocking'),
                              subprocess.TimeoutExpired('codex', writing.PHASE_TIMEOUTS['revise']))
        self.assertEqual(result['status'], 'blocked')
        self.assertIn('revise-1', result['report_markdown'])
        self.assertIn('900 秒', result['report_markdown'])
        self.assertIn('术语没有解释', result['report_markdown'])
        self.assertIn('1 版完整稿件、1 次审稿记录', result['report_markdown'])
        self.assertEqual(self.goal()['phase_runs'][-1]['phase'], 'revise-1')

    def test_draft_timeout_does_not_claim_a_saved_draft(self):
        result = self.execute(subprocess.TimeoutExpired('codex', 720))
        self.assertIn('尚未形成完整初稿', result['report_markdown'])
        self.assertIn('0 版完整稿件', result['report_markdown'])
        self.assertIn('安全事件研究', result['report_markdown'])
        self.assertFalse((self.out / 'writing/draft-0.md').exists())

    def test_review_timeout_retries_same_draft_once_and_records_attempts(self):
        result = self.execute(self.draft(), subprocess.TimeoutExpired('codex', 720), self.review())
        self.assertEqual(result['status'], 'completed')
        records = self.goal()['phase_runs']
        self.assertEqual([entry['status'] for entry in records], ['completed', 'timed_out', 'completed'])
        self.assertEqual([entry['attempt'] for entry in records], [1, 1, 2])
        self.assertEqual(records[-1]['retry_reason'], 'phase_timeout')
        self.assertEqual(self.calls[1], self.calls[2])
        self.assertFalse((self.out / 'writing/draft-1.md').exists())

    def test_review_timeout_does_not_spend_required_followup_budget(self):
        executor = self.executor(self.draft(), subprocess.TimeoutExpired('codex', 720))
        executor.deadline = writing.time.monotonic() + 3950
        result = writing.execute('security-event-research', self.out, executor)
        self.assertEqual(result['status'], 'blocked')
        self.assertEqual(len(self.calls), 2)

    def test_non_timeout_failure_is_not_retried(self):
        with self.assertRaises(runner.CodexError):
            self.execute(self.draft(), runner.CodexError('authentication failed', 1))
        self.assertEqual(len(self.calls), 2)
        self.assertEqual(self.goal()['state'], 'failed')

    def test_revision_reserves_time_for_review_without_exceeding_total_budget(self):
        env = {'OPENAI_MODEL': 'configured-model', 'OPENAI_BASE_URL': 'https://example.com/v1',
               'OPENAI_API_KEY': 'test-key', 'AUTOMATION_PERMISSION_CONFIG': '{extends=":read-only"}',
               'RUNNER_TEMP': str(self.root)}
        executor = writing.CodexExecutor(self.out)
        executor.deadline = 500 + writing.PHASE_TIMEOUTS['review'] + 140
        def complete(command, **kwargs):
            self.assertEqual(kwargs['timeout'], 140)
            (self.out / 'stage-result.json').write_text(json.dumps(self.result))
            return subprocess.CompletedProcess(command, 0)
        with patch.dict('os.environ', env), patch.object(writing.time, 'monotonic', return_value=500), patch.object(
                runner, 'run_process', side_effect=complete):
            executor('revise-1', 'instructions', writing.SCHEMA)
        with patch.object(writing.time, 'monotonic', return_value=executor.deadline - 300), patch.object(runner, 'run_process') as call:
            with self.assertRaises(writing.WritingBudgetError) as caught:
                executor('revise-1', 'instructions', writing.SCHEMA)
            self.assertEqual(caught.exception.reserved, writing.PHASE_TIMEOUTS['review'])
            call.assert_not_called()

    def test_main_selects_research_budget_without_extending_other_tasks(self):
        env = {'OPENAI_MODEL': 'configured-model', 'OPENAI_BASE_URL': 'https://example.com/v1',
               'OPENAI_API_KEY': 'test-key', 'AUTOMATION_PERMISSION_CONFIG': '{extends=":read-only"}'}
        for task, budget in (('security-event-research', 5400), ('daily-personal-record', 1800)):
            with patch.dict('os.environ', {**env, 'TASK_ID': task}), patch.object(writing.Path, 'cwd', return_value=self.root), patch.object(
                    writing, 'CodexExecutor') as executor, patch.object(writing, 'execute', return_value={'status': 'no_update'}):
                writing.main()
                executor.assert_called_once_with(self.out, time_budget=budget, target='', goal_session=None)
        required = (writing.PHASE_TIMEOUTS['draft'] + (writing.MAX_REVISIONS + 1) * writing.PHASE_TIMEOUTS['review']
                    + writing.MAX_REVISIONS * writing.PHASE_TIMEOUTS['revise'])
        self.assertLessEqual(required, writing.WRITING_TIME_BUDGET)

    def test_revision_blocker_preserves_specific_missing_information(self):
        blocked = copy.deepcopy(self.result)
        blocked.update(status='blocked', report_markdown='缺少可验证的厂商原始通报')
        result = self.execute(self.draft(), self.review(category='facts'), blocked)
        self.assertIn('厂商原始通报', result['report_markdown'])
        self.assertEqual(result['status'], 'blocked')

    def test_non_article_tasks_keep_single_call_and_wallpaper_pre_render_contract(self):
        for task in ('update-weight-wallpaper', 'daily-personal-record', 'hk-ipo-alerts'):
            with self.subTest(task=task):
                self.calls.clear()
                result = writing.execute(task, self.out, self.executor(self.result))
                self.assertEqual(result['status'], 'completed')
                self.assertEqual(len(self.calls), 1)
        self.assertFalse((self.out / 'writing').exists())

    def test_symlinked_stage_output_cannot_target_repository_file(self):
        protected = self.root / 'protected.txt'
        protected.write_text('keep')
        (self.out / 'result.json').symlink_to(protected)
        with self.assertRaises(ValueError):
            writing.execute('hk-ipo-alerts', self.out, self.executor(self.result))
        self.assertEqual(protected.read_text(), 'keep')

    def test_executor_keeps_permission_profile_and_uses_remaining_budget(self):
        env = {'OPENAI_MODEL': 'configured-model', 'OPENAI_BASE_URL': 'https://example.com/v1',
               'OPENAI_API_KEY': 'test-key', 'AUTOMATION_PERMISSION_CONFIG': '{extends=":read-only"}',
               'RUNNER_TEMP': str(self.root)}

        def complete(command, **kwargs):
            (self.out / 'stage-result.json').write_text(json.dumps(self.result))
            self.assertIn('--ephemeral', command)
            self.assertIn('permissions.automation={extends=":read-only"}', command)
            self.assertIn('configured-model', command)
            self.assertTrue(0 < kwargs['timeout'] <= writing.TIME_BUDGET)
            return subprocess.CompletedProcess(command, 0)

        with patch.dict('os.environ', env), patch.object(runner, 'run_process', side_effect=complete):
            result = writing.CodexExecutor(self.out)('task', 'instructions', writing.SCHEMA)
        self.assertEqual(result, self.result)


if __name__ == '__main__':
    unittest.main()

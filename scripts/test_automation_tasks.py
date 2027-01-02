import importlib.util
import io
import json
from datetime import datetime, timezone
from pathlib import Path
import re
import tempfile
import subprocess
import unittest

import scheduled_issue_review as review
import conversation
import issue_conversation
from unittest.mock import patch
from urllib.error import HTTPError

spec = importlib.util.spec_from_file_location('automation_tasks', Path(__file__).with_name('automation_tasks.py'))
automation = importlib.util.module_from_spec(spec)
spec.loader.exec_module(automation)


class TaskPromptTests(unittest.TestCase):
    def test_registered_tasks_receive_only_applicable_instructions(self):
        for task in automation.tasks():
            with self.subTest(task=task['id']):
                text = automation.task_prompt(task)
                self.assertIn('仓库只读', text)
                research = task['id'] not in ('weekly-reading-review', 'personal-health-trend-research')
                self.assertEqual('本轮主动联网检索' in text, research)
                self.assertEqual('检索：核对范围' in text, task['id'] != 'personal-research')
                self.assertIn('不自行调用 GitHub 写入接口', text)
                self.assertNotIn('phase_runs', text)
                self.assertNotIn('批准必须逐字引用', text)
                self.assertEqual('本轮交付方式为公开 Issue' in text, task['delivery'] == 'issue')
                self.assertEqual('初稿摘要注明尚待独立验证' in text, task['delivery'] == 'security-docs')
                self.assertEqual('通过独立审稿的公开成果' in text, task['delivery'] == 'reviewed')
                self.assertEqual('每日阅读精选与每周阅读回访还须' in text, task['id'] in automation.READING)
                self.assertEqual('壁纸任务先生成' in text, task['id'] == 'update-weight-wallpaper')
                self.assertNotIn('output/schema.json', text)
                self.assertEqual('output/stage-schema.json' in text, task['id'] != 'personal-research')
                minimum = f'至少包含 {automation.RESEARCH_MIN_SOURCES} 个本轮实际核验的不同 URL'
                self.assertEqual(minimum in text, task['id'] in automation.RESEARCH)
                if task['id'] == 'site-improvement':
                    self.assertNotIn('至少一个本轮核验的 URL', text)
                    self.assertIn('外部原文网址', text)
                self.assertEqual('研究文章每次只讲透' in text, task['id'] in automation.WRITING_TASKS)

    def test_each_security_route_uses_only_its_own_selection_and_checks(self):
        task = next(t for t in automation.tasks() if t['id'] == automation.defense.TASK)
        routes = dict(automation.prompt_routes(task))
        self.assertEqual(set(routes), set(automation.knowledge.LANES))
        for lane, stages in routes.items():
            for phase, body in stages.items():
                with self.subTest(lane=lane, phase=phase):
                    if phase.startswith('historical'):
                        self.assertEqual(lane, 'security-knowledge-integration')
                        self.assertIn('output/historical-issue.json', body)
                        continue
                    self.assertNotIn('output/historical-issue.json', body)
                    self.assertEqual(body.count(automation.writing_quality()), int(phase != 'review'))
                    for key, (method, selection) in automation.knowledge.METHODS.items():
                        if selection:
                            self.assertEqual(automation.skill(selection) in body, key == lane and phase == 'draft')
                        if key == lane:
                            title = '完成检查' if key == 'security-event-alerts' else '成稿自检'
                            self.assertIn(automation.heading(automation.skill(method), title), body)
                    if phase != 'draft':
                        self.assertNotIn('no_update', body)
                        self.assertNotIn('## 选题与研究', body)

    def test_issue_uses_same_source_despite_intervening_lane_input(self):
        entry = next(t for t in automation.tasks() if t['id'] == automation.defense.TASK)
        context = {'repository': 'owner/project', 'task': entry['id']}
        with tempfile.TemporaryDirectory() as folder, patch.object(
                review, 'read_task_history', return_value={'scope': '', 'errors': []}), patch.object(
                review, 'related_task_history', return_value={}):
            issue_conversation.enrich_context(context, Path(folder))
        self.assertEqual(context['task_prompt_source'], entry['prompt_source'])
        self.assertNotIn('regenerate', conversation.RESPONSE_SCHEMA['properties']['action']['enum'])

    def test_audit_detects_conflicts_and_duplicate_sources(self):
        for phase, text in [('draft', 'report_markdown 写交付正文'), ('review', '## 哪些值得写'),
                            ('goal-review', '禁止联网，仓库只读，必须联网'), ('revise', 'no_update')]:
            with self.subTest(phase=phase), self.assertRaises(ValueError):
                automation.prompt_audit.validate('example', phase, text, automation.SKILLS)
        with self.assertRaisesRegex(ValueError, '个人记录'):
            automation.prompt_audit.validate('personal-health-trend-research', 'task', '每轮用公开指标检索', automation.SKILLS)
        sentence = '正文就近引用与 sources 一致的站外原文。'
        with self.assertRaisesRegex(ValueError, '自动化执行约定.md'):
            automation.prompt_audit.validate('example', 'task', sentence * 2, automation.SKILLS)

    def test_only_architecture_gets_design_method_and_each_review_is_distinct(self):
        entry = next(t for t in automation.tasks() if t['id'] == automation.defense.TASK)
        routes = dict(automation.prompt_routes(entry))
        checks = set()
        for lane, stages in routes.items():
            self.assertEqual('## 方案取舍' in stages['draft'], lane == automation.defense.TASK)
            self.assertNotIn('report_markdown 写交付正文', stages['draft'])
            checks.add(stages['review'].replace(automation.knowledge.LANES[lane], ''))
        self.assertEqual(len(checks), len(routes))
        self.assertEqual(len({automation.goal_review(k) for k in automation.goals.GOALS - automation.WRITING_TASKS}), 5)

    def test_initial_tasks_exclude_other_stages(self):
        cases = {
            'daily-reading-selection': ('rights_evidence', '阅读后的讨论'),
            'personal-research': ('output/candidate.json', '专项复算与本地试用'),
        }
        tasks = {t['id']: t for t in automation.tasks()}
        for name, (required, excluded) in cases.items():
            with self.subTest(task=name):
                task = tasks[name]
                text = automation.task_prompt(task)
                self.assertIn(required, text)
                self.assertNotIn(excluded, text)
                self.assertNotIn('<!-- task-prompt:', text)
                self.assertIn(excluded, automation.prompt(task['prompt_source']))


class AutomationWorkflowTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        root_patch = patch.object(automation, 'ROOT', self.root)
        root_patch.start()
        self.addCleanup(root_patch.stop)
        self.workflows = self.root / '.github/workflows'
        self.workflows.mkdir(parents=True)
        self.source = automation.BACKSTAGE / 'task.md'
        for source in [self.source, automation.COMMON]:
            path = self.root / source
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(automation.START + '\ninstructions\n' + automation.END)
        with (self.root / automation.COMMON).open('a') as shared:
            for name in ('investigate', 'issue', 'result'):
                shared.write(f'<!-- task-prompt:{name}:start -->{name}<!-- task-prompt:{name}:end -->')

    def workflow(self, task_id='example', delivery='issue', filename='example.yml'):
        content = {
            'name': '示例任务',
            'on': {'workflow_dispatch': None, 'schedule': [{'cron': '5 1 * * *'}]},
            'jobs': {'run': {
                'if': "${{ vars.AUTOMATION_" + task_id.upper().replace('-', '_') + " == 'true' }}",
                'uses': './.github/workflows/automation-task.yml',
                'with': {'task_id': task_id, 'prompt_source': str(self.source), 'delivery': delivery},
            }},
        }
        (self.workflows / filename).write_text(automation.yaml.safe_dump(content))
        return content

    def test_configuration_comes_entirely_from_workflow(self):
        self.workflow()
        automation.check()
        task = automation.tasks()[0]
        self.assertEqual(task['prompt_source'], str(self.source))
        self.assertEqual(task['delivery'], 'issue')
        self.assertEqual(task['schedule'], ['5 1 * * *'])
        self.assertFalse((self.root / 'automation').exists())

    def skill(self, content):
        source = automation.BACKSTAGE / 'SKILL/分析.md'
        path = self.root / source
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(content)
        return source

    def test_workflow_can_use_skill_body_without_prompt_markers(self):
        source = self.skill('---\ntitle: 分析\ndescription: 页面摘要\n---\n\n## 分析方法\n核对证据。\n')
        content = self.workflow()
        content['jobs']['run']['with']['prompt_source'] = str(source)
        (self.workflows / 'example.yml').write_text(automation.yaml.safe_dump(content))
        automation.check()
        task = automation.tasks()[0]
        self.assertEqual(task['prompt_source'], str(source))
        self.assertEqual(automation.prompt(task['prompt_source']), '## 分析方法\n核对证据。')

    def test_required_prompt_section_must_be_unique_and_complete(self):
        self.workflow()
        path = self.root / automation.COMMON
        original = path.read_text()
        start, end = '<!-- task-prompt:issue:start -->', '<!-- task-prompt:issue:end -->'
        for fragment in ('', start + end, end + start, start + 'a' + start + end):
            with self.subTest(fragment=fragment), self.assertRaises(ValueError):
                path.write_text(original.replace(start + 'issue' + end, fragment))
                automation.check()

    def test_initial_section_rejects_incomplete_duplicate_or_empty_markers(self):
        start, end = '<!-- task-prompt:initial:start -->', '<!-- task-prompt:initial:end -->'
        for fragment in (start, end, end + start, start + end, start + 'a' + start + end):
            with self.subTest(fragment=fragment), self.assertRaises(ValueError):
                automation.prompt(self.skill('说明' + fragment), initial=True)

    def test_skill_without_front_matter_keeps_entire_body(self):
        body = '# 分析方法\n\n先读材料。\n\n## 成稿\n写清因果。'
        self.assertEqual(automation.prompt(self.skill(body)), body)

    def test_shared_execution_skill_keeps_stage_instructions_separate(self):
        path = self.root / automation.COMMON
        source = ('---\ntitle: 自动化执行约定\n---\n页面说明\n'
                  + automation.START + '\n公共要求\n' + automation.END
                  + '\n<!-- writing-stage:review:start -->\n只审稿\n'
                  + '<!-- writing-stage:review:end -->\n')
        path.write_text(source)
        self.assertEqual(automation.prompt(automation.COMMON), '公共要求')
        path.write_text(source.replace(automation.END, ''))
        with self.assertRaisesRegex(ValueError, '提示词标记'):
            automation.prompt(automation.COMMON)

    def test_skill_rejects_empty_body_and_unclosed_front_matter(self):
        for content in [' \n', '---\ntitle: 分析\n---\n', '---\ntitle: 分析\n正文']:
            with self.subTest(content=content):
                with self.assertRaises(ValueError):
                    automation.prompt(self.skill(content))

    def test_task_prompt_extracts_only_marked_instructions(self):
        (self.root / self.source).write_text(
            '---\ntitle: 任务页面\n---\n页面说明\n' + automation.START
            + '\n实际任务\n' + automation.END + '\n页尾说明')
        self.assertEqual(automation.prompt(self.source), '实际任务')

    def test_non_skill_document_still_requires_one_marker_pair(self):
        for content in ['没有标记', automation.START + '\n缺少结束标记',
                        automation.START * 2 + '\n正文\n' + automation.END,
                        automation.START + '\n正文\n' + automation.END * 2]:
            with self.subTest(content=content):
                (self.root / self.source).write_text(content)
                with self.assertRaisesRegex(ValueError, '提示词标记'):
                    automation.prompt(self.source)

    def test_prompt_path_boundaries_also_apply_to_skills(self):
        source = self.skill('分析方法')
        for path in [self.root / source, automation.BACKSTAGE / 'SKILL/../分析.md',
                     Path('docs/其他/SKILL/分析.md')]:
            with self.subTest(path=path):
                with self.assertRaisesRegex(ValueError, '网站幕后目录'):
                    automation.prompt(path)

    def test_duplicate_task_id_is_rejected(self):
        self.workflow()
        self.workflow(filename='duplicate.yml')
        with self.assertRaisesRegex(ValueError, '重复'):
            automation.check()

    def test_missing_prompt_input_is_rejected(self):
        content = self.workflow()
        del content['jobs']['run']['with']['prompt_source']
        (self.workflows / 'example.yml').write_text(automation.yaml.safe_dump(content))
        with self.assertRaisesRegex(ValueError, '提示词路径'):
            automation.check()

    def test_retired_tasks_cannot_be_registered(self):
        for task in ('daily-personal-record', 'update-weight-wallpaper'):
            self.workflow(task_id=task)
            with self.assertRaisesRegex(ValueError, '已停用'):
                automation.check()

    def test_runtime_inputs_must_match_workflow(self):
        self.workflow()
        for env in [{'TASK_PROMPT_SOURCE': 'wrong.md', 'TASK_DELIVERY': 'issue'},
                    {'TASK_PROMPT_SOURCE': str(self.source), 'TASK_DELIVERY': 'private_issue'}]:
            with self.subTest(env=env), patch.dict('os.environ', env, clear=True):
                with patch('sys.argv', ['automation_tasks.py', 'prepare', '--task', 'example']):
                    with patch.object(automation.os, 'chdir'), patch.object(automation, 'prepare') as prepare:
                        with self.assertRaisesRegex(ValueError, '执行参数'):
                            automation.main()
                        prepare.assert_not_called()

    def test_runtime_passes_validated_workflow_configuration(self):
        self.workflow()
        env = {'TASK_PROMPT_SOURCE': str(self.source), 'TASK_DELIVERY': 'issue'}
        with patch.dict('os.environ', env, clear=True):
            with patch('sys.argv', ['automation_tasks.py', 'prepare', '--task', 'example']):
                with patch.object(automation.os, 'chdir'), patch.object(automation, 'prepare') as prepare:
                    automation.main()
                    self.assertEqual(prepare.call_args.args[0]['prompt_source'], str(self.source))


class AutomationResultTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.out = self.root / 'output'
        self.out.mkdir()
        self.root_patch = patch.object(automation, 'ROOT', self.root)
        self.root_patch.start()
        self.addCleanup(self.root_patch.stop)
        self.task = {'id': 'security-event-research'}
        self.result = {'status': 'completed', 'report_markdown': '完整研究正文 https://example.com/a',
                       'sources': ['https://example.com/a', 'https://example.com/b'], 'artifacts': [],
                       'audit': {'summary': '检索：原始公告；核验：两份公告范围一致；融入：限定正文范围', 'data_cutoff': '2026-11-07',
                                 'deduplication_reason': '与已读取历史相比有新增事实'}}

    def test_research_sources_count_distinct_urls_only_for_completed_results(self):
        one = self.result['sources'][:1]
        for task in ('ai-coding-rd-efficiency', 'hk-ipo-alerts'):
            with self.subTest(task=task):
                for sources in (one, one * 2):
                    with self.assertRaisesRegex(ValueError, '不同的本轮核验来源'):
                        automation.validate_result({'id': task}, {**self.result, 'sources': sources}, self.out)
                for status, sources in [('no_update', one), ('blocked', [])]:
                    automation.validate_result({'id': task}, {**self.result, 'status': status, 'sources': sources}, self.out)
        automation.validate_result({'id': 'hk-ipo-alerts'}, self.result, self.out)

    def test_measurement_summary_requires_valid_index_without_exposing_record_links(self):
        entry = {'id': 'personal-health-trend-research'}
        result = dict(self.result, sources=['https://feei.cn/data/health/'])
        with self.assertRaisesRegex(ValueError, '测量记录'):
            automation.validate_result(entry, result, self.out)
        source = result['sources'][0] + '2027/01/01.json'
        (self.out / 'personal-data-index.json').write_text(json.dumps([
            {'source': source, 'local': 'output/health/2027-01-01.json', 'sha256': 'a' * 64}]))
        automation.validate_result(entry, result, self.out)
        with self.assertRaisesRegex(ValueError, '原始记录地址'):
            automation.validate_result(entry, dict(result, sources=[source]), self.out)

    def test_external_evidence_required_even_without_an_update(self):
        task = {'id': 'personal-health-trend-research'}
        with patch.dict('os.environ', GITHUB_REPOSITORY='owner/site'):
            for status in ('completed', 'no_update'):
                result = dict(self.result, status=status)
                for url in ['http://127.0.0.1/path', 'https://feei.cn/about', 'https://a.wufeifei.com/x',
                            'https://github.com/Owner/site/blob/main/doc',
                            'https://raw.githubusercontent.com/owner/site/main/doc',
                            'https://api.github.com/repos/owner/site/issues']:
                    with self.subTest(url=url, status=status), self.assertRaisesRegex(ValueError, '站外原文'):
                        automation.validate_result(task, dict(result, sources=[url]), self.out)
                with self.assertRaisesRegex(ValueError, '检索问题'):
                    automation.validate_result(task, dict(result, audit=dict(result['audit'], summary='已核验')), self.out)
                automation.validate_result(task, result, self.out)
        with self.assertRaisesRegex(ValueError, '对应的引用'):
            automation.validate_result(task, dict(self.result, report_markdown='https://example.com/another'), self.out)

    def test_article_needs_citation_in_file_not_just_summary(self):
        body = '---\nslug: /demo\ntitle: 研究\nicon: book-icon\ndescription: 核对原文\n---\n判断。'
        article = {'path': 'docs/demo.md', 'content': body}
        result = dict(self.result, files=[article])
        with self.assertRaisesRegex(ValueError, '对应的引用'):
            automation.validate_result(self.task, result, self.out)
        article['content'] = body + '\n\n## 参考资料\n- [原文](https://example.com/a)'
        with self.assertRaisesRegex(ValueError, '对应的引用'):
            automation.validate_result(self.task, result, self.out)
        article['content'] = body + '[原文](https://example.com/a)'
        automation.validate_result(self.task, result, self.out)
        result['sources'] = ['https://example.com/a#x', 'https://example.com/a#y']
        with self.assertRaisesRegex(ValueError, '不同的本轮核验来源'):
            automation.validate_result(self.task, result, self.out)

    def test_research_requires_actual_source_list(self):
        self.result['sources'] = []
        with self.assertRaisesRegex(ValueError, '来源'):
            automation.validate_result(self.task, self.result, self.out)

    def test_research_without_file_contract_never_reaches_issue_delivery(self):
        for task_id in automation.WRITING_TASKS:
            for report in ['# 网关事件\n完整研究正文\n完整待审稿，尚未写入 FEEI.CN。',
                           '## 完整待审稿\n完整研究正文，没有目标文件。',
                           '## 完整待审稿\n### docs/事件.md\n```markdown\n正文\n```']:
                with self.subTest(task=task_id, report=report):
                    self.task['id'] = task_id
                    self.result['report_markdown'] = report
                    self.write_delivery_metadata()
                    with patch.object(automation, 'gh') as api, self.assertRaisesRegex(ValueError, '研究文章'):
                        automation.deliver(self.task, self.out)
                    api.assert_not_called()

    def test_research_file_requires_metadata_and_body(self):
        for content in ['只有正文', '---\nslug: /incident\n---\n正文',
                        '---\nslug: [\n---\n正文',
                        '---\nslug: /incident\ntitle: 事件\nicon: history-circle-icon\ndescription: 事件分析\n---\n']:
            with self.subTest(content=content):
                self.result['report_markdown'] = ('## 完整待审稿\n### docs/事件.md\n````markdown\n'
                                                  + content + '\n````')
                with self.assertRaisesRegex(ValueError, 'front matter|文章正文'):
                    automation.validate_result(self.task, self.result, self.out)

    def test_research_initial_delivery_can_execute_single_write_approval(self):
        self.task.update(title='安全事件研究', delivery='issue')
        self.result['report_markdown'] = (
            '# 邮件网关事件\n\n## 完整待审稿\n### docs/邮件网关事件.md\n````markdown\n'
            '---\nslug: /mail-gateway-incident\ntitle: 邮件网关事件\nicon: history-circle-icon\n'
            'description: 分析邮件网关失陷的原因与处置。\n---\n完整研究正文 [原文](https://example.com/a)\n````\n')
        self.write_delivery_metadata()
        meta = json.loads((self.out / 'metadata.json').read_text())
        subprocess.run(['git', 'init', '-q', str(self.root)], check=True)
        subprocess.run(['git', '-c', 'user.name=test', '-c', 'user.email=test@example.com',
                        'commit', '--allow-empty', '-qm', 'baseline'], cwd=self.root, check=True)
        meta['commit'] = subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=self.root, text=True).strip()
        (self.out / 'metadata.json').write_text(json.dumps(meta))
        with patch.object(automation, 'destination', return_value='owner/public'), \
                patch.object(automation, 'gh', return_value='https://example.com/issue') as api:
            automation.deliver(self.task, self.out)
        body = (self.out / 'report.md').read_text()
        issue = {'number': 936, 'title': '邮件网关事件', 'body': body, 'author': {'login': review.BOT},
                 'state': 'OPEN', 'labels': [], 'comments': [
                     {'id': 'approval', 'author': {'login': 'owner'}, 'body': '写入',
                      'createdAt': '2026-11-17T00:56:49Z', 'updatedAt': '2026-11-17T00:56:49Z'}]}
        request, plan = review.latest_request_and_plan(issue, 'owner')
        self.assertIsNotNone(plan)
        with patch.object(review, 'task_source', return_value='security-event-research'):
            context = issue_conversation.make_context(issue, 'owner/public', 'owner', 'owner', root=self.root)
        value = {'action': 'approve', 'message': '写入当前完整版本。', 'files': [],
                 'draft_id': context['current_draft']['id'], 'quote': '写入', 'has_changes': False,
                 'risk': 'low', 'verification': []}
        self.assertEqual(issue_conversation.decision(context, {'response': value, 'draft': None}, issue), 'approve')
        self.assertEqual(list(conversation.files_mapping(context['current_draft']['files'])), ['docs/邮件网关事件.md'])
        self.assertEqual(review.draft_contents(body), review.draft_contents(self.result['report_markdown']))
        visible = body.split('<details>', 1)[0]
        self.assertIn('完整研究正文', visible)
        self.assertNotIn('slug:', visible)
        self.assertEqual(sum(c.args[:2] == ('issue', 'create') for c in api.call_args_list), 1)
        created = next(c.args for c in api.call_args_list if c.args[:2] == ('issue', 'create'))
        self.assertEqual(created[created.index('--assignee') + 1], 'owner')
        self.assertFalse(any(c.args[:2] == ('issue', 'comment') for c in api.call_args_list))

    def reading_content(self, **changes):
        self.task.update(id='daily-reading-selection', title='每日阅读精选')
        content = {
            'title': '一篇作品', 'author': '作者', 'source_url': 'https://example.com/original',
            'rights_url': 'https://example.com/license', 'license': 'CC-BY-4.0',
            'rights_evidence': '作者明确按 CC BY 4.0 许可发布；保留署名并标注译文。',
            'source_language': '中文', 'presentation': 'original',
            'full_text_markdown': '正文第一段。\n\n## 第二节\n\n正文结尾。', 'question': '你如何判断？',
        }
        content.update(changes)
        (self.out / 'reading-content.json').write_text(json.dumps(content, ensure_ascii=False))
        self.result.update(sources=['https://example.com/original', 'https://example.com/license'],
                           artifacts=['output/reading-content.json'], report_markdown='# 一个阅读问题\n简短推荐理由。')
        return content

    def test_reading_selection_rejects_link_only_delivery(self):
        self.task['id'] = 'daily-reading-selection'
        self.result.update(sources=['https://example.com/original'],
                           report_markdown='# 一个阅读问题\n[原文](https://example.com/original)')
        with self.assertRaisesRegex(ValueError, '全文文件'):
            automation.validate_result(self.task, self.result, self.out)

    def test_reading_selection_renders_entire_text_and_attribution_in_body(self):
        content = self.reading_content()
        state, report = automation.validate_result(self.task, self.result, self.out)
        self.assertEqual(state, 'completed')
        self.assertIn(content['full_text_markdown'], report)
        self.assertIn('## 完整原文', report)
        self.assertIn('作者：作者', report)
        self.assertIn('https://example.com/license', report)
        self.assertGreater(report.index('你如何判断？'), report.index('正文结尾。'))

    def test_full_translation_is_labelled_and_keeps_license(self):
        self.reading_content(presentation='full_translation', source_language='English',
                             license='CC-BY-SA-4.0', rights_evidence='中文译文沿用 CC BY-SA 4.0 许可。')
        report = automation.validate_result(self.task, self.result, self.out)[1]
        self.assertIn('完整中文译文（AI 翻译）', report)
        self.assertIn('中文译文沿用 CC BY-SA 4.0', report)

    def test_reading_rejects_missing_text_or_unsupported_rights(self):
        for changes in [{'full_text_markdown': ''}, {'rights_evidence': ''},
                        {'full_text_markdown': 'https://example.com/original'},
                        {'full_text_markdown': '[阅读全文](https://example.com/original)'},
                        {'license': 'all-rights-reserved'}, {'license': 'free-to-read'},
                        {'presentation': 'summary'}]:
            with self.subTest(changes=changes):
                self.reading_content(**changes)
                with self.assertRaises(ValueError):
                    automation.validate_result(self.task, self.result, self.out)

    def test_reading_requires_both_original_and_rights_sources(self):
        for source in ['https://example.com/original', 'https://example.com/license']:
            self.reading_content()
            self.result['sources'].remove(source)
            with self.assertRaisesRegex(ValueError, '本轮核验来源'):
                automation.validate_result(self.task, self.result, self.out)

    def test_oversized_reading_is_not_truncated_or_posted(self):
        self.reading_content(full_text_markdown='全文段落。' * 5000)
        self.write_delivery_metadata()
        with patch.object(automation, 'destination', return_value='owner/public'), patch.object(automation, 'gh') as api:
            with patch.object(automation.private_archive, 'seal') as archive:
                automation.deliver(dict(self.task, delivery='private'), self.out)
                self.assertIn('全文段落。' * 5000, archive.call_args.args[1][0]['body'])
        api.assert_not_called()

    def test_blocked_is_not_reclassified_as_completed(self):
        self.result.update(status='blocked', sources=[])
        self.assertEqual(automation.validate_result(self.task, self.result, self.out)[0], 'blocked')

    def test_missing_artifact_rejected(self):
        self.result['artifacts'] = ['output/missing.png']
        with self.assertRaisesRegex(ValueError, '不存在'):
            automation.validate_result(self.task, self.result, self.out)

    def test_artifact_cannot_escape_output_or_follow_symlink(self):
        outside = self.root / 'private.txt'
        outside.write_text('must not publish')
        (self.out / 'link.txt').symlink_to(outside)
        for name in ['output/../private.txt', 'output/link.txt', '/etc/passwd']:
            with self.subTest(name=name), self.assertRaises(ValueError):
                self.result['artifacts'] = [name]
                automation.validate_result(self.task, self.result, self.out)

    def test_delivery_uses_current_repository_without_private_configuration(self):
        with patch.dict('os.environ', {'GITHUB_REPOSITORY': 'owner/public'}, clear=True):
            with patch.object(automation, 'gh') as api:
                self.assertEqual(automation.destination({'delivery': 'issue'}), 'owner/public')
                api.assert_not_called()

    def test_unknown_delivery_is_rejected(self):
        with self.assertRaisesRegex(ValueError, '任务交付渠道'):
            automation.destination({'delivery': 'unknown'})

    def test_wallpaper_must_have_real_png_and_svg(self):
        self.task['id'] = 'update-weight-wallpaper'
        with self.assertRaisesRegex(ValueError, 'PNG 和 SVG'):
            automation.validate_result(self.task, self.result, self.out)

    def wallpaper_delivery(self):
        from PIL import Image
        Image.new('RGB', (1320, 2868)).save(self.out / 'wallpaper.png')
        (self.out / 'wallpaper.svg').write_text('<svg xmlns="http://www.w3.org/2000/svg"/>')
        self.task.update(id='update-weight-wallpaper', title='更新体重壁纸', delivery='issue')
        self.result['artifacts'] = ['output/wallpaper.png', 'output/wallpaper.svg']
        (self.out / 'result.json').write_text(json.dumps(self.result))
        (self.out / 'history.json').write_text('[]')
        (self.out / 'metadata.json').write_text(json.dumps({
            'delivery_repository': 'owner/public', 'run_url': 'https://example.com/run',
            'prompt_sha256': 'abc', 'commit': 'def',
        }))

        return lambda *args: 'https://github.com/owner/public/issues/1'

    def test_wallpaper_uses_only_temporary_actions_download(self):
        cli = self.wallpaper_delivery()
        with patch.dict('os.environ', {'GITHUB_RUN_ID': '123', 'WALLPAPER_ARTIFACT_ID': '456'}, clear=True):
            with patch.object(automation, 'destination', return_value='owner/public'):
                with patch.object(automation, 'gh', side_effect=cli) as api:
                    automation.deliver(self.task, self.out)
        issue = next(c.args for c in api.call_args_list if c.args[:2] == ('issue', 'create'))
        self.assertEqual(issue[issue.index('--title') + 1], '更新体重壁纸')
        self.assertIn('已交付', issue)
        self.assertIn('任务：更新体重壁纸', issue)
        body = (self.out / 'report.md').read_text()
        self.assertIn('https://github.com/owner/public/actions/runs/123/artifacts/456', body)
        self.assertIn('保留 30 天', body)
        self.assertNotIn('![', body)
        self.assertNotIn('releases/', body)
        self.assertFalse(any(c.args[0] == 'release' for c in api.call_args_list))

    def test_missing_wallpaper_artifact_does_not_create_issue(self):
        self.wallpaper_delivery()
        with patch.dict('os.environ', {'GITHUB_RUN_ID': '123'}, clear=True):
            with patch.object(automation, 'destination', return_value='owner/public'):
                with patch.object(automation, 'gh') as api, self.assertRaisesRegex(ValueError, '附件 ID'):
                    automation.deliver(self.task, self.out)
                api.assert_not_called()

    def test_wallpaper_text_uses_rendered_observations(self):
        from datetime import timedelta
        from zoneinfo import ZoneInfo
        self.wallpaper_delivery()
        today = datetime.now(ZoneInfo('Asia/Shanghai')).date()
        source = 'https://feei.cn/data/health/example.json'
        data = {'as_of': today.isoformat(), 'weights': [
            {'date': (today - timedelta(days=1)).isoformat(), 'weight_jin': 160, 'source': source},
            {'date': today.isoformat(), 'weight_jin': 159, 'source': source},
        ], 'exercise': []}
        self.result['report_markdown'] = '尚待生成图片'
        (self.out / 'result.json').write_text(json.dumps(self.result))
        (self.out / 'wallpaper-data.json').write_text(json.dumps(data))
        with patch('render_weight_wallpaper.render'):
            automation.render_wallpaper(self.task, self.out)
        result = json.loads((self.out / 'result.json').read_text())
        self.assertIn('159.0 市斤', result['report_markdown'])
        self.assertIn('-1.0 市斤', result['report_markdown'])
        self.assertNotIn('尚待', result['report_markdown'])
        self.assertEqual(result['audit']['data_cutoff'], today.isoformat())

    def test_report_topic_becomes_title_without_execution_metadata(self):
        self.assertEqual(automation.issue_title('# DNS 故障如何跨越隔离边界\n正文', '安全事件研究复盘'), 'DNS 故障如何跨越隔离边界')
        self.assertEqual(automation.issue_title('# [自动任务][completed] 体重变化 · 2026-11-07 10:00 UTC', '壁纸'), '体重变化')
        self.assertEqual(automation.issue_title('无标题正文', '任务名称'), '任务名称')

    def test_wallpaper_regeneration_replies_to_original_issue_even_when_report_is_unchanged(self):
        import hashlib
        cli = self.wallpaper_delivery()
        meta = json.loads((self.out / 'metadata.json').read_text())
        request = {'issue': '809', 'comment_id': '987', 'request_digest': 'a' * 64, 'source': 'b' * 64}
        meta.update(reply_to=request, report_fingerprints=[hashlib.sha256(self.result['report_markdown'].encode()).hexdigest()])
        (self.out / 'metadata.json').write_text(json.dumps(meta))
        with patch.dict('os.environ', {'GITHUB_RUN_ID': '123', 'WALLPAPER_ARTIFACT_ID': '456'}, clear=True):
            with patch.object(automation, 'destination', return_value='owner/public'):
                with patch.object(review, 'wallpaper_request', return_value=request):
                    with patch.object(automation, 'gh', side_effect=cli) as api:
                        automation.deliver(self.task, self.out)
        api.assert_called_once()
        self.assertEqual(api.call_args.args[:3], ('issue', 'comment', '809'))
        self.assertTrue((self.out / 'report.md').read_text().startswith('<!-- automation-wallpaper:request:987 -->'))

    def test_explicit_wallpaper_request_cannot_silently_return_no_update(self):
        self.wallpaper_delivery()
        result = json.loads((self.out / 'result.json').read_text())
        result['status'] = 'no_update'
        (self.out / 'result.json').write_text(json.dumps(result))
        meta = json.loads((self.out / 'metadata.json').read_text())
        meta['reply_to'] = {'issue': '809'}
        (self.out / 'metadata.json').write_text(json.dumps(meta))
        with self.assertRaisesRegex(ValueError, '不能用 no_update'):
            automation.render_wallpaper(self.task, self.out)

    def test_changed_wallpaper_request_stops_delivery(self):
        self.wallpaper_delivery()
        meta = json.loads((self.out / 'metadata.json').read_text())
        meta['reply_to'] = {'issue': '809', 'comment_id': '987', 'request_digest': 'a' * 64, 'source': 'b' * 64}
        (self.out / 'metadata.json').write_text(json.dumps(meta))
        with patch.object(automation, 'destination', return_value='owner/public'):
            with patch.object(review, 'wallpaper_request', return_value={}), patch.object(automation, 'gh') as api:
                with self.assertRaisesRegex(ValueError, '已变化'):
                    automation.deliver(self.task, self.out)
                api.assert_not_called()

    def test_no_update_requires_check_body(self):
        self.result.update(status='no_update', report_markdown='', sources=[])
        with self.assertRaisesRegex(ValueError, '缺少执行结果正文'):
            automation.validate_result(self.task, self.result, self.out)

    def test_no_update_requires_checked_sources(self):
        self.result.update(status='no_update', sources=[])
        with self.assertRaisesRegex(ValueError, '实际检查的来源'):
            automation.validate_result(self.task, self.result, self.out)

    def test_audit_fields_cannot_be_empty_or_missing(self):
        for key in ['summary', 'data_cutoff', 'deduplication_reason']:
            with self.subTest(key=key):
                audit = self.result['audit'].copy()
                self.result['audit'][key] = ''
                with self.assertRaisesRegex(ValueError, '检查摘要'):
                    automation.validate_result(self.task, self.result, self.out)
                self.result['audit'] = audit

    def test_no_update_keeps_evidence_without_posting_issue(self):
        self.result['status'] = 'no_update'
        self.write_delivery_metadata()
        with patch.object(automation, 'destination', return_value='owner/public'), patch.object(automation, 'gh') as api:
            automation.deliver(self.task, self.out)
        api.assert_not_called()
        metadata = json.loads((self.out / 'metadata.json').read_text())
        self.assertEqual(metadata['audit'], self.result['audit'])
        self.assertEqual(metadata['source_count'], 2)

    def write_delivery_metadata(self, schedule=None):
        (self.out / 'result.json').write_text(json.dumps(self.result))
        (self.out / 'metadata.json').write_text(json.dumps({
            'delivery_repository': 'owner/public', 'run_url': 'https://example.com/run',
            'prompt_sha256': 'abc', 'commit': 'def', 'schedule_check': schedule,
        }))

    def test_daily_clues_update_existing_issue_instead_of_creating_another(self):
        import daily_personal_record as daily
        self.task.update(id='daily-personal-record')
        self.write_delivery_metadata()
        with patch.dict('os.environ', {'PERSONAL_ISSUE': '864', 'PERSONAL_DATE': '2026-11-10'}), patch.object(
                automation, 'destination', return_value='owner/public'), patch.object(daily, 'find_issue', return_value={
                    'number': 864, 'html_url': 'https://github.com/owner/public/issues/864'}), patch.object(
                daily, 'publish_section') as publish, patch.object(automation, 'gh') as create:
            automation.deliver(self.task, self.out)
        create.assert_not_called()
        self.assertIn('daily-clues-status:completed', publish.call_args.args[3])
        self.assertNotIn('未自动写入网站', publish.call_args.args[3])
        self.assertEqual(json.loads((self.out / 'metadata.json').read_text())['issue_url'], 'https://github.com/owner/public/issues/864')

    def test_daily_delivery_requires_original_issue_and_never_falls_back_to_generic_publication(self):
        self.task.update(id='daily-personal-record')
        self.write_delivery_metadata()
        for env in [{}, {'PERSONAL_DATE': '2026-11-18'}, {'PERSONAL_ISSUE': '864'},
                    {'PERSONAL_DATE': '2026-11-18', 'PERSONAL_ISSUE': 'not-an-issue'}]:
            with self.subTest(env=env), patch.dict('os.environ', env, clear=True), \
                    patch.object(automation, 'destination', return_value='owner/public'), \
                    patch.object(automation, 'gh') as api:
                with self.assertRaisesRegex(ValueError, '不另建 Issue 或评论'):
                    automation.deliver(self.task, self.out)
            api.assert_not_called()

    def test_expired_candidate_is_saved_without_posting_stale_alert(self):
        self.task.update(id='hk-ipo-alerts', title='港股提醒')
        self.write_delivery_metadata({'expires_at': '2020-01-01T00:45:00+00:00'})
        with patch.object(automation, 'destination', return_value='owner/public'), patch.object(automation, 'gh') as api:
            automation.deliver(self.task, self.out)
        api.assert_not_called()
        metadata = json.loads((self.out / 'metadata.json').read_text())
        self.assertEqual(metadata['delivery_status'], 'expired')
        self.assertIn(self.result['report_markdown'], (self.out / 'report.md').read_text())

    def test_governance_draft_is_pending_review(self):
        self.task.update(id='knowledge-base-governance', title='知识库治理')
        self.write_delivery_metadata()
        with patch.object(automation, 'destination', return_value='owner/public'), patch.object(automation, 'gh', return_value='https://example.com/issue') as api:
            automation.deliver(self.task, self.out)
        issue = next(c.args for c in api.call_args_list if c.args[:2] == ('issue', 'create'))
        self.assertIn('待审阅', issue)
        self.assertNotIn('已交付', issue)

    def test_ipo_delivery_keeps_missing_sources_readable_without_repeating_inline_links(self):
        self.task.update(id='hk-ipo-alerts', title='港股提醒')
        self.result['report_markdown'] = '# 发行结果\n\n[正式公告](https://example.com/a)'
        self.result['sources'].append('https://example.com/b')
        self.write_delivery_metadata()
        with patch.object(automation, 'destination', return_value='owner/public'), \
                patch.object(automation, 'gh', return_value='https://example.com/issue'):
            automation.deliver(self.task, self.out)
        body = (self.out / 'report.md').read_text()
        self.assertIn('<summary>核验来源</summary>', body)
        self.assertEqual(body.count('https://example.com/a'), 1)
        self.assertEqual(body.count('https://example.com/b'), 1)
        self.assertEqual(json.loads((self.out / 'metadata.json').read_text())['sources'], self.result['sources'])

    def test_governance_keeps_talk_snapshot_and_allows_separate_current_article(self):
        self.task['id'] = 'knowledge-base-governance'
        path = self.root / 'docs/talk.md'
        path.parent.mkdir()
        original = '---\nslug: /old-talk\nsidebar_badge:\n  text: 演讲\n---\n历史内容\n'
        path.write_text(original)
        self.result['report_markdown'] = ('## 完整待审稿\n### docs/talk.md\n````markdown\n' +
                                          original + '\n当前补充\n````\n')
        with self.assertRaisesRegex(ValueError, '演讲快照'):
            automation.validate_result(self.task, self.result, self.out)
        self.assertEqual(path.read_text(), original)
        self.result['report_markdown'] = ('## 完整待审稿\n### docs/current.md\n````markdown\n'
                                          '---\nslug: /current\n---\n新版观点，引用历史页。[依据](https://example.com/a)\n````\n')
        self.assertEqual(automation.validate_result(self.task, self.result, self.out)[0], 'completed')

    def test_governance_delivery_seals_initial_draft_for_one_step_approval(self):
        self.task.update(id='knowledge-base-governance', title='知识库治理')
        self.result['report_markdown'] = ('# 修正 TLS 建议\n\n简短理由。[依据](https://example.com/a)\n\n<details>\n<summary>完整待审稿</summary>\n\n'
                                          '## 完整待审稿\n### docs/example.md\n````markdown\n完整正文\n````\n\n</details>')
        self.write_delivery_metadata()
        meta = json.loads((self.out / 'metadata.json').read_text())
        meta['commit'] = 'a' * 40
        (self.out / 'metadata.json').write_text(json.dumps(meta))
        with patch.object(automation, 'destination', return_value='owner/public'), patch.object(automation, 'gh', return_value='https://example.com/issue') as api:
            automation.deliver(self.task, self.out)
        body = (self.out / 'report.md').read_text()
        issue = {'title': '修正 TLS 建议', 'body': body, 'author': {'login': review.BOT}}
        draft = review.report_draft(issue)
        self.assertIsNotNone(draft)
        self.assertEqual(list(draft['file_hashes']), ['docs/example.md'])
        visible, source = body.split('<details>', 1)
        self.assertIn('## 正文预览', visible)
        self.assertIn('完整正文', visible)
        self.assertNotIn('````markdown', visible)
        self.assertIn('````markdown\n完整正文\n````', source)
        self.assertEqual(review.draft_contents(body), {'docs/example.md': '完整正文\n'})
        self.assertEqual(sum(c.args[:2] == ('issue', 'create') for c in api.call_args_list), 1)
        self.assertFalse(any(c.args[:2] == ('issue', 'comment') for c in api.call_args_list))

    def test_incomplete_initial_draft_cannot_be_delivered_as_ready(self):
        self.task.update(id='knowledge-base-governance', title='知识库治理')
        self.result['report_markdown'] = '## 完整待审稿\n只有提纲，没有完整文件。[依据](https://example.com/a)'
        self.write_delivery_metadata()
        with patch.object(automation, 'destination', return_value='owner/public'), patch.object(automation, 'gh') as api:
            with self.assertRaisesRegex(ValueError, '完整文件'):
                automation.deliver(self.task, self.out)
        api.assert_not_called()

    def test_prepare_does_not_fetch_data_for_invalid_delivery(self):
        with patch.dict('os.environ', {'GITHUB_REPOSITORY': 'owner/public'}, clear=True):
            with patch.object(automation, 'collect_personal_data') as collect:
                with self.assertRaises(ValueError):
                    automation.prepare({'delivery': 'unknown'}, self.out)
                collect.assert_not_called()

    def test_private_personal_task_still_fetches_real_data(self):
        task = {'id': 'personal-health-trend-research', 'delivery': 'private',
                'schedule': ['0 2 * * 1'], 'prompt_source': 'document.md'}
        env = {'GITHUB_REPOSITORY': 'owner/public', 'GITHUB_ACTOR': 'owner',
               'GITHUB_SHA': 'abc', 'GITHUB_RUN_ID': '123'}
        with patch.dict('os.environ', env, clear=True), patch.object(automation, 'prompt', return_value='instructions'):
            with patch.object(review, 'read_task_history', return_value={'issues': [], 'scope': 'task_search_latest_100', 'comments_scope': 'latest_10', 'errors': []}):
                with patch.object(automation.subprocess, 'check_output', return_value='activity'):
                    with patch.object(automation, 'collect_personal_data') as collect:
                        automation.prepare(task, self.out)
                        collect.assert_called_once_with(task, self.out)
        self.assertEqual(json.loads((self.out / 'metadata.json').read_text())['delivery_repository'], 'owner/public')
        self.assertEqual(json.loads((self.out / 'context.md').read_text())['personal_data_index'],
                         'output/personal-data-index.json')

    def test_wallpaper_delivery_deduplicates_without_transferring_history_bodies(self):
        import hashlib
        cli = self.wallpaper_delivery()
        metadata = json.loads((self.out / 'metadata.json').read_text())
        metadata['report_fingerprints'] = [hashlib.sha256(self.result['report_markdown'].encode()).hexdigest()]
        (self.out / 'metadata.json').write_text(json.dumps(metadata))
        (self.out / 'history.json').unlink()
        with patch.object(automation, 'destination', return_value='owner/public'):
            with patch.object(automation, 'gh', side_effect=cli) as api:
                automation.deliver(self.task, self.out)
                api.assert_not_called()
        self.assertTrue(json.loads((self.out / 'metadata.json').read_text())['duplicate'])

    def test_prepare_includes_historical_owner_feedback_and_coverage(self):
        previous = [{'body': '<!-- automation-task:security-event-research -->\nverified report',
                     'title': 'report', 'html_url': 'https://github.com/owner/public/issues/1', 'updated_at': '2026-11-05',
                     'comments': [{'author': {'login': 'owner'}, 'body': '之前的口径需要修正'}]}]
        history = {'issues': previous, 'scope': 'task_search_latest_100', 'comments_scope': 'latest_10', 'errors': []}
        task = {'id': 'security-event-research', 'delivery': 'issue',
                'schedule': ['0 1 * * 1'], 'prompt_source': 'document.md'}
        env = {'GITHUB_REPOSITORY': 'owner/public', 'GITHUB_SHA': 'abc', 'GITHUB_RUN_ID': '123'}
        with patch.dict('os.environ', env, clear=True), patch.object(automation, 'prompt', return_value='instructions'):
            with patch.object(review, 'read_task_history', return_value=history):
                with patch.object(automation.subprocess, 'check_output', return_value='abc date activity'):
                    automation.prepare(task, self.out)
        stored = json.loads((self.out / 'history.json').read_text())
        self.assertEqual(stored[0]['comments'][0]['body'], '之前的口径需要修正')
        context = json.loads((self.out / 'context.md').read_text())
        self.assertEqual(context['history_comments_scope'], 'latest_10')
        self.assertEqual(context['history_errors'], [])
        self.assertEqual(json.loads((self.out / 'metadata.json').read_text())['history_count'], 1)

    def test_reading_prepare_includes_peer_feedback_and_retrieval_limits(self):
        own = {'issues': [], 'scope': 'task_search_latest_100', 'comments_scope': 'latest_10', 'errors': []}
        peer = {'issues': [{'html_url': 'https://github.com/owner/public/issues/8', 'title': '回访',
                            'updated_at': '2026-11-07', 'body': '机器人建议',
                            'comments': [{'author': {'login': 'owner'}, 'body': '原文这里我不同意'}]}],
                'scope': 'task_search_latest_100_incomplete', 'comments_scope': 'latest_10',
                'errors': ['早期评论未读到']}
        task = {'id': 'daily-reading-selection', 'delivery': 'private',
                'schedule': ['40 23 * * *'], 'prompt_source': 'document.md'}
        env = {'GITHUB_REPOSITORY': 'owner/public', 'GITHUB_SHA': 'abc', 'GITHUB_RUN_ID': '123'}
        with patch.dict('os.environ', env, clear=True), patch.object(automation, 'prompt', return_value='instructions'), \
             patch.object(review, 'read_task_history', side_effect=[own, peer]) as histories, \
             patch.object(automation.subprocess, 'check_output', return_value='activity'), \
             patch.object(automation, 'collect_personal_data') as health:
            automation.prepare(task, self.out)
        self.assertEqual([call.args[1] for call in histories.call_args_list],
                         ['daily-reading-selection', 'weekly-reading-review'])
        health.assert_not_called()
        related = json.loads((self.out / 'related-history.json').read_text())
        self.assertEqual(related['weekly-reading-review'], peer)
        context = json.loads((self.out / 'context.md').read_text())
        self.assertEqual(context['related_task_history'], 'output/related-history.json')
        self.assertIn('weekly-reading-review', context['history_search_urls'])
        self.assertIn('推荐不等于读过', context['reading_evidence_boundary'])

    def test_reading_delivery_preserves_text_without_boilerplate(self):
        content = self.reading_content()
        self.write_delivery_metadata()
        with patch.object(automation, 'destination', return_value='owner/public'), patch.object(automation.private_archive, 'seal') as archive:
            automation.deliver(dict(self.task, delivery='private'), self.out)
        body = archive.call_args.args[1][0]['body']
        self.assertFalse((self.out / 'report.md').exists())
        self.assertIn(content['full_text_markdown'], body)
        self.assertNotIn('阅读反馈不代表批准写入网站', body)
        self.assertNotIn('可直接聊原文', body)
        self.assertNotIn('这版可以，写入网站吧', body)

    def collect_with_month_response(self, month):
        class FixedDateTime(datetime):
            @classmethod
            def now(cls, tz=None):
                return datetime(2026, 1, 2, 12, tzinfo=timezone.utc)

        def fetch(request, **kwargs):
            url = request.full_url
            if re.search(r'/\d{4}/\d{2}/\d{2}\.json$', url):
                raise HTTPError(url, 404, 'missing', {}, None)
            return io.BytesIO(json.dumps(month).encode())

        with patch.object(automation, 'datetime', FixedDateTime), patch.object(automation, 'urlopen', side_effect=fetch):
            automation.collect_personal_data({'id': 'update-weight-wallpaper'}, self.out)
        return json.loads((self.out / 'personal-data-index.json').read_text())

    def test_legacy_original_measurements_are_available_when_daily_indexes_are_missing(self):
        records = self.collect_with_month_response({'data': {'healthMetrics': {'metrics': [
            {'name': 'weight_body_mass', 'units': 'kg', 'data': [{'date': '2026-01-01', 'qty': 70}]}]}}})
        legacy = [r for r in records if r.get('format') == 'legacy_original']
        self.assertEqual(len(legacy), 1)
        self.assertTrue((self.root / legacy[0]['local']).is_file())

    def test_month_cache_is_not_treated_as_original_measurements(self):
        records = self.collect_with_month_response({'version': 5, 'days': [{'weight': 70}]})
        self.assertFalse(any(r.get('format') == 'legacy_original' for r in records))

    def collect_sleep_scores(self, task_id, mutate=None):
        class FixedDateTime(datetime):
            @classmethod
            def now(cls, tz=None):
                return datetime(2026, 2, 21, 12, tzinfo=timezone.utc)

        urls = []

        def fetch(request, **kwargs):
            url = request if isinstance(request, str) else request.full_url
            urls.append(url)
            match = re.search(r'/(\d{4})/(\d{2})/(\d{2})\.json$', url)
            if not match:
                return io.BytesIO(b'{}')
            day = '-'.join(match.groups())
            value = {'version': 5, 'date': day}
            if '/sleep-score/' in url:
                value = {'date': day, 'dataType': 'HKDataTypeAppleSleepScore', 'score': 83,
                         'components': {'duration': {'score': 40, 'maximum': 50},
                                        'bedtime': {'score': 25, 'maximum': 30},
                                        'interruptions': {'score': 18, 'maximum': 20}},
                         'observations': {'durationDisplay': '7小时', 'durationPrecision': 'display_hours'},
                         'quality': {'warnings': [{'code': 'watch_shutdown', 'message': '关机可能影响评分'}]}}
                if mutate:
                    value = mutate(value)
            return io.BytesIO(json.dumps(value).encode())

        with patch.object(automation, 'datetime', FixedDateTime), patch.object(automation, 'urlopen', side_effect=fetch):
            automation.collect_personal_data({'id': task_id}, self.out)
        return json.loads((self.out / 'personal-data-index.json').read_text()), urls

    def test_daily_record_collects_score_history_with_precision_and_warnings(self):
        records, _ = self.collect_sleep_scores('daily-personal-record')
        scores = [r for r in records if r.get('kind') == 'sleep_score']
        self.assertEqual(len(scores), 8)
        self.assertEqual([r['date'] for r in scores], sorted(r['date'] for r in scores))
        value = json.loads((self.root / scores[-1]['local']).read_text())
        self.assertEqual(value['observations']['durationPrecision'], 'display_hours')
        self.assertEqual(value['quality']['warnings'][0]['code'], 'watch_shutdown')
        self.assertNotIn('detail', value['components']['duration'])

    def test_health_research_collects_scores_for_whole_health_window(self):
        records, _ = self.collect_sleep_scores('personal-health-trend-research')
        health_dates = {r['date'] for r in records if not r.get('kind')}
        scores = [r for r in records if r.get('kind') == 'sleep_score']
        self.assertEqual(len(scores), 91)
        self.assertEqual({r['date'] for r in scores}, health_dates)

    def test_invalid_or_wrong_date_score_is_reported_without_local_fact(self):
        records, _ = self.collect_sleep_scores('daily-personal-record', lambda value: {**value, 'date': '2020-01-01'})
        scores = [r for r in records if r.get('kind') == 'sleep_score']
        self.assertTrue(all(r.get('error') for r in scores))
        self.assertFalse(list(self.out.glob('sleep-score-*.json')))

    def test_weight_wallpaper_does_not_fetch_unrelated_scores(self):
        records, urls = self.collect_sleep_scores('update-weight-wallpaper')
        self.assertFalse(any('/sleep-score/' in url for url in urls))
        self.assertFalse(any(r.get('kind') == 'sleep_score' for r in records))


if __name__ == '__main__':
    unittest.main()

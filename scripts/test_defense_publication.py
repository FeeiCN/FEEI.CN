import copy
from datetime import date
import json
import os
import re
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import patch

import yaml

import automation_tasks as tasks
import defense_publication as defense
import run_automation_task as writing


class DefensePublicationTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.folder = Path(temp.name).resolve()
        self.root = self.folder / 'research'
        self.root.mkdir()
        self.out = self.root / 'output'
        self.out.mkdir()
        (self.out / 'prompt.md').write_text('按本次测试设置生成审稿结果')
        self.package = self.folder / 'defense'
        self.outputs = self.folder / 'outputs'
        self.summary = self.folder / 'summary'
        env = patch.dict(os.environ, {
            'GITHUB_WORKFLOW_REF': '', 'GOAL_PREVIEW': 'false', 'GITHUB_ACTIONS': 'true', 'GITHUB_REF': 'refs/heads/main', 'GITHUB_RUN_ID': '13',
            'GITHUB_RUN_ATTEMPT': '1', 'GITHUB_REPOSITORY': 'owner/example',
            'GITHUB_OUTPUT': str(self.outputs), 'GITHUB_STEP_SUMMARY': str(self.summary),
            'RUNNER_TEMP': str(self.folder),
        })
        env.start()
        self.addCleanup(env.stop)
        for name in ('自动化执行约定', '通用写作', '去AI味', '安全知识自动更新与审稿', '安全架构与防御研究'):
            path = tasks.COMMON.parent / f'{name}.md'
            self.put(path, (tasks.ROOT / path).read_text())
        override = patch.object(tasks, 'ROOT', self.root)
        override.start()
        self.addCleanup(override.stop)
        self.gh = patch.object(tasks, 'gh', side_effect=AssertionError('不应写 Issue'))
        self.gh.start()
        self.addCleanup(self.gh.stop)
        chapter = defense.SYSTEM / '03-风险防御对抗'
        self.article = str(chapter / '身份校验.md')
        self.guide = str(chapter / '03-风险防御对抗.md')
        self.old = '---\nslug: /identity\ntitle: 身份校验\nicon: lock-icon\ndescription: 检查身份\n---\n## 请求\n\n核对身份。\n'
        self.intro = '---\nslug: /defense\nicon: lock-icon\ndescription: 安全建设\n---\n\n# 防御\n'
        self.put(self.article, self.old)
        self.put(self.guide, self.intro)
        self.put('src/components/ItsHoverIcon/icons/lock-icon.tsx', 'icon')
        self.put('scripts/test_ai_navigation.mjs', 'process.exit(0)')
        self.git('init', '-q', '-b', 'main')
        self.put('.git/info/exclude', '/output/\n')
        self.commit()
        self.base = self.git('rev-parse', 'HEAD')
        self.meta = {'task_id': defense.TASK, 'delivery_repository': 'owner/example',
                     'prepared_at': '2026-12-31T18:00:00+00:00', 'commit': self.base,
                     'report_fingerprints': []}
        self.task = {'id': defense.TASK, 'delivery': defense.DELIVERY}
        self.result = {
            'status': 'completed', 'report_markdown': '补入原文的验收方法',
            'sources': ['https://example.org/a', 'https://example.org/b'], 'artifacts': [],
            'audit': {'summary': '检索：权限时效；核验：已有身份检查缺少反例；融入：拒绝过期请求', 'data_cutoff': '2027-01-01', 'deduplication_reason': '新增反例'},
            'files': [{'path': self.article, 'content': self.old + '拒绝已经过期的请求。[原文](https://example.org/a)\n'}],
        }

    def put(self, name, text):
        path = self.root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text)

    def git(self, *args):
        return defense.git(self.root, *args)

    def commit(self):
        self.git('add', '.')
        self.git('-c', 'user.name=Test', '-c', 'user.email=test@example.org', 'commit', '-qm', 'base')

    def review(self, result):
        return {'draft_sha256': writing.digest(result), 'summary': '独立对照原文和来源',
                'checks': {k: {'passed': True, 'evidence': '逐项核对'} for k in (*writing.CHECKS, 'integration')},
                'findings': []}

    def write(self, *responses):
        (self.out / 'metadata.json').write_text(json.dumps(self.meta))
        draft = {'brief': {k: '测试' for k in writing.BRIEF_SCHEMA['required']}, 'result': self.result}
        queue = iter((draft, *responses))
        return writing.execute(defense.TASK, self.out, lambda *_: copy.deepcopy(next(queue)))

    def deliver(self):
        (self.folder / 'goal-input.json').write_text(json.dumps(self.meta))
        tasks.deliver(self.task, self.out)
        outputs = dict(line.split('=', 1) for line in self.outputs.read_text().splitlines())
        self.assertEqual(outputs['goal_record'], 'true')
        if 'defense_digest' in outputs:
            os.environ['DEFENSE_DIGEST'] = outputs['defense_digest']
        return outputs

    def test_preview_does_not_hand_off_or_record_progress(self):
        os.environ['GOAL_PREVIEW'] = 'true'
        self.write(self.review(self.result))
        (self.folder / 'goal-input.json').write_text(json.dumps(self.meta))
        tasks.deliver(self.task, self.out)
        self.assertEqual(json.loads((self.out / 'metadata.json').read_text())['delivery_status'], 'preview')
        self.assertFalse(self.package.exists())
        self.assertFalse(self.outputs.exists())
        self.assertFalse((self.folder / 'goal-record').exists())

    def prepare(self):
        self.write(self.review(self.result))
        self.assertIn('defense_digest', self.deliver())

    def add_article(self):
        self.result['files'] = [
            {'path': str(Path(self.article).with_name('撤销.md')),
             'content': "---\nslug: /revoke\ntitle: 撤销\nicon: lock-icon\ndescription: 审批撤销\npublished_at: '2027-01-01'\n---\n检查旧会话。[依据](https://example.org/a)\n"},
            {'path': self.guide, 'content': self.intro + '\n用[权限回收](/revoke)核对旧会话。\n'},
        ]

    def test_reviewed_edit_is_the_only_change_pushed_to_local_main(self):
        self.prepare()
        remote = self.folder / 'remote.git'
        self.git('clone', '-q', '--bare', '.', str(remote))
        self.git('remote', 'add', 'origin', str(remote))
        verify = self.folder / 'verify'
        self.git('clone', '-q', str(remote), str(verify))
        with patch.object(defense.delivery, 'build') as build:
            defense.run('verify', verify, self.package)
            build.assert_called_once()
            self.assertIn('base=' + self.base, self.outputs.read_text())
            os.environ['CHECKED_BASE'] = self.base
            defense.run('publish', self.root, self.package)
            build.assert_called_once()
        self.assertEqual(self.git('--git-dir', str(remote), 'rev-parse', 'main'), self.git('rev-parse', 'HEAD'))
        self.assertEqual(self.git('diff', '--name-only', '-z', 'HEAD^', 'HEAD'), self.article + '\0')
        self.assertEqual((self.root / self.article).read_text(), self.result['files'][0]['content'])
        self.assertIn('已推送', self.summary.read_text())

    def test_new_article_requires_existing_guide_and_shanghai_date(self):
        self.add_article()
        self.prepare()
        defense.stage(self.root, self.package)
        for item in self.result['files']:
            self.assertEqual((self.root / item['path']).read_text(), item['content'])

    def test_new_article_metadata_is_repaired_before_handoff(self):
        self.add_article()
        revised = copy.deepcopy(self.result)
        new = self.result['files'][0]
        new['content'] = new['content'].replace('2027-01-01', '2026-12-31')
        self.write(self.review(self.result), revised, self.review(revised))
        goal = json.loads((self.out / 'writing/goal.json').read_text())
        self.assertIn('published_at 须为 2027-01-01', goal['publication_errors']['0'])
        self.assertEqual(goal['selected_version'], 1)
        self.deliver()
        self.assertEqual(json.loads((self.package / 'draft.json').read_text())['draft']['files'], revised['files'])

    def test_publication_feedback_identifies_invalid_fields_and_stops_on_sensitive_data(self):
        self.add_article()
        new = self.result['files'][0]
        original = new['content']
        for old, replacement, field in [('/revoke', '123', 'slug'), ('lock-icon', 'missing-icon', 'icon'),
                                        ('title:', 'revision_note:', '文件头')]:
            with self.subTest(field=field):
                new['content'] = original.replace(old, replacement)
                self.assertIn(field, defense.publication_feedback(self.root, self.result, self.meta))
        new['content'] = original + '-----BEGIN PRIVATE KEY-----'
        with self.assertRaisesRegex(ValueError, '敏感信息'):
            defense.publication_feedback(self.root, self.result, self.meta)

    def test_missing_or_sidebar_only_entry_fails_verification(self):
        self.add_article()
        self.prepare()
        draft = defense.stage(self.root, self.package)
        self.put('build/revoke/index.html', '<article>正文</article>')
        index = 'build/defense/index.html'
        self.put(index, '<aside><a href="/revoke">侧栏</a></aside><article>导读</article>')
        with self.assertRaisesRegex(ValueError, '导读正文'):
            defense.verify_entry(self.root, draft)
        self.put(index, '<article><a href="/revoke">导读</a></article>')
        defense.verify_entry(self.root, draft)

    def test_build_warning_does_not_authorize_a_push(self):
        self.prepare()
        with patch.object(defense.delivery, 'build', side_effect=ValueError('生产构建失败或存在警告')), \
                self.assertRaisesRegex(ValueError, '警告'):
            defense.run('verify', self.root, self.package)
        self.assertNotIn('base=', self.outputs.read_text())
        self.assertEqual(self.git('rev-parse', 'HEAD'), self.base)

    def test_unreviewed_duplicate_and_blocked_never_publish(self):
        (self.out / 'writing').mkdir()
        (self.out / 'writing/goal.json').write_text(json.dumps({'task_id': defense.TASK, 'state': 'drafting', 'selected_version': None}))
        (self.out / 'result.json').write_text(json.dumps(self.result))
        with self.assertRaisesRegex(ValueError, '独立审稿'):
            self.deliver()
        self.meta['report_fingerprints'] = [writing.digest(self.result)]
        self.assertNotIn('defense_digest', self.deliver())
        for status in ['no_update', 'blocked']:
            (self.out / 'result.json').write_text(json.dumps({**self.result, 'status': status, 'files': []}))
            if status == 'blocked':
                with self.assertRaisesRegex(ValueError, '受阻'):
                    self.deliver()
            else:
                self.assertNotIn('defense_digest', self.deliver())
        self.assertFalse(self.package.exists())

    def test_only_the_revised_and_reviewed_version_is_eligible(self):
        first = self.review(self.result)
        first['checks']['integration']['passed'] = False
        first['findings'] = [dict(id='A', category='integration', priority='blocking',
                                  location='第一段', problem='重复', requested_change='补充遗漏', acceptance='核验反例')]
        revised = copy.deepcopy(self.result)
        revised['files'][0]['content'] += '验证撤销后旧会话的行为。\n'
        self.write(first, revised, self.review(revised))
        self.deliver()
        self.assertEqual(json.loads((self.package / 'draft.json').read_text())['draft']['files'], revised['files'])

    def test_new_html_requires_revision_and_another_review_before_publication(self):
        revised = copy.deepcopy(self.result)
        revised['files'][0]['content'] += '### 验收方法\n\n核对版本。\n'
        self.result['files'][0]['content'] += '<details>\n<summary>验收方法</summary>\n核对版本。\n</details>\n'
        self.write(self.review(self.result), revised, self.review(revised))
        goal = json.loads((self.out / 'writing/goal.json').read_text())
        self.assertIn('Markdown', goal['publication_errors']['0'])
        self.assertEqual(goal['selected_version'], 1)
        self.deliver()
        self.assertEqual(json.loads((self.package / 'draft.json').read_text())['draft']['files'], revised['files'])

    def test_front_matter_is_repaired_before_handoff(self):
        revised = copy.deepcopy(self.result)
        self.result['files'][0]['content'] = self.result['files'][0]['content'].replace(
            'icon:', 'revision_note: 修改说明\nicon:')
        self.write(self.review(self.result), revised, self.review(revised))
        goal = json.loads((self.out / 'writing/goal.json').read_text())
        self.assertIn('文件头', goal['publication_errors']['0'])
        self.assertEqual(goal['selected_version'], 1)
        self.deliver()

    def test_only_approved_unchanged_reports_rotate_in_integration(self):
        k = defense.knowledge
        day = date(2027, 1, 1)
        repo = 'FeeiCN/FEEI.CN'
        raw = {'number': 1314, 'updated_at': k.BACKLOG[1314][0], 'user': {'login': 'github-actions[bot]'},
               'state': 'open', 'comments': 0, 'body': '<!-- ignored -->旧稿'}
        with patch.object(k.subprocess, 'check_output', side_effect=lambda *a, **kw: json.dumps(raw)):
            self.assertEqual(k.historical_issue(1314), '旧稿')
            for key, value in [('comments', 1), ('updated_at', 'later'), ('state', 'closed'),
                               ('user', {'login': 'another'}), ('pull_request', {})]:
                with patch.dict(raw, {key: value}):
                    self.assertIsNone(k.historical_issue(1314))
        with patch.object(k, 'historical_issue', return_value='正文') as fetch:
            self.assertIsNone(k.pending_issue(repo, [], day))
            fetch.assert_not_called()
            with patch.object(k, 'lane', return_value='security-knowledge-integration'):
                self.assertIsNone(k.pending_issue('owner/example', [], day))
                self.assertEqual(k.pending_issue(repo, [], day)['number'], 1314)
                self.assertEqual([k.pending_issue(repo, [], date(2027, 1, d))['number']
                                  for d in range(1, 8)], list(k.BACKLOG))
                self.assertEqual(k.pending_issue(repo, [{'knowledge': {'historical_issue': 1314}}], day)['number'], 1245)

    def test_historical_handoff_requires_matching_reviewed_article(self):
        k = defense.knowledge
        path = str(defense.THREATS / '01-历史攻击事件/2019-CapitalOne云数据泄露事件分析.md')
        self.put(path, self.old)
        self.commit()
        self.meta.update(commit=self.git('rev-parse', 'HEAD'), historical_issue=1235)
        self.result['files'] = [{'path': path, 'content': self.old + 'Capital One 影响范围。[公告](https://example.org/a)\n'}]
        self.write(self.review(self.result))
        with patch.object(k, 'lane', return_value='security-knowledge-integration'), patch.object(
                k, 'historical_issue', return_value='旧稿'):
            self.deliver()
        self.assertEqual(json.loads((self.package / 'draft.json').read_text())['historical_issue'], 1235)
        for number in [1314, 999, '1235']:
            with self.assertRaises(ValueError):
                k.check_historical_target(number, {path: 'Capital One'}, {path: 'existing'})

    def test_tampered_review_or_substituted_content_fails(self):
        self.write(self.review(self.result))
        review = self.out / 'writing/review-0.json'
        valid = review.read_text()
        bad = json.loads(valid)
        del bad['checks']['integration']
        review.write_text(json.dumps(bad))
        with self.assertRaises(ValueError):
            self.deliver()
        review.write_text(valid)
        self.result['files'][0]['content'] += '未审内容。'
        (self.out / 'result.json').write_text(json.dumps(self.result))
        with self.assertRaisesRegex(ValueError, '审稿结果'):
            self.deliver()

    def test_different_base_or_changed_target_or_corrupted_artifact_stops(self):
        self.prepare()
        os.environ['CHECKED_BASE'] = '0' * 40
        with self.assertRaisesRegex(ValueError, '验证基线'):
            defense.run('publish', self.root, self.package)
        self.put(self.article, self.old + '其他人的修改')
        self.commit()
        with self.assertRaisesRegex(ValueError, '已变化'):
            defense.stage(self.root, self.package)
        (self.package / 'draft.json').write_text('{}')
        with self.assertRaisesRegex(ValueError, '摘要不符'):
            defense.stage(self.root, self.package)

    def concurrent_remote(self):
        self.prepare()
        remote = self.folder / 'remote.git'
        self.git('clone', '-q', '--bare', '.', str(remote))
        other = self.folder / 'other'
        self.git('clone', '-q', str(remote), str(other))
        return remote, other

    def advance_main(self, other, name, content):
        (other / name).write_text(content)
        defense.git(other, 'add', name)
        defense.git(other, '-c', 'user.name=Test', '-c', 'user.email=test@example.org',
                    'commit', '-qm', 'another')
        defense.git(other, 'push', '-q', 'origin', 'main')

    def test_two_races_rebuild_identical_draft_then_publish_on_latest_main(self):
        remote, other = self.concurrent_remote()
        sealed = (self.package / 'draft.json').read_bytes()
        with patch.object(defense.delivery, 'build') as build:
            for attempt in (1, 2, 3):
                verify = self.folder / f'verify-{attempt}'
                writer = self.folder / f'writer-{attempt}'
                for checkout in (verify, writer):
                    self.git('clone', '-q', '--depth=1', remote.as_uri(), str(checkout))
                self.outputs.write_text('')
                defense.run('verify', verify, self.package)
                self.assertEqual(build.call_count, attempt)
                base = defense.git(other, 'rev-parse', 'HEAD')
                self.assertEqual(self.outputs.read_text(), f'base={base}\n')
                os.environ.update(CHECKED_BASE=base, PUBLISH_ROUND=str(attempt))
                if attempt < 3:
                    self.advance_main(other, 'unrelated.md', str(attempt))
                defense.run('publish', writer, self.package)
                self.assertEqual((self.package / 'draft.json').read_bytes(), sealed)
                self.assertEqual('rebuild=true' in self.outputs.read_text(), attempt < 3)
                if attempt < 3:
                    self.assertEqual(defense.git(remote, 'rev-parse', 'main'), defense.git(other, 'rev-parse', 'HEAD'))
                    self.assertNotIn('已推送', self.summary.read_text())
        self.assertEqual(defense.git(remote, 'show', 'main:unrelated.md'), '2')
        self.assertEqual(defense.git(remote, 'show', 'main:' + self.article),
                         self.result['files'][0]['content'].strip())
        self.assertEqual(defense.git(remote, 'rev-parse', 'main^'), base)

    def test_target_edit_during_build_never_retries(self):
        remote, other = self.concurrent_remote()
        self.git('remote', 'add', 'origin', str(remote))
        self.advance_main(other, self.article, self.old + '人工更正。')
        os.environ.update(CHECKED_BASE=self.base, PUBLISH_ROUND='1')
        with self.assertRaisesRegex(ValueError, '重新审稿'):
            defense.run('publish', self.root, self.package)
        self.assertNotIn('rebuild=true', self.outputs.read_text())
        self.assertEqual(defense.git(remote, 'rev-parse', 'main'), defense.git(other, 'rev-parse', 'HEAD'))

    def test_remote_policy_rejection_never_retries(self):
        remote, _ = self.concurrent_remote()
        self.git('remote', 'add', 'origin', str(remote))
        hook = remote / 'hooks/pre-receive'
        hook.write_text('#!/bin/sh\nexit 1\n')
        hook.chmod(0o755)
        os.environ.update(CHECKED_BASE=self.base, PUBLISH_ROUND='1')
        with self.assertRaises(subprocess.CalledProcessError):
            defense.run('publish', self.root, self.package)
        self.assertNotIn('rebuild=true', self.outputs.read_text())

    def test_retry_jobs_use_only_their_own_verified_base(self):
        jobs = yaml.safe_load((defense.ROOT / '.github/workflows/security-research.yml').read_text())['jobs']
        self.assertEqual(set(jobs), {'route', 'run', 'verify', 'publish', 'verify_2', 'publish_2', 'verify_3', 'publish_3'})
        for attempt, suffix in enumerate(('', '_2', '_3'), 1):
            verify = jobs['verify' + suffix]
            publish = jobs['publish' + suffix]
            if attempt > 1:
                previous = 'publish' if attempt == 2 else 'publish_2'
                self.assertEqual(verify['needs'], ['run', previous])
                self.assertIn(f"needs.{previous}.outputs.rebuild == 'true'", verify['if'])
            self.assertNotIn('permissions', verify)
            self.assertEqual(verify['steps'], jobs['verify']['steps'])
            self.assertEqual(publish['steps'], jobs['publish']['steps'])
            self.assertEqual(publish['permissions'], {'contents': 'write'})
            self.assertEqual(publish['needs'], ['run', 'verify' + suffix])
            self.assertEqual(publish['env']['PUBLISH_ROUND'], str(attempt))
            self.assertEqual(publish['env']['CHECKED_BASE'], '${{ needs.verify' + suffix + '.outputs.base }}')
            self.assertEqual('rebuild' in publish.get('outputs', {}), attempt < 3)

    def test_third_race_stops_without_overwriting_main(self):
        remote, other = self.concurrent_remote()
        self.git('remote', 'add', 'origin', str(remote))
        self.advance_main(other, 'unrelated.md', 'final')
        os.environ.update(CHECKED_BASE=self.base, PUBLISH_ROUND='3')
        with self.assertRaises(subprocess.CalledProcessError):
            defense.run('publish', self.root, self.package)
        self.assertNotIn('rebuild=true', self.outputs.read_text())
        self.assertEqual(self.git('--git-dir', str(remote), 'rev-parse', 'main'), defense.git(other, 'rev-parse', 'HEAD'))

    def test_only_historical_articles_accept_matching_negative_year(self):
        chapter = defense.THREATS / '01-历史攻击事件'
        name = str(chapter / '2017-2019-事件分析.md')
        guide = str(defense.guide_for(Path(name)))
        self.put(guide, self.intro)
        article = self.old.replace('icon:', 'published_at: 2027-01-01\nsidebar_position: -2019\nicon:')
        files = {name: article, guide: self.intro + '[案例](/identity)\n'}
        defense.check_content(self.root, files, '2027-01-01')
        for value in ['-2017', '2019', '"-2019"', '-2019.0', '-2019\nrevision_note: test']:
            with self.assertRaises(ValueError):
                defense.check_content(self.root, {**files, name: article.replace('-2019', value)}, '2027-01-01')
        with self.assertRaises(ValueError):
            defense.check_content(self.root, {str(Path(self.article).with_name('2019-事件.md')): article},
                                  '2027-01-01')

    def test_reject_unsafe_paths_partial_guides_and_metadata_changes(self):
        self.add_article()
        new, guide = self.result['files']
        for files in ([new], [dict(new, path='scripts/change.py')], [dict(new, path=self.article + 'x')],
                      [new, dict(guide, content=self.intro + '没有链接')],
                      [dict(new, content=new['content'].replace('2027-01-01', '2026-12-31')), guide],
                      [dict(guide, path=self.article, content=self.old)],
                      [dict(guide, path=self.article, content=self.old.replace('/identity', '/renamed'))],
                      [dict(guide, path=self.article, content=self.old + '<script>alert(0)</script>')],
                      [dict(guide, path=self.article, content=self.old + '<!-- @include file -->')]):
            with self.subTest(path=files[0]['path']), self.assertRaises(ValueError):
                proposed = defense.core.files_mapping(files)
                draft = defense.core.draft_version(defense.TASK, files, defense.core.baselines(self.root, proposed), self.base)
                defense.check_scope(self.root, draft)
                defense.check_content(self.root, proposed, '2027-01-01')

    def test_all_entrypoints_use_reviewed_publisher_and_site_check(self):
        workflows = defense.ROOT / '.github/workflows'
        triggers = yaml.safe_load((workflows / 'check.yml').read_text())[True]['workflow_run']['workflows']
        config = yaml.safe_load((workflows / 'security-research.yml').read_text())
        self.assertIn(config['name'], triggers)
        choices = config[True]['workflow_dispatch']['inputs']['lane']['options']
        self.assertEqual(set(choices), set(defense.knowledge.LANES))
        schedules = [slot['cron'] for slot in config[True]['schedule']]
        self.assertEqual(len(set(schedules)), len(choices))
        route = config['jobs']['route']
        self.assertEqual(route['permissions'], {})
        self.assertIn("vars.AUTOMATION_SECURITY_ARCHITECTURE_DEFENSE == 'true'", route['if'])
        self.assertEqual(config['jobs']['run']['needs'], 'route')
        os.environ['GITHUB_WORKFLOW_REF'] = 'owner/example/.github/workflows/security-research.yml@refs/heads/main'
        for key, cron in zip(choices, schedules):
            switch = 'AUTOMATION_' + key.upper().replace('-', '_')
            script = route['steps'][0]['run']
            for request, enabled in ((key, True), (cron, True), (cron, False)):
                self.outputs.write_text('')
                os.environ['REQUEST'] = request
                rendered = script.replace("${{ vars." + switch + " != 'false' }}", str(enabled).lower())
                rendered = re.sub(r'\$\{\{[^}]+\}\}', 'false', rendered)
                subprocess.run(['bash', '-e'], input=rendered, text=True, check=True)
                self.assertEqual(self.outputs.read_text().strip(), 'lane=' + key if enabled else '')
            os.environ['SECURITY_LANE'] = key
            self.assertEqual(defense.knowledge.lane(), key)
        os.environ['GITHUB_WORKFLOW_REF'] = 'owner/example/.github/workflows/other.yml@refs/heads/main'
        with self.assertRaises(ValueError):
            defense.knowledge.lane()

    def test_cross_article_update_and_embedded_guide_lines(self):
        for path in (defense.THREAT_GUIDE, defense.THREATS / '01-历史攻击事件/01-历史攻击事件.md'):
            original = (defense.ROOT / path).read_text()
            defense.check_content(defense.ROOT, {str(path): original + '补充来源。'}, '2027-01-01')
            with self.assertRaises(ValueError):
                defense.check_content(defense.ROOT, {str(path): original + '<script>x</script>'}, '2027-01-01')
        self.result['files'].append({'path': self.guide, 'content': self.intro + '补充关联。\n'})
        self.prepare()
        defense.stage(self.root, self.package)
        self.assertIn('补充关联', (self.root / self.guide).read_text())

    def test_monthly_feedback_and_duplicate_never_publish(self):
        self.write(self.review(self.result))
        os.environ['GITHUB_WORKFLOW_REF'] = 'owner/example/.github/workflows/security-knowledge-evolution.yml@refs/heads/main'
        with self.assertRaisesRegex(ValueError, '月度复盘'):
            self.deliver()
        os.environ['GITHUB_WORKFLOW_REF'] = 'owner/example/.github/workflows/security-knowledge-integration.yml@refs/heads/main'
        self.meta['published_fingerprints'] = [defense.knowledge.fingerprint(self.result)]
        self.assertNotIn('defense_digest', self.deliver())
        self.assertFalse(self.package.exists())

    def test_only_git_evidence_counts_as_integrated(self):
        self.prepare()
        item = json.loads((self.folder / 'goal-record/progress.json').read_text())
        before = defense.knowledge.context(self.root, [item])
        self.assertNotIn('integrated', before['sample_counts'])
        self.put(self.article, self.old + '新的验证。')
        self.git('add', self.article)
        self.git('-c', 'user.name=Test', '-c', 'user.email=test@example.org',
                 'commit', '-qm', '更新', '-m', 'Security-Run: 13')
        after = defense.knowledge.context(self.root, [item])
        self.assertEqual(after['sample_counts']['integrated'], 1)
        self.assertEqual(item['knowledge']['published_commit'], self.git('rev-parse', 'HEAD'))

    def test_only_dedicated_publisher_can_write(self):
        config = yaml.safe_load((defense.ROOT / '.github/workflows/security-research.yml').read_text())
        self.assertEqual(config['permissions'], {'actions': 'read', 'contents': 'read', 'issues': 'read'})
        self.assertEqual(config['jobs']['run']['with']['delivery'], defense.DELIVERY)
        self.assertEqual(config['jobs']['publish']['permissions'], {'contents': 'write'})
        self.assertEqual(config['jobs']['publish']['needs'], ['run', 'verify'])
        self.assertNotIn('npm ', str(config['jobs']['publish']))
        self.assertNotIn('permissions', config['jobs']['verify'])
        for other in ('security-event-research', 'ai-security-frontier-research'):
            with self.assertRaises(ValueError):
                tasks.destination({'id': other, 'delivery': defense.DELIVERY})


if __name__ == '__main__':
    unittest.main()

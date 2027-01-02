from datetime import datetime, timezone
import os
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import patch

import conversation
import private_archive as archive
import reviewed_publication as public
import retry_transient_actions as recover


class DeliveryTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.temp = Path(folder.name).resolve()
        self.root = self.temp / 'repo'
        self.root.mkdir()

    def test_archive_is_idempotent_and_bound_to_source(self):
        item = dict(task='web', run='2', records=[dict(body='全文' * 60000)])
        for _ in range(2):
            archive.store(item, self.temp, 'web', '2')
        files = list(self.temp.rglob('*.md'))
        self.assertEqual(len(files), 1)
        self.assertEqual(files[0].read_text(), item['records'][0]['body'])
        for task, run in [('web', '3'), ('weread', '2'), ('../', '2')]:
            with self.assertRaises(ValueError):
                archive.store(item, self.temp, task, run)

    def test_narrow_scope(self):
        css = self.root / 'src/base.css'
        css.parent.mkdir()
        css.write_text('p {\n  font-size: 12px;\n}\n')
        self.assertTrue(public.safe('site-experience', {'src/base.css': css.read_text().replace('12', '14')}, self.root))
        for change in ['url(https://example.org)', 'display: none', '14px; opacity: 0']:
            self.assertFalse(public.safe('site-experience', {'src/base.css': css.read_text().replace('12px', change)}, self.root))
        doc = self.root / 'docs/test.md'
        doc.parent.mkdir()
        doc.write_text('---\ntitle: 文档\n---\n[站点](/old/)\n')
        self.assertTrue(public.safe(public.GOV, {'docs/test.md': doc.read_text().replace('old', 'new')}, self.root))
        for text in ['<script>', '{sideEffect()}', '新正文', '../private', 'javascript:run']:
            self.assertFalse(public.safe(public.GOV, {'docs/test.md': doc.read_text().replace('old', text)}, self.root))
        self.assertFalse(public.safe(public.AI, {'docs/test.md': doc.read_text() + 'new'}, self.root))

    def test_review_and_verification_bound_to_exact_payload(self):
        def git(*args):
            return subprocess.check_output(['git', *args], cwd=self.root, text=True).strip()
        git('init', '-q')
        git('-c', 'user.name=test', '-c', 'user.email=test@example.org', 'commit', '--allow-empty', '-qm', 'base')
        meta = dict(prepared_at='2027-01-01T22:00:00+00:00', commit=git('rev-parse', 'HEAD'))
        result = dict(report_markdown='研究结果。[原文](<https://example.org/source>)', files=[])
        outputs = self.temp / 'outputs'
        with patch.dict(os.environ, dict(RUNNER_TEMP=str(self.temp), GITHUB_RUN_ID='24',
                                         GITHUB_REF='refs/heads/main', GITHUB_OUTPUT=str(outputs))):
            receipt = self.temp / 'review.sha256'
            receipt.write_text('wrong')
            with self.assertRaises(ValueError):
                public.seal('decision-support', result, meta, 'd'*64, self.temp, self.root)
            receipt.write_text(conversation.digest(result))
            self.assertTrue(public.seal('decision-support', result, meta, 'd'*64, self.temp, self.root))
            os.environ['PUBLICATION'] = outputs.read_text().strip().split('=')[1]
            folder = self.temp / 'reviewed'
            with patch.object(public.delivery, 'build') as build:
                public.run('verify', self.root, folder)
                build.assert_called_once()
            self.assertIn('base=' + meta['commit'], outputs.read_text())
            history = public.history(self.root, 'decision-support', 'owner/project')
            self.assertIn('研究结果', history[0]['body'])
            self.assertEqual(history[0]['created_at'], '2027-01-02')
            file = folder / 'draft.json'
            file.write_bytes(file.read_bytes() + b' ')
            with self.assertRaises(ValueError):
                public.run('publish', self.root, folder)

    def test_retries_only_first_transient_failure_before_delivery(self):
        now = datetime.now(timezone.utc)
        repo = 'owner/project'
        run = dict(id=1, repository=dict(full_name=repo), head_repository=dict(full_name=repo),
                   status='completed', head_branch='main', conclusion='failure', head_sha='abc',
                   event='schedule', run_attempt=1, path='.github/workflows/personal-research.yml',
                   created_at=now.isoformat())
        self.assertTrue(recover.retryable(run, repo, now))
        for change in [dict(event='pull_request'), dict(run_attempt=2), dict(head_branch='other'),
                       dict(path='.github/workflows/deploy.yml'), dict(created_at='2020-01-01T00:00:00Z')]:
            self.assertFalse(recover.retryable({**run, **change}, repo, now))
        for step, log, ok in [('Execute task', 'HTTP 429', True), ('Execute task', '403 Forbidden', False),
                              ('Validate and deliver result', 'HTTP 503', False)]:
            job = dict(id=1, conclusion='failure', steps=[dict(name=step, conclusion='failure')])
            with patch.object(recover, 'gh', side_effect=[dict(total_count=1, jobs=[job]), log, run, '']) as api:
                self.assertEqual(recover.retry(repo, run), ok)
                self.assertEqual(any(c.kwargs.get('method') == 'POST' for c in api.call_args_list), ok)

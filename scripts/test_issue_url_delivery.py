import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import issue_url_delivery as delivery


class DeliveryTests(unittest.TestCase):
    url = 'https://example.org/article'

    def bot(self, body):
        return {'user': {'login': 'github-actions[bot]'}, 'body': body}

    def test_unicode_and_long_lines_round_trip(self):
        for text in ('正文\n\n第二段\n' * 28000, 'x' * 120001, '😀' * 60001, 'a' * 59999 + '😀'):
            chunks = list(delivery.split_text(text))
            self.assertEqual(''.join(chunks), text)
            self.assertGreater(len(chunks), 1)
            for body in delivery.parts(self.url, text, '2027-01-02'):
                self.assertLessEqual(len(body.encode('utf-16-le')) // 2, 65536)

    def test_resume_one_gap_and_ignore_spoofed_comment(self):
        parts = list(delivery.parts(self.url, 'x' * 120001, 'first'))
        current = [self.bot(parts[2]), self.bot(parts[0]), {'user': {'login': 'other'}, 'body': parts[1]}]
        retry = list(delivery.parts(self.url, 'x' * 120001, 'retry'))
        self.assertEqual(delivery.missing(self.url, retry, current), retry[1:2])
        current.append(self.bot(parts[1]))
        self.assertEqual(delivery.missing(self.url, retry, current), [])

    def test_changed_or_duplicate_comments_block_publication(self):
        part = next(delivery.parts(self.url, '正文', 'first'))
        for existing in [[part, part], [part.replace('正文', '修改')], [next(delivery.parts(self.url, '新版', 'later'))]]:
            with self.assertRaises(ValueError):
                delivery.missing(self.url, [part], list(map(self.bot, existing)))

    def test_owner_archive_must_match_exact_text(self):
        body = delivery.ARCHIVE + '## 标题\n\n正文'
        issue = {'user': {'login': 'owner'}}
        item = {**issue, 'body': body}
        checksum = delivery.digest(body)
        self.assertEqual(delivery.verify_archive(issue, [item], checksum), '标题')
        for items in [[], [self.bot(body)], [item, item], [{**item, 'body': body + '编辑'}]]:
            with self.assertRaises(ValueError):
                delivery.verify_archive(issue, items, checksum)

    def test_timeout_after_write_resumes_without_reposting(self):
        issue = {'title': self.url, 'user': {'login': 'owner'}}
        posted = []
        def api(path, data=None, method='POST'):
            if data is None:
                return issue
            if method == 'PATCH':
                issue.update(data)
            else:
                posted.append(self.bot(data['body']))
                if len(posted) == 1:
                    raise TimeoutError
        with tempfile.TemporaryDirectory() as directory, patch.dict(os.environ, {
                'GITHUB_REPOSITORY': 'owner/site', 'ISSUE_NUMBER': '2', 'URL': self.url}), \
                patch.object(delivery.sys, 'argv', ['script', 'publish']), \
                patch.object(delivery, 'api', side_effect=api), patch.object(delivery, 'comments', return_value=posted):
            result = Path(directory) / 'result.json'
            result.write_text(json.dumps({'status': 'success', 'title': '标题', 'markdown': '正文' * 50000}))
            with patch.object(delivery, 'Path', return_value=result):
                with self.assertRaises(TimeoutError):
                    delivery.main()
                self.assertEqual(issue['title'], self.url)
                delivery.main()
                delivery.main()
            self.assertEqual(issue['title'], '标题')
            self.assertEqual(len(posted), 2)

    def test_ambiguous_post_rechecks_before_automatic_retry(self):
        parts = list(delivery.parts(self.url, 'x' * 100000, 'first'))
        def post(path, data):
            if data['body'] == parts[0]:
                raise delivery.subprocess.TimeoutExpired('gh', 60)
        with patch.object(delivery.time, 'sleep'), patch.object(delivery, 'api', side_effect=post) as send, \
                patch.object(delivery, 'comments', side_effect=[[self.bot(parts[0])], list(map(self.bot, parts))]):
            delivery.deliver('issue', self.url, parts, [])
            self.assertEqual([call.args[1]['body'] for call in send.call_args_list], parts)

    def test_empty_capture_does_not_claim_success(self):
        with self.assertRaises(ValueError):
            delivery.format_capture({'status': 'success', 'markdown': ''}, self.url)


if __name__ == '__main__':
    unittest.main()

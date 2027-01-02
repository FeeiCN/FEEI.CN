from unittest import TestCase
from scripts.activity_feed import catalog, lanes, summarize, PRIVATE, SHARED, LANES

RUN = dict(id=42, created_at='2027-01-02T00:00:00Z', updated_at='2027-01-02T00:01:00Z',
           conclusion='success', run_attempt=1, event='schedule', display_title='敏感标题')


class FeedTests(TestCase):
    def test_catalog(self):
        self.assertTrue((PRIVATE | SHARED) <= catalog().keys())
        self.assertEqual(len(lanes()), 2 * len(LANES))

    def test_redaction(self):
        job = dict(name='敏感标题', conclusion='failure', steps=[dict(name='敏感内容', conclusion='failure')])
        for key in PRIVATE:
            row = summarize(key, dict(RUN, conclusion='failure'), [job], lanes())
            self.assertNotIn('敏感', str(row))
            self.assertNotIn('id', row)
            self.assertNotIn('stage', row)

    def test_status_and_retry(self):
        run = dict(RUN, display_title='安全研究 · 17 2 * * 1')
        row = summarize('security-research', run, [], lanes(), '无更新')
        self.assertEqual(row['task'], '安全事件研究复盘')
        self.assertEqual(row['status'], '无更新')
        run.update(run_attempt=2, triggering_actor={'login': 'github-actions[bot]'})
        row = summarize('check', run, [dict(name='publish / deploy', conclusion='skipped')], lanes())
        self.assertTrue(row['auto'])
        self.assertEqual(row['deploy'], '跳过')
        row = summarize('continuous-improvement', run, [dict(name='个人决策支持 / execute', conclusion='success')], lanes(), '受阻')
        self.assertEqual(row['task'], '个人决策支持')
        self.assertEqual(row['status'], '受阻')

    def test_independent_plans(self):
        from datetime import datetime, timezone
        from scripts.activity_feed import plans, GOALS
        now = datetime(2027, 1, 2, 6, 30, tzinfo=timezone.utc)
        entries = plans(catalog(), now)
        by_name = {p['name']: p for p in entries}
        self.assertEqual(len(entries), len(by_name))
        self.assertEqual({p['key'] for p in entries}, catalog().keys() - SHARED)
        self.assertTrue(set(GOALS + list(LANES.values())) <= by_name.keys())
        self.assertEqual(by_name['健康同步']['next'], '2027-01-02T07:30:00+00:00')
        self.assertEqual(by_name['安全研究月度复盘']['next'], '2027-02-01T08:17:00+00:00')
        self.assertNotIn('next', by_name['港股同步'])
        for p in entries:
            if 'next' in p:
                self.assertGreater(datetime.fromisoformat(p['next']), now)
                self.assertLess(datetime.fromisoformat(p['lateBefore']), now)

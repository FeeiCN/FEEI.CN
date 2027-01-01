import assert from 'node:assert/strict';
import test from 'node:test';
import {healthExportBatches} from './health_sync_ranges.mjs';

const batch = (start, end) => ['--year', start.slice(0, 4), '--start-date', start, '--end-date', end];

test('the rolling seven days span New Year without gaps or duplicate days', () => {
  assert.deepEqual(healthExportBatches({}, '2027-01-01'), [
    batch('2026-12-26', '2026-12-31'), batch('2027-01-01', '2027-01-01'),
  ]);
  assert.deepEqual(healthExportBatches({}, '2027-01-06'), [
    batch('2026-12-31', '2026-12-31'), batch('2027-01-01', '2027-01-06'),
  ]);
  assert.deepEqual(healthExportBatches({}, '2027-01-07'), [batch('2027-01-01', '2027-01-07')]);
});

test('a historical interval covers every selected calendar year', () => {
  assert.deepEqual(healthExportBatches({startDate: '2026-12-09'}, '2027-01-01'), [
    batch('2026-12-09', '2026-12-31'), batch('2027-01-01', '2027-01-01'),
  ]);
  assert.deepEqual(healthExportBatches({startDate: '2023-12-31', endDate: '2025-01-02'}, '2027-01-01'), [
    batch('2023-12-31', '2023-12-31'), batch('2024-01-01', '2024-12-31'), batch('2025-01-01', '2025-01-02'),
  ]);
  assert.deepEqual(healthExportBatches({endDate: '2024-03-02'}, '2027-01-01'), [batch('2024-02-25', '2024-03-02')]);
  assert.throws(() => healthExportBatches({startDate: '2027-01-02'}, '2027-01-01'), /after/);
});

test('explicit single day and year retain their export semantics', () => {
  assert.deepEqual(healthExportBatches({date: '2026-12-29'}, '2027-01-01'), [['--date', '2026-12-29']]);
  assert.deepEqual(healthExportBatches({year: '2026'}, '2027-01-01'), [['--year', '2026', '--end-date', '2026-12-31']]);
  assert.deepEqual(healthExportBatches({year: '2027'}, '2027-01-01'), [['--year', '2027', '--end-date', '2027-01-01']]);
});

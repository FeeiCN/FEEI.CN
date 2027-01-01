export function healthExportBatches(args, today) {
  if (args.date) return [['--date', args.date]];
  if (args.year) {
    const end = args.endDate ?? (args.year === today.slice(0, 4) ? today : `${args.year}-12-31`);
    const batch = ['--year', args.year, '--end-date', end];
    if (args.startDate) batch.push('--start-date', args.startDate);
    return [batch];
  }

  const end = args.endDate ?? today;
  const start = args.startDate ?? weekStart(end);
  if (start > end) throw new Error(`Health sync start date ${start} is after ${end}`);

  const batches = [];
  const firstYear = Number(start.slice(0, 4));
  const lastYear = Number(end.slice(0, 4));
  for (let year = firstYear; year <= lastYear; year++) {
    const key = String(year).padStart(4, '0');
    batches.push([
      '--year', key,
      '--start-date', year === firstYear ? start : `${key}-01-01`,
      '--end-date', year === lastYear ? end : `${key}-12-31`,
    ]);
  }
  return batches;
}

function weekStart(end) {
  const date = new Date(`${end}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() - 6);
  return date.toISOString().slice(0, 10);
}

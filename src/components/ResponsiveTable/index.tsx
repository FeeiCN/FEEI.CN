import React, {
  useLayoutEffect,
  useRef,
  useState,
  type ComponentPropsWithoutRef,
  type ReactNode,
} from 'react';

type TableProps = ComponentPropsWithoutRef<'table'>;

type Comparison = {headings: string[]; rows: string[][]};

function readComparison(table: HTMLTableElement): Comparison | null {
  const header = table.tHead?.rows[0];
  const body = table.tBodies[0];
  if (!header || header.cells.length !== 3 || !body || table.tBodies.length !== 1 ||
      table.tHead?.rows.length !== 1 || body.rows.length < 2 || body.rows.length > 5 ||
      !/^(环节|阶段|步骤|时间点)$/.test(header.cells[0].textContent.trim()) ||
      table.querySelector('caption, tfoot, [rowspan], [colspan], td > *, th > *')) return null;

  const cells = (row: HTMLTableRowElement) => Array.from(row.cells, cell => cell.textContent.trim());
  const rows = Array.from(body.rows, cells);
  if (rows.some(row => row.length !== 3 || !row[0] || row[0].length > 8) ||
      new Set(rows.map(row => row[0])).size !== rows.length) return null;
  return {headings: cells(header), rows};
}

function StageComparison({headings, rows}: Comparison) {
  const [selected, select] = useState(0);
  return <div className="feei-table-comparison">
    <div role="group" aria-label={headings[0]}>
      {rows.map(([name], i) => <button key={name} type="button" aria-pressed={i === selected}
        onClick={() => select(i)}>{name}</button>)}
      <button type="button" aria-pressed={selected === -1} onClick={() => select(-1)}>全表</button>
    </div>
    {selected >= 0 && <dl aria-live="polite" aria-label={rows[selected][0]}>
      {headings.slice(1).map((title, i) => <div key={i}><dt>{title}</dt><dd>{rows[selected][i + 1]}</dd></div>)}
    </dl>}
  </div>;
}

export default function ResponsiveTable({
  children,
  className,
  ...props
}: TableProps): ReactNode {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const [scrollable, setScrollable] = useState(false);
  const [comparison, setComparison] = useState<Comparison | null>(null);

  useLayoutEffect(() => {
    const wrapper = wrapperRef.current;
    const table = wrapper?.querySelector('table');
    if (!wrapper || !table) return undefined;

    const columns = table.rows[0]?.cells.length;
    if (columns) wrapper.dataset.columns = String(columns);
    else delete wrapper.dataset.columns;
    wrapper.toggleAttribute('data-long-labels', columns === 3 && Array.from(table.rows).some(row =>
      (row.cells[0]?.textContent.trim().length ?? 0) > 7));
    setComparison(readComparison(table));

    const canPin = !table.querySelector('[rowspan], [colspan]');
    const updateMeasurements = () => {
      const width = wrapper.clientWidth;
      if (!width) return;
      const overflow = wrapper.scrollWidth > width + 1;
      const first = table.rows[0]?.cells[0];
      wrapper.toggleAttribute('data-pin-first', overflow && canPin && !!first && first.offsetWidth <= width * 0.4);
      if (overflow) wrapper.dataset.scrollable = 'true';
      else delete wrapper.dataset.scrollable;
      setScrollable(overflow);
    };

    if (typeof ResizeObserver === 'undefined') {
      updateMeasurements();
      window.addEventListener('resize', updateMeasurements);
      return () => window.removeEventListener('resize', updateMeasurements);
    }
    const observer = new ResizeObserver(updateMeasurements);
    observer.observe(wrapper);
    observer.observe(table);
    return () => observer.disconnect();
  }, [children]);

  return <>
    {comparison && <StageComparison key={JSON.stringify(comparison.rows.map(row => row[0]))} {...comparison} />}
    <div
      ref={wrapperRef}
      className="feei-table-wrap"
      role={scrollable ? 'region' : undefined}
      aria-label={scrollable ? '表格，可左右滑动查看完整内容' : undefined}
      tabIndex={scrollable ? 0 : undefined}>
      <table {...props} className={className}>
        {children}
      </table>
      <span className="feei-table-scroll-hint" aria-hidden="true">左右滑动查看完整表格</span>
    </div>
  </>;
}

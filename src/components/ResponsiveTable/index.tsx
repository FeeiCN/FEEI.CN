import React, {
  useLayoutEffect,
  useRef,
  useState,
  type ComponentPropsWithoutRef,
  type ReactNode,
} from 'react';

type TableProps = ComponentPropsWithoutRef<'table'>;

export default function ResponsiveTable({
  children,
  className,
  ...props
}: TableProps): ReactNode {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const [scrollable, setScrollable] = useState(false);

  useLayoutEffect(() => {
    const wrapper = wrapperRef.current;
    const table = wrapper?.querySelector('table');
    if (!wrapper || !table) return undefined;

    const updateMeasurements = () => {
      // Set column widths before Docusaurus measures the destination heading.
      const columns = table.rows[0]?.cells.length;
      if (columns) wrapper.dataset.columns = String(columns);
      else delete wrapper.dataset.columns;
      const overflow = wrapper.scrollWidth > wrapper.clientWidth + 1;
      if (overflow) wrapper.dataset.scrollable = 'true';
      else delete wrapper.dataset.scrollable;
      setScrollable(overflow);
    };

    updateMeasurements();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(updateMeasurements);
    observer?.observe(wrapper);
    window.addEventListener('resize', updateMeasurements);

    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', updateMeasurements);
    };
  }, []);

  return (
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
  );
}

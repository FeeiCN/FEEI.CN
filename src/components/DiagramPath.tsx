import React, {type ReactNode} from 'react';

type Point = [number, number];
type Props = {
  points: Point[];
  begin?: boolean;
  end?: boolean;
  style?: 'solid' | 'dotted' | 'thick';
};

export default function DiagramPath({points, begin, end, style}: Props): ReactNode {
  const path = points.filter(([x, y], i) => !i || x !== points[i - 1][0] || y !== points[i - 1][1]);
  return <span aria-hidden="true" className="diagram-path" data-line={style}>
    {path.slice(1).map(([x, y], i) => {
      const [left, top] = path[i];
      const dx = x - left;
      const dy = y - top;
      return <span key={i} data-start={i === 0 && begin || undefined}
        data-end={i === path.length - 2 && end || undefined}
        style={{left, top, width: Math.hypot(dx, dy), transform: `rotate(${Math.atan2(dy, dx)}rad)`}} />;
    })}
  </span>;
}

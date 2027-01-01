import React, {useEffect, useRef, type ReactNode} from 'react';
import DiagramPath from '../../components/DiagramPath';

type Box = {bounds: [number, number, number, number]; text: string};
type Flow = {
  kind: 'flowchart' | 'state' | 'manual';
  width: number;
  height: number;
  start?: string;
  nodes: (Box & {id: string; shape?: string; details?: string[]; tone?: string})[];
  groups: Box[];
  edges: (React.ComponentProps<typeof DiagramPath> & {from?: string; to?: string; text?: string})[];
  labels: Box[];
};
type Sequence = {
  kind: 'sequence';
  actors: [string, string][];
  rows: {from: string; to?: string; text: string; dashed?: boolean}[];
};
type Diagram = (Flow | Sequence) & {title?: string; description?: string; wrapped?: boolean};

function position([left, top, width, height]: Box['bounds']) {
  return {left, top, width, height};
}

function Flowchart({diagram}: {diagram: Flow}) {
  const {width, height, start, nodes, groups, edges, labels} = diagram;
  const names = new Map(nodes.map(node => [node.id, node.text || '起点']));
  return (
    <div className="diagram-plane" style={{width, height}}>
      {groups.map(({bounds, text}, i) => (
        <div key={i} className="diagram-group" style={position(bounds)}>{text}</div>
      ))}
      {edges.map(({from, to, text, ...path}, i) => (
        <React.Fragment key={i}>
          <DiagramPath {...path} />
          {from && to && <span className="diagram-alt">
            {names.get(from)} {path.begin && path.end ? '↔' : path.end ? '→' : path.begin ? '←' : '—'} {names.get(to)} {text}
          </span>}
        </React.Fragment>
      ))}
      {nodes.map(({bounds, id, shape, tone, text, details}) => (
        <div key={id} className="diagram-node" data-node={id} data-shape={shape}
          data-tone={tone} data-entry={start === id || undefined} style={position(bounds)}>
          {details ? <><strong>{text}</strong>{details.map((detail, i) => <span key={i}>{detail}</span>)}</> : text}
        </div>
      ))}
      {labels.map(({bounds, text}, i) => (
        <span key={i} className="diagram-label" aria-hidden={diagram.kind !== 'manual'}
          style={diagram.kind === 'manual'
            ? {left: bounds[0] + bounds[2] / 2, top: bounds[1], height: bounds[3]}
            : position(bounds)}>{text}</span>
      ))}
    </div>
  );
}

function SequenceDiagram({diagram: {actors, rows}}: {diagram: Sequence}) {
  const column = (id: string) => actors.findIndex(([key]) => key === id) * 2 + 2;
  const names = new Map(actors);
  return (
    <div className="diagram-sequence" style={{gridTemplateColumns: `repeat(${actors.length * 2}, minmax(5.5em, 1fr))`}}>
      {actors.map(([id, name], i) => (
        <React.Fragment key={id}>
          <strong style={{gridColumn: `${2 * i + 1} / span 2`, gridRow: 1}}>{name}</strong>
          <span className="diagram-lifeline" style={{gridColumn: column(id), gridRow: `2 / ${rows.length + 2}`}} />
        </React.Fragment>
      ))}
      {rows.map(({from, to, dashed, text}, i) => {
        const a = column(from);
        const b = to ? column(to) : a;
        const gridColumn = to ? `${Math.min(a, b)} / ${Math.max(a, b)}` : `${a - 1} / span 2`;
        return <div key={i} className={to ? 'diagram-message' : 'diagram-note'}
          data-reverse={a > b || undefined} data-dashed={dashed || undefined} style={{gridColumn, gridRow: i + 2}}>
          <span className="diagram-alt">{names.get(from)}{to && ` → ${names.get(to)}`} </span>
          <span>{text}</span>
        </div>;
      })}
    </div>
  );
}

export default function HtmlDiagram({diagram}: {diagram: Diagram}): ReactNode {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const viewport = ref.current;
    if (!viewport) return;
    const entry = viewport.querySelector<HTMLElement>('[data-entry]');
    if (!entry) return;
    const region = viewport.closest<HTMLElement>('.incident-diagram') ?? viewport;
    const center = () => {
      const rect = entry.getBoundingClientRect();
      region.scrollLeft += rect.left + rect.width / 2 - region.getBoundingClientRect().left - region.clientWidth / 2;
    };
    const observer = new ResizeObserver(center);
    observer.observe(region);
    return () => observer.disconnect();
  }, [diagram.kind === 'sequence' ? undefined : diagram.start]);
  if (diagram.kind === 'manual') {
    return <div data-renderer="html" className="diagram-manual" role="group" aria-label={diagram.title}>
      <span className="diagram-alt">{diagram.description}</span>
      <Flowchart diagram={diagram} />
    </div>;
  }
  const title = diagram.title ?? {state: '状态图', sequence: '时序图', flowchart: '流程图'}[diagram.kind];
  return (
    <div ref={ref} className="article-diagram" role={diagram.wrapped ? 'group' : 'region'} tabIndex={diagram.wrapped ? undefined : 0}
      data-renderer="html" data-kind={diagram.kind} aria-label={diagram.wrapped ? title : `${title}，可横向滚动`}>
      {diagram.description && <span className="diagram-alt">{diagram.description}</span>}
      {diagram.kind === 'sequence' ? <SequenceDiagram diagram={diagram} /> : <Flowchart diagram={diagram} />}
    </div>
  );
}

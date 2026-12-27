import React from 'react';
import {getItsHoverIcon} from '../ItsHoverIcon';
import {actors, losses, targets} from './model';
import {entries, methods, paths, type Column, type Path, type Point} from './graph';
import styles from './styles.module.css';

export function Icon({name, size = 17}: {name: string; size?: number}) {
  const Glyph = getItsHoverIcon(name);
  return Glyph ? <span aria-hidden="true" className={styles.icon}>
    <Glyph size={size} strokeWidth={1.8} disableHover />
  </span> : null;
}

type Item = {key: string; caption?: string; icon?: string; count?: number};
type Lane = {column: Column; title: string; items: Item[]};
const titles = ['攻击者', '攻击方式', '具体攻击技术', '攻击目标', '影响'];
const groups = methods.map(key => ({key, count: entries.filter(item => item.topic.method === key).length}));

function lanesFor(method?: string): Lane[] {
  const lanes: Lane[] = [
    {column: 'actor', title: titles[0], items: actors.map(a => ({key: a.name, icon: a.icon, caption: a.goal}))},
    {column: 'method', title: titles[1], items: groups},
    {column: 'category', title: titles[3], items: targets.map(([key, caption]) => ({key, caption}))},
    {column: 'loss', title: titles[4], items: losses.map(key => ({key}))},
  ];
  if (method) lanes.splice(2, 0, {
    column: 'name', title: titles[2],
    items: entries.filter(item => item.topic.method === method).map(item => ({key: item.technique.name})),
  });
  return lanes;
}

const center = (lane: Lane, index: number) => (index + 0.5) * 100 / lane.items.length;

function Wires({from, to, related, example, guarded}: {
  from: Lane; to: Lane; related?: Path[]; example?: Path; guarded: boolean;
}) {
  const lines: React.ReactNode[] = [];
  let shieldY: number | undefined;
  for (const [i, left] of from.items.entries()) {
    for (const [j, right] of to.items.entries()) {
      const matches = (p: Path) => p[from.column] === left.key && p[to.column] === right.key;
      if (!paths.some(matches)) continue;
      const y = center(from, i);
      const end = center(to, j);
      const active = example && matches(example);
      const state = active ? 'active' : !related ? 'base' : related.some(matches) ? 'related' : 'dim';
      const line = <path key={i + ':' + j} d={`M0 ${y} C48 ${y} 52 ${end} 100 ${end}`}
        vectorEffect="non-scaling-stroke" data-state={state} />;
      if (active) {
        shieldY = (y + end) / 2;
        lines.push(line);
      } else lines.unshift(line);
    }
  }
  return <div className={styles.wires} data-to={to.column} data-guarded={guarded} aria-hidden="true">
    <svg viewBox="0 0 100 100" preserveAspectRatio="none">{lines}</svg>
    {guarded && shieldY !== undefined && <span style={{top: shieldY + '%'}}><Icon name="shield-check" size={16} /></span>}
  </div>;
}

export function Evidence({nodes}: {nodes: (string | null)[]}) {
  return <div className={styles.evidenceGraph} aria-label="事件已知环节" role="group">
    {nodes.map((node, i) => <div key={titles[i]} data-unknown={!node}>
      <small>{titles[i]}</small><strong>{node ?? (i === 0 ? '不作归因' : '未明确')}</strong>
    </div>)}
  </div>;
}

export default function Landscape({path, locked, hover, onHover, open, guarded, onPick, onClear}: {
  path: Path; locked?: Point; hover?: Point; open: boolean; guarded: boolean;
  onHover: (point?: Point) => void; onPick: (point: Point) => void; onClear: () => void;
}) {
  const focus = hover ?? locked;
  const method = open ? path.method : undefined;
  const lanes = lanesFor(method);
  const related = focus ? paths.filter(p => p[focus.column] === focus.key && (!method || p.method === method)) : undefined;
  const example = focus ? path : undefined;
  return <div className={styles.graph} data-open={open} data-guarded={guarded} role="group" aria-label="威胁关系图"
    onKeyDown={event => {if (event.key === 'Escape') onClear();}}>
    {lanes.map((lane, i) => {
      const {column, title, items} = lane;
      const chosen = items.find(item => item.key === path[column])!;
      return <React.Fragment key={column}>
        {i > 0 && <Wires from={lanes[i-1]} to={lane} related={related} example={example}
          guarded={column === 'loss' && guarded} />}
        <div className={styles.lane} data-lane={column}>
          <div className={styles.heading}>{title}</div>
          <div data-nodes="" className={styles.nodes} role="group" aria-label={title}>
            {items.map(({key, caption, icon, count}) => {
              const point = {column, key};
              const selected = locked?.column === column && locked.key === key;
              const active = example?.[column] === key;
              const state = active ? 'active' : !related ? 'base' : related.some(p => p[column] === key) ? 'related' : 'dim';
              return <div key={key}>
                <button type="button" aria-pressed={selected} data-state={state}
                  aria-expanded={column === 'method' ? key === method : undefined}
                  onPointerEnter={e => {if (e.pointerType === 'mouse') onHover(point);}}
                  onPointerLeave={() => onHover(undefined)}
                  onFocus={e => {if (e.currentTarget.matches(':focus-visible')) onHover(point);}}
                  onBlur={() => onHover(undefined)} onClick={() => onPick(point)}>
                  {icon && <Icon name={icon} />}
                  <span>{key}{caption && <small>{caption}</small>}</span>
                  {count && <span className={styles.count}>{count}</span>}
                </button>
              </div>;
            })}
          </div>
          <label className={styles.mobile}>
            {chosen.icon && <Icon name={chosen.icon} />}
            <span>{chosen.key}{chosen.caption && <small>{column === 'category' ? path.scenario.target : chosen.caption}</small>}</span>
            <select aria-label={title} value={chosen.key} onChange={e => onPick({column, key: e.target.value})}>
              {items.map(item => <option key={item.key} value={item.key}>{item.key}</option>)}
            </select>
          </label>
        </div>
      </React.Fragment>;
    })}
  </div>;
}

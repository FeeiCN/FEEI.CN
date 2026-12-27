import React, {useRef, useState} from 'react';
import {Input, Popover} from '@chakra-ui/react';
import {actors, assets, phases} from './model';
import {areas, type Scenario, type Technique, type Topic} from './topics';
import {matches, normalize, systems, topics} from './graph';
import {Icon} from './Landscape';
import styles from './styles.module.css';

type Filters = {actor: string; system: string; asset: string; phase: string; automated: boolean};
const empty: Filters = {actor: '', system: '', asset: '', phase: '', automated: false};

export default function Lookup({onPick}: {onPick: (topic: Topic, technique: Technique, actor: string, details: boolean, scenario: Scenario) => void}) {
  const input = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [filters, setFilters] = useState(empty);
  const query = normalize(search);
  const techniqueQuery = query === 'sqli' ? 'sql注入' : query;
  const groups = areas.map(area => ({
    ...area, topics: area.topics.flatMap(topic => {
      if ((filters.actor && !topic.actors.some(value => value === filters.actor))
        || (filters.phase && !topic.phases.some(value => value === filters.phase))
        || (filters.automated && !topic.automated)) return [];
      const options = topic.techniques.filter(item => (!filters.system || item.system === filters.system)
        && (!filters.asset || item.asset === filters.asset));
      if (!options.length) return [];
      const scenarios = options.flatMap(technique => [technique, ...(technique.alternatives ?? [])]
        .map(scenario => ({technique, scenario})));
      const direct = scenarios.find(({technique, scenario}) => [technique.name, technique.system, technique.asset,
        scenario.target, scenario.category, scenario.loss, scenario.risk].some(text => normalize(text).includes(techniqueQuery)));
      if (!direct && !normalize(area.label + area.id).includes(query) && !matches(topic, query)) return [];
      return [{topic, ...(direct ?? scenarios[0]), direct: !!direct}];
    }),
  })).filter(area => area.topics.length > 0);
  const exact = groups.some(area => area.topics.some(item => item.direct && normalize(item.technique.name).includes(techniqueQuery)));
  const results = exact && query
    ? groups.map(area => ({...area, topics: area.topics.filter(item => item.direct)})).filter(area => area.topics.length)
    : groups;
  const resultsList = results.flatMap(area => area.topics);
  const count = resultsList.length;
  function pick(result: typeof resultsList[number]) {
    onPick(result.topic, result.technique, filters.actor, !!query && !result.direct, result.scenario);
    setOpen(false);
  }

  function select(field: Exclude<keyof Filters, 'automated'>, label: string, values: readonly string[]) {
    return <select aria-label={label} value={filters[field]}
      onChange={e => setFilters({...filters, [field]: e.target.value})}>
      <option value="">全部{label}</option>
      {values.map(name => <option key={name}>{name}</option>)}
    </select>;
  }
  return <Popover.Root unstyled open={open} onOpenChange={event => setOpen(event.open)}
    initialFocusEl={() => input.current} positioning={{placement: 'bottom-start', gutter: 6}}>
    <Popover.Trigger className={styles.lookup}><Icon name="magnifier-icon" />搜索 {topics.length} 个主题</Popover.Trigger>
    <Popover.Positioner style={{zIndex: 10}}>
      <Popover.Content className={styles.panel}>
        <div className={styles.searchBar}>
          <Icon name="magnifier-icon" />
          <Input ref={input} unstyled aria-label="搜索攻击方式、业务或案例" value={search}
            placeholder="搜索越权、SQL 注入、退款…" onChange={e => setSearch(e.target.value)}
            onKeyDown={e => {if (e.key === 'Enter' && !e.nativeEvent.isComposing && count) pick(resultsList.find(item => item.direct) ?? resultsList[0]);}} />
          <Popover.CloseTrigger aria-label="关闭搜索"><Icon name="x-icon" /></Popover.CloseTrigger>
        </div>
        <div className={styles.filters}>
          {select('actor', '主体', actors.map(actor => actor.name))}
          {select('system', '系统', systems)}
          {select('asset', '保护对象', assets)}
          {select('phase', '事件阶段', phases)}
        </div>
        <div className={styles.match}>
          <label><input type="checkbox" checked={filters.automated}
            onChange={e => setFilters({...filters, automated: e.target.checked})} /> 自动化滥用</label>
          <span role="status">{count} 个主题</span>
          <button type="button" onClick={() => {setSearch(''); setFilters(empty); input.current?.focus();}}>重置</button>
        </div>
        <div className={styles.results}>
          {results.map(area => <div key={area.id}>
            <strong>{area.label}</strong>
            {area.topics.map(item => <button type="button" key={item.topic.id} onClick={() => pick(item)}>
              {item.topic.label}
              {query && <small>{item.direct ? item.technique.name : item.topic.terms.filter(term => normalize(term).includes(query)).slice(0, 2).join(' · ')}</small>}
            </button>)}
          </div>)}
          {!count && <div>没有匹配的主题，试试减少筛选条件。</div>}
        </div>
      </Popover.Content>
    </Popover.Positioner>
  </Popover.Root>;
}

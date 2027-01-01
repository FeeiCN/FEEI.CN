import React, {useEffect, useState} from 'react';
import Link from '@docusaurus/Link';
import {useLocation} from '@docusaurus/router';
import useBrokenLinks from '@docusaurus/useBrokenLinks';
import {areas} from './topics';
import {incidents} from './incidents';
import {choose, initial, pick, stages, topics, type Path, type Point} from './graph';
import Landscape, {Evidence, Icon} from './Landscape';
import Lookup from './Lookup';
import styles from './styles.module.css';

const anchors = [
  '攻击者与目的', '企业攻击面', '从事件判断威胁', '攻击链视角', '分类导航', '如何理解这份攻击知识',
  ...areas.map(area => area.id), ...topics.flatMap(topic => [topic.id, ...topic.aliases]),
];

export default function ThreatExplorer() {
  const {collectAnchor} = useBrokenLinks();
  anchors.forEach(id => collectAnchor(id));
  const {hash} = useLocation();
  const [path, setPath] = useState<Path>(initial);
  const [guarded, setGuarded] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [caseStep, setCaseStep] = useState('');
  const [locked, setLocked] = useState<Point>();
  const [hover, setHover] = useState<Point>();
  const [open, setOpen] = useState(false);
  const preview = hover ? pick(hover, locked ? path : undefined) : path;
  const {actor, topic, technique, scenario} = preview;
  const {incident, step} = stages.find(entry => entry.step.label === (caseStep || topic.example))!;

  function show(next: Path, point?: Point, details = false) {
    setHover(undefined);
    setPath(next);
    setLocked(point);
    setOpen(point?.column === 'method' || point?.column === 'name');
    setCaseStep('');
    setGuarded(false);
    setExpanded(details);
  }

  function select(point: Point) {
    if (locked?.key === point.key && locked.column === point.column && (open || point.column !== 'method')) {
      show(initial);
      return;
    }
    const next = pick(point, locked ? path : undefined);
    show(next, point);
    if (open) setOpen(true);
  }

  function toggleTechniques() {
    setOpen(!open);
    if (!open || locked?.column === 'name') setLocked({column: 'method', key: path.method});
  }

  function switchCase(label: string) {
    const stage = stages.find(item => item.step.label === label);
    if (!stage) return show(initial);
    show(choose(topics.find(item => item.id === stage.step.topic)!));
    setCaseStep(label);
  }

  useEffect(() => {
    if (!hash) return;
    let id: string;
    try {
      id = decodeURIComponent(hash.slice(1));
    } catch {
      return;
    }
    const match = topics.find(item => item.id === id || item.aliases.includes(id))
      ?? areas.find(area => area.id === id)?.topics[0];
    if (match) show(choose(match), {column: 'name', key: match.techniques[0].name}, true);
    if (anchors.includes(id)) document.getElementById('threat-map')?.scrollIntoView({block: 'start'});
  }, [hash]);

  return <div className={styles.explorer} id="threat-map">
    {anchors.map(id => <span key={id} id={id} className={styles.anchor} />)}
    <div className={styles.toolbar}>
      <Lookup onPick={(item, selected, filter, details, result) =>
        show(choose(item, item.actors.find(name => name === filter) ?? actor, selected, result),
          {column: 'name', key: selected.name}, details)} />
      <div className={styles.tools}>
        {!caseStep && <button type="button" aria-expanded={open} onClick={toggleTechniques}>
          {open ? '收起技术' : '展开技术'}
        </button>}
        <button type="button" className={styles.toggle} aria-pressed={guarded}
          onClick={() => {
            if (!locked && !caseStep) setLocked({column: 'method', key: path.method});
            setGuarded(!guarded);
          }}>
          <span aria-hidden="true" />模拟防护
        </button>
        <button type="button" title="返回全图" aria-label="返回全图" onClick={() => show(initial)}>
          <Icon name="arrow-back-up-icon" size={19} />
        </button>
      </div>
    </div>
    {caseStep ? <div className={styles.caseView}>
      <div className={styles.steps}>
        <b>{incident.source}</b>
        {incident.steps.map(item => <button type="button" key={item.label}
          aria-pressed={step === item} onClick={() => switchCase(item.label)}>{item.label}</button>)}
        <button type="button" onClick={() => show(initial)}>返回全图</button>
      </div>
      <Evidence nodes={[null, ...step.evidence]} />
      <div className={styles.evidence}>{step.fact}</div>
    </div> : <Landscape path={preview} locked={locked} hover={hover} onHover={setHover} open={open} guarded={guarded}
      onPick={select} onClear={() => show(initial)} />}
    <div className={styles.readout} data-guarded={guarded}>
      <div className={styles.line} aria-live={hover ? "off" : "polite"}>
        <Icon name={guarded ? 'shield-check' : 'triangle-alert-icon'} size={19} />
        <strong>{guarded ? '防护假设' : caseStep ? '复盘问题' : hover ? '场景预览' : '场景示例'}</strong>
        <span>{caseStep ? guarded ? step.outcome : incident.question
          : guarded ? scenario.control : [actor, technique.name, scenario.target, scenario.risk].join(' → ')}</span>
      </div>
      <div className={styles.references}>
        <label>事件复盘
          <select aria-label="选择对照事件与环节" value={caseStep} onChange={e => switchCase(e.target.value)}>
            <option value="">选择事件与环节</option>
            {incidents.map(item => <optgroup key={item.href} label={item.name}>
              {item.steps.map(point => <option key={point.label} value={point.label}>
                {item.source} · {point.label}
              </option>)}
            </optgroup>)}
          </select>
        </label>
        {caseStep && <Link to={incident.href}>完整复盘 →</Link>}
        <button type="button" aria-controls="topic-notes" aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}>{expanded ? '收起' : '相关资料'} {expanded ? '−' : '＋'}</button>
      </div>
      <div className={styles.notes} hidden={!expanded} id="topic-notes">
        <strong>{topic.label} · {topic.question}</strong>
        <p>{topic.check}</p>
        <p>{caseStep ? topic.compare : scenario.control}</p>
        {topics.map(item => <div key={item.id} hidden={item.id !== topic.id}>
          <div className={styles.terms}>{item.terms.join(' · ')}</div>
          <div className={styles.links}>
            {item.links.map(([label, href]) => <Link key={href} to={href}>{label} {href.startsWith('/') ? '→' : '↗'}</Link>)}
          </div>
        </div>)}
      </div>
    </div>
  </div>;
}

import {actors, layers, support, type Actor} from './model';
import {areas, type Scenario, type Topic} from './topics';
import {incidents} from './incidents';

export const topics = areas.flatMap(area => area.topics);
export const systems = [...layers.flatMap(level => [...level.nodes]), ...support];
export const stages = incidents.flatMap(incident => incident.steps.map(step => ({incident, step})));
export const methods = [
  '欺骗与冒充', '身份与权限滥用', '应用漏洞利用', '业务流程滥用',
  '软件与设备入侵', '数据窃取与篡改', '服务干扰与破坏',
];

export const entries = topics.flatMap(topic => topic.techniques.map(technique => ({topic, technique})));
export const paths = entries.flatMap(({topic, technique}) =>
  [technique, ...(technique.alternatives ?? [])].flatMap(scenario => topic.actors.map(actor => ({
    actor, method: topic.method, name: technique.name, category: scenario.category, loss: scenario.loss,
    topic, technique, scenario,
  }))));
export type Path = typeof paths[number];
export type Column = 'actor' | 'method' | 'name' | 'category' | 'loss';
export type Point = {column: Column; key: string};

export function choose(topic: Topic, actor?: Actor, technique = topic.techniques[0], scenario: Scenario = technique) {
  const same = paths.filter(path => path.topic === topic && path.technique === technique && path.scenario === scenario);
  return same.find(path => path.actor === actor) ?? same[0];
}

export function pick(point: Point, current?: Path) {
  if (current?.[point.column] === point.key) return current;
  const options = paths.filter(path => path[point.column] === point.key);
  if (current) {
    const same = options.find(p => p.technique === current.technique && p.actor === current.actor)
      ?? options.find(p => p.technique === current.technique)
      ?? options.find(p => p.method === current.method && p.actor === current.actor)
      ?? options.find(p => p.method === current.method)
      ?? options.find(p => p.actor === current.actor);
    if (same) return same;
  }
  const example = actors.find(item => item.name === point.key)?.example;
  return options.find(p => p.topic.id === example) ?? options[0];
}

export const initial = pick({column: 'actor', key: actors[0].name});

export const normalize = (text: string) => text.toLowerCase().replace(/[\s-]+/g, '');
export function matches(topic: Topic, query: string) {
  return [topic.id, topic.label, topic.method, topic.behavior, ...topic.aliases, ...topic.comparison,
    ...topic.actors, ...topic.terms, topic.question, topic.check, ...topic.links.map(([name]) => name)]
    .some(text => normalize(text).includes(query));
}

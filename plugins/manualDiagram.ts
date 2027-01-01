import {load, type Cheerio} from 'cheerio';
import type {Element} from 'domhandler';

function bounds(rect: Cheerio<Element>) {
  return ['x', 'y', 'width', 'height'].map(key => Number(rect.attr(key)));
}

function pathPoints(path: string) {
  if (!/^M[\d.]+ [\d.]+(?: [VH][\d.]+)+$/.test(path)) throw new Error(`Unsupported diagram path: ${path}`);
  const [left, top, ...steps] = path.slice(1).split(' ');
  let x = Number(left);
  let y = Number(top);
  return [[x, y], ...steps.map(step => {
    if (step[0] === 'H') x = Number(step.slice(1));
    else y = Number(step.slice(1));
    return [x, y];
  })];
}

// Only the site's hand-positioned MDX figures use this vocabulary.
export function manualDiagram(source: string) {
  const $ = load(source, {xmlMode: true});
  const [, , width, height] = $('svg').attr('viewBox')!.split(' ').map(Number);
  const groups = [];
  const nodes = [];
  const labels = [];
  const edges = [];
  for (const element of $('svg > g')) {
    const group = $(element);
    const kind = group.attr('className');
    if (!kind) {
      for (const label of group.children('text')) {
        labels.push({bounds: bounds($(label).prev('rect')), text: $(label).text()});
      }
    } else {
      const rect = bounds(group.children('rect'));
      const [text, ...details] = group.children('text').toArray().map(item => $(item).text());
      if (!group.children('text').first().attr('textAnchor')) {
        groups.push({bounds: rect, text});
        continue;
      }
      const tone = kind.endsWith('-main') ? 'main' : kind.endsWith('-control') ? 'response' : undefined;
      nodes.push({id: String(nodes.length), bounds: rect, text, details, tone});
    }
  }
  for (const element of $('svg > path')) {
    const path = $(element);
    edges.push({points: pathPoints(path.attr('d')!), end: !!path.attr('markerEnd'),
      style: path.attr('strokeDasharray') ? 'dotted' : 'solid'});
  }
  const boxes = [...groups, ...nodes, ...labels];
  const lines = nodes.reduce((count, node) => count + node.details.length, boxes.length);
  if (!nodes.length || lines !== $('text').length || !boxes.every(box => box.bounds.every(Number.isFinite))) {
    throw new Error(`Unexpected article diagram structure in ${$('title').text()}`);
  }
  return {kind: 'manual', title: $('title').text(), description: $('desc').text(), width, height, groups, nodes, labels, edges};
}

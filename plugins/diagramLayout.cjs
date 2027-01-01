const {load} = require('cheerio');

function box(element) {
  return ['x', 'y', 'width', 'height'].map(key => Number(element.attr(key)));
}

// beautiful-mermaid exposes its laid-out geometry through the SVG export.
// Keep only coordinates and text. The browser never parses or inserts that SVG.
module.exports = async function diagramLayout(source) {
  const {parseMermaid, renderMermaidSVG} = await import('beautiful-mermaid');
  const graph = parseMermaid(source);
  if (graph.nodeStyles.size || graph.linkStyles.size || graph.classDefs.size) return null;
  const $ = load(renderMermaidSVG(source, {
    padding: 16, nodeSpacing: 24, layerSpacing: 26, transparent: true,
  }), {xmlMode: true});
  const nodes = [];
  const groups = [];
  const edges = [];
  const labels = [];
  const start = [...graph.nodes.keys()].find(id => graph.classAssignments.get(id) !== 'note');

  for (const element of $('.node')) {
    const node = $(element);
    const id = node.attr('data-id');
    const shape = node.attr('data-shape');
    const bounds = box(node.children('rect').first());
    if (shape === 'cylinder') {
      const radius = Number(node.children('ellipse').first().attr('ry'));
      bounds[1] -= radius;
      bounds[3] += 2 * radius;
    } else if (shape === 'state-start' || shape === 'state-end') {
      const circle = node.children('circle').first();
      const r = Number(circle.attr('r'));
      bounds.splice(0, 4, Number(circle.attr('cx')) - r, Number(circle.attr('cy')) - r, r * 2, r * 2);
    } else if (!['rectangle', 'rounded', 'stadium'].includes(shape)) return null;
    if (!bounds.every(Number.isFinite)) return null;
    nodes.push({id, bounds, shape, text: node.attr('data-label'), tone: graph.classAssignments.get(id)});
  }
  for (const group of $('.subgraph')) {
    groups.push({bounds: box($(group).children('rect').first()), text: $(group).attr('data-label')});
  }
  for (const edge of $('polyline.edge')) {
    const line = $(edge);
    const points = line.attr('points').trim().split(/\s+/).map(pair => pair.split(',').map(Number));
    if (points.length < 2 || !points.flat().every(Number.isFinite)) return null;
    edges.push({
      points, from: line.attr('data-from'), to: line.attr('data-to'),
      text: line.attr('data-label'), style: line.attr('data-style'),
      begin: line.attr('data-arrow-start') === 'true', end: line.attr('data-arrow-end') === 'true',
    });
  }
  for (const label of $('.edge-label')) {
    labels.push({bounds: box($(label).children('rect').first()), text: $(label).attr('data-label')});
  }
  if (!nodes.length || nodes.length !== graph.nodes.size || edges.length !== graph.edges.length
    || labels.length !== graph.edges.filter(edge => edge.label).length) return null;
  const [, , width, height] = box($('svg'));
  return {width, height, start: graph.direction === 'LR' ? undefined : start, nodes, groups, edges, labels};
};

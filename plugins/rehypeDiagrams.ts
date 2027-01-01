import type {Root, Element} from 'hast';
import type {VFile} from 'vfile';
import {manualDiagram} from './manualDiagram';
import {visit} from 'unist-util-visit';
import {getBeautifulDiagram} from '../src/theme/Mermaid/source';
import diagramLayout from './diagramLayout.cjs';

function sequence(source: string) {
  const actors = new Map<string, string>();
  const rows = [];
  for (const line of source.split('\n').slice(1).map(item => item.trim()).filter(Boolean)) {
    const actor = line.match(/^(?:participant|actor)\s+(\w+)(?:\s+as\s+(.+))?$/);
    if (actor) {
      actors.set(actor[1], actor[2] ?? actor[1]);
      continue;
    }
    const message = line.match(/^(\w+)(--?>>)(\w+):\s*(.+)$/);
    const note = line.match(/^Note over (\w+):\s*(.+)$/i);
    if (note && actors.has(note[1])) {
      rows.push({from: note[1], text: note[2]});
    } else if (message && message[1] !== message[3] && actors.has(message[1]) && actors.has(message[3])) {
      rows.push({from: message[1], to: message[3], dashed: message[2] === '-->>', text: message[4]});
    } else return null;
  }
  return actors.size && rows.length ? {actors: [...actors], rows} : null;
}

export async function compileDiagram(value: string) {
  const diagram = getBeautifulDiagram(value);
  if (!diagram) return null;
  const {source, kind, title, description} = diagram;
  const layout = kind === 'sequence' ? sequence(source)
    : kind === 'flowchart' || kind === 'state' ? await diagramLayout(source) : null;
  return layout ? {kind, title, description, ...layout} : null;
}

function verticalSteps(node: Element) {
  const code = node.children[0];
  if (code?.type !== 'element' || code.tagName !== 'code' || code.children.length !== 1
    || String(code.properties.className) !== 'language-text' || code.children[0]?.type !== 'text') return;
  const lines = code.children[0].value.trim().split('\n').map(line => line.trim());
  if (lines.length < 5 || lines.length % 2 === 0
    || !lines.every((line, i) => i % 2 ? /^↓(?:\s+.*)?$/.test(line) : line && !/[↓│└├┌▼]/.test(line))) return;
  node.tagName = 'ol';
  node.properties = {className: ['diagram-steps']};
  node.children = lines.filter((_, i) => i % 2 === 0).map((line, i) => {
    const label = lines[i * 2 - 1]?.slice(1).trim();
    const children: Element['children'] = [];
    if (label) children.push({type: 'element', tagName: 'small', properties: {}, children: [{type: 'text', value: label}]});
    children.push({type: 'element', tagName: 'span', properties: {}, children: [{type: 'text', value: line}]});
    return {type: 'element', tagName: 'li', properties: {}, children};
  });
}

export default function rehypeDiagrams() {
  return async (tree: Root, file: VFile) => {
    if (String(file.value).includes('article-diagram-svg')) {
      visit(tree, 'mdxJsxFlowElement', (node, index, parent) => {
        if (node.name !== 'svg' || index === undefined || !parent || !node.position
          || !node.attributes.some(attr => attr.type === 'mdxJsxAttribute' && attr.name === 'className'
            && attr.value === 'article-diagram-svg')) return;
        const {start, end} = node.position;
        const layout = manualDiagram(String(file.value).slice(start.offset, end.offset));
        parent.children[index] = {type: 'element', tagName: 'mermaid', properties: {layout: JSON.stringify(layout)}, children: []};
      });
    }
    const diagrams: {node: Element; wrapped: boolean}[] = [];
    visit(tree, 'element', (node, _, parent) => {
      if (node.tagName === 'pre') verticalSteps(node);
      if (node.tagName === 'mermaid' && typeof node.properties.value === 'string') {
        const wrapped = parent?.type === 'element' && String(parent.properties.className).split(/[, ]/).includes('incident-diagram');
        diagrams.push({node, wrapped});
      }
    });
    for (const {node, wrapped} of diagrams) {
      try {
        const layout = await compileDiagram(String(node.properties.value));
        if (layout) node.properties = {layout: JSON.stringify({...layout, wrapped}, (_, v) =>
          typeof v === 'number' ? Math.round(v * 100) / 100 : v)};
      } catch {
        // Preserve the original source for the theme's fallback renderer.
      }
    }
  };
}

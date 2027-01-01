import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import createJiti from 'jiti';
import {parseMermaid, renderMermaidSVG} from 'beautiful-mermaid';

const jiti = createJiti(import.meta.url);
const {getBeautifulDiagram} = jiti(path.resolve(import.meta.dirname, '../src/theme/Mermaid/source.ts'));

test('layout metadata and accessibility text do not become phantom flowchart nodes', () => {
  const diagram = getBeautifulDiagram(`---
config:
  flowchart:
    useMaxWidth: false
    nodeSpacing: 28
---
%% 事件复盘
flowchart TB
accTitle: 入侵过程
accDescr {
攻击者从公网进入应用，再访问数据。
}
A[公网入口] --> B[应用]
B --> C[数据库]`);
  assert.equal(diagram.title, '入侵过程');
  assert.equal(diagram.description, '攻击者从公网进入应用，再访问数据。');
  const graph = parseMermaid(diagram.source);
  assert.deepEqual([...graph.nodes.keys()], ['A', 'B', 'C']);
  assert.equal(graph.edges.length, 2);
});

test('supported diagram families render without per-diagram activation', () => {
  const sources = [
    ['flowchart', 'flowchart TD\nA[入口] --> B[应用]'],
    ['state', 'stateDiagram-v2\n[*] --> Active\nActive --> [*]'],
    ['sequence', '%% 注释\nsequenceDiagram\nparticipant A as 浏览器\nparticipant B as 服务\nA->>B: 请求'],
    ['class', 'classDiagram\nAnimal <|-- Duck'],
    ['er', 'erDiagram\nUSER ||--o{ ORDER : places'],
    ['xychart', 'xychart-beta\nx-axis [A, B]\ny-axis 0 --> 10\nbar [2, 5]'],
  ];
  for (const [kind, source] of sources) {
    const diagram = getBeautifulDiagram(source);
    assert.equal(diagram?.kind, kind);
    assert.match(renderMermaidSVG(diagram.source), /<svg\b/);
  }
});

test('unsupported semantics keep the original renderer instead of silently dropping information', () => {
  const sources = [
    'block-beta\ncolumns 2\nA B',
    'pie title 数据\n"A" : 10',
    'sequenceDiagram\nbox 审批角色\nparticipant A\nend\nA->>A: 审批',
    'sequenceDiagram\nparticipant A\nactivate A\nA->>A: 执行\ndeactivate A',
    'flowchart TD\nA --> B\nclick A "https://example.com"',
    'flowchart TD\nA@{ shape: cloud, label: "系统" }',
    '---\ntitle: 需要展示的标题\n---\nflowchart TD\nA --> B',
    '%%{init: {"theme": "dark"}}%%\nflowchart TD\nA --> B',
  ];
  for (const source of sources) assert.equal(getBeautifulDiagram(source), null, source);
});

test('the original renderer can be selected explicitly while legacy activation is optional', () => {
  assert.equal(getBeautifulDiagram('%% renderer: mermaid\nflowchart TD\nA --> B'), null);
  const plain = getBeautifulDiagram('flowchart TD\nA --> B');
  const legacy = getBeautifulDiagram('%% renderer: beautiful-mermaid\nflowchart TD\nA --> B');
  assert.equal(plain.source, legacy.source);
});

test('quoted group labels keep their text and inline multiple statements use native parsing', () => {
  const diagram = getBeautifulDiagram('flowchart TB\nsubgraph internal["内部系统"]\nA --> B\nend');
  assert.equal(parseMermaid(diagram.source).subgraphs[0].label, '内部系统');
  assert.equal(getBeautifulDiagram('flowchart TB\nA --> B; B --> C'), null);
});

const {compileDiagram, default: rehypeDiagrams} = jiti(path.resolve(import.meta.dirname, '../plugins/rehypeDiagrams.ts'));
const {manualDiagram} = jiti(path.resolve(import.meta.dirname, '../plugins/manualDiagram.ts'));

test('the HTML layout preserves groups, labels, line breaks, edge directions and feedback', async () => {
  const diagram = await compileDiagram(`flowchart TB
    accTitle: 请求
    accDescr: 含一次回报
    subgraph g["处理组"]
      A["入口<br/>第二行"] -->|读取| B[("记录")]
    end
    B -. 回报 .-> A
    class A main`);
  assert.equal(diagram.title, '请求');
  assert.equal(diagram.description, '含一次回报');
  assert.equal(diagram.start, 'A');
  assert.equal(diagram.nodes.find(node => node.id === 'A').text, '入口\n第二行');
  assert.equal(diagram.nodes.find(node => node.id === 'A').tone, 'main');
  assert.equal(diagram.nodes.find(node => node.id === 'B').shape, 'cylinder');
  assert.deepEqual(diagram.groups.map(group => group.text), ['处理组']);
  assert.deepEqual(diagram.labels.map(label => label.text).sort(), ['回报', '读取']);
  const feedback = diagram.edges.find(edge => edge.from === 'B' && edge.to === 'A');
  assert.equal(feedback.style, 'dotted');
  assert.equal(feedback.end, true);
  assert.ok(feedback.points.length >= 2);
  for (const item of [...diagram.nodes, ...diagram.labels, ...diagram.groups]) {
    assert.ok(item.bounds.every(Number.isFinite));
  }
});

test('state transitions with the same endpoints retain separate conditions', async () => {
  const diagram = await compileDiagram('stateDiagram-v2\n[*] --> A\nA --> B: 申请\nA --> B: 重新申请\nB --> A: 退回');
  assert.equal(diagram.edges.length, 4);
  assert.equal(diagram.nodes.filter(node => node.shape === 'state-start').length, 1);
  assert.deepEqual(diagram.labels.map(label => label.text).sort(), ['申请', '退回', '重新申请'].sort());
});

test('sequence messages retain order, roles, notes and response arrows', async () => {
  const diagram = await compileDiagram(`sequenceDiagram
    actor U as 用户
    participant A as 服务
    U->>A: 提交
    Note over A: 排队
    A-->>U: 完成`);
  assert.deepEqual(diagram.actors, [['U', '用户'], ['A', '服务']]);
  assert.deepEqual(diagram.rows, [
    {from: 'U', to: 'A', text: '提交', dashed: false},
    {from: 'A', text: '排队'},
    {from: 'A', to: 'U', text: '完成', dashed: true},
  ]);
  assert.equal(await compileDiagram('sequenceDiagram\nparticipant A\nA->>A: 自调用'), null);
  assert.equal(await compileDiagram('%% renderer: mermaid\nflowchart TD\nA --> B'), null);
});

test('the article plugin leaves ordinary code, branches and explicit Mermaid fallbacks intact', async () => {
  const pre = (language, value) => ({type: 'element', tagName: 'pre', properties: {}, children: [
    {type: 'element', tagName: 'code', properties: {className: ['language-' + language]}, children: [{type: 'text', value}]},
  ]});
  const steps = '准备\n  ↓ 提交\n执行\n  ↓\n完成\n';
  const value = '%% renderer: mermaid\nflowchart TD\nA --> B';
  const tree = {type: 'root', children: [
    pre('text', steps), pre('js', steps), pre('text', '准备\n↓\n执行\n├─ 是\n└─ 否'),
    {type: 'element', tagName: 'mermaid', properties: {value}, children: []},
  ]};
  await rehypeDiagrams()(tree, {value: ''});
  assert.deepEqual(tree.children.map(el => el.tagName), ['ol', 'pre', 'pre', 'mermaid']);
  assert.equal(tree.children[0].children[1].children[0].children[0].value, '提交');
  assert.deepEqual(tree.children[3].properties, {value});
});

test('hand-placed diagrams preserve path bends, arrowheads, captions and details', () => {
  const diagram = manualDiagram(`<svg viewBox="0 0 300 250">
    <title>责任分工</title><desc>复核后退回</desc>
    <path d="M220 120 V200 H80 V120" markerEnd="url(#tip)" strokeDasharray="5 5"/>
    <g className="article-diagram-main"><rect x="10" y="20" width="140" height="100"/>
      <text textAnchor="middle">管理层</text><text textAnchor="middle">决策</text></g>
    <g><rect x="140" y="190" width="40" height="20"/><text>退回</text></g>
  </svg>`);
  assert.deepEqual(diagram.edges, [{points: [[220,120], [220,200], [80,200], [80,120]], end: true, style: 'dotted'}]);
  assert.equal(diagram.nodes[0].text, '管理层');
  assert.deepEqual(diagram.nodes[0].details, ['决策']);
  assert.equal(diagram.labels[0].text, '退回');
  assert.equal(diagram.description, '复核后退回');
});

import type {BundledLanguage} from 'shiki';
import type {Root, Element} from 'hast';
import {visit} from 'unist-util-visit';

const languages = new Set(['js', 'jsx', 'ts', 'tsx', 'javascript', 'typescript', 'css', 'html', 'json',
  'yaml', 'python', 'py', 'php', 'java', 'go', 'rust', 'sql', 'sh', 'bash', 'shell', 'xml', 'c', 'cpp',
  'diff', 'haskell', 'powershell', 'zsh', 'markdown', 'md', 'http', 'nginx', 'ini', 'toml', 'dockerfile']);

async function colorize(node: Element, lang: string, code: string) {
  const {codeToTokens} = await import('shiki');
  const {tokens} = await codeToTokens(code, {lang: lang as BundledLanguage, themes: {light: 'github-light-default', dark: 'github-dark-default'}});
  const colors = tokens.flat().map(({offset, htmlStyle}) => {
    const light = htmlStyle?.color;
    const dark = htmlStyle?.['--shiki-dark'];
    return [offset, light === '#1F2328' ? '#24292f' : light, dark === '#F0F6FC' ? '#e6edf3' : dark];
  });
  if (colors.length && colors.every(([, light, dark]) => light && dark)) {
    node.properties['data-shiki'] = JSON.stringify(colors);
  }
}

export default function rehypeShiki() {
  return async (tree: Root) => {
    const jobs: Promise<void>[] = [];
    visit(tree, 'element', (node, _, parent) => {
      if (parent?.type !== 'element' || parent.tagName !== 'pre' || node.tagName !== 'code') return;
      const name = String(node.properties.className).match(/language-([\w-]+)/)?.[1];
      const language = name === 'markup' ? 'html' : name === 'patch' ? 'diff' : name;
      const child = node.children[0];
      if (!language || !languages.has(language) || child?.type !== 'text' || child.value.length > 16000) return;
      jobs.push(colorize(node, language, child.value.replace(/\n$/, '')));
    });
    await Promise.all(jobs);
  };
}

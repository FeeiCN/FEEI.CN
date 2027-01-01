function plainText(node: Node, depth = 0): string {
  if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? '';
  const tag = node.nodeName;
  if (tag === 'BR') return '\n';
  if (tag === 'IMG') return (node as HTMLImageElement).alt;
  if (tag === 'PRE') return (node.textContent ?? '') + '\n\n';
  const list = tag === 'UL' || tag === 'OL';
  const body = Array.from(node.childNodes, child => plainText(child, depth + Number(list))).join('');
  if (tag === 'LI') {
    const item = node as HTMLLIElement;
    const parent = item.parentElement;
    const marker = parent instanceof HTMLOListElement
      ? (parent.start + Array.from(parent.children).indexOf(item)) + '. ' : '- ';
    return '  '.repeat(Math.max(0, depth - 1)) + marker + body.trim() + '\n';
  }
  if (list) return '\n' + body + '\n';
  if (/^(P|H[1-6]|BLOCKQUOTE)$/.test(tag)) return body + '\n\n';
  if (tag === 'TD' || tag === 'TH') return body + '\t';
  if (tag === 'TR') return body.trimEnd() + '\n';
  return body;
}

export function copyArticle(event: ClipboardEvent) {
  const selection = window.getSelection();
  if (event.defaultPrevented || !event.clipboardData || !selection || selection.isCollapsed || selection.rangeCount !== 1) return;
  const range = selection.getRangeAt(0);
  if (!(event.currentTarget instanceof HTMLElement) || !event.currentTarget.contains(range.commonAncestorContainer)) return;
  const content = document.createElement('div');
  const source = range.commonAncestorContainer;
  const fragment = range.cloneContents();
  if (source instanceof HTMLOListElement || source instanceof HTMLUListElement) {
    const list = source.cloneNode(false) as HTMLOListElement | HTMLUListElement;
    if (list instanceof HTMLOListElement) {
      const offset = Array.from(source.children).findIndex(child => range.intersectsNode(child));
      list.start = (source as HTMLOListElement).start + Math.max(0, offset);
    }
    list.append(fragment);
    content.append(list);
  } else content.append(fragment);
  if (!content.querySelector('p, li, .hash-link, [data-reading-meta]') || content.querySelector('input, textarea, .katex, [contenteditable]')) return;
  content.querySelectorAll('.hash-link, [data-reading-meta], button, script, style, [aria-hidden="true"]').forEach(el => el.remove());
  const text = plainText(content).replace(/\u200b/g, '').replace(/\n{3,}/g, '\n\n').trim();
  if (!text) return;
  event.clipboardData.setData('text/plain', text);
  event.clipboardData.setData('text/html', content.innerHTML);
  event.preventDefault();
}

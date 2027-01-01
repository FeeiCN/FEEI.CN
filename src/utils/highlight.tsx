import {normalizeTitle} from './searchTitles';

export function highlight(text: string, query: string, excerpt = false) {
  if (!query) return text;
  const terms = [...new Set(query.trim().split(/\s+/).filter(Boolean))].sort((a, b) => b.length - a.length);
  if (!terms.length) return text;
  const pattern = new RegExp('(' + terms.map(term => term.replace(/[.*+?^$()|[\]{}\\]/g, '\\$&')).join('|') + ')', 'gi');
  if (excerpt) {
    const offset = Math.max(0, text.search(pattern) - 38);
    text = (offset ? '…' : '') + text.slice(offset, offset + 140) + (text.length > offset + 140 ? '…' : '');
  } else if (normalizeTitle(text) === normalizeTitle(query)) return <mark>{text}</mark>;
  return text.split(pattern).map((part, i) => i % 2 ? <mark key={i}>{part}</mark> : part);
}

import type {PrismTheme} from 'prism-react-renderer';

export function githubCodeTheme(dark: boolean): PrismTheme {
  return {
    plain: {
      color: dark ? '#e6edf3' : '#24292f',
      backgroundColor: dark ? '#161b22' : '#f6f8fa',
    },
    styles: [
      {types: ['comment', 'prolog', 'doctype', 'cdata'], style: {color: dark ? '#8b949e' : '#57606a'}},
      {types: ['keyword', 'operator', 'deleted', 'important'], style: {color: dark ? '#ff7b72' : '#cf222e'}},
      {types: ['number', 'boolean', 'constant', 'property', 'attr-name'], style: {color: dark ? '#79c0ff' : '#0550ae'}},
      {types: ['string', 'char', 'attr-value', 'regex'], style: {color: dark ? '#a5d6ff' : '#0a3069'}},
      {types: ['function', 'class-name', 'builtin'], style: {color: dark ? '#d2a8ff' : '#6639ba'}},
      {types: ['tag', 'inserted', 'selector'], style: {color: dark ? '#7ee787' : '#116329'}},
    ],
  };
}

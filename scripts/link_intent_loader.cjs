// Keep Docusaurus routing, SSR link checks and forwarded refs. One delegated
// listener replaces the observer, ref callback and effect on every link.
module.exports = function linkIntentLoader(source) {
  const begin = source.indexOf('    const IOSupported =');
  const end = source.indexOf('    const isAnchorLink =');
  const handlers = 'onMouseEnter={onInteractionEnter} onTouchStart={onInteractionEnter} innerRef={handleRef}';
  if (begin < 0 || end <= begin || !source.includes(handlers)) {
    throw new Error('Docusaurus Link 接口已变化，请核对链接预加载逻辑');
  }
  return (source.slice(0, begin) + source.slice(end))
    .replace('const preloaded = useRef(false);', '')
    .replace(handlers, 'innerRef={innerRef}');
};

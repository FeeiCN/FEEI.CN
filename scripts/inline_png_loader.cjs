const {createHash} = require('node:crypto');

// Process compiled image props after Markdown includes have been expanded.
// Both compilers use the same URL, only the client emits the file.
module.exports = function inlinePngLoader(source) {
  // Docusaurus also inlines local Markdown files via explicit url-loader requests.
  source = source.replace(/(url-loader[\\/][^"'!?]+\?limit=)\d+(?=&name=assets\/images\/)/g, (_match, prefix) => prefix + '2048');
  if (/\bkatex(?:-display)?\b/.test(source) && /katex-(?:mathml|html)/.test(source)) {
    source = "import 'katex/dist/katex.min.css';\n" + source;
  }
  if (!source.includes('data:image/png;base64,')) return source;
  const {isServer} = this.getOptions();
  return source.replace(/(\bsrc\s*:\s*["'])data:image\/png;base64,(iVBORw0KGgo[A-Za-z0-9+/]+=*)(?=["'])/g,
    (match, prefix, data) => {
      if (data.length < 4096) return match;
      const bytes = Buffer.from(data, 'base64');
      const id = createHash('sha256').update(bytes).digest('hex').slice(0, 24);
      const file = 'assets/images/inline-' + id + '.png';
      if (!isServer) this.emitFile(file, bytes);
      return prefix + '/' + file;
    });
};

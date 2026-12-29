const path = require('node:path');

// The Markdown preprocessor reads these files outside the bundler's module graph.
module.exports = function markdownDependencies(source) {
  for (const match of source.matchAll(/<!--\s*@include\s+([^\n>]+?)\s*-->/g)) {
    const reference = match[1].trim().replace(/^['"]|['"]$/g, '');
    this.addDependency(path.resolve(path.dirname(this.resourcePath), reference));
  }
  return source;
};

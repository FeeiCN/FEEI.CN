import {readFileSync} from 'node:fs';
import path from 'node:path';
import template from '@docusaurus/core/lib/ssg/ssgTemplate.html';

// Pages with inline styles can paint before competing with the first bundle.
// Inert templates keep the other URLs in the SSG manifest's original order.
const entry = '<script src="<%= it.baseUrl %><%= script %>" defer></script>';
const preload = `<% if (script === it.scripts[0] && !it.appHtml.includes('theme-doc-markdown') && !it.appHtml.includes('id="home-title"')) { %>
      <link rel="preload" as="script" fetchpriority="low" data-feei-entry href="<%= it.baseUrl %><%= script %>" />
    <% } else { %>
      <template data-feei-entry>${entry}</template>
    <% } %>`;
const boot = `<script>
(function () {
  var observer, timer, started = false;
  ${readFileSync(path.join(__dirname, 'earlyReading.js'), 'utf8')}
  function start() {
    if (started) return;
    started = true;
    if (observer) observer.disconnect();
    clearTimeout(timer);
    document.removeEventListener('visibilitychange', start);
    document.removeEventListener('pointerdown', start, true);
    document.removeEventListener('keydown', start, true);
    var sheet = document.head.querySelector('link[data-feei-sheet]');
    if (sheet) {
      sheet.onload = function () {
        var inline = document.head.querySelector('style[data-feei-critical]');
        if (inline) inline.remove();
      };
      sheet.rel = 'stylesheet';
    }
    document.head.querySelectorAll('[data-feei-entry]').forEach(function (entry) {
      var script = document.createElement('script');
      script.async = false;
      script.src = entry.href || entry.content.firstElementChild.src;
      document.head.appendChild(script);
    });
  }
  if (document.hidden || !window.PerformanceObserver ||
      !PerformanceObserver.supportedEntryTypes || !PerformanceObserver.supportedEntryTypes.includes('paint')) return start();
  observer = new PerformanceObserver(function (list) {
    if (list.getEntriesByName('first-contentful-paint').length) start();
  });
  observer.observe({type: 'paint', buffered: true});
  document.addEventListener('visibilitychange', start);
  document.addEventListener('pointerdown', start, true);
  document.addEventListener('keydown', start, true);
  timer = setTimeout(start, 300);
})();
</script>`;

if (!template.includes(entry) || !template.includes('</body>')) {
  throw new Error('Docusaurus 页面模板已变化，请检查启动脚本');
}
export default template.replace(entry, preload).replace('</body>', boot + '</body>');

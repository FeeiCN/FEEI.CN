import {onCLS, onINP, onLCP, type Metric} from 'web-vitals';

if (typeof window !== 'undefined' && location.origin === 'https://feei.cn' &&
    navigator.doNotTrack !== '1' && !(navigator as Navigator & {globalPrivacyControl?: boolean}).globalPrivacyControl) {
  // Classify the initial document once. SPA changes are not new page loads.
  const page = location.pathname === '/' ? 'home' : document.querySelector('article .theme-doc-markdown') ? 'article' : 'other';
  const device = matchMedia('(max-width: 996px)').matches ? 'mobile' : 'desktop';
  function report({name, value}: Metric) {
    const amount = Math.round(value * (name === 'CLS' ? 1000 : 1));
    if (!Number.isFinite(amount) || amount < 0 || amount > 999999) return;
    void fetch('/__vitals?' + [page, device, name, amount].join(','), {
      method: 'POST', keepalive: true, mode: 'same-origin', credentials: 'omit',
      referrerPolicy: 'no-referrer', redirect: 'error', cache: 'no-store',
    }).catch(() => {});
  }
  onLCP(report);
  onINP(report);
  onCLS(report);
}

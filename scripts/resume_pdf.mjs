import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync} from 'node:fs';
import {mkdir, mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {dirname, join} from 'node:path';
import {load} from 'cheerio';

function text(value) {
  return value.normalize('NFC').replace(/[\s\u200b•○]/gu, '');
}

export function readResume(html, href) {
  const $ = load(html);
  const root = $('[data-resume]');
  const download = $('[data-resume-pdf]');
  if (root.length !== 1 || download.length !== 1 || download.attr('href') !== href) {
    throw new Error('简历正文或 PDF 链接与当前版本不符');
  }
  root.find('.hash-link').remove();
  const pages = root.children('section').toArray().map(section => text($(section).text()));
  if (pages.length !== 2 || pages.some(page => !page) || text(root.text()) !== pages.join('')) {
    throw new Error('简历正文需完整放在两页内');
  }
  const styles = $('link[href^="/assets/css/"]').map((_, e) => $(e).attr('href')).get();
  return {pages, body: $.html(root), styles};
}

export function checkText(expected, extracted, order = '内容流') {
  const actual = extracted.replace(/\f[ \t\r\n]*$/, '').split('\f').map(text);
  if (actual.length !== expected.length) throw new Error(`简历 PDF（${order}）页数不符`);
  for (const [i, page] of expected.entries()) {
    if (page !== actual[i]) {
      const offset = [...page].findIndex((ch, n) => ch !== actual[i][n]);
      throw new Error(`简历 PDF（${order}）第 ${i + 1} 页与网页不同，位置 ${offset < 0 ? page.length : offset}，长度 ${actual[i].length}/${page.length}`);
    }
  }
}

async function renderPdf(outDir, {body, styles, pages}) {
  const {chromium} = await import('@playwright/test');
  const browser = await chromium.launch({
    channel: process.env.PLAYWRIGHT_BROWSER_CHANNEL || (existsSync(chromium.executablePath()) ? 'chromium' : 'chrome'),
  });
  const work = await mkdtemp(join(tmpdir(), 'feei-resume-'));
  try {
    const page = await browser.newPage({javaScriptEnabled: false});
    await page.route('**/*', route => route.abort());
    await page.emulateMedia({media: 'print', colorScheme: 'light'});
    const css = await Promise.all([...new Set(styles)].map(file => readFile(join(outDir, file), 'utf8')));
    await page.setContent(`<!doctype html><html lang="zh-CN" data-theme="light"><head>
      <meta charset="utf-8"><title>吴飞飞的简历</title><base href="https://feei.cn/resume/">
      <style>${css.join('\n')} html,body{margin:0;padding:0;background:white}</style></head><body>${body}</body></html>`);
    const fits = await page.evaluate(async () => {
      await document.fonts.ready;
      return [...document.querySelectorAll('[data-resume] > section')].every(sheet =>
        sheet.scrollHeight <= sheet.clientHeight && sheet.scrollWidth <= sheet.clientWidth &&
        sheet.getBoundingClientRect().height > 1100 && sheet.getBoundingClientRect().height < 1124);
    });
    if (!fits) throw new Error('简历打印样式未加载或正文超出 A4 页面');
    const path = join(work, 'resume.pdf');
    const pdf = await page.pdf({path, format: 'A4', preferCSSPageSize: true, printBackground: true, tagged: true});
    const info = execFileSync('pdfinfo', ['-f', '1', '-l', '2', path], {encoding: 'utf8'});
    if (!/^Pages:\s+2\s*$/m.test(info) || info.match(/^Page\s+\d+ size:.*\(A4\)/gm)?.length !== 2) {
      throw new Error('简历 PDF 必须正好两页 A4');
    }
    const extract = (...flags) => execFileSync('pdftotext', [...flags, '-enc', 'UTF-8', path, '-'], {encoding: 'utf8'});
    checkText(pages, extract('-raw'));
    checkText(pages, extract(), '默认阅读顺序');
    return pdf;
  } finally {
    await browser.close();
    await rm(work, {recursive: true, force: true});
  }
}

export async function publishResume(siteDir, outDir, href, generate) {
  const resume = readResume(await readFile(join(outDir, 'resume/index.html'), 'utf8'), href);
  const file = 'files/feei-resume.pdf';
  const output = join(outDir, file);
  const stamp = join(siteDir, 'scripts/resume_pdf.sha256');
  if (!generate && (!existsSync(output) || !existsSync(stamp))) {
    throw new Error('缺少简历 PDF 或校验文件，请运行 npm run resume:pdf');
  }
  const pdf = generate ? await renderPdf(outDir, resume) : await readFile(output);
  const digest = createHash('sha256').update(JSON.stringify([href, resume.pages])).update(pdf).digest('hex');
  if (generate) {
    const source = join(siteDir, 'static', file);
    await mkdir(dirname(source), {recursive: true});
    await mkdir(dirname(output), {recursive: true});
    await writeFile(source, pdf);
    await writeFile(output, pdf);
    await writeFile(stamp, digest + '\n');
  } else if (digest !== (await readFile(stamp, 'utf8')).trim()) {
    throw new Error('简历原稿、样式或 PDF 已变化，请运行 npm run resume:pdf 并提交 PDF 及校验文件');
  }
  console.log('[resume] 两页正文与 PDF 版本校验通过');
}

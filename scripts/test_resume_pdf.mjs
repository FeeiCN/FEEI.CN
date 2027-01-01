import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdir, mkdtemp, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {checkText, publishResume, readResume} from './resume_pdf.mjs';

const href = '/files/feei-resume.pdf?v=123';
const html = `<link data-feei-sheet rel="preload" href="/assets/css/style.css">
  <a data-resume-pdf href="${href}">PDF</a><div data-resume>
    <section>经历<a class="hash-link">#</a><ul><li>3 年</li></ul></section>
    <section>成果</section>
  </div>`;

test('只取简历两页正文，拒绝旧链接、漏页和页外文字', () => {
  const {pages, styles} = readResume(html, href);
  assert.deepEqual(pages, ['经历3年', '成果']);
  assert.deepEqual(styles, ['/assets/css/style.css']);
  assert.throws(() => readResume(html, href + '4'), /PDF 链接/);
  assert.throws(() => readResume(html.replace('<section>成果</section>', ''), href), /两页/);
  assert.throws(() => readResume(html.replace('</div>', '附注</div>'), href), /两页/);
});

test('逐页比较正文，忽略换行和项目符号，保留数字、次序与空白页差异', () => {
  const {pages} = readResume(html, href);
  checkText(pages, '经历\n• 3 年\f成果\n\f');
  assert.throws(() => checkText(pages, '经历8年\f成果'), /第 1 页/);
  assert.throws(() => checkText(pages, '成果\f经历3年'), /第 1 页/);
  assert.throws(() => checkText(pages, '经历3年\f成果\f\f'), /页数/);
});

test('默认阅读顺序不能颠倒日期或交错相邻行的汉字', () => {
  const pages = ['支付宝2023.04至今', '参与设计推动落地'];
  checkText(pages, '支付宝 2023.04 至今\f参与设计\n推动落地\f', '默认阅读顺序');
  assert.throws(() => checkText(pages, '支付宝 至今 2023.04\f参与设计推动落地', '默认阅读顺序'), /默认阅读顺序.*第 1 页/);
  assert.throws(() => checkText(pages, '支付宝 2023.04 至今\f参推与动设落计地', '默认阅读顺序'), /默认阅读顺序.*第 2 页/);
});

test('普通构建无需浏览器，拒绝缺失、过期或被替换的附件', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'resume-test-'));
  t.after(() => rm(dir, {recursive: true, force: true}));
  for (const name of ['scripts', 'files', 'resume']) await mkdir(join(dir, name));
  const page = join(dir, 'resume/index.html');
  const file = join(dir, 'files/feei-resume.pdf');
  const validate = (url = href) => publishResume(dir, dir, url, false);
  await writeFile(page, html);
  await assert.rejects(validate(), /缺少/);
  const digest = createHash('sha256').update(JSON.stringify([href, ['经历3年', '成果']])).update('pdf').digest('hex');
  await writeFile(join(dir, 'scripts/resume_pdf.sha256'), digest);
  await writeFile(file, 'pdf');
  await validate();
  await writeFile(page, html.replace(href, href + '4'));
  await assert.rejects(validate(href + '4'), /resume:pdf/);
  await writeFile(page, html.replace('成果', '业绩'));
  await assert.rejects(validate(), /resume:pdf/);
  await writeFile(page, html);
  await writeFile(file, 'old pdf');
  await assert.rejects(validate(), /resume:pdf/);
});

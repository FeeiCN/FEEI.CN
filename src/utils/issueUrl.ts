export function issueUrl(title: string, pageUrl: string, selectedText = ''): string {
  const url = new URL('https://github.com/FeeiCN/FEEI.CN/issues/new');
  const quote = selectedText
    ? `引用原文：\n> ${selectedText.replace(/\n/g, '\n> ')}\n\n`
    : '';
  url.searchParams.set('title', `文章纠错：${title}`);
  url.searchParams.set('body', `文章链接：${pageUrl}\n\n${quote}问题描述：\n\n建议修改：\n`);
  return url.toString();
}

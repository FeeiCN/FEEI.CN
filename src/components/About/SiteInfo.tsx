import {Clipboard} from '@chakra-ui/react';

const fields = [
  ['名称', 'FEEI.CN'],
  ['链接', 'https://feei.cn/'],
  ['简介', '吴飞飞的个人知识站，持续记录网络安全、AI、长期主义与人生实践。'],
];

export default function SiteInfo() {
  return <Clipboard.Root value={fields.map(row => row.join('：')).join('\n')} className="friendLinksSiteInfo">
    {fields.map(([name, value]) => <div key={name}><span>{name}</span>{value}</div>)}
    <Clipboard.Trigger asChild>
      <button type="button" aria-live="polite">
        <Clipboard.Indicator copied="已复制">复制本站信息</Clipboard.Indicator>
      </button>
    </Clipboard.Trigger>
  </Clipboard.Root>;
}

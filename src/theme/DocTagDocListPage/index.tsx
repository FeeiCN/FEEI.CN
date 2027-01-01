import type {Props} from '@theme/DocTagDocListPage';
import Head from '@docusaurus/Head';
import Original from '@theme-original/DocTagDocListPage';

export default function DocTagDocListPage(props: Props) {
  const {tag} = props;
  return (
    <>
      {!tag.description && <Head><meta name="description" content={'查看吴飞飞标记为「' + tag.label + '」的文章及其摘要。'} /></Head>}
      <Original {...props} />
    </>
  );
}

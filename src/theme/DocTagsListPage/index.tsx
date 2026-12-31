import type {Props} from '@theme/DocTagsListPage';
import Head from '@docusaurus/Head';
import Original from '@theme-original/DocTagsListPage';

export default function DocTagsListPage(props: Props) {
  return (
    <>
      <Head><meta name="description" content="按标签浏览吴飞飞的文章，查看每个主题收录的篇目。" /></Head>
      <Original {...props} />
    </>
  );
}

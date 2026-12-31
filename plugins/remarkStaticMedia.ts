import {responsiveImage} from './responsiveImages';
import {staticAssetSrcSet, staticAssetUrl} from '../src/utils/staticAssets';

type Node = {
  type: string;
  name?: string;
  data?: {hProperties?: Record<string, unknown>};
  url?: string;
  value?: string;
  attributes?: Array<{name?: string; value?: unknown}>;
  children?: Node[];
};

const mediaElements = new Set(['img', 'video', 'audio', 'source', 'track', 'iframe', 'a']);

const historicalLinks = new Map([
  ['https://feei.cn/wp-content/uploads/2023/11/蚂蚁集团IDC-安全平行切面白皮书.pdf', '/publications/#安全平行切面数字时代的原生安全架构'],
  ['https://feei.cn/recruiting/', 'https://talent.antgroup.com/'],
]);

export default function remarkStaticMedia() {
  return (tree: Node) => {
    const visit = (node: Node) => {
      if (['image', 'imageReference', 'definition', 'link'].includes(node.type) && node.url) {
        node.url = staticAssetUrl(historicalLinks.get(node.url) ?? node.url);
        const image = node.type === 'image' && responsiveImage(node.url);
        if (image) {
          node.url = image.src;
          node.data ??= {};
          node.data.hProperties = {...node.data.hProperties, ...image.properties};
        }
      }
      if (mediaElements.has(node.name ?? '')) {
        for (const attribute of node.attributes ?? []) {
          if (typeof attribute.value !== 'string') continue;
          if (attribute.name === 'src' || attribute.name === 'poster' || (node.name === 'a' && attribute.name === 'href')) {
            attribute.value = staticAssetUrl(attribute.value);
          } else if (attribute.name?.toLowerCase() === 'srcset') {
            attribute.value = staticAssetSrcSet(attribute.value);
          }
        }
      }
      if (node.type === 'html' && node.value) {
        node.value = node.value.replace(/<(?:img|video|audio|source|track|iframe|a)\b[^>]*>/gi, (tag) => (
          tag.replace(/\b(src|poster|srcset|href)=(['"])([\s\S]*?)\2/gi, (_match, name: string, quote: string, url: string) => (
            `${name}=${quote}${name.toLowerCase() === 'srcset' ? staticAssetSrcSet(url) : staticAssetUrl(url)}${quote}`
          ))
        ));
      }
      node.children?.forEach(visit);
    };
    visit(tree);
  };
}

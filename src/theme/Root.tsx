import {ChakraProvider} from '@chakra-ui/react';
import {getFeeiSystem} from '@site/src/components/ui/system';
import {lazy, Suspense, useEffect, useState, type ReactNode} from 'react';
import {useLocation} from '@docusaurus/router';
import DeferredPlayer from '@site/src/components/GlobalMusicPlayer/DeferredPlayer';

const ImageLightbox = lazy(() => import('@site/src/components/ImageLightbox'));

function ArticleImages() {
  const {pathname} = useLocation();
  const [needed, setNeeded] = useState(false);
  useEffect(() => {
    if (needed) return;
    const content = document.querySelector('main');
    if (!content) return;
    const detect = () => {
      if (!content.querySelector('.markdown img, .dailyRecordPhotos img')) return;
      observer.disconnect();
      setNeeded(true);
    };
    const observer = new MutationObserver(detect);
    observer.observe(content, {subtree: true, childList: true});
    detect();
    return () => observer.disconnect();
  }, [pathname, needed]);
  return needed ? <Suspense fallback={null}><ImageLightbox /></Suspense> : null;
}

export default function Root({children}: {children: ReactNode}) {
  return (
    <ChakraProvider value={getFeeiSystem()}>
      {children}
      <DeferredPlayer />
      <ArticleImages />
    </ChakraProvider>
  );
}

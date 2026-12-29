import {ChakraProvider} from '@chakra-ui/react';
import {feeiSystem} from '@site/src/components/ui/system';
import type {ReactNode} from 'react';
import DeferredPlayer from '@site/src/components/GlobalMusicPlayer/DeferredPlayer';
import ImageLightbox from '@site/src/components/ImageLightbox';

export default function Root({children}: {children: ReactNode}) {
  return (
    <ChakraProvider value={feeiSystem}>
      {children}
      <DeferredPlayer />
      <ImageLightbox />
    </ChakraProvider>
  );
}

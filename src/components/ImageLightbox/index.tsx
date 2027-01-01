import {useLocation} from '@docusaurus/router';
import {useCallback, useEffect, useRef, useState} from 'react';
import type {TouchEvent} from 'react';
import type PhotoSwipeLightbox from 'photoswipe/lightbox';
import 'photoswipe/style.css';
import justifiedLayout from 'justified-layout';
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  CloseIcon,
} from '@site/src/components/ItsHoverIcon';

type LightboxImage = {
  src: string;
  alt: string;
  caption: string;
};

type ImageMetrics = {
  lightRatio: number;
  darkRatio: number;
  averageSaturation: number;
};

function imageFromElement(image: HTMLImageElement): LightboxImage {
  return {
    src: image.currentSrc || image.src,
    alt: image.alt || '',
    caption: image.dataset.caption || image.alt || '',
  };
}

function getImageMetrics(image: HTMLImageElement): ImageMetrics | null {
  const canvas = document.createElement('canvas');
  const size = 48;
  canvas.width = size;
  canvas.height = size;

  const context = canvas.getContext('2d', {willReadFrequently: true});
  if (!context) {
    return null;
  }

  try {
    context.drawImage(image, 0, 0, size, size);
    const pixels = context.getImageData(0, 0, size, size).data;
    let light = 0;
    let dark = 0;
    let saturation = 0;
    const total = size * size;

    for (let index = 0; index < pixels.length; index += 4) {
      const red = pixels[index];
      const green = pixels[index + 1];
      const blue = pixels[index + 2];
      const max = Math.max(red, green, blue);
      const min = Math.min(red, green, blue);
      const brightness = (red + green + blue) / 3;

      if (brightness > 235) {
        light += 1;
      }
      if (brightness < 45) {
        dark += 1;
      }
      saturation += max === 0 ? 0 : (max - min) / max;
    }

    return {
      lightRatio: light / total,
      darkRatio: dark / total,
      averageSaturation: saturation / total,
    };
  } catch {
    return null;
  }
}

function updateImageGroupType(group: Element) {
  if (!group.matches('p')) {
    return;
  }

  const images = Array.from(group.querySelectorAll(':scope > img, :scope > .markdownImageFrame > img'));
  if (images.length <= 1) {
    return;
  }

  const enough = Math.max(2, images.length / 2);
  const count = (className: string) => images.filter((item) => item.classList.contains(className)).length;

  group.classList.toggle('markdownImageGroup--posters', count('markdownImage--poster') >= enough);
  group.classList.toggle('markdownImageGroup--documents', count('markdownImage--document') >= enough);
  group.classList.toggle('markdownImageGroup--cards', count('markdownImage--card') >= enough);
  group.classList.toggle('markdownImageGroup--appSnapshots', count('markdownImage--appSnapshot') >= enough);
  group.classList.toggle('markdownImageGroup--wideScreenshots', count('markdownImage--wideScreenshot') >= enough);
}

// Store original image order per paragraph for resize recalculation
const justifiedImages = new WeakMap<HTMLElement, HTMLImageElement[]>();

function numberAttribute(element: HTMLElement, name: string): number | null {
  const value = Number(element.getAttribute(name));
  return Number.isFinite(value) && value > 0 ? value : null;
}

function applyFrameRatio(frame: HTMLElement, image: HTMLImageElement) {
  const width = numberAttribute(image, 'width') ?? image.naturalWidth;
  const height = numberAttribute(image, 'height') ?? image.naturalHeight;
  if (width > 0 && height > 0) {
    frame.style.setProperty('--markdown-image-aspect-ratio', `${width} / ${height}`);
  }
}

function imageFrame(image: HTMLImageElement): HTMLElement {
  const parent = image.parentElement;
  if (parent?.classList.contains('markdownImageFrame')) {
    applyFrameRatio(parent, image);
    return parent;
  }

  const frame = document.createElement('span');
  frame.className = 'markdownImageFrame markdownImageFrame--loading';
  image.before(frame);
  frame.appendChild(image);

  const skeleton = document.createElement('span');
  skeleton.className = 'markdownImageSkeleton';
  skeleton.setAttribute('aria-hidden', 'true');
  frame.prepend(skeleton);
  applyFrameRatio(frame, image);

  return frame;
}

function imageCaption(image: HTMLImageElement): string | undefined {
  const frame = image.closest('.markdownImageFrame');
  const container = frame ?? image;
  const blockCaption = image.closest('.markdownImageBlock')?.querySelector('.markdownImageCaption')?.textContent?.trim();
  const caption = blockCaption ?? container.parentElement?.nextElementSibling?.textContent?.trim();
  return caption && caption.length <= 80 ? caption : undefined;
}

function applyJustifiedLayout(paragraph: HTMLElement, images: HTMLImageElement[]) {
  const containerWidth = paragraph.offsetWidth;
  if (!containerWidth || images.length < 2) return;

  const dimensions = images.map((img) => {
    const width = parseInt(img.getAttribute('width') ?? '0') || img.naturalWidth || 4;
    const height = parseInt(img.getAttribute('height') ?? '0') || img.naturalHeight || 3;
    return {width, height};
  });

  if (dimensions.some(d => !d.width || !d.height)) return;

  const isMobile = containerWidth < 640;
  const spacing = isMobile ? 4 : 6;
  const singleRow = images.length <= 3;

  if (singleRow) {
    while (paragraph.firstChild) paragraph.removeChild(paragraph.firstChild);
    paragraph.dataset.justified = 'true';
    paragraph.style.display = 'flex';
    paragraph.style.flexDirection = 'row';
    paragraph.style.gap = `${spacing}px`;

    const ratioSum = dimensions.reduce((sum, item) => sum + item.width / item.height, 0);
    const rowHeight = Math.max(120, Math.min(320, (containerWidth - spacing * (images.length - 1)) / ratioSum));

    images.forEach((img, index) => {
      const frame = imageFrame(img);
      const width = rowHeight * (dimensions[index].width / dimensions[index].height);
      frame.style.cssText = `width:${width}px;height:${rowHeight}px;display:block;flex-shrink:1;border-radius:0.5rem;`;
      img.style.cssText = 'width:100%;height:100%;display:block;object-fit:cover;border-radius:0.5rem;';
      paragraph.appendChild(frame);
    });
    return;
  }

  const layout = justifiedLayout(dimensions, {
    containerWidth,
    targetRowHeight: isMobile ? 150 : 240,
    targetRowHeightTolerance: 0.2,
    boxSpacing: spacing,
    containerPadding: 0,
  });

  // Group boxes into rows by top position
  const rowMap = new Map<number, Array<{box: typeof layout.boxes[0]; img: HTMLImageElement}>>();
  layout.boxes.forEach((box, i) => {
    const rowKey = Math.round(box.top);
    if (!rowMap.has(rowKey)) rowMap.set(rowKey, []);
    rowMap.get(rowKey)!.push({box, img: images[i]});
  });

  // Rebuild paragraph with row structure
  while (paragraph.firstChild) paragraph.removeChild(paragraph.firstChild);
  paragraph.dataset.justified = 'true';
  paragraph.style.display = 'flex';
  paragraph.style.flexDirection = 'column';
  paragraph.style.gap = `${spacing}px`;

  for (const [, items] of [...rowMap.entries()].sort((a, b) => a[0] - b[0])) {
    const row = document.createElement('div');
    row.className = 'justifiedImageRow';
    row.style.display = 'flex';
    row.style.gap = `${spacing}px`;

    items.forEach(({box, img}) => {
      const frame = imageFrame(img);
      frame.style.cssText = `width:${box.width}px;height:${box.height}px;display:block;flex-shrink:0;border-radius:0.5rem;`;
      img.style.cssText = `width:${box.width}px;height:${box.height}px;display:block;object-fit:cover;flex-shrink:0;border-radius:0.5rem;`;
      row.appendChild(frame);
    });

    paragraph.appendChild(row);
  }
}

function refreshJustifiedParagraph(paragraph: HTMLElement) {
  const images = justifiedImages.get(paragraph);
  if (!images) return;
  applyJustifiedLayout(paragraph, images);
}

export default function ImageLightbox() {
  const {pathname} = useLocation();
  const [images, setImages] = useState<LightboxImage[]>([]);
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const [isZoomed, setIsZoomed] = useState(false);
  const touchStartX = useRef<number | null>(null);
  const touchStartY = useRef<number | null>(null);
  const photoSwipeRef = useRef<PhotoSwipeLightbox | null>(null);
  const isOpen = activeIndex !== null;
  const currentIndex = activeIndex ?? 0;
  const activeImage = isOpen ? images[currentIndex] : null;

  const openPhotoSwipe = useCallback(async (pageImages: HTMLImageElement[], targetIndex: number) => {
    const lightboxModule = await import('photoswipe/lightbox');
    let lightbox = photoSwipeRef.current;
    if (!lightbox) {
      lightbox = new lightboxModule.default({
        bgOpacity: 0.9,
        showHideAnimationType: 'zoom',
        loop: false,
        preload: [1, 2],
        wheelToZoom: true,
        mouseMovePan: true,
        pinchToClose: true,
        closeOnVerticalDrag: true,
        initialZoomLevel: 'fit',
        secondaryZoomLevel: 1.25,
        maxZoomLevel: 2.5,
        padding: {top: 24, bottom: 24, left: 24, right: 24},
        indexIndicatorSep: ' / ',
        closeTitle: '关闭',
        zoomTitle: '缩放',
        arrowPrevTitle: '上一张',
        arrowNextTitle: '下一张',
        pswpModule: () => import('photoswipe'),
      });
      lightbox.on('uiRegister', () => {
        lightbox?.pswp?.ui?.registerElement({
          name: 'capture-time',
          appendTo: 'root',
          onInit(element, gallery) {
            const update = () => {
              const image = gallery.currSlide?.data.element;
              const caption = image?.closest('.dailyRecordPhotos') && image.dataset.caption;
              element.textContent = caption || '';
              element.hidden = !caption;
            };
            gallery.on('change', update);
            update();
          },
        });
      });
      lightbox.init();
      photoSwipeRef.current = lightbox;
    }

    const slides = pageImages.map((image) => ({
      element: image,
      src: image.dataset.original || image.currentSrc || image.src,
      width: (image.dataset.original && numberAttribute(image, 'width')) || image.naturalWidth || image.width,
      height: (image.dataset.original && numberAttribute(image, 'height')) || image.naturalHeight || image.height,
      msrc: image.currentSrc || image.src,
      alt: image.dataset.photoLabel || image.alt || '',
    }));
    lightbox.loadAndOpen(targetIndex, slides);
  }, []);

  const close = useCallback(() => {
    setActiveIndex(null);
  }, []);

  const showPrevious = useCallback(() => {
    setActiveIndex((currentIndex) => {
      if (currentIndex === null || images.length === 0) {
        return currentIndex;
      }
      return (currentIndex - 1 + images.length) % images.length;
    });
    setIsZoomed(false);
  }, [images.length]);

  const showNext = useCallback(() => {
    setActiveIndex((currentIndex) => {
      if (currentIndex === null || images.length === 0) {
        return currentIndex;
      }
      return (currentIndex + 1) % images.length;
    });
    setIsZoomed(false);
  }, [images.length]);

  useEffect(() => {
    function enhanceImage(image: HTMLImageElement) {
      if (image.closest('.dailyRecordPhotos, button, [role="button"]')) {
        return;
      }
      if (image.dataset.lightboxEnhanced === 'true') {
        return;
      }
      image.dataset.lightboxEnhanced = 'true';
      const caption = imageCaption(image);
      const frame = imageFrame(image);
      image.classList.add('markdownImage--loading');
      const markdownRoot = image.closest('.markdown');
      const firstImage = markdownRoot?.querySelector<HTMLImageElement>('img') === image;
      image.loading = firstImage ? 'eager' : 'lazy';
      image.decoding = 'async';
      if (firstImage) {
        image.fetchPriority = 'high';
      }

      if (caption) {
        image.dataset.caption = caption;
      }

      function classifyLoadedImage() {
        const width = image.naturalWidth;
        const height = image.naturalHeight;
        if (!width || !height) {
          return;
        }

        if (!image.closest('a, [role="link"]') && width > 48 && height > 48) {
          image.tabIndex = 0;
          image.setAttribute('role', 'button');
          image.setAttribute('aria-label', image.alt ? '放大图片，' + image.alt : '放大图片');
        }
        const aspectRatio = width / height;
        const metrics = getImageMetrics(image);
        const lightRatio = metrics?.lightRatio ?? 0;
        const darkRatio = metrics?.darkRatio ?? 0;
        const averageSaturation = metrics?.averageSaturation ?? 1;
        const isPortrait = aspectRatio < 0.9;
        const isTallPortrait = aspectRatio < 0.68;

        const looksLikeDocument =
          isPortrait && lightRatio > 0.42 && darkRatio < 0.18 && averageSaturation < 0.24;
        const looksLikeDataCard =
          isTallPortrait && !looksLikeDocument && (darkRatio > 0.28 || averageSaturation < 0.32);
        const looksLikePoster = aspectRatio < 0.82 && !looksLikeDataCard && !looksLikeDocument;
        const looksLikeWideScreenshot =
          aspectRatio > 1.75 ||
          (aspectRatio > 1.55 && (darkRatio > 0.24 || lightRatio > 0.3 || averageSaturation < 0.34));
        const looksLikeAppSnapshot =
          !looksLikeDocument &&
          !looksLikeDataCard &&
          !looksLikePoster &&
          !looksLikeWideScreenshot &&
          aspectRatio >= 0.75 &&
          aspectRatio <= 1.8 &&
          (lightRatio > 0.3 || darkRatio > 0.3 || averageSaturation < 0.3);
        const looksLikeScreenshot =
          looksLikeDocument ||
          looksLikeDataCard ||
          looksLikeAppSnapshot ||
          looksLikeWideScreenshot;

        image.classList.toggle('markdownImage--screenshot', looksLikeScreenshot);
        image.classList.toggle('markdownImage--wideScreenshot', looksLikeWideScreenshot);
        image.classList.toggle('markdownImage--document', looksLikeDocument);
        image.classList.toggle('markdownImage--card', looksLikeDataCard);
        image.classList.toggle('markdownImage--appSnapshot', looksLikeAppSnapshot);
        image.classList.toggle('markdownImage--poster', looksLikePoster && !looksLikeScreenshot);
        image.classList.toggle(
          'markdownImage--photo',
          !looksLikeScreenshot && !looksLikePoster && !looksLikeDataCard && !looksLikeAppSnapshot,
        );

        const group = image.closest('p');
        if (group) {
          updateImageGroupType(group);
        }
      }

      function markLoaded() {
        applyFrameRatio(frame, image);
        frame.classList.remove('markdownImageFrame--loading', 'markdownImageFrame--error');
        frame.classList.add('markdownImageFrame--loaded');
        image.classList.remove('markdownImage--loading', 'markdownImage--error');
        image.classList.add('markdownImage--loaded');
        classifyLoadedImage();
      }

      function markError() {
        if (image.srcset && image.dataset.original) {
          image.removeAttribute('srcset');
          image.src = image.dataset.original;
          return;
        }
        frame.classList.remove('markdownImageFrame--loading');
        frame.classList.add('markdownImageFrame--error');
        image.classList.remove('markdownImage--loading');
        image.classList.add('markdownImage--error');
      }

      image.addEventListener('load', markLoaded);
      image.addEventListener('error', markError);

      if (image.complete && image.naturalWidth > 0) {
        markLoaded();
      } else if (image.complete) {
        markError();
      }
    }

    const pending = new Set<HTMLImageElement>();
    let frameId: number | undefined;
    let resizeTimer: ReturnType<typeof setTimeout>;
    const resizeObserver = new ResizeObserver(() => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        document.querySelectorAll<HTMLElement>('.markdown p[data-justified]').forEach(refreshJustifiedParagraph);
      }, 150);
    });

    function flushImages() {
      frameId = undefined;
      const paragraphs = new Set<HTMLElement>();
      for (const image of pending) {
        const root = image.closest('.markdown');
        if (!root || !image.isConnected) continue;
        resizeObserver.observe(root);
        enhanceImage(image);
        const paragraph = image.closest('p');
        if (paragraph && !paragraph.dataset.justified) paragraphs.add(paragraph);
      }
      pending.clear();
      for (const paragraph of paragraphs) {
        const images = Array.from(paragraph.querySelectorAll<HTMLImageElement>(':scope > img, :scope > .markdownImageFrame > img'));
        if (images.length > 1) {
          paragraph.dataset.imageCount = String(images.length);
          justifiedImages.set(paragraph, images);
          applyJustifiedLayout(paragraph, images);
          updateImageGroupType(paragraph);
        }
      }
    }

    function queueImage(image: HTMLImageElement) {
      if (!image.dataset.lightboxEnhanced && image.closest('.markdown')) pending.add(image);
    }

    const observer = new MutationObserver(records => {
      for (const record of records) {
        record.addedNodes.forEach(node => {
          if (node instanceof HTMLImageElement) queueImage(node);
          else if (node instanceof Element) node.querySelectorAll('img').forEach(queueImage);
        });
      }
      if (pending.size && frameId === undefined) frameId = requestAnimationFrame(flushImages);
    });
    let wrapper: Element | null = null;
    function bindContent() {
      const next = document.querySelector('.main-wrapper');
      if (wrapper === next) return;
      observer.disconnect();
      resizeObserver.disconnect();
      pending.clear();
      wrapper = next;
      if (!wrapper) return;
      wrapper.querySelectorAll<HTMLImageElement>('.markdown img').forEach(image => pending.add(image));
      flushImages();
      observer.observe(wrapper, {childList: true, subtree: true});
    }

    const layoutObserver = new MutationObserver(bindContent);
    const site = document.getElementById('__docusaurus');
    if (site) layoutObserver.observe(site, {childList: true});
    bindContent();

    function handleClick(event: MouseEvent) {
      const target = event.target;
      if (!(target instanceof Element)) {
        return;
      }

      const frame = target.closest<HTMLElement>('.markdownImageFrame, .dailyRecordOpenPhoto');
      const container = frame?.closest('.dailyRecordMediaFrame') ?? frame;
      const image = target instanceof HTMLImageElement ? target : container?.querySelector<HTMLImageElement>('img');
      if (!image || image.parentElement?.closest('a, button, [role="button"]')) {
        return;
      }

      if (frame?.classList.contains('markdownImageFrame--error')) {
        event.preventDefault();
        frame.classList.remove('markdownImageFrame--error');
        frame.classList.add('markdownImageFrame--loading');
        image.classList.remove('markdownImage--error');
        image.classList.add('markdownImage--loading');
        const source = image.currentSrc || image.src;
        const url = new URL(source, window.location.href);
        url.searchParams.set('retry', String(Date.now()));
        if (image.srcset) image.removeAttribute('srcset');
        image.src = url.toString();
        return;
      }

      const markdownRoot = image.closest('.markdown');
      if (!markdownRoot) {
        return;
      }

      const pageImages = Array.from(markdownRoot.querySelectorAll('img')).filter(
        (image) => image.closest('.dailyRecordMediaFrame')
          ? !image.closest('.dailyRecordMediaFrame--error')
          : !image.parentElement?.closest('a, button, [role="button"]') && image.width > 48 && image.height > 48,
      );
      const targetIndex = pageImages.indexOf(image);
      if (targetIndex < 0) {
        return;
      }

      event.preventDefault();
      void openPhotoSwipe(pageImages, targetIndex);
    }

    function activateImage(event: KeyboardEvent) {
      const image = event.target;
      if (!(image instanceof HTMLImageElement) || !image.matches('.markdown img[data-lightbox-enhanced][role="button"]')) return;
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        if (!event.repeat) image.click();
      }
    }
    document.addEventListener('keydown', activateImage);
    document.addEventListener('click', handleClick);
    return () => {
      observer.disconnect();
      layoutObserver.disconnect();
      if (frameId !== undefined) cancelAnimationFrame(frameId);
      resizeObserver.disconnect();
      clearTimeout(resizeTimer);
      document.removeEventListener('keydown', activateImage);
      document.removeEventListener('click', handleClick);
      photoSwipeRef.current?.destroy();
      photoSwipeRef.current = null;
    };
  }, [openPhotoSwipe, pathname]);

  useEffect(() => {
    if (!isOpen) {
      return;
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        close();
      }
      if (event.key === 'ArrowLeft') {
        showPrevious();
      }
      if (event.key === 'ArrowRight') {
        showNext();
      }
    }

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [close, isOpen, showNext, showPrevious]);

  if (!activeImage) {
    return null;
  }

  const hasMultipleImages = images.length > 1;
  const imageClassName = `imageLightbox__image${isZoomed ? ' imageLightbox__image--zoomed' : ''}`;

  function handleTouchStart(event: TouchEvent) {
    const touch = event.touches[0];
    touchStartX.current = touch.clientX;
    touchStartY.current = touch.clientY;
  }

  function handleTouchEnd(event: TouchEvent) {
    if (touchStartX.current === null || touchStartY.current === null) {
      return;
    }

    const touch = event.changedTouches[0];
    const deltaX = touch.clientX - touchStartX.current;
    const deltaY = touch.clientY - touchStartY.current;
    touchStartX.current = null;
    touchStartY.current = null;

    if (Math.abs(deltaX) < 48 || Math.abs(deltaX) < Math.abs(deltaY) * 1.2) {
      return;
    }

    if (deltaX > 0) {
      showPrevious();
    } else {
      showNext();
    }
  }

  return (
    <div
      className="imageLightbox"
      role="dialog"
      aria-modal="true"
      aria-label="图片预览"
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
      onClick={close}>
      <button className="imageLightbox__close" type="button" aria-label="关闭图片预览" onClick={close}>
        <CloseIcon size={22} />
      </button>

      {hasMultipleImages && (
        <button
          className="imageLightbox__nav imageLightbox__nav--previous"
          type="button"
          aria-label="上一张图片"
          onClick={(event) => {
            event.stopPropagation();
            showPrevious();
          }}>
          <ChevronLeftIcon size={30} />
        </button>
      )}

      <div className="imageLightbox__stage">
        <img
          className={imageClassName}
          src={activeImage.src}
          alt={activeImage.alt}
          onDoubleClick={(event) => {
            event.stopPropagation();
            setIsZoomed((value) => !value);
          }}
          onClick={(event) => event.stopPropagation()}
        />
      </div>

      {hasMultipleImages && (
        <button
          className="imageLightbox__nav imageLightbox__nav--next"
          type="button"
          aria-label="下一张图片"
          onClick={(event) => {
            event.stopPropagation();
            showNext();
          }}>
          <ChevronRightIcon size={30} />
        </button>
      )}

      {hasMultipleImages && (
        <div className="imageLightbox__counter">
          {currentIndex + 1} / {images.length}
        </div>
      )}

      {activeImage.caption && <div className="imageLightbox__caption">{activeImage.caption}</div>}
    </div>
  );
}

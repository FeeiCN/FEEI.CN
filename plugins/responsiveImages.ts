import {createHash} from 'node:crypto';
import {staticAssetUrl, STATIC_ASSET_ORIGIN} from '../src/utils/staticAssets';

const prepared: Record<string, {id: string; width: number; height: number; widths: number[]}> =
  require('../static/img/responsive/manifest.json');

const originals: Record<string, [number, number]> = require('./mediaDimensions.json');

// Only images with published WebP variants belong here.
const dimensions: Record<string, [number, number]> = {
  '/media/01-关于/life-certainty-bad.png': [1672, 941],
  '/media/01-关于/life-certainty-goal.png': [1672, 941],
  '/media/01-关于/life-certainty.png': [1672, 941],
  '/media/202606首尔/01-bbq-table-side-dishes.png': [1280, 960],
  '/media/202606首尔/03-namsan-tower-locks.png': [1280, 854],
  '/media/202606首尔/04-ewha-grand-steps.png': [960, 1280],
  '/media/202606首尔/06-dongdo-han-river-sunset.png': [1280, 960],
  '/media/202606首尔/07-cu-ramen-machine.png': [960, 1280],
  '/media/202606首尔/08-rain-street.png': [960, 1280],
  '/media/202606首尔/11-myeongdong-portrait.png': [1280, 720],
  '/media/202606首尔/almond-store-interior.png': [960, 1280],
  '/media/202606首尔/bbq-eggs-on-grill.png': [1280, 960],
  '/media/202606首尔/bukchon-rooftops.png': [1280, 960],
  '/media/202606首尔/bukchon-tiled-roof.png': [960, 1280],
  '/media/202606首尔/campus-trees-blue-sky.png': [1280, 960],
  '/media/202606首尔/cu-ramen-machine-alt.png': [960, 1280],
  '/media/202606首尔/delaffe-ice-coffee.png': [960, 1280],
  '/media/202606首尔/emart24-store.png': [1280, 720],
  '/media/202606首尔/ewha-steps-couple-2.png': [1280, 960],
  '/media/202606首尔/ewha-steps-detail-13.png': [960, 1280],
  '/media/202606首尔/ewha-steps-overhead.png': [1280, 960],
  '/media/202606首尔/fried-chicken-box.png': [1280, 960],
  '/media/202606首尔/gwangjang-market.png': [960, 1280],
  '/media/202606首尔/gyeongbokgung-cheongnu-1.png': [960, 1280],
  '/media/202606首尔/gyeongbokgung-cheongnu-2.png': [1280, 960],
  '/media/202606首尔/gyeongbokgung-couple-reddoor.png': [854, 1280],
  '/media/202606首尔/gyeongbokgung-geunjeongjeon-interior.png': [1280, 960],
  '/media/202606首尔/gyeongbokgung-geunjeongjeon.png': [960, 1280],
  '/media/202606首尔/gyeongbokgung-jagyeongjeon-window.png': [1280, 960],
  '/media/202606首尔/han-river-boat-sunset-4.png': [1280, 960],
  '/media/202606首尔/han-river-bridge-1.png': [960, 1280],
  '/media/202606首尔/han-river-bridge-pillars.png': [964, 1280],
  '/media/202606首尔/han-river-bridge-sunset.png': [960, 1280],
  '/media/202606首尔/han-river-bridge-traffic.png': [960, 1280],
  '/media/202606首尔/han-river-heron.png': [964, 1280],
  '/media/202606首尔/han-river-kayak-rentals.png': [960, 1280],
  '/media/202606首尔/han-river-lotte-tower.png': [960, 1280],
  '/media/202606首尔/han-river-magpie.png': [964, 1280],
  '/media/202606首尔/han-river-paddle-boats.png': [960, 1280],
  '/media/202606首尔/han-river-sailboat.png': [1280, 960],
  '/media/202606首尔/han-river-sparrow.png': [1280, 960],
  '/media/202606首尔/han-river-swan-sunset-1.png': [960, 1280],
  '/media/202606首尔/han-river-wildflowers.png': [960, 1280],
  '/media/202606首尔/han-river-windsurfers.png': [1280, 960],
  '/media/202606首尔/hanok-bamboo-shadow.png': [960, 1280],
  '/media/202606首尔/hanok-cafe-window-sit.png': [1280, 960],
  '/media/202606首尔/hanok-in-mountains.png': [1280, 960],
  '/media/202606首尔/hanok-wooden-door.png': [1280, 960],
  '/media/202606首尔/highway-to-seoul.png': [960, 1280],
  '/media/202606首尔/hillside-path-walking-2.png': [1280, 960],
  '/media/202606首尔/hillside-stairs-5.png': [1280, 960],
  '/media/202606首尔/hillside-stairs-6.png': [1280, 960],
  '/media/202606首尔/hongdae-night-street.png': [960, 1280],
  '/media/202606首尔/hyundai-staria-interior.png': [1280, 960],
  '/media/202606首尔/itaewon-chicken-street.png': [960, 1280],
  '/media/202606首尔/kimbap-meal-table.png': [1280, 960],
  '/media/202606首尔/london-bagel-museum.png': [960, 1280],
  '/media/202606首尔/myeongdong-duty-free.png': [1280, 960],
  '/media/202606首尔/myeongdong-kpop-store.png': [960, 1280],
  '/media/202606首尔/myeongdong-main-street-walking.png': [960, 1280],
  '/media/202606首尔/myeongdong-street-food.png': [1280, 960],
  '/media/202606首尔/namsan-bridge-hilltop.png': [960, 1280],
  '/media/202606首尔/namsan-lock-couple.png': [960, 1280],
  '/media/202606首尔/namsan-lock-wall-selfie.png': [1280, 960],
  '/media/202606首尔/namsan-locks-couple.png': [854, 1280],
  '/media/202606首尔/namsan-lotte-from-tower.png': [1280, 960],
  '/media/202606首尔/namsan-selfie-blue.png': [1280, 960],
  '/media/202606首尔/namsan-tower-base.png': [960, 1280],
  '/media/202606首尔/namsan-tower-from-trail.png': [1280, 960],
  '/media/202606首尔/namsan-tower-hillside.png': [960, 1280],
  '/media/202606首尔/namsan-tower-selfie.png': [854, 1280],
  '/media/202606首尔/namsan-tower-trail.png': [960, 1280],
  '/media/202606首尔/namsan-view-hazy.png': [1280, 721],
  '/media/202606首尔/namsan-view-mountains.png': [1280, 721],
  '/media/202606首尔/pajeon-pancake.png': [1280, 960],
  '/media/202606首尔/pizza-box.png': [720, 1280],
  '/media/202606首尔/rain-black-car.png': [960, 1280],
  '/media/202606首尔/rain-umbrella.png': [960, 1280],
  '/media/202606首尔/seongsu-popup-queue.png': [960, 1280],
  '/media/202606首尔/seongsu-repertory-sign.png': [960, 1280],
  '/media/202606首尔/seongsu-street.png': [960, 1280],
  '/media/202606首尔/seoul-city-from-hilltop.png': [1280, 960],
  '/media/202606首尔/seoul-outdoor-elevator.png': [960, 1280],
  '/media/202606首尔/seoul-paris-baguette-street.png': [960, 1280],
  '/media/202606首尔/seoul-park-fence.png': [1280, 960],
  '/media/202606首尔/seoul-park-greenery.png': [1280, 960],
  '/media/202606首尔/seoul-red-bus-street.png': [960, 1280],
  '/media/202606首尔/seoul-residential.png': [960, 1280],
  '/media/202606首尔/seoul-school-zone.png': [960, 1280],
  '/media/202606首尔/seoul-tall-building-view.png': [1280, 854],
  '/media/202606首尔/seoul-traffic-street.png': [960, 1280],
  '/media/202606首尔/sinchon-area-street.png': [1280, 960],
  '/media/202606首尔/sinchon-born-standout.png': [1280, 960],
  '/media/202606首尔/sinchon-mural.png': [1280, 960],
  '/media/202606首尔/sinchon-red-cat.png': [1280, 960],
  '/media/202606首尔/spicy-octopus.png': [1280, 960],
  '/media/202606首尔/yonsei-area-chapel-1.png': [1280, 960],
  '/media/annual-review-for-2025/IMG_8708.webp': [2304, 1728],
  '/media/annual-review-for-2025/The-Wild-Robot.webp': [3158, 5000],
};

export function originalSize(src: string) {
  const prefix = 'data:image/png;base64,';
  if (src.startsWith(prefix)) {
    const header = Buffer.from(src.slice(prefix.length, prefix.length + 32), 'base64');
    if (header.length !== 24 || header.toString('hex', 0, 8) !== '89504e470d0a1a0a' ||
        header.toString('ascii', 12, 16) !== 'IHDR') return;
    const width = header.readUInt32BE(16);
    const height = header.readUInt32BE(20);
    return width && height ? {width, height} : undefined;
  }
  if (!src.startsWith(STATIC_ASSET_ORIGIN + '/media/')) return;
  const key = createHash('sha256').update(new URL(src).pathname).digest('hex').slice(0, 16);
  const size = originals[key];
  if (size) return {width: size[0], height: size[1]};
}

export function responsiveImage(src: string) {
  if (!src.startsWith(STATIC_ASSET_ORIGIN + '/media/')) return;
  const path = src.slice(STATIC_ASSET_ORIGIN.length);
  const item = prepared[path];
  if (item) {
    const {width, height, id, widths} = item;
    const variants = widths.map(w => staticAssetUrl('/img/responsive/' + id + '-' + w + '.webp') + ' ' + w + 'w');
    return {src, properties: {
      width, height, srcSet: [...variants, src + ' ' + width + 'w'].join(', '),
      sizes: 'auto, (max-width: 800px) 100vw, 760px', 'data-original': src,
    }};
  }
  const size = dimensions[path];
  if (!size) return;
  const [width, height] = size;
  const maxWidth = Math.min(width, 1440);
  const variant = (w: number) => staticAssetUrl(path.replace(/\.\w+$/, '.w' + w + '.webp'));
  return {
    src: variant(maxWidth),
    properties: {
      width, height,
      srcSet: variant(480) + ' 480w, ' + variant(maxWidth) + ' ' + maxWidth + 'w',
      sizes: 'auto, (max-width: 800px) 100vw, 760px',
      'data-original': src,
    },
  };
}

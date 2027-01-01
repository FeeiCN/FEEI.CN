import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import createJiti from 'jiti';

const siteDir = path.resolve(import.meta.dirname, '..');
const jiti = createJiti(import.meta.url);
const {staticAssetUrl, staticAssetSrcSet, dailyPhotoSrcSet} = jiti(path.join(siteDir, 'src/utils/staticAssets.ts'));
const remarkStaticMedia = jiti(path.join(siteDir, 'plugins/remarkStaticMedia.ts')).default;
const {siteMusicGroups, playlistGroupFromManifest, babyMusicManifestUrl} = jiti(path.join(siteDir, 'src/components/GlobalMusicPlayer/playlist.ts'));

test('static media uses the production origin from nested pages without double encoding', () => {
  for (const value of ['/media/图片.webp', 'music/歌曲.mp3', 'static/img/logo.svg', '../static/media/video.mp4']) {
    const url = staticAssetUrl(value);
    assert.equal(new URL(url).origin, 'https://feei.cn');
    assert.equal(staticAssetUrl(url), url);
  }
  assert.equal(staticAssetUrl('/media/a%20b.webp?v=2#photo'), 'https://feei.cn/media/a%20b.webp?v=2#photo');
});

test('external URLs, browser media, bundled assets and document routes stay intact', () => {
  for (const value of ['https://example.com/image.png', '//cdn.example.com/video.mp4', 'data:image/png;base64,AAAA', 'blob:https://feei.cn/id', '/assets/images/hash.png', '/security-threats', undefined]) {
    assert.equal(staticAssetUrl(value), value);
  }
});

test('responsive images retain descriptors and embedded data', () => {
  assert.equal(staticAssetSrcSet(' /media/a.webp 1x, /media/b.webp 2x'), ' https://feei.cn/media/a.webp 1x, https://feei.cn/media/b.webp 2x');
  assert.equal(staticAssetSrcSet('data:image/png;base64,AAAA 1x, /media/b.webp 2x'), 'data:image/png;base64,AAAA 1x, https://feei.cn/media/b.webp 2x');
});

test('monthly photo candidates keep originals for zoom and never upscale small files', () => {
  const stem = 'https://feei.cn/media/2027/01/202701010001-2';
  assert.equal(dailyPhotoSrcSet(stem + '.webp', 2048),
    [360, 720, 1440].map(w => stem + '-w' + w + '.webp ' + w + 'w').join(', '));
  assert.equal(dailyPhotoSrcSet(stem + '.webp', 720), stem + '-w360.webp 360w, ' + stem + '.webp 720w');
  assert.equal(dailyPhotoSrcSet(stem + '.webp', 360), undefined);
  for (const src of [stem + '-poster.webp', stem + '.mp4', stem + '.webp?x', stem.replace('feei.cn', 'example.com') + '.webp']) {
    assert.equal(dailyPhotoSrcSet(src, 1920), undefined);
  }
});

test('Markdown media is rewritten before Docusaurus imports local static files', () => {
  const tree = {type: 'root', children: [
    {type: 'image', url: '/media/article/photo.webp'},
    {type: 'definition', identifier: 'photo', url: '/img/logo.svg'},
    {type: 'mdxJsxFlowElement', name: 'video', attributes: [{name: 'src', value: '/media/movie.mp4'}, {name: 'poster', value: '/media/poster.webp'}]},
    {type: 'html', value: '<audio controls src="/music/sample.mp3"></audio>'},
    {type: 'code', value: '<img src="/media/example.webp">'},
    {type: 'link', url: '/security-threats'},
  ]};
  remarkStaticMedia()(tree);
  assert.equal(tree.children[0].url, 'https://feei.cn/media/article/photo.webp');
  assert.equal(tree.children[1].url, 'https://feei.cn/img/logo.svg');
  assert.deepEqual(tree.children[2].attributes.map(item => item.value), ['https://feei.cn/media/movie.mp4', 'https://feei.cn/media/poster.webp']);
  assert.match(tree.children[3].value, /src="https:\/\/feei.cn\/music\/sample.mp3"/);
  assert.equal(tree.children[4].value, '<img src="/media/example.webp">');
  assert.equal(tree.children[5].url, '/security-threats');
});

test('all registered music, covers, lyrics and manifest tracks use absolute URLs', () => {
  for (const track of siteMusicGroups.flatMap(group => group.tracks)) {
    for (const key of ['url', 'cover', 'lrc']) {
      if (typeof track[key] === 'string') assert.ok(track[key].startsWith('https://feei.cn/music/'), `${key}: ${track[key]}`);
    }
  }
  const group = playlistGroupFromManifest({id: 'test', label: 'test', tracks: [{title: 'test', artist: 'test', source_url: '', local_path: 'static/music/宝宝/歌曲.mp3'}]});
  assert.equal(group.tracks[0].url, 'https://feei.cn/music/%E5%AE%9D%E5%AE%9D/%E6%AD%8C%E6%9B%B2.mp3');
});

test('music metadata bypasses cached responses from before CORS was enabled', () => {
  const version = new URL(babyMusicManifestUrl).searchParams.get('v');
  assert.ok(version);
  const lyrics = siteMusicGroups.flatMap(group => group.tracks).filter(track => typeof track.lrc === 'string');
  assert.ok(lyrics.length > 0);
  assert.ok(lyrics.every(track => new URL(track.lrc).searchParams.get('v') === version));
});

test('published image sizes are selected without losing the original or existing attributes', () => {
  const photo = {type: 'image', url: '/media/202606首尔/highway-to-seoul.png', data: {hProperties: {title: '首尔'}}};
  const regular = {type: 'image', url: '/media/other.png'};
  const link = {type: 'link', url: photo.url};
  remarkStaticMedia()({type: 'root', children: [photo, regular, link]});
  assert.equal(photo.url, 'https://feei.cn/media/202606首尔/highway-to-seoul.w960.webp');
  const props = photo.data.hProperties;
  assert.equal(props['data-original'], 'https://feei.cn/media/202606首尔/highway-to-seoul.png');
  assert.equal(props.title, '首尔');
  assert.equal(props.srcSet, photo.url.replace('w960', 'w480') + ' 480w, ' + photo.url + ' 960w');
  assert.deepEqual([props.width, props.height], [960, 1280]);
  assert.equal(link.url, props['data-original']);
  assert.equal(regular.url, 'https://feei.cn/media/other.png');
  assert.equal(regular.data, undefined);
});

test('preallocate unscaled originals and embedded PNGs without overriding deliberate sizes', () => {
  const url = '/media/a-security-engineer-2019/awareness.jpeg';
  const data = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAyAAAAJY';
  const nodes = [
    {type: 'image', url},
    {type: 'image', url: data},
    {type: 'mdxJsxTextElement', name: 'img', attributes: [{name: 'src', value: data}]},
    {type: 'mdxJsxTextElement', name: 'img', attributes: [{name: 'src', value: url}, {name: 'width', value: '40'}]},
    {type: 'image', url: 'data:image/png;base64,iVBORw0KGgoAAA=='},
    {type: 'html', value: '<img alt="示意" src="' + data + '">'},
    {type: 'mdxJsxFlowElement', name: 'Image', attributes: [{name: 'src', value: url}]},
  ];
  remarkStaticMedia()({type: 'root', children: nodes});
  assert.equal(nodes[0].url, 'https://feei.cn' + url);
  assert.deepEqual(nodes[0].data.hProperties, {width: 1024, height: 768});
  assert.deepEqual(nodes[1].data.hProperties, {width: 800, height: 600});
  assert.deepEqual(nodes[2].attributes.map(attr => attr.value), [data, '800', '600']);
  assert.deepEqual(nodes[3].attributes.map(attr => attr.value), ['https://feei.cn' + url, '40']);
  assert.equal(nodes[4].data, undefined);
  assert.equal(nodes[5].value, '<img width="800" height="600" alt="示意" src="' + data + '">');
  assert.deepEqual(nodes[6].attributes.map(attr => attr.value), ['https://feei.cn' + url, '1024', '768']);
});

test('embedded PDF and its download bypass page URL normalization', () => {
  const nodes = [['iframe', 'src'], ['a', 'href']].map(([name, attr]) => ({
    type: 'mdxJsxFlowElement', name, attributes: [{name: attr, value: '/media/files/slides.pdf'}],
  }));
  const link = {type: 'mdxJsxTextElement', name: 'a', attributes: [{name: 'href', value: '/about/'}]};
  remarkStaticMedia()({type: 'root', children: [...nodes, link]});
  for (const item of nodes) assert.equal(item.attributes[0].value, 'https://feei.cn/media/files/slides.pdf');
  const html = {type: 'html', value: '<iframe src="/media/files/slides.pdf"></iframe><a href="/media/files/slides.pdf">下载</a>'};
  remarkStaticMedia()(html);
  assert.equal(html.value, '<iframe src="https://feei.cn/media/files/slides.pdf"></iframe><a href="https://feei.cn/media/files/slides.pdf">下载</a>');
  assert.equal(link.attributes[0].value, '/about/');
});

test('historical links are updated without modifying code samples', () => {
  const url = 'https://feei.cn/recruiting/';
  const link = {type: 'link', url};
  const sample = {type: 'code', value: url};
  remarkStaticMedia()({type: 'root', children: [link, sample]});
  assert.equal(link.url, 'https://talent.antgroup.com/');
  assert.equal(sample.value, url);
});

test('large inline PNGs are emitted once by the client and use the same SSR address', () => {
  const compile = jiti(path.join(siteDir, 'scripts/inline_png_loader.cjs'));
  const files = [];
  const bytes = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.alloc(4200)]);
  const url = 'data:image/png;base64,' + bytes.toString('base64');
  const source = 'img({src: "' + url + '", alt: "' + url + '"})';
  const run = (input, isServer) => compile.call({getOptions: () => ({isServer}), emitFile: (...args) => files.push(args)}, input);
  const js = run(source, false);
  assert.equal(run(source, true), js);
  assert.equal(files.length, 1);
  assert.match(files[0][0], /^assets\/images\/inline-[a-f0-9]{24}\.png$/);
  assert.deepEqual(files[0][1], bytes);
  assert.equal(js, source.replace(url, '/' + files[0][0]));
  const small = source.replace(url, 'data:image/png;base64,iVBORw0KGgoAAA==');
  assert.equal(run(small, false), small);
});

test('Markdown file images use a small inline budget without changing unrelated modules', () => {
  const compile = jiti(path.join(siteDir, 'scripts/inline_png_loader.cjs'));
  const request = '!/node_modules/url-loader/dist/cjs.js?limit=10000&name=assets/images/[name]-[contenthash].[ext]!./figure.png';
  assert.equal(compile(request), request.replace('limit=10000', 'limit=2048'));
  const other = request.replace('assets/images', 'assets/files');
  assert.equal(compile(other), other);
});

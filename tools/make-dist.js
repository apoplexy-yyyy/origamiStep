// 公開用ファイルだけを dist/ にまとめる（Cloudflare Pages への直接アップロード用）
// 使い方: node tools/make-dist.js
// 生成したページと、ページが読み込むスクリプトだけを入れる（下書きの作品は入らない）
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const dist = path.join(root, 'dist');

// まずページを最新の状態で生成する
const { pages, scripts } = require('./build-pages.js');

fs.rmSync(dist, { recursive: true, force: true });
fs.mkdirSync(dist);

const copy = (rel) => {
  const to = path.join(dist, rel);
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.copyFileSync(path.join(root, rel), to);
};
for (const f of pages) copy(f);
copy('ads.txt');
copy('sitemap.xml');
copy('icon.svg');
copy('_headers');
copy('.well-known/appmikke-verification.txt');  // アプリみっけ！の所有確認
fs.cpSync(path.join(root, 'css'), path.join(dist, 'css'), { recursive: true });
for (const s of scripts) copy(`js/${s}.js`);

console.log(`dist/ に ${pages.length} ページ、${scripts.length} 個のスクリプト、css/、ads.txt、sitemap.xml、icon.svg、_headers をまとめました`);

// 公開用ファイルだけを dist/ にまとめる（Cloudflare Pages への直接アップロード用）
// 使い方: node tools/make-dist.js
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const dist = path.join(root, 'dist');

// まずページを最新の状態で生成する
require('./build-pages.js');

fs.rmSync(dist, { recursive: true, force: true });
fs.mkdirSync(dist);

const files = fs.readdirSync(root).filter(f => f.endsWith('.html') || f === 'ads.txt');
for (const f of files) fs.copyFileSync(path.join(root, f), path.join(dist, f));
for (const dir of ['css', 'js']) {
  fs.cpSync(path.join(root, dir), path.join(dist, dir), { recursive: true });
}

console.log(`dist/ に ${files.length} 個のファイルと css/, js/ をまとめました`);

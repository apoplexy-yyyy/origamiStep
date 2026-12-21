// contrib/ の作品ファイルを調べる（GitHub のプルリクエストで自動で動く。手元でも使える）
//
//   node tools/check-contrib.js                 … contrib/*.json をすべて調べる
//   node tools/check-contrib.js --changed <ファイルの一覧>
//                                               … さらに、プルリクエストで変わったファイルが contrib/*.json だけかを調べる
//
// 調べること：ファイル名（作品のid）、データの形、page の文章、そして最後まで折れるか。
// 問題があれば日本語で書き出して、終了コード 1 で終わる。
const fs = require('fs');
const contrib = require('../lib/contrib.js');

const args = process.argv.slice(2);
const problems = [];

const ci = args.indexOf('--changed');
if (ci >= 0) {
  const changed = fs.readFileSync(args[ci + 1], 'utf8').split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  const other = changed.filter((f) => !/^contrib\/[^/]+\.json$/.test(f));
  if (other.length) {
    problems.push('作品の投稿では、contrib/ フォルダに <作品のid>.json を追加するだけにしてください。ほかに次のファイルが変わっています：\n  ' + other.join('\n  '));
  }
}

const { works, errors } = contrib.loadAll();
problems.push(...errors);
for (const w of works) {
  console.log(`OK  contrib/${w.id}.json … 「${w.model.name}」${w.page.author ? `（投稿：${w.page.author}さん）` : ''}、${w.compiled.compiled.length} 手順、すべて折れます`);
}
if (!contrib.files().length) console.log('contrib/ に作品のファイルはありません');

if (problems.length) {
  console.log('\n直してほしいところがあります：');
  for (const p of problems) {
    console.log('- ' + p);
    // GitHub Actions では、プルリクエストの画面にも出す
    if (process.env.GITHUB_ACTIONS) console.log(`::error::${p.replace(/\n/g, '%0A')}`);
  }
  process.exit(1);
}
console.log('\nすべて OK');

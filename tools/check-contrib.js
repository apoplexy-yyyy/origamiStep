// contrib/ の作品ファイルを調べる（GitHub のプルリクエストで自動で動く。手元でも使える）
//
//   node tools/check-contrib.js                 … contrib/*.json をすべて調べる
//   node tools/check-contrib.js --changed <ファイルの一覧>
//                                               … さらに、プルリクエストで変わったファイルが contrib/*.json だけかを調べる
//   node tools/check-contrib.js --shape [作品のid]
//                                               … 各手順を折る直前の紙の形（範囲と角の点の座標）も書き出す。
//                                                 図を見ずに作品データを書くとき（LLM など）に、次の折り線を決める手がかりにする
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

const { works, errors, failed } = contrib.loadAll();
problems.push(...errors);
const r4 = (x) => Math.round(x * 1e4) / 1e4 + 0;
// 紙の形：全体の範囲と、すべての面の角の点（重なった点は1つにまとめる）
function describe(facets) {
  const pts = new Map();
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const f of facets) for (const p of f.pts) {
    const q = [r4(p[0]), r4(p[1])];
    pts.set(q.join(','), q);
    x0 = Math.min(x0, q[0]); y0 = Math.min(y0, q[1]); x1 = Math.max(x1, q[0]); y1 = Math.max(y1, q[1]);
  }
  const list = [...pts.values()].sort((a, b) => a[1] - b[1] || a[0] - b[0]);
  return `範囲 x ${x0}〜${x1}、y ${y0}〜${y1}、面 ${facets.length} 枚\n    角の点：${list.map((p) => `[${p[0]},${p[1]}]`).join(' ')}`;
}
const si = args.indexOf('--shape');
const shapeOf = si >= 0 ? (args[si + 1] && !args[si + 1].startsWith('--') ? args[si + 1] : '*') : null;
for (const w of works) {
  w.compiled.compiled.forEach((c, i) => {
    if ((c.parts && c.type === 'sequence' ? c.parts : [c]).some((p) => p.layerIssue)) problems.push(`contrib/${w.id}.json の手順${i + 1}：折り上がりで紙が突き抜けています。折り線や、動かす紙の選び方を見直してください`);
  });
  console.log(`OK  contrib/${w.id}.json … 「${w.model.name}」${w.page.author ? `（投稿：${w.page.author}さん）` : ''}、${w.compiled.compiled.length} 手順、すべて折れます`);
  if (shapeOf === '*' || shapeOf === w.id) {
    w.compiled.shown.forEach((st, i) => {
      const last = i === w.compiled.compiled.length;
      console.log(`  ${last ? 'できあがり' : `手順${i + 1}（${w.model.steps[i].type}）を折る直前`}：${describe(st)}`);
    });
  }
}
if (!contrib.files().length) console.log('contrib/ に作品のファイルはありません');

if (problems.length) {
  console.log('\n直してほしいところがあります：');
  for (const p of problems) {
    console.log('- ' + p);
    // GitHub Actions では、プルリクエストの画面にも出す
    if (process.env.GITHUB_ACTIONS) console.log(`::error::${p.replace(/\n/g, '%0A')}`);
  }
  for (const fl of failed) console.log(`\ncontrib/${fl.file} の手順${fl.stepNo}を折る直前の形：${describe(fl.before)}`);
  process.exit(1);
}
console.log('\nすべて OK');

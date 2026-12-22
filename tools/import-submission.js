// 採用した投稿を、サイトの作品として取り込む
//
//   node tools/import-submission.js <受付番号> <作品のid> [--local]
//   node tools/import-submission.js --file <管理ページで保存したJSON> <作品のid>
//
// 受付番号で指定したときは、Cloudflare の KV から wrangler で読み出す（wrangler にログインしておく）。--local は手元の確認用の KV。
// 作品のid は英小文字・数字・ハイフン（ページの名前 <id>.html になる）。
// 次の2つを書き出す（同じ id なら上書き）：
//   js/models/<id>.js     … 作品データ（手順）。難しさ・各手順の説明文・できあがりのことばは自動で入る（直してもよい）
//   tools/submitted.json  … 作品ページの文章（説明文・紹介文・ポイント・よくある質問・時間など）。js/editor/autopage.js が
//                           折り方から自動で作る。書き直した欄は、取り込み直しても残る（空の欄だけ自動の文で埋める）
//   投稿者が入れるのは作品名・紙の形・折り線と任意の名前だけなので、文章はすべて管理者が書く。名前は作品ページに「投稿：〇〇さん」と出る。
// そのあと、いつもどおり node tools/build-pages.js → 確認 → コミット → node tools/make-dist.js → デプロイ。
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const root = path.join(__dirname, '..');
const SUBMITTED_FILE = path.join(__dirname, 'submitted.json');
const BUILTIN = ['plane', 'kabuto', 'dog', 'cat', 'tulip', 'cup', 'pakupaku', 'crane', 'yakko', 'frog', 'nisoubune', 'damashibune', 'hakama', 'habatakutori', 'orihazuru', 'heart', 'rabbit', 'envelope', 'butterfly', 'lily', 'fish',
  'index', 'about', 'contact', 'privacy', 'submit', 'admin'];

function usage(msg) {
  if (msg) console.error('エラー：' + msg);
  console.error('使い方：node tools/import-submission.js <受付番号> <作品のid> [--local]');
  console.error('      ：node tools/import-submission.js --file <JSON> <作品のid>');
  process.exit(1);
}

function readRecord(args) {
  const fi = args.indexOf('--file');
  if (fi >= 0) {
    const file = args[fi + 1];
    if (!file) usage('--file のあとに JSON のファイルを指定してください');
    args.splice(fi, 2);
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  }
  const local = args.includes('--local');
  const rest = args.filter((a) => a !== '--local');
  const subId = rest.shift();
  args.splice(0, args.length, ...rest);
  if (!subId || !/^[a-z0-9-]{4,40}$/.test(subId)) usage('受付番号が正しくありません');
  const npx = process.platform === 'win32' ? 'npx.cmd' : 'npx';
  const out = execFileSync(npx, ['wrangler', 'kv', 'key', 'get', '--binding', 'SUBMISSIONS', 'sub:' + subId, local ? '--local' : '--remote'],
    { cwd: root, encoding: 'utf8', env: Object.assign({}, process.env, { WRANGLER_HIDE_BANNER: 'true' }), shell: process.platform === 'win32' });
  const start = out.indexOf('{');
  if (start < 0) throw new Error('投稿が見つかりませんでした：' + out.trim().slice(0, 200));
  return JSON.parse(out.slice(start));
}

// エンジンを読みこむ（折れるかの確認と、決まった説明文に使う）
function engine() {
  global.window = global;
  for (const f of ['geometry', 'rigid', 'layers', 'fold-engine', 'editor/autopage']) {
    // eslint-disable-next-line no-eval
    (0, eval)(fs.readFileSync(path.join(root, 'js', f + '.js'), 'utf8'));
  }
  return Object.assign({ build: global.Origami.AutoPage.build }, global.Origami.Engine);
}

(async () => {
  const args = process.argv.slice(2);
  if (!args.length) usage();
  const rec = readRecord(args);
  const id = args[0];
  if (!id || !/^[a-z][a-z0-9-]{1,30}$/.test(id)) usage('作品のid は、英小文字で始まる英小文字・数字・ハイフン（2〜31文字）にしてください');
  if (BUILTIN.includes(id)) usage(`「${id}」は、すでにサイトで使っている名前です`);

  const { validateSubmission } = await import('../lib/submission.mjs');
  const sub = validateSubmission(rec);
  if (rec.status && rec.status !== 'approved') console.warn(`注意：この投稿の状態は「${rec.status}」です（採用ではありません）`);

  const E = engine();
  const auto = E.build(sub.model);
  const steps = sub.model.steps.map((st) => Object.assign({ text: E.autoText(st) }, st));
  const model = {
    id, name: sub.model.name, level: auto.level, color: '#e05a47',
    description: auto.desc, finishText: auto.finishText,
    startFace: sub.model.startFace, paper: sub.model.paper, steps,
  };
  const compiled = E.compileModel(model);
  console.log(`折れることを確認しました：${model.name}（${compiled.compiled.length} 手順）`);

  const header = `// ${model.name}（投稿作品、受付番号 ${rec.id || '-'}）\n` +
    '// tools/import-submission.js で取り込み。level・各手順の text・finishText は自動で入れた文なので、必要なら直してください\n';
  const body = `(function (O) {\n  (O.models = O.models || []).push(${JSON.stringify(model, null, 2).replace(/\n/g, '\n  ')});\n})(window.Origami = window.Origami || {});\n`;
  const modelFile = path.join(root, 'js', 'models', id + '.js');
  fs.writeFileSync(modelFile, header + body);
  console.log('wrote', path.relative(root, modelFile));

  const list = fs.existsSync(SUBMITTED_FILE) ? JSON.parse(fs.readFileSync(SUBMITTED_FILE, 'utf8')) : [];
  const old = list.find((x) => x.id === id) || {};
  // 文章は自動で作り、前に書き直したもの（空でない欄）があれば、そちらを残す
  const kept = {};
  for (const [k, v] of Object.entries(old)) if (Array.isArray(v) ? v.length : v) kept[k] = v;
  const entry = Object.assign({ desc: auto.desc, intro: auto.intro, paperText: auto.paperText, time: auto.time, points: auto.points, faq: auto.faq }, kept, {
    id, submissionId: rec.id || '', name: model.name, author: sub.model.author || '', level: model.level, steps: model.steps.length,
  });
  const i = list.findIndex((x) => x.id === id);
  if (i >= 0) list[i] = entry; else list.push(entry);
  fs.writeFileSync(SUBMITTED_FILE, JSON.stringify(list, null, 2) + '\n');
  console.log('wrote', path.relative(root, SUBMITTED_FILE));
  console.log(`\n次は：node tools/build-pages.js で ${id}.html を作って確認し、公開してください。説明文などは自動で入っています。直したいときは js/models/${id}.js と tools/submitted.json を書き換えます。`);
})().catch((e) => { console.error('エラー：' + e.message); process.exit(1); });

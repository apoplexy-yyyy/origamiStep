// contrib/ の作品ごとに、送ってくれた人の GitHub アカウント名を調べて JSON に書き出す（GitHub Actions で使う）
//
//   node tools/contrib-authors.js <書き出すファイル> [--pr-author <アカウント名> --changed <変わったファイルの一覧>]
//
// 作品ページの「投稿：〇〇さん」には、ファイルの model.author ではなく、この名前を使う（lib/contrib.js が
// 環境変数 CONTRIB_AUTHORS_FILE のファイルを読む）。
//   - プルリクエストのチェックでは、そのプルリクエストで変わったファイルは、プルリクエストを作った人の名前にする
//   - それ以外は、そのファイルを最初に追加したコミットが入ったプルリクエストを GitHub に問い合わせ、作った人の名前にする。
//     プルリクエストが見つからなければ、そのコミットの GitHub アカウント
// 問い合わせに失敗しても止めない（その作品は名前なしで表示する）。
const fs = require('fs');
const path = require('path');
const contrib = require('../lib/contrib.js');

const args = process.argv.slice(2);
const out = args[0];
if (!out) { console.error('使い方：node tools/contrib-authors.js <書き出すファイル> [--pr-author <名前> --changed <一覧>]'); process.exit(1); }
const opt = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
const prAuthor = opt('--pr-author');
const changedFile = opt('--changed');
const changed = changedFile ? fs.readFileSync(changedFile, 'utf8').split(/\r?\n/).map((s) => s.trim()) : [];

const repo = process.env.GITHUB_REPOSITORY || 'apoplexy-yyyy/origamiStep';
const token = process.env.GITHUB_TOKEN;
const LOGIN = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;

async function gh(p) {
  const r = await fetch('https://api.github.com/' + p, {
    headers: Object.assign({ Accept: 'application/vnd.github+json', 'User-Agent': 'origamistep-build' }, token ? { Authorization: 'Bearer ' + token } : {}),
  });
  if (!r.ok) throw new Error(`GitHub API ${r.status}: ${p}`);
  return r.json();
}

async function authorOf(rel) {
  if (prAuthor && changed.includes(rel)) return prAuthor;
  const commits = await gh(`repos/${repo}/commits?path=${encodeURIComponent(rel)}&per_page=100`);
  if (!commits.length) return '';
  const first = commits[commits.length - 1];   // いちばん古いコミット＝ファイルを追加したコミット
  const pulls = await gh(`repos/${repo}/commits/${first.sha}/pulls`);
  const pr = pulls.find((p) => p.merged_at) || pulls[0];
  return (pr && pr.user && pr.user.login) || (first.author && first.author.login) || '';
}

(async () => {
  const map = {};
  for (const f of contrib.files()) {
    const id = path.basename(f, '.json');
    const rel = 'contrib/' + path.basename(f);
    try {
      const login = await authorOf(rel);
      map[id] = LOGIN.test(login) ? login : '';
    } catch (e) {
      console.log(`::warning::${rel} の投稿者を調べられませんでした（${e.message}）。名前なしで表示します`);
      map[id] = '';
    }
    console.log(`${rel}：${map[id] || '（名前なし）'}`);
  }
  fs.writeFileSync(out, JSON.stringify(map, null, 1) + '\n');
})();

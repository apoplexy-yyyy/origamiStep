// 紙の突き抜けの検査：node tools/check-layers.js [作品id または 下書きの .json ...]
//   1. 折り上がり：重なり順が、実物の紙でありうるか（js/layers.js）
//   2. 動いている間：40コマで、交差・すり抜け・つなぎ目の離れがないか（立体で動かす手順だけ。ふつうの fold は、
//      折り線1本を軸に回すだけの見せ方なので、1 だけで調べる）
// 引数がなければ、公開しているすべての作品と contrib/ を調べる。問題があれば終了コード 1
global.window = global;
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
for (const f of ['geometry', 'rigid', 'layers', 'fold-engine']) require(path.join(root, 'js', f + '.js'));
const O = global.Origami, E = O.Engine, G = O.G, N = 40;
const PAPER = { diamond: [[0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5]], square: [[0, 0], [1, 0], [1, 1], [0, 1]] };
const args = process.argv.slice(2), works = [];
const read = (f) => {
  const j = JSON.parse(fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, '')), m = j.model || j;
  works.push({ id: path.basename(f, '.json'), name: m.name || path.basename(f), startFace: m.startFace || 'front', paper: Array.isArray(m.paper) ? m.paper : PAPER[m.paper] || (m.paper === 'custom' && m.paperPts) || PAPER.square, steps: m.steps });
};
args.filter((a) => a.endsWith('.json')).forEach(read);
const ids = args.filter((a) => !a.endsWith('.json'));
if (ids.length || !args.length) {
  const { scripts } = require('./build-pages.js');
  for (const s of scripts) if (s.startsWith('models/')) require(path.join(root, 'js', s + '.js'));
  works.push(...O.models.filter((m) => !ids.length || ids.includes(m.id)));
  if (!args.length) for (const f of fs.readdirSync(path.join(root, 'contrib'))) if (f.endsWith('.json') && f !== 'authors.json') read(path.join(root, 'contrib', f));
}

// 2つの面が、はしだけでなく重なっているか（重なっていれば、その真ん中の点）
const meet = (a, b) => {
  const c = G.centroid(b), m = G.centroid(a);
  let p = a.map((q) => G.lerp(m, q, 0.98));
  for (let i = 0; i < b.length && p && p.length > 2; i++) p = G.clip(p, b[i], b[(i + 1) % b.length], Math.sign(G.side(c, b[i], b[(i + 1) % b.length])));
  return p && p.length > 2 && Math.abs(G.area(p)) > 1e-4 ? G.centroid(p) : null;
};
// 点 q で、いちばん手前にある面の番号
const topAt = (list, z, q) => list.reduce((best, f, i) => {
  const s = f.pts.map((p, k) => Math.sign(G.side(q, p, f.pts[(k + 1) % f.pts.length])));
  return s.every((v) => v === s[0]) && (best < 0 || z(f) > z(list[best])) ? i : best;
}, -1);
let bad = 0;
for (const w of works) {
  let m;
  try { m = E.compileModel(w); } catch (e) { bad++; console.log(`NG ${w.name}：${e.message}`); continue; }
  const notes = [];
  m.compiled.forEach((step, i) => {
    for (const c of step.parts && step.type === 'sequence' ? step.parts : [step]) {
      if (c.layerFixed) notes.push(`手順${i + 1}：重なり順を自動で直した`);
      if (!c.post) continue;
      const still = O.Layers.check(c.post);
      if (still.length) { bad++; notes.push(`NG 手順${i + 1}：折り上がりで紙が突き抜けている（${still.length} か所）`); }
      const kin = c.poseAt || c.kin || c.swing || c.ears;
      if (!kin) continue;
      let prev = null, gap = 0;
      const hit = [], js = c.adj || O.Engine.joints(c.pieces).filter((q) => G.len(G.sub(q.seg[1], q.seg[0])) > 2e-3);
      for (let k = 1; k < N; k++) {
        const fr = E.frame(c, k / N, { check: true, prevRels: prev });
        prev = fr.rels;
        const x = (fr.issues || []).filter((q) => q.type !== 'zfight');
        if (x.length) hit.push(k);
        // つなぎ目：始めに同じ場所にある頂点どうしが、離れていないか
        if (!c.adj) for (const q of js) for (const p of q.seg) {
          const at = [q.i, q.j].map((n) => { const v = c.pieces[n].pts.findIndex((r) => G.len(G.sub(r, p)) < 1e-6); return v < 0 ? null : fr[n].p3 && fr[n].p3[v]; });
          if (at[0] && at[1]) gap = Math.max(gap, Math.hypot(...at[0].map((v, d) => v - at[1][d])));
        }
      }
      // 動き始めたとたんに前後が入れかわるのは、紙が突き抜けて反対側へ動いている（ほかの紙に隠れて見えない組は数えない）
      if (c.swings) {
        const fr = E.frame(c, 0.02, {}), P = c.pieces, n = P.filter((a, i) => P.some((b, j) => {
          const q = j > i && (a.zStart - b.zStart) * (fr[i].z - fr[j].z) < 0 && meet(a.pts, b.pts);
          return q && [topAt(P, (f) => f.zStart, q), topAt(fr, (f) => f.z, q)].some((k) => k === i || k === j);
        })).length;
        if (n) { bad++; notes.push(`NG 手順${i + 1}：動き始めに紙が突き抜ける（${n} 枚）`); }
        // 終わる直前と折り上がりで、見えている紙の前後が入れかわるのも、同じように不自然
        const fe = E.frame(c, 0.98, { prevRels: prev }), Q = c.post, e = Q.filter((a, i) => Q.some((b, j) => {
          const q = j > i && (a.z - b.z) * (fe[i].z - fe[j].z) < 0 && meet(a.pts, b.pts);
          return q && [topAt(Q, (f) => f.z, q), topAt(fe, (f) => f.z, q)].some((k) => k === i || k === j);
        })).length;
        if (e) { bad++; notes.push(`NG 手順${i + 1}：折り終わる直前と直後で、紙の前後が入れかわる（${e} 枚）`); }
      }
      if (hit.length) { bad++; notes.push(`NG 手順${i + 1}：途中で紙が交差する（${N} コマ中 ${hit.length} コマ。t=${(hit[0] / N).toFixed(2)}〜${(hit[hit.length - 1] / N).toFixed(2)}）`); }
      if (gap > 1e-3) { bad++; notes.push(`NG 手順${i + 1}：途中でつなぎ目が ${gap.toFixed(3)} 離れる`); }
    }
  });
  console.log(`${notes.some((n) => n.startsWith('NG')) ? 'NG' : 'OK'} ${w.name}（${w.steps.length} 手順）${notes.length ? '\n   ' + notes.join('\n   ') : ''}`);
}
console.log(bad ? `\n${bad} 件の問題` : '\nすべて OK');
process.exit(bad ? 1 : 0);

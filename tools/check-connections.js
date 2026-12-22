// 紙のつながりの検査：node tools/check-connections.js [作品id]
// 各手順の途中（t=0.5）で、元の紙で辺を共有し手順の始めに重なっていた2つの面の、その辺が離れていないかを調べる
global.window = global;
const fs = require('fs');
const path = require('path');
for (const f of ['geometry', 'rigid', 'layers', 'fold-engine', 'models/plane', 'models/kabuto', 'models/dog', 'models/cat', 'models/tulip', 'models/cup', 'models/pakupaku', 'models/crane', 'models/yakko', 'models/frog', 'models/nisoubune', 'models/damashibune', 'models/hakama', 'models/habatakutori', 'models/orihazuru']) {
  eval(fs.readFileSync(path.join(__dirname, '..', 'js', f + '.js'), 'utf8'));
}
const { Engine: E, G } = Origami;
const only = process.argv[2];
const aff = (m, p) => [
  m[0][0] + p[0] * (m[1][0] - m[0][0]) + p[1] * (m[2][0] - m[0][0]),
  m[0][1] + p[0] * (m[1][1] - m[0][1]) + p[1] * (m[2][1] - m[0][1]),
];
function affInv(m, q) {
  const o = m[0], u = G.sub(m[1], o), v = G.sub(m[2], o), r = G.sub(q, o);
  const det = u[0] * v[1] - u[1] * v[0];
  return [(r[0] * v[1] - r[1] * v[0]) / det, (u[0] * r[1] - u[1] * r[0]) / det];
}
// 元の紙の点 o が、面の始めの多角形の中で、どの位置（多角形の頂点の重み）にあるか → 動いた後の点
function movedPoint(pc, frameItem, o) {
  const q = aff(pc.m, o);  // 始めの位置
  // 多角形の辺の上にあるはずなので、辺の上の内分で対応させる
  const P = pc.pts, Q = frameItem.pts;
  for (let i = 0; i < P.length; i++) {
    const a = P[i], b = P[(i + 1) % P.length];
    const L = G.len(G.sub(b, a));
    const t = G.dot(G.sub(q, a), G.sub(b, a)) / (L * L);
    if (t < -1e-6 || t > 1 + 1e-6) continue;
    if (G.len(G.sub(G.lerp(a, b, t), q)) > 1e-6) continue;
    return G.lerp(Q[i], Q[(i + 1) % Q.length], t);
  }
  return null;
}
let bad = 0;
for (const model of Origami.models) {
  if (only && model.id !== only) continue;
  const m = E.compileModel(model);
  m.compiled.forEach((cs, si) => {
    const list = cs.type === 'sequence' ? cs.parts : [cs];
    list.forEach((part) => {
      if (!part.pieces || part.type === 'crease') return;
      const P = part.pieces;
      for (const t of [0.25, 0.5, 0.75, 1]) {
        const fr = E.frame(part, t);
        const seen = new Set();
        for (let i = 0; i < P.length; i++) for (let j = i + 1; j < P.length; j++) {
          const A = P[i], B = P[j];
          const oa = A.pts.map((p) => affInv(A.m, p)), ob = B.pts.map((p) => affInv(B.m, p));
          for (let x = 0; x < oa.length; x++) {
            const p = oa[x], q = oa[(x + 1) % oa.length];
            for (let y = 0; y < ob.length; y++) {
              const r = ob[y], w = ob[(y + 1) % ob.length];
              const d = G.norm(G.sub(q, p));
              if (Math.abs(G.cross(d, G.sub(r, p))) > 1e-6 || Math.abs(G.cross(d, G.sub(w, p))) > 1e-6) continue;
              const L = G.len(G.sub(q, p));
              const t1 = G.dot(G.sub(r, p), d), t2 = G.dot(G.sub(w, p), d);
              const lo = Math.max(0, Math.min(t1, t2)), hi = Math.min(L, Math.max(t1, t2));
              if (hi - lo < 1e-5) continue;
              const seg = [G.add(p, G.mul(d, lo)), G.add(p, G.mul(d, hi))];
              // 始めにつながって重なっているか
              if (!seg.every((o) => G.len(G.sub(aff(A.m, o), aff(B.m, o))) < 1e-6)) continue;
              const gap = Math.max(...seg.map((o) => {
                const a = movedPoint(A, fr[i], o), b = movedPoint(B, fr[j], o);
                return a && b ? G.len(G.sub(a, b)) : 0;
              }));
              if (gap > 1e-4 && !seen.has(i + '|' + j)) {
                seen.add(i + '|' + j);
                bad++;
                console.log(`${model.name} 手順${si + 1} t=${t}: 面[${A.tags}](${A.moved ? '動く' : '動かない'}) と 面[${B.tags}](${B.moved ? '動く' : '動かない'}) のつなぎ目が ${gap.toFixed(3)} 離れる`);
              }
            }
          }
        }
      }
    });
  });
}
console.log(bad ? `${bad} 件` : 'つながりの切れはありません');

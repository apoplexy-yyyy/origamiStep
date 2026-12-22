// 剛体で動かす手順（花弁折り petal・中割り折り reverse）の検証：node tools/verify-rigid.js
// 細かい時刻ごとに、面積・剛体性・折りすじの頂点の一致・貫通・すり抜け・表裏・重なり順・逆再生を調べ、段階 A〜E を報告する
global.window = global;
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
for (const f of ['geometry', 'rigid', 'layers', 'fold-engine', 'models/plane', 'models/kabuto', 'models/dog', 'models/cat', 'models/tulip', 'models/cup', 'models/pakupaku', 'models/crane', 'models/yakko', 'models/frog', 'models/nisoubune', 'models/damashibune', 'models/hakama', 'models/habatakutori', 'models/orihazuru']) {
  eval(fs.readFileSync(path.join(root, 'js', f + '.js'), 'utf8'));
}
const { Engine: E, Rigid: R3, G } = Origami;
const N = 2000;           // 時刻の分割数
let failures = 0;
const fail = (msg) => { failures++; if (failures < 40) console.log('  NG ' + msg); };
const aff = (m, p) => [
  m[0][0] + p[0] * (m[1][0] - m[0][0]) + p[1] * (m[2][0] - m[0][0]),
  m[0][1] + p[0] * (m[1][1] - m[0][1]) + p[1] * (m[2][1] - m[0][1]),
];
const dist3 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], (a[2] || 0) - (b[2] || 0));

function checkAt(cs, t, label, prevRels) {
  const pose = cs.poseAt(t);
  // 1. 面積
  const a0 = cs.pieces.reduce((s, p) => s + Math.abs(G.area(p.pts)), 0);
  const a1 = pose.reduce((s, it) => s + R3.area3(it.p3), 0);
  if (Math.abs(a0 - a1) > 1e-9) fail(`${label}: 面積 ${a0} → ${a1}`);
  // 2. 剛体：直交行列・行列式 +1・辺の長さ
  for (const it of pose) {
    const Rm = it.R;
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
      if (Math.abs(R3.V.dot(Rm[i], Rm[j]) - (i === j ? 1 : 0)) > 1e-9) { fail(`${label}: 面${it.id} の回転が直交でない`); break; }
    }
    if (Math.abs(R3.V.dot(Rm[0], R3.V.cross(Rm[1], Rm[2])) - 1) > 1e-9) fail(`${label}: 面${it.id} の行列式が1でない`);
    const p2 = it.pc.pts;
    for (let i = 0; i < p2.length; i++) {
      const j = (i + 1) % p2.length;
      if (Math.abs(dist3(it.p3[i], it.p3[j]) - Math.hypot(p2[j][0] - p2[i][0], p2[j][1] - p2[i][1])) > 1e-9) fail(`${label}: 面${it.id} の辺の長さが変わった`);
    }
  }
  // 3. 折りすじを共有する頂点が一致
  const byId = new Map(pose.map((it) => [it.id, it]));
  for (const ad of cs.adj) {
    const A = byId.get(ad.a), B = byId.get(ad.b);
    for (const o of ad.seg) {
      const d = dist3(R3.applyT(A.T, aff(A.pc.m, o)), R3.applyT(B.T, aff(B.pc.m, o)));
      if (d > 1e-9) { fail(`${label}: 面${ad.a}と面${ad.b} のつなぎ目が ${d.toExponential(1)} ずれた`); break; }
    }
  }
  // 4. 貫通・Z-fighting・すり抜け（カメラの回転は除いて、紙そのものの位置で調べる）
  const fr = E.frameFromPose(cs, pose, null, t > 0.5, { check: true, prevRels });
  for (const is of fr.issues) fail(`${label}: ${is.type} 面${is.a}${is.b != null ? '・面' + is.b : ''}`);
  return fr;
}

// 見えている面の色：表示する図（カメラの向きも含む）を細かい格子で調べ、一番手前の面の表裏を数える
function visibleColors(items, n) {
  const bb = G.bbox(items.map((f) => f.pts));
  let front = 0, back = 0;
  const backIds = new Set();
  for (let x = 0; x <= n; x++) for (let y = 0; y <= n; y++) {
    const p = [bb.x0 + (bb.x1 - bb.x0) * x / n, bb.y0 + (bb.y1 - bb.y0) * y / n];
    let best = null;
    for (const it of items) if (inside(it.pts, p) && (!best || it.z > best.z)) best = it;
    if (!best) continue;
    if (best.face === 'front') front++; else { back++; backIds.add(best.id); }
  }
  return { front, back, backIds };
}

function topFaces(items, pts) {
  return pts.map((p) => {
    let best = null;
    for (const it of items) if (inside(it.pts, p) && (!best || it.z > best.z)) best = it;
    return best ? (best.face === 'front' ? '色' : '白') : '-';
  }).join(' ');
}
function inside(poly, p) {
  let s = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const c = (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
    if (Math.abs(c) < 1e-9) continue;
    const sg = c > 0 ? 1 : -1;
    if (!s) s = sg; else if (sg !== s) return false;
  }
  return true;
}

function verify(cs, title) {
  console.log(`\n${title}（${cs.type}） 面 ${cs.pieces.length}、折りすじのつながり ${cs.adj.length}`);
  const before = failures;
  let prev = null;
  for (let k = 0; k <= N; k++) {
    const t = k / N;
    const fr = checkAt(cs, t, `t=${t.toFixed(4)}`, k === 0 ? null : prev);
    prev = fr.rels;
  }
  console.log(`  ${N + 1} 時刻で 面積・剛体・つなぎ目・貫通・すり抜け を確認: ${failures === before ? 'OK' : 'NG'}`);

  // 折り終わり（t=1）の立体の位置と表裏が、平らな完成形と一致
  let endErr = 0, faceOk = true;
  cs.poseAt(1).forEach((it, i) => {
    it.p3.forEach((p, k) => { endErr = Math.max(endErr, dist3(p, cs.post[i].pts[k])); });
    const face = it.R[2][2] < 0 ? (it.pc.face === 'front' ? 'back' : 'front') : it.pc.face;
    if (face !== cs.post[i].face) faceOk = false;
  });
  if (endErr > 1e-7) fail(`折り終わりの位置が平らな形と違う (${endErr})`);
  if (!faceOk) fail('折り終わりの表裏が平らな形と違う');
  console.log(`  折り終わりの位置（誤差 ${endErr.toExponential(1)}）・表裏 = 平らな完成形`);

  // 逆再生：t を 1→0 に戻すと最初の状態とまったく同じ
  const first = E.frame(cs, 0);
  const same = first.every((it, i) => it.face === cs.pieces[i].face && it.z === cs.pieces[i].zStart &&
    it.pts.every((p, k) => p[0] === cs.pieces[i].pts[k][0] && p[1] === cs.pieces[i].pts[k][1]));
  if (!same) fail('逆再生で最初の状態に戻らない'); else console.log('  逆再生（t: 1→0）で最初の状態に戻る');
  let jump = 0, last = null;
  for (let k = 0; k <= 200; k++) {
    const p = cs.poseAt(k / 200);
    if (last) p.forEach((it, i) => it.p3.forEach((q, j) => { jump = Math.max(jump, dist3(q, last[i].p3[j])); }));
    last = p;
  }
  console.log(`  1/200 ごとの頂点の最大移動 ${jump.toFixed(4)}（紙の大きさ 1 に対して）`);

  // 色：visible の指定があれば、動いている間ずっと見える面がその色だけであること
  let worst = { back: 0 };
  for (let k = 0; k <= 200; k++) {
    const t = k / 200;
    const vc = visibleColors(E.frame(cs, t), 50);
    if (vc.back > worst.back) worst = Object.assign({ t }, vc);
  }
  if (cs.visible === 'front') {
    if (worst.back) fail(`t=${worst.t.toFixed(3)} で白い面が見える（${worst.back} 点、面 ${[...worst.backIds].join(',')}）`);
    else console.log('  色：201 時刻すべてで、見える面は色の面だけ');
  } else {
    console.log(`  色（指定なし・参考）：白が一番多く見えるのは t=${worst.t != null ? worst.t.toFixed(3) : '-'}（${worst.back} 点）`);
  }

  // 段階
  const names = cs.type === 'petal'
    ? { A: '初期状態', B: '中央を持ち上げる', C: '左右を内側に畳む', D: '先端を倒す', E: '完成状態' }
    : { A: '折る前', B: '対象部分を開く', C: '紙を立ち上げる', D: '反転して内側へ押し込む', E: '平らに畳んだ完成' };
  const bb = G.bbox(cs.post.map((f) => f.pts));
  const samples = [];
  for (let i = 1; i <= 3; i++) for (let j = 1; j <= 3; j++) samples.push([bb.x0 + (bb.x1 - bb.x0) * i / 4, bb.y0 + (bb.y1 - bb.y0) * j / 4]);
  for (const [k, t] of Object.entries(cs.stageT)) {
    const fr = E.frame(cs, t, { check: true });
    const vc = visibleColors(fr, 50);
    console.log(`  段階${k} ${names[k].padEnd(12, '　')} t=${t.toFixed(3)}  貫通など ${(fr.issues || []).length} 件  見える面 色 ${vc.front} / 白 ${vc.back}`);
  }
}

// 引数に作品のid を並べると、その作品だけを調べる（例：node tools/verify-rigid.js crane frog）
const only = process.argv.slice(2);
for (const model of Origami.models) {
  if (only.length && !only.includes(model.id)) continue;
  const m = E.compileModel(model);
  m.compiled.forEach((cs, si) => {
    const parts = cs.type === 'sequence' ? cs.parts : [cs];
    parts.forEach((p, pi) => {
      if (!p.poseAt) return;
      verify(p, `${model.name} 手順${si + 1}${parts.length > 1 ? `-${pi + 1}${p.label ? '（' + p.label + '）' : ''}` : ''}`);
    });
  });
}
console.log(failures ? `\n${failures} 件の問題` : '\nすべて OK');
process.exit(failures ? 1 : 0);

// 交差判定そのもののテスト：node tools/test-collision.js
global.window = global;
const fs = require('fs');
const path = require('path');
for (const f of ['geometry', 'rigid']) eval(fs.readFileSync(path.join(__dirname, '..', 'js', f + '.js'), 'utf8'));
const R3 = Origami.Rigid;
let ng = 0;
const expect = (name, issues, type) => {
  const got = issues.map((i) => i.type);
  const ok = type ? got.includes(type) : got.length === 0;
  if (!ok) ng++;
  console.log(`${ok ? 'OK' : 'NG'} ${name}: ${got.join(',') || '問題なし'}`);
};
const sq = (x0, y0, x1, y1, z) => [[x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]];
const rotX = (poly, c, ang) => poly.map((p) => R3.applyT({ R: R3.axisRot([1, 0, 0], ang), c }, p));

// 1. 2枚が斜めに突き抜けている → penetration
let r = R3.analyze([
  { id: 0, rank: 0, p3: sq(0, 0, 1, 1, 0) },
  { id: 1, rank: 1, p3: rotX(sq(0.2, 0.2, 0.8, 0.8, 0), [0, 0.5, 0], 0.6) },
], null, { check: true });
expect('斜めに突き抜け', r.issues, 'penetration');

// 2. 辺で触れているだけ（蝶番で90°立つ）→ 問題なし
r = R3.analyze([
  { id: 0, rank: 0, p3: sq(0, 0, 1, 0.5, 0) },
  { id: 1, rank: 0, p3: rotX(sq(0, 0.5, 1, 1, 0), [0, 0.5, 0], 1.2) },
], new Set(['0|1']), { check: true });
expect('蝶番でつながって立つ', r.issues, null);

// 3. 同じ平面に同じ順位で重なる → zfight
r = R3.analyze([
  { id: 0, rank: 2, p3: sq(0, 0, 1, 1, 0) },
  { id: 1, rank: 2, p3: sq(0.3, 0.3, 0.7, 0.7, 0) },
], null, { check: true });
expect('同じ平面・同じ順位', r.issues, 'zfight');

// 4. 同じ平面でも順位が違えば正しい重なり → 問題なし
r = R3.analyze([
  { id: 0, rank: 1, p3: sq(0, 0, 1, 1, 0) },
  { id: 1, rank: 2, p3: sq(0.3, 0.3, 0.7, 0.7, 0) },
], null, { check: true });
expect('同じ平面・順位が違う', r.issues, null);

// 5. 下の層(順位1)が、上の層(順位2)の下から蝶番で起き上がって上の層をすり抜ける → crossing
//    上の層 S は z=0 で x∈[0,1]。下の層 M は x∈[0.5,1] を y=0 の線のまわりに回す…ではなく、
//    S の上に重なったまま z が +に出る（厚さ0なので1フレームでは判定できない）
const S = { id: 0, rank: 2, p3: sq(0, 0, 1, 1, 0) };
let prev = null, found = [];
for (let deg = 0; deg <= 30; deg += 5) {
  const M = { id: 1, rank: 1, p3: rotX(sq(0.2, 0, 0.8, 1, 0), [0, 0, 0], deg * Math.PI / 180) };
  const res = R3.analyze([S, M].map((x) => Object.assign({}, x)), null, { check: true });
  found = found.concat(res.issues, R3.crossings(prev, res.rels));
  prev = res.rels;
}
expect('下の層が上の層をすり抜ける（時間で検出）', found, 'crossing');

// 6. 同じ動きでも、上の層の上で起き上がる（順位が上）なら問題なし
prev = null; found = [];
for (let deg = 0; deg <= 30; deg += 5) {
  const M = { id: 1, rank: 3, p3: rotX(sq(0.2, 0, 0.8, 1, 0), [0, 0, 0], deg * Math.PI / 180) };
  const res = R3.analyze([S, M].map((x) => Object.assign({}, x)), null, { check: true });
  found = found.concat(res.issues, R3.crossings(prev, res.rels));
  prev = res.rels;
}
expect('上の層の上で起き上がる', found, null);

console.log(ng ? `${ng} 件 NG` : 'すべて OK');
process.exit(ng ? 1 : 0);

// 平らに折った紙の重なり順：実物の紙でありうる順かを調べ、ありえなければ、ありうる順を計算で求める
//
// 折り目や紙のふちの線の上で、紙と紙が突き抜けないための条件（折り紙の数学で知られているもの）：
//   1. 折り目（2枚が同じ側に折り重なるところ）の間に、その線を越えて続く紙は、はさまれない
//   2. 同じ線の上の2つの折り目は、たがいちがいにならない（一方の中にもう一方がまるごと入るか、離れているか）
//   3. 線を越えて続く紙どうしは、線の両側で前後が同じ
//   4. A が B の上、B が C の上なら、A は C の上（ひとめぐりしない）
// どれも、重なっている2枚の「どちらが上か」（+1／-1）の間の関係として書ける。1〜3 は「積が +1」の形になる
(function (O) {
  'use strict';
  const G = O.G;
  const EPS = 4e-4;       // 線の両側のようすを見る点の、線からの距離
  const SHORT = 2e-3;     // これより短い区間は、座標の丸めでできたものとして数えない
  const AREA = 1e-6;

  function inside(poly, p) {
    let s = 0;
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i], b = poly[(i + 1) % poly.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (L < 1e-9) continue;
      const c = ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])) / L;
      if (Math.abs(c) < 1e-6) return false;
      const sg = c > 0 ? 1 : -1;
      if (!s) s = sg; else if (sg !== s) return false;
    }
    return s !== 0;
  }
  // 元の紙の座標 → 今の座標 と、その逆
  const aff = (m, p) => [0, 1].map((k) => m[0][k] + p[0] * (m[1][k] - m[0][k]) + p[1] * (m[2][k] - m[0][k]));
  function affInv(m, q) {
    const u = G.sub(m[1], m[0]), v = G.sub(m[2], m[0]), r = G.sub(q, m[0]), det = G.cross(u, v);
    return [G.cross(r, v) / det, G.cross(u, r) / det];
  }
  // 今も辺が重なってつながっている面の組。Engine.joints と同じだが、折りすじの座標の丸め（6けた）が
  // 積み重なってもつながりを見落とさないように、ゆるめに見る。見落とすと、ありえない順を見逃す
  const TOL = 1e-4;
  function joints(facets) {
    const ID = [[0, 0], [1, 0], [0, 1]], M = facets.map((f) => f.m || ID), src = facets.map((f, i) => f.pts.map((p) => affInv(M[i], p))), out = [];
    const bx = src.map(boxOf);
    for (let i = 0; i < facets.length; i++) for (let j = i + 1; j < facets.length; j++) {
      const a = bx[i], b = bx[j];
      if (a[2] < b[0] - TOL || b[2] < a[0] - TOL || a[3] < b[1] - TOL || b[3] < a[1] - TOL) continue;
      src[i].forEach((p, x) => {
        const q = src[i][(x + 1) % src[i].length], L = G.len(G.sub(q, p));
        if (L < SHORT) return;
        const d = G.mul(G.sub(q, p), 1 / L);
        src[j].forEach((r, y) => {
          const w = src[j][(y + 1) % src[j].length];
          if (Math.abs(G.cross(d, G.sub(r, p))) > TOL || Math.abs(G.cross(d, G.sub(w, p))) > TOL) return;
          const t = [G.dot(G.sub(r, p), d), G.dot(G.sub(w, p), d)], lo = Math.max(0, Math.min(...t)), hi = Math.min(L, Math.max(...t));
          if (hi - lo < SHORT) return;
          const seg = [lo, hi].map((v) => G.add(p, G.mul(d, v))), A = seg.map((v) => aff(M[i], v)), B = seg.map((v) => aff(M[j], v));
          if (A.every((v, k) => G.len(G.sub(v, B[k])) < TOL)) out.push({ i, j, seg: A, flat: facets[i].face === facets[j].face });
        });
      });
    }
    return out;
  }
  const boxOf = (P) => { const b = [Infinity, Infinity, -Infinity, -Infinity]; for (const p of P) { b[0] = Math.min(b[0], p[0]); b[1] = Math.min(b[1], p[1]); b[2] = Math.max(b[2], p[0]); b[3] = Math.max(b[3], p[1]); } return b; };

  // 面積をもって重なっている組（'i|j'、i < j → 面積）
  function overlapPairs(facets) {
    const out = new Map(), bx = facets.map((f) => boxOf(f.pts));
    for (let i = 0; i < facets.length; i++) for (let j = i + 1; j < facets.length; j++) {
      const a = bx[i], b = bx[j];
      if (a[2] < b[0] + 1e-7 || b[2] < a[0] + 1e-7 || a[3] < b[1] + 1e-7 || b[3] < a[1] + 1e-7) continue;
      const ov = O.Rigid.overlap2(facets[i].pts, facets[j].pts), s = ov.length ? Math.abs(G.area(ov)) : 0;
      if (s > AREA) out.set(i + '|' + j, s);
    }
    return out;
  }

  // 線の上の条件をすべて集める。返り値：[{ type, vars: [[i, j], ...], at }]（vars の「どちらが上か」の積が +1）
  function conditions(facets, js) {
    const lines = [];
    for (const q of js) {
      const L = G.len(G.sub(q.seg[1], q.seg[0]));
      if (L < SHORT) continue;
      const d = G.mul(G.sub(q.seg[1], q.seg[0]), 1 / L);
      let l = lines.find((k) => Math.abs(G.cross(k.d, d)) < 1e-3 && q.seg.every((p) => Math.abs(G.cross(k.d, G.sub(p, k.a))) < TOL));
      if (!l) lines.push(l = { a: q.seg[0], d, js: [] });
      const t = q.seg.map((p) => G.dot(G.sub(p, l.a), l.d));
      l.js.push({ i: q.i, j: q.j, flat: q.flat, lo: Math.min(...t), hi: Math.max(...t) });
    }
    const out = new Map();
    const add = (type, vars, at) => {
      if (vars.some(([a, b]) => a === b)) return;
      const key = vars.map(([a, b]) => (a < b ? a + '|' + b : b + '|' + a)).sort().join(' ');
      if (!out.has(key)) out.set(key, { type, vars, at });
    };
    for (const l of lines) {
      const n = [-l.d[1], l.d[0]], cuts = [];
      l.js.forEach((q) => cuts.push(q.lo, q.hi));
      const lo = Math.min(...cuts), hi = Math.max(...cuts);
      const near = [];
      facets.forEach((f, k) => {
        const s = f.pts.map((p) => G.cross(l.d, G.sub(p, l.a))), t = f.pts.map((p) => G.dot(G.sub(p, l.a), l.d));
        if (Math.min(...s) > EPS || Math.max(...s) < -EPS || Math.max(...t) < lo || Math.min(...t) > hi) return;
        near.push(k);
        for (let i = 0; i < s.length; i++) {
          const j = (i + 1) % s.length;
          if (Math.abs(s[i]) < 1e-5) cuts.push(t[i]);
          else if (Math.abs(s[j]) >= 1e-5 && s[i] * s[j] < 0) cuts.push(t[i] + (t[j] - t[i]) * s[i] / (s[i] - s[j]));
        }
      });
      const u = cuts.filter((x) => x >= lo - 1e-9 && x <= hi + 1e-9).sort((x, y) => x - y);
      for (let k = 0; k + 1 < u.length; k++) {
        if (u[k + 1] - u[k] < SHORT) continue;
        const m = (u[k] + u[k + 1]) / 2, on = l.js.filter((q) => q.lo < m && q.hi > m);
        if (!on.length) continue;
        const at = G.add(l.a, G.mul(l.d, m));
        const side = [1, -1].map((s) => new Set(near.filter((i) => inside(facets[i].pts, G.add(at, G.mul(n, s * EPS))))));
        // 線を越えて続く紙：両側の面の組
        const through = near.filter((i) => side[0].has(i) && side[1].has(i)).map((i) => [i, i]);
        for (const q of on) if (q.flat) {
          if (side[0].has(q.i) && side[1].has(q.j)) through.push([q.i, q.j]);
          else if (side[0].has(q.j) && side[1].has(q.i)) through.push([q.j, q.i]);
        }
        const bent = [0, 1].map((s) => on.filter((q) => !q.flat && side[s].has(q.i) && side[s].has(q.j)));
        for (let s = 0; s < 2; s++) bent[s].forEach((q, x) => {
          for (const c of through) add('between', [[c[s], q.i], [c[s], q.j]], at);
          for (const r of bent[s].slice(x + 1)) {
            if ([r.i, r.j].some((v) => v === q.i || v === q.j)) continue;
            add('cross', [[q.i, r.i], [q.i, r.j], [q.j, r.i], [q.j, r.j]], at);
          }
        });
        through.forEach((c, x) => through.slice(x + 1).forEach((e) => {
          if (c[0] !== c[1] || e[0] !== e[1]) add('through', [[c[0], e[0]], [c[1], e[1]]], at);
        }));
      }
    }
    return Array.from(out.values());
  }

  // 今の重なり順（z）で、破れている条件の一覧。空なら、実物の紙でありうる順
  function check(facets, js, conds) {
    const up = (i, j) => Math.sign(facets[i].z - facets[j].z);
    const bad = (conds || conditions(facets, js || joints(facets))).filter((c) => c.vars.reduce((s, [i, j]) => s * up(i, j), 1) < 0);
    // 同じ順位のまま重なっている組
    for (const k of overlapPairs(facets).keys()) { const [i, j] = k.split('|').map(Number); if (!up(i, j)) bad.push({ type: 'same', vars: [[i, j]] }); }
    return bad;
  }

  // ありうる重なり順を求める。
  //   prefer(i, j)：できればこうしたい前後（+1 = i が上、-1 = j が上、0 = どちらでも）
  //   fixed(i, j) ：必ずこうなる前後（いっしょに動く紙どうしなど。なければ 0）
  //   opts.max   ：求める数（1 なら、prefer にいちばん近いものだけ）
  //   opts.until ：この時刻（performance.now）になったら、探すのをやめる（画面の小さな絵など、待たせたくないとき）
  // 返り値：[{ z: [面ごとの順位], cost }]（cost の小さい順。なければ空）。out.exact が false なら、探しきれていない
  function solve(facets, prefer, fixed, opts) {
    opts = Object.assign({ max: 1, nodes: 20000 }, opts);
    const js = opts.joints || joints(facets), n = facets.length;
    const area = opts.area || overlapPairs(facets), ids = new Map(), pairs = [];
    const idOf = (i, j) => {
      const k = i < j ? i * n + j : j * n + i;
      if (!ids.has(k)) { ids.set(k, pairs.length); pairs.push(i < j ? [i, j] : [j, i]); }
      return ids.get(k);
    };
    for (const k of area.keys()) idOf(...k.split('|').map(Number));
    const conds = (opts.conditions || conditions(facets, js)).map((c) => {
      let s = 1;
      const v = c.vars.map(([i, j]) => { if (i > j) s = -s; return idOf(i, j); });
      return { v, s };
    });
    // 「前後が同じ（または逆）」とわかっている組をまとめる。0 番は、答えが決まっている組（+1）
    const m = pairs.length, root = Array.from({ length: m + 1 }, (_, i) => i), par = new Array(m + 1).fill(1);
    const find = (x) => { let s = 1; while (root[x] !== x) { s *= par[x]; x = root[x]; } return [x, s]; };
    const join = (a, b, s) => {
      const [x, p] = find(a), [y, q] = find(b);
      if (x === y) return p * q === s;
      const [lo, hi] = x < y ? [x, y] : [y, x];
      root[hi] = lo; par[hi] = p * q * s;
      return true;
    };
    const none = []; none.exact = true;
    for (let k = 0; k < m; k++) { const f = fixed ? Math.sign(fixed(pairs[k][0], pairs[k][1])) : 0; if (f && !join(0, k + 1, f)) return none; }
    for (const c of conds) if (c.v.length === 2 && !join(c.v[0] + 1, c.v[1] + 1, c.s)) return none;
    const cls = pairs.map((_, k) => find(k + 1));
    const cost = new Map();
    pairs.forEach(([i, j], k) => {
      const [r, s] = cls[k], w = (area.get(i + '|' + j) || 0) + 1e-6;
      if (!cost.has(r)) cost.set(r, 0);
      cost.set(r, cost.get(r) + s * w * Math.sign(prefer(i, j)));      // 正なら +1 が好ましい
    });
    // 残る条件：4つの積、3つ組のひとめぐり
    const xs = [], tri = [];
    for (const c of conds) if (c.v.length === 4) xs.push({ r: c.v.map((k) => cls[k][0]), s: c.v.reduce((s, k) => s * cls[k][1], c.s) });
    const nb = facets.map(() => new Set());
    for (const [i, j] of pairs) nb[i].add(j);
    for (const [i, j] of pairs) for (const k of nb[j]) if (nb[i].has(k)) {
      const a = cls[ids.get(i * n + j)], b = cls[ids.get(j * n + k)], c = cls[ids.get(i * n + k)];
      tri.push({ r: [a[0], b[0], c[0]], s: [a[1], b[1], -c[1]] });      // i>j, j>k, k>i の3つがそろって同じにならない
    }
    const uses = new Map();
    const use = (r, c) => { if (!uses.has(r)) uses.set(r, []); uses.get(r).push(c); };
    const seen = new Set();
    for (const c of xs.concat(tri)) {
      const q = c.r, w = c.s, M = m + 1;
      const key = q.length === 3 ? ((q[0] * M + q[1]) * M + q[2]) * 8 + (w[0] > 0 ? 4 : 0) + (w[1] > 0 ? 2 : 0) + (w[2] > 0 ? 1 : 0) : q.join() + '/' + w;
      if (seen.has(key)) continue;
      seen.add(key);
      for (let i = 0; i < q.length; i++) if (q.indexOf(q[i]) === i) use(q[i], c);
    }
    // 答え（0 = まだ、+1／-1）。何万回も読み書きするので、数の配列にする
    const val = new Int8Array(m + 1), trail = [];
    val[0] = 1;
    const set = (r0, v0) => {
      const todo = [[r0, v0]];
      while (todo.length) {
        const [r, v] = todo.pop();
        if (val[r]) { if (val[r] !== v) return false; continue; }
        val[r] = v; trail.push(r);
        const cs = uses.get(r);
        if (cs) for (let k = 0; k < cs.length; k++) if (!force(cs[k], todo)) return false;
      }
      return true;
    };
    const force = (c, todo) => {
      const R = c.r;
      let free = 0, count = 0;     // まだ決まっていない組と、その出てくる回数（2種類以上なら、まだ何も言えない）
      for (let i = 0; i < R.length; i++) if (!val[R[i]]) { if (!count) free = R[i]; else if (R[i] !== free) return true; count++; }
      if (!Array.isArray(c.s)) {
        let p = c.s;
        for (let i = 0; i < R.length; i++) if (val[R[i]]) p *= val[R[i]];
        if (!count) return p > 0;
        if (count % 2) todo.push([free, p]); else if (p < 0) return false;
        return true;
      }
      const S = c.s, bad = (x) => { const w = S[0] * (val[R[0]] || x); return w === S[1] * (val[R[1]] || x) && w === S[2] * (val[R[2]] || x); };
      if (!count) return !bad(0);
      const p = bad(1), q = bad(-1);
      if (p && q) return false;
      if (p) todo.push([free, -1]); else if (q) todo.push([free, 1]);
      return true;
    };
    const undo = (to) => { while (trail.length > to) val[trail.pop()] = 0; };
    const first = [];
    for (const c of uses.get(0) || []) if (!force(c, first)) return none;
    for (const [r, v] of first) if (!set(r, v)) return none;
    const vars = Array.from(cost.keys()).filter((r) => r !== 0).sort((a, b) => Math.abs(cost.get(b)) - Math.abs(cost.get(a)));
    const costs = vars.map((r) => cost.get(r));
    const price = () => { let s = 0; for (let k = 0; k < vars.length; k++) if (val[vars[k]] * costs[k] < 0) s += Math.abs(costs[k]); return s; };
    // 前後の関係から、1列の順位にする（ひとめぐりしていたら null）。決まらないところは、元の順位（opts.order があればその値）の小さい方から
    const low = (i) => (opts.order ? opts.order[i] : facets[i].z);
    const rank = () => {
      const up = facets.map(() => []), deg = new Array(n).fill(0), z = new Array(n);
      pairs.forEach(([i, j], k) => { const v = val[cls[k][0]] * cls[k][1], [lo, hi] = v > 0 ? [j, i] : [i, j]; up[lo].push(hi); deg[hi]++; });
      const left = new Set(facets.map((_, i) => i));
      for (let r = 0; r < n; r++) {
        let b = -1;
        for (const i of left) if (!deg[i] && (b < 0 || low(i) < low(b))) b = i;
        if (b < 0) return null;
        z[b] = r; left.delete(b);
        for (const j of up[b]) deg[j]--;
      }
      return z;
    };
    const out = [];
    let nodes = 0;
    const worst = () => (out.length < opts.max ? Infinity : out[out.length - 1].cost);
    const go = (k) => {
      if (++nodes > opts.nodes || (opts.until && performance.now() > opts.until)) { nodes = Math.max(nodes, opts.nodes + 1); return; }
      if (price() >= worst()) return;
      while (k < vars.length && val[vars[k]]) k++;
      if (k === vars.length) {
        const z = rank();
        if (!z) return;
        out.push({ z, cost: price() });
        out.sort((a, b) => a.cost - b.cost);
        if (out.length > opts.max) out.pop();
        return;
      }
      const r = vars[k], good = cost.get(r) < 0 ? -1 : 1;
      for (const v of [good, -good]) {
        const at = trail.length;
        if (set(r, v)) go(k + 1);
        undo(at);
      }
    };
    go(0);
    out.exact = nodes <= opts.nodes;
    out.nodes = nodes;
    return out;
  }

  O.Layers = { joints, conditions, check, solve, overlapPairs };
})(window.Origami = window.Origami || {});

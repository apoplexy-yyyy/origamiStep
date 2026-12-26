// 立体の剛体折り：面を3次元の剛体として回し、重なり順と貫通を幾何から求める
//
// 座標：x 右、y 下（画面と同じ）、z は見る人の方向（手前が +）。紙の厚さは 0。
// 幾何（3次元の位置）と描画の重なり順位（rank）は分けて持つ：
//   - 同じ平面に重なる面どうしの前後だけを rank で決める（rank は形を一切変えない）
//   - それ以外の前後は、重なった部分での奥行き（z）の比較で決める
(function (O) {
  'use strict';
  const G = O.G;

  // ---- 3次元ベクトル ------------------------------------------------------
  const V = {
    sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
    add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
    mul: (a, s) => [a[0] * s, a[1] * s, a[2] * s],
    dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
    cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
    len: (a) => Math.hypot(a[0], a[1], a[2]),
  };
  V.norm = (a) => V.mul(a, 1 / (V.len(a) || 1));
  const to3 = (p) => [p[0], p[1], p[2] || 0];

  // 回転行列（行ごと）
  const matVec = (R, v) => [V.dot(R[0], v), V.dot(R[1], v), V.dot(R[2], v)];
  const matMul = (A, B) => A.map((row) => [0, 1, 2].map((j) => row[0] * B[0][j] + row[1] * B[1][j] + row[2] * B[2][j]));
  const transpose = (A) => [0, 1, 2].map((i) => [A[0][i], A[1][i], A[2][i]]);
  const IDENT = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  // 軸 u（単位）まわりに角度 a 回す（右手系）
  function axisRot(u, a) {
    const c = Math.cos(a), s = Math.sin(a), k = 1 - c, [x, y, z] = u;
    return [
      [c + x * x * k, x * y * k - z * s, x * z * k + y * s],
      [y * x * k + z * s, c + y * y * k, y * z * k - x * s],
      [z * x * k - y * s, z * y * k + x * s, c + z * z * k],
    ];
  }
  // 2本の単位ベクトル (a1,b1) を (a2,b2) に移す回転（同じ角度をなすこと）
  function frameRot(a1, b1, a2, b2) {
    const basis = (a, b) => {
      const e1 = V.norm(a);
      const e2 = V.norm(V.sub(b, V.mul(e1, V.dot(b, e1))));
      return [e1, e2, V.cross(e1, e2)];
    };
    const F1 = basis(a1, b1), F2 = basis(a2, b2);
    // R = F2^T · F1（F の行が基底）
    return matMul(transpose(F2), F1);
  }
  // 剛体変換 { R, c }：p → c + R(p − c)
  const applyT = (T, p) => V.add(T.c, matVec(T.R, V.sub(to3(p), T.c)));

  // ---- 平面と奥行き --------------------------------------------------------
  function planeOf(poly) {
    let n = [0, 0, 0];
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i], q = poly[(i + 1) % poly.length];
      n = V.add(n, [(p[1] - q[1]) * (p[2] + q[2]), (p[2] - q[2]) * (p[0] + q[0]), (p[0] - q[0]) * (p[1] + q[1])]);
    }
    n = V.norm(n);
    return { n, d: V.dot(n, poly[0]) };
  }
  const depthAt = (pl, x, y) => (Math.abs(pl.n[2]) < 1e-9 ? null : (pl.d - pl.n[0] * x - pl.n[1] * y) / pl.n[2]);

  // 3次元多角形の面積
  function area3(poly) {
    let s = [0, 0, 0];
    for (let i = 0; i < poly.length; i++) s = V.add(s, V.cross(poly[i], poly[(i + 1) % poly.length]));
    return V.len(s) / 2;
  }

  // 凸多角形どうしの重なり（上から見た図、xy）
  function overlap2(a, b) {
    let out = a;
    const cb = G.centroid(b);
    for (let i = 0; i < b.length && out.length >= 3; i++) {
      const p = b[i], q = b[(i + 1) % b.length];
      const sgn = G.side(cb, p, q) >= 0 ? 1 : -1;
      out = G.clip(out, p, q, sgn);
    }
    return out.length >= 3 ? out : [];
  }

  const TOL_Z = 1e-7;     // これより奥行きの差が小さければ「同じ平面で接している」とみなす
  const TOL_IN = 1e-6;    // 境界から内側への余裕（境界で触れているだけは貫通にしない）

  // 上から見た範囲が離れていれば、重なりを調べるまでもない
  const NONE = { rel: 0 };
  const boxOf = (it) => {
    if (it.box) return it.box;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const p of it.p2) { if (p[0] < x0) x0 = p[0]; if (p[0] > x1) x1 = p[0]; if (p[1] < y0) y0 = p[1]; if (p[1] > y1) y1 = p[1]; }
    return (it.box = [x0, y0, x1, y1]);
  };
  const apart = (A, B) => { const a = boxOf(A), b = boxOf(B); return a[2] < b[0] || b[2] < a[0] || a[3] < b[1] || b[3] < a[1]; };

  // 目に見えないほど細い重なり（幅がおよそ 0.0004 未満）。となり合う紙が、遠近感でわずかに重なって見えるだけの所（検査のときだけ、前後を調べない）
  function hair(ov) {
    let L = 0;
    for (let i = 0; i < ov.length; i++) for (let j = i + 1; j < ov.length; j++) L = Math.max(L, G.len(G.sub(ov[i], ov[j])));
    return Math.abs(G.area(ov)) < L * 4e-4;
  }

  // A と B の前後関係：+1 = A が手前、-1 = B が手前、0 = 重ならない
  // mixed: 重なりの中で前後が入れ替わる（＝どこかで突き抜けている）
  // tol：これより奥行きの差が小さければ同じ平面とみなす（ふだんは TOL_Z）
  function relation(A, B, tol) {
    tol = tol || TOL_Z;
    if (apart(A, B)) return NONE;
    const ov = overlap2(A.p2, B.p2);
    if (!ov.length || Math.abs(G.area(ov)) < 1e-9) return { rel: 0 };
    const c = G.centroid(ov);
    // 重なりの内側に少し寄せた点で比べる（辺の上の点は接しているだけのことがある）
    const samples = [c].concat(ov.map((p) => G.lerp(p, c, 0.15)));
    let pos = 0, neg = 0;
    // 同じ平面で重なるときの前後：
    //   同じ剛体（group）の面どうし … 元の重なり順（zs）。その剛体が裏返っていれば（flip）逆順
    //   違う剛体どうし             … rank（折り始めは元の順、終わり近くは折り上がりの順）
    const sameGroup = A.group != null && A.group === B.group;
    const tie = sameGroup
      ? (A.flip ? -1 : 1) * Math.sign(A.zs - B.zs)
      : A.rank === B.rank ? 0 : A.rank > B.rank ? 1 : -1;
    let zfight = false;
    for (const [x, y] of samples) {
      const za = depthAt(A.pl, x, y), zb = depthAt(B.pl, x, y);
      if (za == null || zb == null) continue;
      let s = Math.abs(za - zb) < tol ? tie : za > zb ? 1 : -1;
      if (Math.abs(za - zb) < tol && tie === 0) zfight = true;
      if (s > 0) pos++; else if (s < 0) neg++;
    }
    if (!pos && !neg) return { rel: 0, zfight };
    return { rel: pos >= neg ? 1 : -1, mixed: pos > 0 && neg > 0, zfight, ov };
  }

  const meets = (A, B) => { const ov = overlap2(A.p2, B.p2); return ov.length > 0 && Math.abs(G.area(ov)) >= 1e-9; };

  // 3次元で A の辺が B の内部を横切るか（境界で触れているだけは除く）
  function edgePierces(A, B) {
    const { n, d } = B.pl;
    for (let i = 0; i < A.p3.length; i++) {
      const p = A.p3[i], q = A.p3[(i + 1) % A.p3.length];
      const sp = V.dot(n, p) - d, sq = V.dot(n, q) - d;
      if (!(sp > TOL_Z && sq < -TOL_Z) && !(sp < -TOL_Z && sq > TOL_Z)) continue;
      const x = V.add(p, V.mul(V.sub(q, p), sp / (sp - sq)));
      if (insideStrict(B, x)) return x;
    }
    return null;
  }
  function insideStrict(B, x) {
    const P = B.p3, n = B.pl.n;
    let sign = 0;
    for (let i = 0; i < P.length; i++) {
      const e = V.sub(P[(i + 1) % P.length], P[i]);
      const L = V.len(e);
      if (L < 1e-12) continue;
      const s = V.dot(V.cross(e, V.sub(x, P[i])), n) / L;
      if (Math.abs(s) < TOL_IN) return false;
      const sg = s > 0 ? 1 : -1;
      if (!sign) sign = sg; else if (sg !== sign) return false;
    }
    return true;
  }

  // items: [{ id, p3:[[x,y,z]...], rank }]、adj: Set("idA|idB")（折り線でつながった面どうし）
  // 返り値: { order: [item の添字を奥→手前の順], issues: [...] }
  function analyze(items, adj, opts) {
    opts = opts || {};
    for (const it of items) {
      it.p2 = it.p3.map((p) => [p[0], p[1]]);
      it.pl = planeOf(it.p3);
      it.box = null;
    }
    const n = items.length;
    const above = items.map(() => []);   // above[i] = i より手前にあるもの
    const indeg = new Array(n).fill(0);
    const issues = [];
    const isAdj = (a, b) => adj && (adj.has(a.id + '|' + b.id) || adj.has(b.id + '|' + a.id));
    const rels = new Map();   // 重なっている組の前後（時間をまたいだ入れ替わりの検出用）
    const sameGroup = new Set();
    rels.sameGroup = sameGroup;
    rels.at = new Map(items.map((it) => [it.id, it.p3]));   // そのときの立体の位置（crossings で使う）
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const A = items[i], B = items[j];
        if (!opts.check && apart(A, B)) continue;
        let r, fx;
        // 描くだけのとき：前後が決まっている組は、重なって見えるかどうかだけを調べる
        const known = (!opts.check || opts.sure) && opts.loose ? opts.fixed(A, B) : 0;
        if (known) {
          const seen = opts.rest && opts.rest(A, B);
          if (!(seen == null ? meets(A, B) : seen)) continue;
          r = { rel: fx = known };
        } else {
          r = relation(A, B, opts.tol);
          // fixed：前後が決まっている組（重なって見えるときだけ使う）
          fx = r.rel && opts.fixed ? opts.fixed(A, B) : 0;
          // 細すぎる重なりの前後は数えない（前後が決まっている組は、決まりのほうを使う。3次元で突き抜けているかは、このあとも調べる）
          if (opts.check && !fx && fx !== null && r.rel && hair(r.ov)) r = { rel: 0 };
        }
        if (fx || fx === null) r = { rel: fx || 0 };
        if (r.rel > 0) { above[j].push(i); indeg[i]++; }
        else if (r.rel < 0) { above[i].push(j); indeg[j]++; }
        if (r.rel) {
          if (!fx) rels.set(A.id + '|' + B.id, r.rel);
          if (A.group != null && A.group === B.group) sameGroup.add(A.id + '|' + B.id);
        }
        if (!opts.check) continue;
        if (r.zfight) issues.push({ type: 'zfight', a: A.id, b: B.id });
        if (!fx && opts.loose && opts.loose(A, B)) continue;   // わずかにたわんで通る紙（真横を向いて、重なって見えない一瞬）
        if (fx || fx === null || isAdj(A, B)) continue;  // つながった面は折り線で接しているので衝突判定から除く
        const x = edgePierces(A, B) || edgePierces(B, A);
        if (x) issues.push({ type: 'penetration', a: A.id, b: B.id, at: x });
        else if (r.mixed) issues.push({ type: 'stack', a: A.id, b: B.id });
      }
    }
    // 奥から順に並べる（決まらないところは元の rank の小さい方から）
    const order = [];
    const ready = [];
    for (let i = 0; i < n; i++) if (!indeg[i]) ready.push(i);
    const done = new Array(n).fill(false);
    while (order.length < n) {
      if (!ready.length) {
        // 循環（どこかで突き抜けている）：一番奥らしいものから無理に出す
        let best = -1;
        for (let i = 0; i < n; i++) if (!done[i] && (best < 0 || items[i].rank < items[best].rank)) best = i;
        if (opts.check) issues.push({ type: 'cycle', a: items[best].id });
        ready.push(best);
        indeg[best] = 0;
      }
      ready.sort((a, b) => items[a].rank - items[b].rank || a - b);
      const i = ready.shift();
      if (done[i]) continue;
      done[i] = true;
      order.push(i);
      for (const j of above[i]) if (!done[j] && --indeg[j] === 0) ready.push(j);
    }
    return { order, issues, rels };
  }

  // B がまるごと A の面のどちら側にあるか（A の頂点の順で決まる表側なら 1、裏側なら -1、またぐ・同じ平面なら 0）
  function sideOf(A, B) {
    let n = [0, 0, 0];
    for (let i = 2; i < A.length; i++) n = V.add(n, V.cross(V.sub(A[i - 1], A[0]), V.sub(A[i], A[0])));
    const L = V.len(n);
    if (L < 1e-9) return 0;
    const s = B.map((p) => V.dot(n, V.sub(p, A[0])) / L), lo = Math.min(...s), hi = Math.max(...s);
    return lo > -1e-5 && hi > 1e-3 ? 1 : hi < 1e-5 && lo < -1e-3 ? -1 : 0;
  }

  // 前のフレームと比べて、重なったままの組の前後が入れ替わったか（厚さ0の層の「すり抜け」）
  // 隣接している面どうしも含める（つながっていても、相手をすり抜けてはいけない）
  function crossings(prevRels, rels) {
    const sameGroupKeys = rels.sameGroup;
    const out = [];
    if (!prevRels) return out;
    for (const [key, r] of rels) {
      if (sameGroupKeys && sameGroupKeys.has(key)) continue;   // 同じ剛体の面どうしは、すり抜けようがない
      const p = prevRels.get(key);
      if (p && p !== r) {
        const [a, b] = key.split('|').map(Number);
        // 面が真横を向いた瞬間は、すり抜けていなくても見かけの前後が入れ替わる。相手の面の同じ側にいるままなら数えない
        const P = prevRels.at, Q = rels.at;
        const stays = (x, y) => { const u = sideOf(P.get(x), P.get(y)); return u && u === sideOf(Q.get(x), Q.get(y)); };
        // 同じ平面に重なった2枚が、いっしょに裏返ったときも同じ
        const turns = (x) => Math.sign(planeOf(P.get(x)).n[2]) !== Math.sign(planeOf(Q.get(x)).n[2]);
        const level = (M) => { const { n, d } = planeOf(M.get(a)); return M.get(b).every((p) => Math.abs(V.dot(n, p) - d) < 1e-5); };
        if (P && Q && P.has(a) && P.has(b) && (stays(a, b) || stays(b, a) || (level(P) && level(Q) && turns(a) && turns(b)))) continue;
        out.push({ type: 'crossing', a, b });
      }
    }
    return out;
  }

  O.Rigid = { V, axisRot, frameRot, applyT, matVec, matMul, IDENT, planeOf, area3, analyze, crossings, overlap2 };
})(window.Origami = window.Origami || {});

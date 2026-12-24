// 手順の初期値：今の紙の形から、畳む・中割り折り・花弁折りが自然に折れる指定を探す
//
// O.Suggest.find(facets, type) → 手順データの配列（自然なものから順）。見つからなければ []
// 候補は、どれも実際にエンジンで折れることを確かめてから返す。
(function (O) {
  'use strict';
  const G = O.G;
  const EPS = 1e-6;
  // 丸めると、前に付けた折りすじとわずかにずれて細いすき間ができるので、桁を多く残す
  const rd = (v) => { const x = Math.round(v * 1e12) / 1e12; return x === 0 ? 0 : x; };
  const rp = (p) => [rd(p[0]), rd(p[1])];
  const same = (p, q) => G.len(G.sub(p, q)) < 1e-5;
  const onLine = (p, a, b) => Math.abs(G.cross(G.norm(G.sub(b, a)), G.sub(p, a))) < 1e-5;
  const area = (pts) => Math.abs(pts.reduce((s, p, i) => s + G.cross(p, pts[(i + 1) % pts.length]), 0)) / 2;
  const angleOf = (u, v) => Math.acos(Math.max(-1, Math.min(1, G.dot(G.norm(u), G.norm(v)))));

  // 同じ直線の上で続いている線分を、1本にまとめる
  function mergeSegs(segs) {
    const lines = [];
    // 長いものから見る（短い線分を基準にすると、向きの誤差が大きくなる）
    const byLen = segs.slice().sort((x, y) => G.len(G.sub(y[1], y[0])) - G.len(G.sub(x[1], x[0])));
    for (const [a, b] of byLen) {
      if (G.len(G.sub(b, a)) < 1e-5) continue;
      let L = lines.find((l) => onLine(a, l.a, l.b) && onLine(b, l.a, l.b));
      if (!L) { L = { a, b, d: G.norm(G.sub(b, a)), iv: [] }; lines.push(L); }
      const t = [a, b].map((p) => G.dot(G.sub(p, L.a), L.d)).sort((x, y) => x - y);
      L.iv.push(t);
    }
    const out = [];
    for (const L of lines) {
      L.iv.sort((x, y) => x[0] - y[0]);
      let cur = null;
      const put = () => cur && out.push([G.add(L.a, G.mul(L.d, cur[0])), G.add(L.a, G.mul(L.d, cur[1]))]);
      for (const [lo, hi] of L.iv) {
        if (cur && lo <= cur[1] + 0.005) cur[1] = Math.max(cur[1], hi);
        else { put(); cur = [lo, hi]; }
      }
      put();
    }
    return out;
  }

  // 計算した線とほとんど同じ折りすじがもうあれば、その折りすじを使う
  function snapLine(a, b, creases) {
    const c = creases.find((l) => G.len(G.sub(l[1], l[0])) > 0.01 && [a, b].every((p) => Math.abs(G.cross(G.norm(G.sub(l[1], l[0])), G.sub(p, l[0]))) < 1e-4));
    return (c || [a, b]).map(rp);
  }

  function hull(points) {
    const P = points.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const half = (list) => {
      const h = [];
      for (const p of list) {
        while (h.length > 1 && G.cross(G.sub(h[h.length - 1], h[h.length - 2]), G.sub(p, h[h.length - 1])) <= EPS) h.pop();
        h.push(p);
      }
      h.pop();
      return h;
    };
    return half(P).concat(half(P.slice().reverse()));
  }

  // 折れていないつながりでまとめた「1枚」ごとの面
  function sheets(facets, js) {
    const id = facets.map((_, i) => i);
    const find = (i) => (id[i] === i ? i : (id[i] = find(id[i])));
    for (const q of js) if (q.flat) id[find(q.i)] = find(q.j);
    const map = new Map();
    facets.forEach((f, i) => { const r = find(i); if (!map.has(r)) map.set(r, []); map.get(r).push(f); });
    return Array.from(map.values());
  }

  // 左右対称な畳み方（水風船の基本形・正方基本形の形）。
  // 紙の形の対称軸について鏡写しの2本と、そのまん中を通る1本の組を探す。手で付けた折りすじは
  // 1点で交わらないことがあるので、少しのずれ（TOL）は許し、ぴったり対称な線に直して使う
  const TOL = 0.03;
  function symmetric(facets, creases, emit) {
    const H = hull([].concat(...facets.map((f) => f.pts)));
    const size = Math.max(...H.map((p) => Math.max(...H.map((q) => G.len(G.sub(p, q))))));
    const tol = TOL * size, ctr = G.centroid(H);
    const dir = (l) => G.norm(G.sub(l[1], l[0]));
    const dist = (p, l) => Math.abs(G.cross(dir(l), G.sub(p, l[0])));
    const turn = (d, e) => Math.asin(Math.min(1, Math.abs(G.cross(d, e))));      // 2つの向きの差（0〜90°）
    const meet = (p, d, q, e) => { const den = G.cross(d, e); return Math.abs(den) < 1e-9 ? null : G.add(p, G.mul(d, G.cross(G.sub(q, p), e) / den)); };
    // 対称軸：頂点や辺の中点と、中心を通る線
    const axes = [];
    H.forEach((p, i) => {
      for (const q of [p, G.mul(G.add(p, H[(i + 1) % H.length]), 0.5)]) {
        const d = G.norm(G.sub(q, ctr));
        if (axes.some((e) => turn(d, e) < 1e-4)) continue;
        if (H.every((a) => { const r = G.reflect(a, ctr, G.add(ctr, d)); return H.some((b) => G.len(G.sub(r, b)) < 1e-4); })) axes.push(d);
      }
    });
    // v から d の向きに、折りすじ l の分だけのびる線。紙のふちの近くまで付いていれば、ふちまでのばす
    const rays = (v, d, l) => [1, -1].map((sg) => {
      const u = G.mul(d, sg);
      let edge = Infinity;
      H.forEach((p, i) => {
        const w = G.sub(H[(i + 1) % H.length], p), den = G.cross(u, w);
        if (Math.abs(den) < 1e-9) return;
        const t = G.cross(G.sub(p, v), w) / den, k = G.cross(G.sub(p, v), u) / den;
        if (t > 1e-6 && k > -1e-6 && k < 1 + 1e-6) edge = Math.min(edge, t);
      });
      const own = l ? Math.max(...l.map((p) => G.dot(G.sub(p, v), u))) : edge;
      const len = own > edge - 2 * tol ? edge : own;
      return len > tol ? { e: G.add(v, G.mul(u, len)), len, a: Math.atan2(u[1], u[0]) } : null;
    });
    const corner = (l) => Math.min(...H.map((p) => dist(p, l)));
    for (const ax of axes) {
      const on = G.add(ctr, ax);
      const mir = (l) => l.map((p) => G.reflect(p, ctr, on));
      for (let i = 0; i < creases.length; i++) for (let j = i + 1; j < creases.length; j++) {
        const A = creases[i], B = creases[j], mb = mir(B);
        const th = turn(dir(A), ax);
        if (th < Math.PI / 12 || th > Math.PI * 5 / 12 || turn(dir(A), dir(mb)) > 0.06) continue;
        const va = meet(A[0], dir(A), ctr, ax), vb = meet(B[0], dir(B), ctr, ax);
        if (!va || !vb || G.len(G.sub(va, vb)) > tol) continue;
        // 紙の角をより正確に通っている方に、もう片方を合わせる
        const useA = corner(A) <= corner(B) + 1e-9;
        const base = { v: useA ? va : vb, a: useA ? A : mb, more: 0 };
        const tries = [base];
        // 2本がぴったり鏡写しでないなら手で付けたずれとみて、紙の角を通る45°の線に直したものを先に試す
        if (G.len(G.sub(va, vb)) > 1e-5 || turn(dir(A), dir(mb)) > 1e-5 || corner(base.a) > 1e-5) {
          const d = dir(base.a);
          const d45 = [1, -1].map((sg) => G.norm(G.add(ax, G.mul([-ax[1], ax[0]], sg)))).find((e) => turn(d, e) < 0.06) || d;
          const P = H.reduce((m, p) => (dist(p, base.a) < dist(m, base.a) - 1e-6 ? p : m));
          const q = dist(P, base.a) < tol ? P : base.v;
          const v2 = meet(q, d45, ctr, ax);
          if (v2 && G.len(G.sub(v2, base.v)) < 2 * tol) {
            base.more = 0.5;
            const move = (p) => G.add(v2, G.mul(d45, G.dot(G.sub(p, v2), d45)));
            tries.unshift({ v: v2, a: base.a.map(move), more: 0 });
          }
        }
        for (const { v, a, more } of tries) {
          const b = mir(a);
          if (!H.every((p, k) => Math.abs(G.side(v, p, H[(k + 1) % H.length])) > tol)) continue;
          const ra = rays(v, dir(a), a), rb = rays(v, dir(b), b);
          const across = [-ax[1], ax[0]];
          for (const [d, ok] of [[across, th > Math.PI / 6 - 1e-3], [ax, th < Math.PI / 3 + 1e-3]]) {
            if (!ok) continue;
            const C = creases.find((c) => turn(dir(c), d) < 0.06 && dist(v, c) < tol && c.every((p) => G.len(G.sub(p, v)) > tol) && G.dot(G.sub(c[0], v), G.sub(c[1], v)) < 0);
            if (!C && d === ax) continue;   // まだ付いていない折りすじを補うのは、軸に直角な線だけ
            const rc = rays(v, d, C);
            const rs = [...ra, ...rb, ...rc];
            if (rs.some((r) => !r)) continue;
            rs.sort((x, y) => x.a - y.a);
            emit(v, rs, rc, (C ? 0 : 1.2) + Math.abs(d[1]) / 4 + more);
          }
        }
      }
    }
  }

  // 左右の先を外へかぶせながら、半分に折る（はかまの足など）。
  // 紙の左右のとがった先を結ぶ線の上で、内向きの斜めの折りすじ2本が、上下対称に出ている点を探す
  function tipFolds(facets, creases) {
    const H = hull([].concat(...facets.map((f) => f.pts))), out = [];
    const size = Math.max(...H.map((p) => Math.max(...H.map((q) => G.len(G.sub(p, q))))));
    const exit = (p, d) => Math.min(...H.map((a, i) => {
      const w = G.sub(H[(i + 1) % H.length], a), den = G.cross(d, w);
      if (Math.abs(den) < 1e-9) return Infinity;
      const t = G.cross(G.sub(a, p), w) / den, k = G.cross(G.sub(a, p), d) / den;
      return t > 1e-6 && k > -1e-6 && k < 1 + 1e-6 ? t : Infinity;
    }));
    for (let i = 0; i < H.length; i++) for (let j = i + 1; j < H.length; j++) {
      const [A, B] = H[i][0] <= H[j][0] ? [H[i], H[j]] : [H[j], H[i]], d = G.norm(G.sub(B, A)), len = G.len(G.sub(B, A));
      const n = [-d[1], d[0]], mid = G.lerp(A, B, 0.5);
      // 上下にも左右にも対称な形だけ
      if (!H.every((p) => [G.reflect(p, A, B), G.reflect(p, mid, G.add(mid, n))].every((q) => H.some((r) => G.len(G.sub(q, r)) < 1e-4)))) continue;
      const high = Math.max(...H.map((p) => Math.abs(G.dot(G.sub(p, A), n))));
      if (high < 0.05 * size) continue;
      const spots = new Map();
      for (const c of creases) for (const [p, q] of [[c[0], c[1]], [c[1], c[0]]]) {
        const u = G.norm(G.sub(q, p)), den = G.cross(u, d);
        if (Math.abs(den) < 0.2 || G.dot(u, d) < 0.2) continue;
        const x = G.add(p, G.mul(u, G.cross(G.sub(A, p), d) / den)), at = G.dot(G.sub(x, A), d);
        if (at < 0.03 * len || at > 0.45 * len || !onLine(x, p, q)) continue;
        const lo = G.dot(G.sub(p, x), u), hi = G.dot(G.sub(q, x), u);
        if (lo > 1e-4 || hi < 0.02 * size) continue;
        const ang = angleOf(u, d), key = at.toFixed(3) + '|' + ang.toFixed(3);
        const e = spots.get(key) || { at, ang, sides: new Set() };
        e.sides.add(Math.sign(G.cross(d, u)));
        spots.set(key, e);
      }
      // 斜めの折りすじがまだ無ければ、先のとなりの角の真下から、45° に折る（細長い形だけ）
      if (![...spots.values()].some((s) => s.sides.size > 1) && len > 2 * high * 1.3) {
        const at = Math.min(...H.filter((p) => Math.abs(G.dot(G.sub(p, A), n)) > high - 1e-6).map((p) => G.dot(G.sub(p, A), d)));
        if (at > 0.03 * len) spots.set('', { at, ang: Math.PI / 4, sides: new Set([1, -1]), added: true });
      }
      for (const { at, ang, sides, added } of spots.values()) {
        if (sides.size < 2 || high / Math.tan(ang) > len / 2 - at + 1e-6) continue;   // 左右の斜めの線が、紙の上で交わる
        const ends = [[A, d], [B, G.mul(d, -1)]].map(([T, e]) => ({ T, L: G.add(T, G.mul(e, at)), e }));
        const lines = [{ line: ends.map((x) => rp(x.L)), kind: 'valley' }];
        for (const { T, L, e } of ends) {
          for (const sg of [1, -1]) {
            const u = G.add(G.mul(e, Math.cos(ang)), G.mul(n, sg * Math.sin(ang)));
            lines.push({ line: [rp(L), rp(G.add(L, G.mul(u, exit(L, u))))], kind: 'mountain' });
          }
          lines.push({ line: [rp(T), rp(L)], kind: 'mountain' });
        }
        // 細長くて、先がとがった形ほど、この折り方が自然。正方形では、ほかの畳み方を先にすすめる
        const rank = (added ? 9 : len > 2 * high * 1.3 ? -1 : 6) + Math.abs(ang - Math.PI / 4) + Math.abs(d[1]) / 4;
        const still = [1, -1].map((sg) => G.add(mid, G.mul(n, sg * high * 0.4))).sort((x, y) => x[1] - y[1] || x[0] - y[0]);
        still.forEach((f, k) => {
          const make = (full) => Object.assign({ type: 'collapse', creases: lines, fixed: rp(f) }, full ? { full: true } : {});
          let diff = false;
          try { diff = moved(facets, make(true)) !== moved(facets, make(false)); } catch (err) { /* 折れない */ }
          if (diff) out.push({ rank: rank + k * 0.01, size: 1, y: 0, tip: true, step: make(true) });
          out.push({ rank: rank + k * 0.01 + (diff ? 0.02 : 0), size: 1, y: 0, tip: true, step: make(false) });
        });
      }
    }
    return out;
  }
  const moved = (facets, step) => O.Engine.compileStep(facets, step).pieces.reduce((s, p) => s + (p.moved ? area(p.pts) : 0), 0).toFixed(6);

  // 1か所に集まる折りすじから、平らに畳める組み合わせを探す
  function collapse(facets, js) {
    const creases = mergeSegs(js.filter((q) => q.flat).flatMap((q) => O.Engine.realSegs(facets, q)));
    // 折りすじの交点
    const vs = [];
    creases.forEach((A, i) => creases.forEach((B, j) => {
      if (j <= i) return;
      const r = G.sub(A[1], A[0]), s = G.sub(B[1], B[0]), den = G.cross(r, s);
      if (Math.abs(den) < 1e-9) return;
      const t = G.cross(G.sub(B[0], A[0]), s) / den, u = G.cross(G.sub(B[0], A[0]), r) / den;
      if (t < -EPS || t > 1 + EPS || u < -EPS || u > 1 + EPS) return;
      const p = G.add(A[0], G.mul(r, t));
      if (!vs.some((q) => same(p, q))) vs.push(p);
    }));
    const out = [];
    // rs: 使う折りすじ、odd: 1本（または1直線）だけ山折りにするもの
    const emit = (v, rs, odd, rank) => {
      const opp = (x) => rs.find((y) => Math.abs(Math.abs(x.a - y.a) - Math.PI) < 1e-5);
      const sector = (p) => { const a = Math.atan2(p[1] - v[1], p[0] - v[0]); const k = rs.findIndex((r) => r.a > a); return k < 0 ? 0 : k; };
      const sum = rs.map(() => 0), best = rs.map(() => null);
      for (const f of facets) {
        const c = G.centroid(f.pts), k = sector(c), w = area(f.pts);
        sum[k] += w;
        if (!best[k] || w > best[k].w + 1e-6 || (w > best[k].w - 1e-6 && c[1] > best[k].c[1] + 1e-6)) best[k] = { w, c };
      }
      // 動かさない部分：いちばん広いところ（同じなら下のほう）
      let k = -1;
      sum.forEach((w, i) => { if (best[i] && (k < 0 || w > sum[k] + 1e-6 || (w > sum[k] - 1e-6 && best[i].c[1] > best[k].c[1] + 1e-6))) k = i; });
      if (k < 0) return;
      const lines = [], used = new Set();
      for (const r of rs) {
        if (used.has(r)) continue;
        const o = opp(r), kind = odd.includes(r) ? 'mountain' : 'valley';
        const pair = o && odd.includes(o) === odd.includes(r);
        used.add(r); if (pair) used.add(o);
        lines.push({ line: [rp(r.e), rp(pair ? o.e : v)], kind });
      }
      lines.sort((x, y) => (x.kind === 'mountain') - (y.kind === 'mountain'));
      const size = rs.reduce((s, r) => s + r.len, 0) / rs.length;
      out.push({ rank, size, y: v[1], step: { type: 'collapse', creases: lines, fixed: rp(best[k].c) } });
    };
    symmetric(facets, creases, emit);
    out.push(...tipFolds(facets, creases));
    for (const v of vs) {
      const rays = [];
      for (const c of creases) {
        if (!onLine(v, c[0], c[1])) continue;
        const L = G.len(G.sub(c[1], c[0])), t = G.dot(G.sub(v, c[0]), G.norm(G.sub(c[1], c[0])));
        if (t < -1e-5 || t > L + 1e-5) continue;
        for (const e of c) if (!same(e, v)) rays.push({ e, len: G.len(G.sub(e, v)), a: Math.atan2(e[1] - v[1], e[0] - v[0]) });
      }
      rays.sort((x, y) => x.a - y.a);
      const opp = (x) => rays.find((y) => Math.abs(Math.abs(x.a - y.a) - Math.PI) < 1e-5);
      const gaps = (rs) => rs.map((r, i) => { const n = rs[(i + 1) % rs.length].a - r.a; return i === rs.length - 1 ? n + 2 * Math.PI : n; });
      const push = (rs, odd, rank) => emit(v, rs, odd, rank);
      const lines = [];
      for (const r of rays) { const o = opp(r); if (o && r.a < o.a) lines.push([r, o]); }
      // 3本の直線：水風船の基本形・正方基本形の形
      for (let i = 0; i < lines.length; i++) for (let j = i + 1; j < lines.length; j++) for (let k = j + 1; k < lines.length; k++) {
        const tri = [lines[i], lines[j], lines[k]];
        const rs = [].concat(...tri).sort((x, y) => x.a - y.a), g = gaps(rs);
        // いちばん広いすき間の両どなりでない直線を山折りにする。同じ広さなら、横に近いもの
        const wide = Math.max(...g);
        for (const l of tri) {
          const n = rs.indexOf(l[0]);
          if (Math.max(g[n], g[(n + 5) % 6]) > wide - 1e-6 && Math.min(...g) < wide - 1e-6) continue;
          push(rs, l, 1.5 + Math.abs(Math.sin(l[0].a)) / 4);
        }
      }
      // 4本の折りすじ：角の和が 180°になる組（つまみ折りなど）。せまいすき間のふち1本だけを山折りにする
      for (let i = 0; i < rays.length; i++) for (let j = i + 1; j < rays.length; j++) for (let k = j + 1; k < rays.length; k++) for (let l = k + 1; l < rays.length; l++) {
        const rs = [rays[i], rays[j], rays[k], rays[l]], g = gaps(rs);
        if (Math.abs(g[0] + g[2] - Math.PI) > 1e-5) continue;
        const n = g.indexOf(Math.min(...g));
        const flat = rs.filter((r) => rs.includes(opp(r))).length === 4;
        push(rs, [rs[n]], 2 + (flat ? 2 : 0));
        push(rs, [rs[(n + 1) % 4]], 2.5 + (flat ? 2 : 0));
      }
    }
    return out.sort((x, y) => (Math.abs(x.rank - y.rank) > 1e-6 ? x.rank - y.rank : Math.abs(x.size - y.size) > 1e-6 ? y.size - x.size : x.y - y.y));
  }

  // 背（折り目）の先がとがっているところを探し、先を折りこむ
  function reverse(facets, js) {
    const creases = mergeSegs(js.filter((q) => q.flat).flatMap((q) => O.Engine.realSegs(facets, q)));
    const out = [];
    for (const h of mergeSegs(js.filter((q) => !q.flat).map((q) => q.seg))) {
      for (const [tip, root] of [[h[0], h[1]], [h[1], h[0]]]) {
        const L = G.len(G.sub(root, tip)), d = G.norm(G.sub(root, tip));
        for (const sg of [1, -1]) {
          // 先の角に集まっている、背の sg 側の面
          const leg = facets.filter((f) => f.pts.some((p) => same(p, tip)) && G.side(G.centroid(f.pts), tip, root) * sg > EPS);
          if (leg.length < 2) continue;
          const far = leg.reduce((m, f) => f.pts.reduce((b, p) => {
            if (same(p, tip)) return b;
            const a = angleOf(d, G.sub(p, tip));
            return !b || a > b.a + 1e-6 ? { a, p } : b;
          }, m), null);
          if (!far || far.a > Math.PI * 0.45) continue;
          const n = G.mul([-d[1], d[0]], Math.sign(G.side(G.add(tip, [-d[1], d[0]]), tip, root)) * sg);
          const z = Math.max(...leg.map((f) => f.z));
          const put = (line, rank) => {
            const P = line[0];
            const t = G.len(G.sub(P, tip)) * 0.5;
            const side = G.add(tip, G.add(G.mul(d, t), G.mul(n, t * Math.tan(far.a / 2))));
            out.push({ rank, z, size: L, step: { type: 'reverse', hinge: [rp(tip), rp(root)], line: line.map(rp), tip: rp(G.add(tip, G.mul(G.sub(side, tip), 0.2))), side: rp(side) } });
          };
          // 背を横切る折りすじが付いていれば、それを使う
          for (const c of creases) {
            for (const [p, q] of [[c[0], c[1]], [c[1], c[0]]]) {
              const t = G.dot(G.sub(p, tip), d);
              if (!onLine(p, tip, root) || t < L * 0.05 || t > L * 0.95 || G.side(q, tip, root) * sg < EPS) continue;
              put([p, q], far.a);
            }
          }
          // なければ、先が背からだいたい直角に出る向きで折る
          const phi = Math.max(Math.PI / 4, (far.a + Math.PI / 2) / 2);
          const P = G.add(tip, G.mul(d, L * 0.4));
          const dir = G.add(G.mul(d, -Math.cos(phi)), G.mul(n, Math.sin(phi)));
          put([P, G.add(P, G.mul(dir, L * 0.4))], 10 + far.a);
        }
      }
    }
    return out.sort((x, y) => (Math.abs(x.rank - y.rank) > 1e-4 ? x.rank - y.rank : y.z - x.z || y.size - x.size));
  }

  // 左右対称な角を持つ1枚を探し、左右のふちを中心線へ合わせる線で花弁折りにする
  function petal(facets, js) {
    const creases = js.filter((q) => q.flat).flatMap((q) => O.Engine.realSegs(facets, q));
    const out = [];
    for (const sh of sheets(facets, js)) {
      const P = hull([].concat(...sh.map((f) => f.pts)));
      const z = Math.max(...sh.map((f) => f.z));
      P.forEach((T, i) => {
        const a = P[(i + P.length - 1) % P.length], b = P[(i + 1) % P.length];
        const u = G.norm(G.sub(a, T)), v = G.norm(G.sub(b, T)), beta = angleOf(u, v);
        if (beta > Math.PI * 0.75 || Math.abs(G.len(G.sub(a, T)) - G.len(G.sub(b, T))) > 1e-5) return;
        const ax = G.norm(G.add(u, v)), m = G.add(T, ax);
        if (!P.every((p) => { const q = G.reflect(p, T, m); return P.some((w) => same(w, q)); })) return;
        const ends = [u, v].map((e) => {
          const k = G.norm(G.add(e, ax));
          let far = 0;
          P.forEach((p, j) => {
            const s = G.sub(P[(j + 1) % P.length], p), den = G.cross(k, s);
            if (Math.abs(den) < 1e-9) return;
            const t = G.cross(G.sub(p, T), s) / den, w = G.cross(G.sub(p, T), k) / den;
            if (w > -1e-6 && w < 1 + 1e-6) far = Math.max(far, t);
          });
          const E = G.add(T, G.mul(k, far));
          return { E, out: G.add(T, G.mul(G.norm(G.add(e, k)), far * 0.4)) };
        });
        const H = [ends[0].E, ends[1].E], depth = G.dot(G.sub(H[0], T), ax);
        if (depth < 1e-3) return;
        out.push({ rank: 0, z, size: depth, step: {
          type: 'petal', hinge: snapLine(H[0], H[1], creases), lift: rp(G.add(T, G.mul(ax, depth * 0.15))),
          kites: ends.map((e) => ({ line: snapLine(T, e.E, creases), out: rp(e.out) })),
        } });
      });
    }
    return out.sort((x, y) => y.z - x.z || y.size - x.size);
  }

  // 引き出す：二つ折りの間にはさまれた角。左右で向かい合う角があれば、2つ同時を先にすすめる
  function pull(facets) {
    const spots = O.Engine.pullSpots(facets).sort((x, y) => y.z - x.z || y.rings.length - x.rings.length || y.P[1] - x.P[1] || x.P[0] - y.P[0]);
    const one = (...sp) => ({ type: 'pull', pulls: sp.map((x) => ({ at: rp(x.P) })) });
    const out = [];
    for (const [i, x] of spots.entries()) {
      const y = spots.find((q, j) => j > i && G.len(G.add(q.H, x.H)) < 1e-4 && G.dot(q.V, x.V) > 0.98 && onLine(q.P, x.P, G.add(x.P, x.H)) && q.rings.length === x.rings.length && G.dot(G.sub(q.P, x.P), x.H) > 1e-3);
      if (y) out.push({ step: one(...[x, y].sort((p, q) => p.P[0] - q.P[0])) });
      out.push({ step: one(x) });
      if (y) out.push({ step: one(y) });
    }
    // 角のまわりに束を回して引き出す形
    for (const q of O.Engine.swingSpots(facets)) if (!spots.some((x) => G.len(G.sub(x.P, q.at)) <= 0.02)) out.push({ step: { type: 'pull', pulls: [{ at: rp(q.at) }] } });
    // 折りこまれた角を、耳のように引き出す形。左右に2つあれば、同時に引き出すものを先にすすめる
    const ears = O.Engine.earSpots(facets), at = (x) => ({ at: rp(x.at) });
    for (const [i, x] of ears.entries()) {
      const y = ears.find((q, j) => j > i && q.up === x.up && Math.abs(q.B - x.B) < 1e-3 && Math.abs(q.phi - x.phi) < 1e-3);
      if (y) out.push({ step: { type: 'pull', pulls: [x, y].sort((p, q) => p.O[0] - q.O[0]).map(at) } });
      out.push({ step: { type: 'pull', pulls: [at(x)] } });
    }
    // 三角の袋を開いてつぶす形。左右に同じ大きさの三角があれば、2つ同時を先にすすめる
    // （上の候補のうち、ほかの形では引き出せず、三角をつぶす形になってしまうものは除く）
    const real = out.filter((c) => { try { return !O.Engine.compileStep(facets, c.step).squashPull; } catch (e) { return true; } });
    out.length = 0;
    out.push(...real);
    {
      const sq = O.Engine.squashPullSpots(facets).sort((x, y) => x.at[0] - y.at[0]);
      const used = new Set();
      sq.forEach((x, i) => {
        const j = sq.findIndex((q, k) => k > i && !used.has(k) && Math.abs(q.area - x.area) < 1e-6 && Math.abs(q.at[1] - x.at[1]) < 1e-4);
        if (j >= 0 && !used.has(i)) { used.add(j); out.push({ step: { type: 'pull', pulls: [x, sq[j]].map((q) => ({ at: rp(q.at) })) } }); }
      });
      sq.forEach((x) => out.push({ step: { type: 'pull', pulls: [{ at: rp(x.at) }] } }));
    }
    return out;
  }

  // 開いてつぶす：切れ目のある四角い袋。上に出ている袋から、右・左・下・上の順にすすめる
  function squash(facets) {
    const side = (q) => { const d = G.norm(q.spots[0].m); return Math.abs(d[1]) > 0.7 ? 0 : 1; };   // 0：横へ開く袋
    return O.Engine.pockets(facets).sort((x, y) => side(x) - side(y) || (side(x) ? y.to[1] - x.to[1] : y.to[0] - x.to[0]) || y.z - x.z)
      .map((q) => ({ step: { type: 'squash', to: rp(q.to) } }));
  }

  // 折れるか：動く面があり、途中の形もこわれない。花弁折りは、左右のふちの下の層も一緒に動くこと
  function works(facets, step) {
    try {
      // true: 動く面がない形と、つながっていた辺が折ったあとに離れる形は、ここでエラーになる
      const c = O.Engine.compileStep(facets, step, true);
      if (step.type === 'petal' && ![0, 1].every((i) => c.pieces.some((p) => p.plate === 'flap' + i) && c.pieces.some((p) => p.plate === 'side' + i))) return false;
      // 袋の上にほかの紙がかぶさっていて、開くとぶつかるものは除く
      if ((step.type === 'squash' || c.tipFold) && [0.3, 0.5, 0.7].some((t) => O.Engine.frame(c, t, { check: true }).issues.some((q) => q.type === 'penetration'))) return false;
      return [0.2, 0.5, 0.8, 1].every((t) => O.Engine.frame(c, t).every((f) => f.pts.every((p) => isFinite(p[0]) && isFinite(p[1]))));
    } catch (e) { return false; }
  }

  // 中割り折り：折り線 line だけから、背・折りこむ先・足の側を決める。自然なものから順に返す
  //   背　　：折り線と途中で交わる、2枚をつなぐ折り目
  //   先　　：折り線は、足の側で先のほうへ傾いていないと中へ入らない。その傾きで、背のどちらの端が先かが決まる
  //   足の側：図で線を引いた側をすすめる（line の2点が背の両側にあるときは、紙のある側をためす）
  // hint … 「点を点に合わせる」などで決めたときの、動かす側の点
  function reverseAt(facets, line, hint) {
    const js = O.Engine.joints(facets);
    const ll = G.len(G.sub(line[1], line[0]));
    if (ll < EPS) return [];
    const dir = G.norm(G.sub(line[1], line[0]));
    const top = (p) => Math.max(-1, ...facets.filter((q) => inside(q.pts, p)).map((q) => q.z));
    const cands = [];
    for (const h of mergeSegs(js.filter((q) => !q.flat).map((q) => q.seg))) {
      const hd = G.norm(G.sub(h[1], h[0])), L = G.len(G.sub(h[1], h[0])), den = G.cross(dir, hd);
      if (Math.abs(den) < 1e-4) continue;
      const along = G.cross(dir, G.sub(line[0], h[0])) / den;     // 背の上での、折り線と交わる位置
      const P = G.add(h[0], G.mul(hd, along));
      if (along < L * 0.01 || along > L * 0.99) continue;
      for (const ld of [dir, G.mul(dir, -1)]) {
        const c = G.dot(ld, hd);
        // 背に直角な線は、どちらの端も先になれる
        for (const end of Math.abs(c) < 1e-4 ? [0, 1] : [c > 0 ? 1 : 0]) {
          const sd = G.mul(hd, end ? 1 : -1);                    // 先の向き
          const len = end ? L - along : along;                   // 背の、先の側の長さ
          const side = G.add(P, G.mul(G.norm(G.add(ld, sd)), Math.min(0.01, len * 0.1)));
          const z = top(side);
          if (z < 0) continue;
          const tip = G.add(P, G.mul(sd, len * 0.9));
          // 線を引いた部分が、足の側にどれだけあるか（0〜1）
          const on = line.map((p) => G.dot(G.sub(p, P), ld));
          const share = (Math.max(0, on[0], on[1]) - Math.max(0, Math.min(on[0], on[1]))) / ll;
          const hs = hint ? (Math.sign(G.side(hint, line[0], line[1])) === Math.sign(G.side(tip, line[0], line[1])) ? 0 : 1) : 0;
          for (const splitHinge of [false, true]) {
            const step = { type: 'reverse', hinge: h.map(rp), line: line.map(rp), tip: rp(tip), side: rp(side) };
            if (splitHinge) step.splitHinge = true;
            cands.push({ step, hs, z, len, split: splitHinge ? 1 : 0, far: share > 0.6 ? 0 : share > 0.4 ? 1 : 2 });
          }
        }
      }
    }
    cands.sort((a, b) => a.hs - b.hs || a.far - b.far || a.split - b.split || b.z - a.z || a.len - b.len);
    const out = [], seen = new Set();
    for (const c of cands) {
      // 背の線で切り分けるのは、切り分けずに折れないときだけ
      const key = JSON.stringify([c.step.hinge, c.step.side, c.step.tip]);
      if (seen.has(key) || !works(facets, c.step)) continue;
      seen.add(key);
      out.push(c.step);
      if (out.length >= 8) break;
    }
    return out;
  }
  function inside(pts, p) {
    const v = pts.map((a, i) => G.cross(G.sub(pts[(i + 1) % pts.length], a), G.sub(p, a)));
    return v.every((x) => x > -EPS) || v.every((x) => x < EPS);
  }

  // ほとんど同じ線の候補は、同じものとして扱う
  function keyOf(step, tip) {
    if (step.type !== 'collapse') return JSON.stringify(step);
    const p3 = (p) => p.map((v) => (Math.round(v * 50) / 50 + 0).toFixed(2)).join();
    return (tip ? [!!step.full, p3(step.fixed)] + '|' : '') + step.creases.map((c) => c.kind + c.line.map(p3).sort().join(' ')).sort().join('|');
  }

  function find(facets, type) {
    const make = { collapse, reverse, petal, pull, squash }[type];
    if (!make) return [];
    const list = [], seen = new Set();
    for (const c of make(facets, O.Engine.joints(facets))) {
      const key = keyOf(c.step, c.tip);
      if (seen.has(key)) continue;
      seen.add(key);
      // 背が曲がった先の中割り折りは計算が重いので、ここではさがさない（線を引いたときに reverseAt がさがす）
      if (works(facets, type === 'reverse' ? Object.assign({ plain: true }, c.step) : c.step)) list.push(c.step);
      if (list.length >= 8) break;
    }
    return list;
  }

  // ---- 合わせる所の目印を、自動で見つける ------------------------------------
  // 折り線で折り返すと、見えている辺（動く側）が、見えている別の線（反対側）にぴったり重なる所をさがす。
  // なければ、角が別の角に重なる所。どちらもなければ、つけない

  // 線分 s の、凸多角形 poly の内側にある区間（0〜1）。なければ null
  function within(s, poly) {
    const c = G.centroid(poly), d = G.sub(s[1], s[0]);
    let lo = 0, hi = 1;
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i], b = poly[(i + 1) % poly.length];
      if (G.len(G.sub(b, a)) < 1e-7) continue;
      const sg = Math.sign(G.side(c, a, b)), p = G.side(s[0], a, b) * sg, q = G.side(s[1], a, b) * sg;
      if (p <= 1e-6 && q <= 1e-6) return null;
      if (p < 0) lo = Math.max(lo, p / (p - q)); else if (q < 0) hi = Math.min(hi, p / (p - q));
    }
    return hi - lo > 1e-6 && G.len(d) > 1e-9 ? [lo, hi] : null;
  }
  // 見えている線（紙のふち・折れ目・折りすじ）。moved: 動く紙の線か
  function seen(items) {
    const out = [[], []];
    for (const f of items) {
      const c = G.centroid(f.pts), over = items.filter((g) => g !== f && g.z > f.z);
      for (const [a, b] of O.Engine.realEdges(f)) {
        const L = G.len(G.sub(b, a));
        if (L < 1e-5) continue;
        // 少し紙の内側へよせて、上の紙に隠れているかを見る
        let n = [-(b[1] - a[1]) / L, (b[0] - a[0]) / L];
        if (G.dot(n, G.sub(c, a)) < 0) n = G.mul(n, -1);
        const s = [a, b].map((p) => G.add(p, G.mul(n, 2e-5)));
        let iv = [[0, 1]];
        for (const g of over) {
          const h = within(s, g.pts);
          if (h) iv = iv.flatMap(([x, y]) => [[x, Math.min(y, h[0])], [Math.max(x, h[1]), y]]).filter(([x, y]) => (y - x) * L > 1e-4);
        }
        for (const [x, y] of iv) out[f.moved ? 1 : 0].push([G.lerp(a, b, x), G.lerp(a, b, y)]);
      }
    }
    return out.map(mergeSegs);
  }
  // 返り値：{ from, to }。見つからなければ null
  // tip: 折り線の端で角を分け合う辺だけにする（何本もの線で同時にたたむ手順。ほかの重なりは手がかりにならない）
  function pairFor(still, moving, line, move, tip) {
    const [a, b] = line, sg = Math.sign(G.side(move, a, b));
    // 折り線の片側だけを残す
    const part = (s, k) => {
      const p = G.side(s[0], a, b) * k, q = G.side(s[1], a, b) * k;
      if (p <= 1e-5 && q <= 1e-5) return null;
      const x = p < 0 ? G.lerp(s[0], s[1], p / (p - q)) : s[0], y = q < 0 ? G.lerp(s[0], s[1], p / (p - q)) : s[1];
      return G.len(G.sub(y, x)) > 0.04 ? [x, y] : null;
    };
    const mine = moving.map((s) => part(s, sg)).filter(Boolean), theirs = still.map((s) => part(s, -sg)).filter(Boolean);
    let best = null;
    const all = [];
    for (const from of mine) {
      const r = from.map((p) => G.reflect(p, a, b)), L = G.len(G.sub(r[1], r[0])), d = G.mul(G.sub(r[1], r[0]), 1 / L);
      if (from.every((p) => Math.abs(G.cross(d, G.sub(p, r[0]))) < 1e-3)) continue;     // 折り線と直角の線は、いつも自分の続きに重なる
      for (const to of theirs) {
        if (!to.every((p) => Math.abs(G.cross(d, G.sub(p, r[0]))) < 2e-4)) continue;
        const t = to.map((p) => G.dot(G.sub(p, r[0]), d)), o = Math.min(L, Math.max(...t)) - Math.max(0, Math.min(...t));
        const M = G.len(G.sub(to[1], to[0]));
        if (o < 0.04 || o < 0.6 * Math.min(L, M)) continue;
        // 折り線の上で角を分け合う辺（角を半分にする折り）か、全体がほぼぴったり重なる辺だけ
        const apex = from.some((p) => Math.abs(G.side(p, a, b)) < 1e-4 && to.some((q) => G.len(G.sub(p, q)) < 2e-4));
        if (!apex && (tip || o < 0.9 * Math.max(L, M))) continue;
        all.push({ from, to });
        if (!best || o > best.o + 1e-6) best = { o, from, to };
      }
    }
    const near = (p, q) => G.len(G.sub(p, q)) < 2e-4, far = (p) => G.side(p, a, b) * sg;
    // 角をつくる2本の辺が、どちらも別の角の2本の辺に重なるときは、角を角に合わせる折り
    const corners = tip ? [] : all.flatMap((x, i) => all.slice(i + 1).flatMap((y) => x.from.filter((p) => {
      const r = G.reflect(p, a, b);
      return x.from !== y.from && y.from.some((q) => near(p, q)) && x.to.some((q) => near(r, q)) && y.to.some((q) => near(r, q)) && far(p) > 0.03 * G.len(G.sub(b, a));
    })));
    if (corners.length) {
      const p = corners.sort((x, y) => far(y) - far(x))[0];
      return { from: rp(p), to: rp(G.reflect(p, a, b)) };
    }
    if (best) return { from: best.from.map(rp), to: best.to.map(rp) };
    if (tip) return null;
    const ends = (list) => list.flat();
    const pts = ends(mine).filter((p) => far(p) > 0.03).sort((p, q) => far(q) - far(p)), goal = ends(theirs);
    for (const p of pts) {
      const r = G.reflect(p, a, b), q = goal.find((x) => near(x, r));
      if (q) return { from: rp(p), to: rp(q) };
    }
    return null;
  }
  // 手順 step（facets はその手順の前の形）に目印をつけたものを返す。つける所がなければ null。もとの手順は変えない
  function markStep(facets, step) {
    if (step.type !== 'fold' && step.type !== 'crease') return null;
    const s = JSON.parse(JSON.stringify(step)), subs = s.folds || [s], done = [];
    for (const f of subs) delete f.align;
    let c;
    try { c = O.Engine.compileStep(facets, step); } catch (e) { return null; }
    const crease = step.type === 'crease';
    const [still, moved] = seen(crease ? facets : c.pieces.map((p) => ({ pts: p.pts, m: p.m, tags: p.tags, z: p.zStart, moved: p.moved })));
    const all = crease ? still : null;
    let n = 0;
    // 手前へ折る線を先に見る。同じ線を何枚かで使うときは、目印は1つ
    for (const f of subs.slice().sort((x, y) => (x.kind === 'mountain') - (y.kind === 'mountain'))) {
      if (!f.line || f.whole || f.noGuide) continue;
      const many = subs.length > 2 && f.span;
      if (many && f.kind === 'mountain') continue;
      const [a, b] = f.line, L = G.len(G.sub(b, a));
      if (done.some((l) => l.every((p) => Math.abs(G.side(p, a, b)) < 1e-6 * L + 1e-7))) continue;
      const d = G.norm(G.sub(b, a)), m = G.lerp(a, b, 0.5), sides = f.move ? [f.move] : [G.add(m, [-d[1], d[0]]), G.add(m, [d[1], -d[0]])];
      // 折りすじでも、一部の層だけにつけるときは、その層のふちや角だけを「もと」にする（折らない紙の角を合わせる印にしない）
      let one = null;
      if (crease && f.move && (f.only || f.except || f.pick)) {
        try { one = seen(O.Engine.compileStep(facets, { type: 'fold', folds: [f] }).pieces.map((p) => ({ pts: p.pts, m: p.m, tags: p.tags, z: p.zStart, moved: p.moved }))); } catch (e) { one = null; }
      }
      const got = sides.map((p) => pairFor(one ? one[0] : all || still, one ? one[1] : all || moved, f.line, p, many)).find(Boolean);
      if (!got) continue;
      f.align = got;
      done.push(f.line);
      n++;
    }
    return n ? s : null;
  }

  // ---- 足りない折り線 ----
  // 「2点の間の線」の組み合わせがたためないとき、あと1本足すとたためる線を探す。
  // 時間がかかるので、少しずつ進める（yield のたびに休める）。返すのは足す折りのならび（なければ空。2点の間の線だけの折りでなければ null）
  function* missingFold(facets, folds) {
    if (!folds.length || !folds.every((f) => f.span && f.line && f.move && f.pick && f.pick.length)) return null;
    const eq = (p, q) => G.len(G.sub(p, q)) < 1e-4;
    const inside = (poly, p) => {
      let s = 0;
      for (let i = 0; i < poly.length; i++) {
        const c = Math.sign(G.side(p, poly[i], poly[(i + 1) % poly.length]));
        if (!c || (s && c !== s)) return false;
        s = c;
      }
      return true;
    };
    const upon = (p, a, b) => Math.abs(G.len(G.sub(p, a)) + G.len(G.sub(p, b)) - G.len(G.sub(a, b))) < 1e-5;
    const pts = [], segs = [];
    for (const f of folds) for (const p of f.line) if (!pts.some((q) => eq(p, q))) pts.push(p);
    const add = (a, b, w) => {
      if (G.len(G.sub(a, b)) < 0.01 || segs.some((s) => (eq(s.a, a) && eq(s.b, b)) || (eq(s.a, b) && eq(s.b, a)))) return;
      segs.push({ a, b, w });
    };
    const edges = [];
    for (const f of facets) f.pts.forEach((p, i) => {
      const q = f.pts[(i + 1) % f.pts.length];
      if (!edges.some(([a, b]) => (eq(a, p) && eq(b, q)) || (eq(a, q) && eq(b, p)))) edges.push([p, q]);
    });
    // v から d の向きへ進んで、紙の折れ目・ふちに当たる点（近い順）
    const reach = (v, d) => {
      const hits = [];
      for (const [a, b] of edges) {
        const e = G.sub(b, a), den = d[0] * e[1] - d[1] * e[0];
        if (Math.abs(den) < 1e-9) continue;
        const w = G.sub(a, v), r = (w[0] * e[1] - w[1] * e[0]) / den, u = (w[0] * d[1] - w[1] * d[0]) / den;
        if (r > 0.01 && u > -1e-6 && u < 1 + 1e-6 && !hits.some((h) => Math.abs(h - r) < 1e-5)) hits.push(r);
      }
      return hits.sort((x, y) => x - y).map((r) => G.add(v, G.mul(d, r)));
    };
    // 1. 今の線の端どうしを結ぶ線　2. 端から出ている折りすじ・ふち　3. それをまっすぐ続けた線
    for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) add(pts[i], pts[j], 0);
    for (const v of pts) for (const [p, q] of edges) { if (eq(v, p)) add(v, q, 1); else if (eq(v, q)) add(v, p, 1); }
    for (let i = 0; i < segs.length && segs.length < 200; i++) {
      const s = segs[i];
      for (const [x, y] of [[s.a, s.b], [s.b, s.a]]) for (const e of edges) for (const [u, v] of [e, [e[1], e[0]]]) if (eq(y, u) && upon(y, x, v)) add(x, v, 2);
    }
    // 今の線を、その先の折れ目・ふちまでのばした線
    for (const f of folds) for (const [x, y] of [f.line, [f.line[1], f.line[0]]]) {
      const far = reach(y, G.norm(G.sub(y, x)));
      if (far.length) { add(x, far[far.length - 1], 2); add(x, far[0], 2); }
    }
    segs.sort((s, t) => s.w - t.w);
    // 4. 線が2本以上集まる点から、今ある線の間を等分する向きや 22.5° きざみの向きへ、紙の折れ目・ふちに当たるまで
    for (const v of pts) {
      const out = [...folds.map((f) => f.line), ...edges].filter(([a, b]) => upon(v, a, b))
        .flatMap(([a, b]) => [a, b]).filter((p) => !eq(p, v)).map((p) => Math.atan2(p[1] - v[1], p[0] - v[0]));
      if (folds.filter((f) => upon(v, f.line[0], f.line[1])).length < 2) continue;
      const dirs = [];
      const dir = (t) => { t = Math.atan2(Math.sin(t), Math.cos(t)); if (!dirs.some((u) => Math.abs(Math.sin((u - t) / 2)) < 1e-4)) dirs.push(t); };
      for (const s of out) for (const t of out) dir((s + t) / 2);
      for (const t of out) dir(t);
      for (let k = 0; k < 16; k++) dir(k * Math.PI / 8);
      for (const t of dirs) {
        reach(v, [Math.cos(t), Math.sin(t)]).slice(0, 3).forEach((p) => add(v, p, 3));
      }
    }
    const found = [];
    let w = 0;
    for (const s of segs) {
      if (s.w > w && found.length) break;   // 近い候補で見つかったら、そこまで
      w = s.w;
      const mid = G.lerp(s.a, s.b, 0.5), d = G.norm(G.sub(s.b, s.a));
      const along = folds.find((f) => upon(s.a, f.line[0], f.line[1]) && upon(s.b, f.line[0], f.line[1]));
      for (const sg of [1, -1]) {
        const move = G.add(mid, G.mul([-d[1], d[0]], 0.02 * sg)).map((v) => Math.round(v * 1e6) / 1e6);
        const n = new Set(facets.filter((f) => inside(f.pts, move)).map((f) => f.z)).size;
        for (let k = 0; k < n; k++) {
          if (folds.some((f) => f.pick.includes(k) && upon(s.a, f.line[0], f.line[1]) && upon(s.b, f.line[0], f.line[1]))) continue;
          yield;
          const one = { kind: 'valley', line: [s.a, s.b], move, span: true, pick: [k] };
          if (folds.length > 1 && !O.Engine.spanOk(facets, folds.concat(one))) continue;
          // 同じ直線の上に折りがあれば、それと同じ向きを先にためす
          const first = along ? along.kind || 'valley' : 'valley';
          for (const kind of [first, first === 'valley' ? 'mountain' : 'valley']) {
            const fold = Object.assign({}, one, { kind });
            try {
              const c = O.Engine.compileStep(facets, { type: 'fold', folds: folds.concat(fold) });
              const sig = c.post.map((f) => f.z + f.face + f.pts.map((p) => p.map((v) => v.toFixed(4)).join()).join('/')).sort().join('|');
              if (!found.some((x) => x.sig === sig)) found.push({ fold, sig });
            } catch (e) { /* この線では、たためない */ }
          }
        }
      }
    }
    return found.map((x) => x.fold);
  }
  // ---- 足りない折り線おわり

  O.Suggest = { missingFold, find, works, reverseAt, markStep };
})(window.Origami = window.Origami || {});

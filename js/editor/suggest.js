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
    for (const [a, b] of segs) {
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
        if (cur && lo <= cur[1] + 1e-5) cur[1] = Math.max(cur[1], hi);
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

  // 1か所に集まる折りすじから、平らに畳める組み合わせを探す
  function collapse(facets, js) {
    const creases = mergeSegs(js.filter((q) => q.flat).map((q) => q.seg));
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
      // rs: 使う折りすじ、odd: 1本（または1直線）だけ山折りにするもの
      const push = (rs, odd, rank) => {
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
          const pair = o && rs.includes(o) && odd.includes(o) === odd.includes(r);
          used.add(r); if (pair) used.add(o);
          lines.push({ line: [rp(r.e), rp(pair ? o.e : v)], kind });
        }
        lines.sort((x, y) => (x.kind === 'mountain') - (y.kind === 'mountain'));
        const size = rs.reduce((s, r) => s + r.len, 0) / rs.length;
        out.push({ rank, size, step: { type: 'collapse', creases: lines, fixed: rp(best[k].c) } });
      };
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
          push(rs, l, Math.abs(Math.sin(l[0].a)));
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
    return out.sort((x, y) => x.rank - y.rank || y.size - x.size);
  }

  // 背（折り目）の先がとがっているところを探し、先を折りこむ
  function reverse(facets, js) {
    const creases = mergeSegs(js.filter((q) => q.flat).map((q) => q.seg));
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
    const creases = js.filter((q) => q.flat).map((q) => q.seg);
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

  // 折れるか：動く面があり、途中の形もこわれない。花弁折りは、左右のふちの下の層も一緒に動くこと
  function works(facets, step) {
    try {
      const c = O.Engine.compileStep(facets, step);
      if (!c.pieces.some((p) => p.moved)) return false;
      if (step.type === 'petal' && ![0, 1].every((i) => c.pieces.some((p) => p.plate === 'flap' + i) && c.pieces.some((p) => p.plate === 'side' + i))) return false;
      // つながっていた辺が、折ったあとも離れていないこと
      if (O.Engine.joints(c.pieces.map((p) => ({ pts: p.pts, m: p.m, face: p.face }))).length !== O.Engine.joints(c.post).length) return false;
      return [0.2, 0.5, 0.8, 1].every((t) => O.Engine.frame(c, t).every((f) => f.pts.every((p) => isFinite(p[0]) && isFinite(p[1]))));
    } catch (e) { return false; }
  }

  function find(facets, type) {
    const make = { collapse, reverse, petal }[type];
    if (!make) return [];
    const list = [], seen = new Set();
    for (const c of make(facets, O.Engine.joints(facets))) {
      const key = JSON.stringify(c.step);
      if (seen.has(key)) continue;
      seen.add(key);
      if (works(facets, c.step)) list.push(c.step);
      if (list.length >= 8) break;
    }
    return list;
  }

  O.Suggest = { find, works };
})(window.Origami = window.Origami || {});

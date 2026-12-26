// SVG 描画：紙の多角形（表裏の色・陰影）、折り線、矢印、描き込み
(function (O) {
  'use strict';
  const G = O.G;
  const NS = 'http://www.w3.org/2000/svg';
  const BACK = '#fbf8f1';

  function hexToRgb(hex) {
    const h = hex.replace('#', '');
    const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function shadeColor(hex, amount) {
    const [r, g, b] = hexToRgb(hex);
    const k = 1 - amount;
    return `rgb(${Math.round(r * k)},${Math.round(g * k)},${Math.round(b * k)})`;
  }
  // 折る範囲の紙を、どれだけ濃くするか
  const AREA = 0.11;
  // 面 it のうち、折る範囲 area（元の紙での形の並び）に入っている部分の、図での形
  function areaOf(it, area) {
    const src = it.src, out = [];
    if (!src || src.length !== it.pts.length) return out;
    const n = src.length, box = G.bbox([src]);
    // 元の紙の点 → 図の点。ふちの上の点は、ふちの同じ所へ（重なりを見せるために少しずらした面でも、ぴったり合う）
    const at = (p) => {
      for (let k = 0; k < n; k++) {
        const a = src[k], b = src[(k + 1) % n], d = G.sub(b, a), l = G.len(d), t = l && G.dot(G.sub(p, a), d) / l / l;
        if (l && t > -1e-6 && t < 1 + 1e-6 && Math.abs(G.cross(d, G.sub(p, a))) / l < 1e-6) return G.lerp(it.pts[k], it.pts[(k + 1) % n], t);
      }
      let best = null;
      for (let k = 1; k + 1 < n; k++) {
        const w = G.cross(G.sub(src[k], src[0]), G.sub(src[k + 1], src[0]));
        if (!best || Math.abs(w) > Math.abs(best.w)) best = { k, w };
      }
      const a = src[0], u = G.sub(src[best.k], a), v = G.sub(src[best.k + 1], a), q = G.sub(p, a);
      const x = G.cross(q, v) / best.w, y = G.cross(u, q) / best.w, [A, B, C] = [it.pts[0], it.pts[best.k], it.pts[best.k + 1]];
      return [0, 1].map((i) => A[i] + x * (B[i] - A[i]) + y * (C[i] - A[i]));
    };
    for (const p of area) {
      const q = G.bbox([p]);
      if (q.x0 > box.x1 || q.x1 < box.x0 || q.y0 > box.y1 || q.y1 < box.y0) continue;
      const o = O.Rigid.overlap2(src, p);
      if (o.length >= 3 && Math.abs(G.area(o)) > 1e-7) out.push(o.map(at));
    }
    return out;
  }
  const fmt = (v) => (Math.round(v * 10000) / 10000).toString();
  const pathOf = (pts) => 'M' + pts.map((p) => fmt(p[0]) + ' ' + fmt(p[1])).join('L') + 'Z';

  // 線：紙の端（折って できたふちも）は実線、平らにつながっているところの折りすじは点線
  const EDGE = 'stroke="rgba(70,50,30,0.5)" stroke-width="1"';
  const CREASE = 'stroke="rgba(70,50,30,0.62)" stroke-width="1" stroke-dasharray="2 3"';

  // 元の紙で辺を共有している面の組。a・b は { 辺の番号, その辺の上の区間 [t0, t1] }（t は向かい合う順）
  function paperLinks(srcs) {
    const out = [], box = srcs.map((p) => p && G.bbox([p]));
    for (let i = 0; i < srcs.length; i++) for (let j = i + 1; j < srcs.length; j++) {
      const A = srcs[i], B = srcs[j], p = box[i], q = box[j];
      if (!A || !B || p.x0 > q.x1 + 1e-5 || q.x0 > p.x1 + 1e-5 || p.y0 > q.y1 + 1e-5 || q.y0 > p.y1 + 1e-5) continue;
      for (let k = 0; k < A.length; k++) {
        const a = A[k], d = G.sub(A[(k + 1) % A.length], a), L = G.len(d);
        if (L < 1e-9) continue;
        const u = G.mul(d, 1 / L);
        for (let l = 0; l < B.length; l++) {
          const c = B[l], e = B[(l + 1) % B.length];
          if (Math.abs(G.cross(u, G.sub(c, a))) > 1e-5 || Math.abs(G.cross(u, G.sub(e, a))) > 1e-5) continue;
          const tc = G.dot(G.sub(c, a), u), te = G.dot(G.sub(e, a), u);
          const lo = Math.max(0, Math.min(tc, te)), hi = Math.min(L, Math.max(tc, te));
          if (hi - lo < 1e-5) continue;
          // 折りすじのない継ぎ目（ghost）の区間は、線を引かない
          let iv = [[lo, hi, false]];
          for (const [g, h] of (A.ghost || []).concat(B.ghost || [])) {
            if (Math.abs(G.cross(u, G.sub(g, a))) > 1e-5 || Math.abs(G.cross(u, G.sub(h, a))) > 1e-5) continue;
            const x = G.dot(G.sub(g, a), u), y = G.dot(G.sub(h, a), u), m = Math.min(x, y), M = Math.max(x, y);
            iv = iv.flatMap(([p0, p1, gh]) => (gh ? [[p0, p1, gh]] : [[p0, Math.min(p1, m), false], [Math.max(p0, m), Math.min(p1, M), true], [Math.max(p0, M), p1, false]])).filter((v) => v[1] - v[0] > 1e-5);
          }
          for (const [x, y, ghost] of iv) out.push({ i, j, ghost, a: { k, t: [x / L, y / L] }, b: { k: l, t: [(x - tc) / (te - tc), (y - tc) / (te - tc)] } });
        }
      }
    }
    return out;
  }
  const onEdge = (pts, e, n) => G.lerp(pts[e.k], pts[(e.k + 1) % pts.length], e.t[n]);

  function onSeg(p, [a, b], tol) {
    const dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy || 1e-12;
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2));
    return Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dy * t) < tol;
  }

  function fitBox(bb, pad) {
    const w = bb.x1 - bb.x0, h = bb.y1 - bb.y0;
    const size = Math.max(w, h, 0.35) * (1 + pad) + 0.08;
    const cx = (bb.x0 + bb.x1) / 2, cy = (bb.y0 + bb.y1) / 2;
    return { x: cx - size / 2, y: cy - size / 2, w: size, h: size };
  }

  class Renderer {
    constructor(svg, opts) {
      this.svg = svg;
      this.opts = Object.assign({ pad: 0.3, guides: true, arrows: true, lines: true, shadow: true }, opts || {});
      this.color = '#e05a47';
      this.vb = null;
      this.vbTarget = null;
      svg.setAttribute('xmlns', NS);
      svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
    }

    setColor(color) { this.color = color; }

    setTarget(bb, immediate) {
      this.vbTarget = fitBox(bb, this.opts.pad);
      if (immediate || !this.vb) this.vb = Object.assign({}, this.vbTarget);
    }

    // 表示範囲をなめらかに目標へ近づける。まだ動いていれば true
    stepViewBox(dt) {
      if (!this.vbTarget) return false;
      const k = 1 - Math.exp(-dt / 180);
      let moving = false;
      for (const key of ['x', 'y', 'w', 'h']) {
        const d = this.vbTarget[key] - this.vb[key];
        if (Math.abs(d) > 1e-4) moving = true;
        this.vb[key] += d * k;
      }
      if (!moving) this.vb = Object.assign({}, this.vbTarget);
      return moving;
    }

    // 折りすじになっている辺の区間を、面ごとに集める。線は手前の面のほうにだけ引く（draw）
    creases(sorted) {
      const srcs = sorted.map((it) => (it.cast ? null : it.src || null));
      // 動いている間に重なり順が変わっても使い回せるよう、面の並びは src の組で覚えておく
      let c = this.linkCache;
      if (!c || c.size !== srcs.length || !srcs.every((s) => !s || c.at.has(s))) {
        c = this.linkCache = { size: srcs.length, srcs, at: new Map(srcs.map((s, i) => [s, i])), links: paperLinks(srcs) };
      }
      const now = new Map(srcs.map((s, i) => [s, i]));
      const res = sorted.map(() => []);
      for (const q of c.links) {
        const i = now.get(c.srcs[q.i]), j = now.get(c.srcs[q.j]);
        if (i == null || j == null) continue;
        const A = sorted[i], B = sorted[j];
        // rig: 立体の表示で、いっしょに動く部分の名前。ちがう部分との境は、折れているので実線
        if (A.face !== B.face || A.rig !== B.rig) continue;
        if ([0, 1].some((n) => G.len(G.sub(onEdge(A.pts, q.a, n), onEdge(B.pts, q.b, n))) > 0.01)) continue;
        res[i].push({ k: q.a.k, t: q.a.t, draw: i > j, ghost: q.ghost });
        res[j].push({ k: q.b.k, t: q.b.t.slice().sort((x, y) => x - y), draw: j > i, ghost: q.ghost });
      }
      // 手前の層の同じ所に折りすじや継ぎ目があれば、奥の層の線は引かない（奥の面の白い色が、手前の線のふちからにじむので）
      const over = [], tol = 0.003;
      for (let i = res.length - 1; i >= 0; i--) {
        const P = sorted[i].pts, mine = [];
        for (const c of res[i]) {
          if (!c.draw) continue;
          const a = onEdge(P, c, 0), b = onEdge(P, c, 1);
          if (over.some((o) => onSeg(a, o, tol) && onSeg(b, o, tol))) c.draw = false;
          else mine.push([a, b]);
        }
        over.push(...mine);
      }
      return res;
    }
    // 1枚の面を、塗りと線で描く
    // dark: { polys, fill }（折る範囲。その部分だけ濃い色で塗る）
    paperSvg(pts, fill, cr, dark) {
      const d = pathOf(pts), deep = dark && dark.polys.length ? `<path d="${dark.polys.map(pathOf).join('')}" fill="${dark.fill}"/>` : '';
      if (!cr.length) return (deep ? `<path d="${d}" fill="${fill}"/>` : '') + deep + `<path d="${d}" fill="${deep ? 'none' : fill}" ${EDGE} stroke-linejoin="round" vector-effect="non-scaling-stroke"/>`;
      let solid = '', dash = '', join = '', pen = null;
      const seg = (p, q) => `M${fmt(p[0])} ${fmt(p[1])}L${fmt(q[0])} ${fmt(q[1])}`;
      const line = (p, q) => {
        solid += pen && G.len(G.sub(pen, p)) < 1e-6 ? `L${fmt(q[0])} ${fmt(q[1])}` : seg(p, q);
        pen = q;
      };
      pts.forEach((p, k) => {
        const q = pts[(k + 1) % pts.length];
        let t = 0;
        for (const c of cr.filter((x) => x.k === k).sort((x, y) => x.t[0] - y.t[0])) {
          if (c.t[0] > t + 1e-4) line(G.lerp(p, q, t), G.lerp(p, q, c.t[0]));
          if (c.draw) { const s = seg(G.lerp(p, q, c.t[0]), G.lerp(p, q, c.t[1])); join += s; if (!c.ghost) dash += s; }
          t = Math.max(t, c.t[1]);
        }
        if (t < 1 - 1e-4) line(G.lerp(p, q, t), q);
      });
      const at = 'fill="none" vector-effect="non-scaling-stroke"';
      // 折る範囲の側の折りすじは、濃い色の線でつなぐ
      let joinDeep = '';
      if (deep) for (const c of cr) {
        if (!c.draw) continue;
        const a = onEdge(pts, c, 0), b = onEdge(pts, c, 1), v = G.sub(b, a), l = G.len(v);
        if (l < 1e-6) continue;
        for (const poly of dark.polys) poly.forEach((p, k) => {
          const q = poly[(k + 1) % poly.length];
          if ([p, q].some((x) => Math.abs(G.cross(v, G.sub(x, a))) / l > 1e-5)) return;
          const [x, y] = [p, q].map((z) => Math.max(0, Math.min(1, G.dot(G.sub(z, a), v) / l / l))).sort((m, n) => m - n);
          if (y > x + 1e-5) joinDeep += seg(G.lerp(a, b, x), G.lerp(a, b, y));
        });
      }
      return `<path d="${d}" fill="${fill}"/>` + deep +
        // 折りすじの両側の面の間に、下の色が細く見えないように、同じ色の線でつなぐ
        (join ? `<path d="${join}" ${at} stroke="${fill}" stroke-width="1.4"/>` : '') +
        (joinDeep ? `<path d="${joinDeep}" ${at} stroke="${dark.fill}" stroke-width="1.4"/>` : '') +
        (dash ? `<path d="${dash}" ${at} ${CREASE}/>` : '') +
        (solid ? `<path d="${solid}" ${at} ${EDGE} stroke-linecap="round" stroke-linejoin="round"/>` : '');
    }

    // items: [{pts, face, z, shade, src}]（src: 元の紙での形。なければ、まわりをぜんぶ実線で描く）, guides: エンジンの guides、markGroups: [{marks, alpha}] 描き込み
    // area: { polys: 折る範囲（Engine.foldArea）, alpha }。その範囲の紙の色を少し濃くする（折り線を表示しないときは出さない）
    render(items, guides, guideAlpha, markGroups, area) {
      const vb = this.vb;
      // 裏から見る（opts.back）：左右を反対にし、重なりの上下と、紙の表裏を入れかえる。折り線・矢印・表の描き込み・影は出さない
      if (this.opts.back) {
        const w = 2 * vb.x + vb.w;
        items = items.filter((it) => !it.cast).map((it) => Object.assign({}, it, { pts: it.pts.map((p) => [w - p[0], p[1]]), z: -it.z, face: it.face === 'front' ? 'back' : 'front' }));
        guides = markGroups = area = null;
      }
      this.svg.setAttribute('viewBox', `${fmt(vb.x)} ${fmt(vb.y)} ${fmt(vb.w)} ${fmt(vb.h)}`);
      const u = vb.w / 100; // 画面幅の1%
      const out = [];
      const sorted = items.map((it, i) => [it, i]).sort((a, b) => a[0].z - b[0].z || a[1] - b[1]).map((x) => x[0]);
      // 影：紙の形を少し下にずらして薄く塗る（SVG のフィルターは使わない。iPhone の Safari では、
      // この図のように小さな座標を大きく拡大した SVG にフィルターをかけると、紙が消えてしまうため）
      if (this.opts.shadow) {
        const shape = sorted.filter((it) => !it.cast).map((it) => `<path d="${pathOf(it.pts)}"/>`).join('');
        for (const [dy, op] of [[u * 1.1, 0.07], [u * 0.55, 0.12]]) {
          out.push(`<g fill="#5a4630" opacity="${op}" transform="translate(0 ${fmt(dy)})">${shape}</g>`);
        }
      }
      out.push('<g>');
      const creases = this.creases(sorted);
      const deep = area && area.alpha > 0 && area.polys.length && this.opts.lines ? AREA * area.alpha : 0;
      for (const [n, it] of sorted.entries()) {
        // cast: 起き上がった紙が、下の紙に落とす影
        if (it.cast) { out.push(`<path d="${pathOf(it.pts)}" fill="#3a2410" opacity="0.26"/>`); continue; }
        const base = it.face === 'front' ? this.color : BACK;
        // hole: 袋の口などのすき間（紙の色をぐっと暗くして、奥が見えないように描く）
        const fill = it.hole ? shadeColor(this.color, 0.62) : it.shade ? shadeColor(base, it.shade * 0.28) : base;
        if (it.hit) {
          // デバッグ：交差・すり抜けしている面を赤く表示
          out.push(`<path d="${pathOf(it.pts)}" fill="#ff1a1a" fill-opacity="0.85" stroke="#5c0000" stroke-width="2" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>`);
          continue;
        }
        const dark = deep && !it.hole ? { polys: areaOf(it, area.polys), fill: shadeColor(base, 1 - (1 - (it.shade || 0) * 0.28) * (1 - deep)) } : null;
        out.push(this.paperSvg(it.pts, fill, creases[n], dark));
      }
      out.push('</g>');

      for (const grp of markGroups || []) {
        if (!grp.marks.length || grp.alpha <= 0) continue;
        out.push(`<g opacity="${fmt(grp.alpha)}">`);
        for (const m of grp.marks) out.push(this.markSvg(m));
        out.push('</g>');
      }

      if (this.opts.guides && guides && guides.length && guideAlpha > 0) {
        out.push(`<g opacity="${fmt(guideAlpha)}">`);
        // 合わせる所の印は、折り線や矢印の下に描く。折り線が通る点の印だけは、線に隠れないように上に描く
        const via = (g) => g.type === 'align' && (g.role === 'via' || g.role === 'at');   // 折り線の上にある点の印は、線に隠れないよう最後に描く
        for (const g of guides) if (!via(g)) out.push(this.guideSvg(g, u));
        for (const g of guides) if (via(g)) out.push(this.guideSvg(g, u));
        out.push('</g>');
      }
      this.svg.innerHTML = out.join('');
    }

    markSvg(m) {
      if (m.type === 'dot') return `<circle cx="${m.at[0]}" cy="${m.at[1]}" r="${m.r || 0.02}" fill="${m.color || '#2b2b2b'}"/>`;
      if (m.type === 'path') return `<path d="${m.d}" fill="${m.fill || 'none'}" stroke="${m.color || '#2b2b2b'}" stroke-width="${m.width || 2.5}" stroke-linecap="round" vector-effect="non-scaling-stroke"/>`;
      return '';
    }

    guideSvg(g, u) {
      const out = [];
      if (g.type === 'line') {
        const valley = g.kind !== 'mountain';
        const color = valley ? '#1f6feb' : '#d9480f';
        const dash = valley ? '7 5' : '10 4 2 4 2 4';
        // under: 手前の紙に隠れた、奥の紙だけを折る区間。薄い色の、細かい点線で描く
        const under = g.under || [], pale = valley ? '#9cc3ff' : '#ffc09f';
        // 線がぜんぶ奥なら、矢印も薄くする。奥から引き出す手順（mode: 'pull'）の矢印は、見えるところへ動くので濃いまま
        const far = g.mode !== 'pull' && under.reduce((t, [x, y]) => t + y - x, 0) > 0.9;
        if (g.seg && this.opts.lines) {
          const line = (x, y, c, w, da, halo) => {
            const [p, q] = [x, y].map((t) => G.lerp(g.seg[0], g.seg[1], t)), at = `x1="${fmt(p[0])}" y1="${fmt(p[1])}" x2="${fmt(q[0])}" y2="${fmt(q[1])}"`;
            if (halo) out.push(`<line ${at} stroke="#fff" stroke-width="${halo[0]}" stroke-linecap="round" opacity="${halo[1]}" vector-effect="non-scaling-stroke"/>`);
            out.push(`<line ${at} stroke="${c}" stroke-width="${w}" stroke-dasharray="${da}" vector-effect="non-scaling-stroke"/>`);
          };
          let t = 0;
          for (const [x, y] of under.concat([[1, 1]])) {
            if (x > t + 1e-6) line(t, x, color, 2.4, dash, [5, 0.7]);
            if (y > x) line(x, y, pale, 2.2, valley ? '4 4' : '8 4 2 4', null);
            t = y;
          }
        }
        if (g.arrow && this.opts.arrows) out.push(this.arrowSvg(g.arrow[0], g.arrow[1], u, far ? pale : color, !valley, g.mode === 'crease', 0, g.dots ? u * 1.2 : 0));
      } else if (g.type === 'align') {
        if (this.opts.lines) out.push(this.alignSvg(g, u));
      } else if (g.type === 'flip') {
        const bb = g.bbox;
        const cx = (bb.x0 + bb.x1) / 2;
        const w = Math.max(bb.x1 - bb.x0, 0.2);
        const y = bb.y1 + u * 5;
        const from = [cx - w * 0.3, y], to = [cx + w * 0.3, y];
        if (this.opts.arrows) out.push(this.arrowSvg(from, to, u, '#7c3aed', false, true, 0.45));
        out.push(`<text x="${fmt(cx)}" y="${fmt(y + u * 8.5)}" font-size="${fmt(u * 4.2)}" text-anchor="middle" fill="#7c3aed" font-weight="700">${O.tr ? O.tr('うら返す') : 'うら返す'}</text>`);
      } else if (g.type === 'rotate' && this.opts.arrows) {
        const bb = g.bbox;
        const c = [(bb.x0 + bb.x1) / 2, (bb.y0 + bb.y1) / 2];
        const r = Math.max(bb.x1 - bb.x0, bb.y1 - bb.y0) * 0.62;
        const dir = g.angle >= 0 ? 1 : -1;
        const a0 = -Math.PI / 2 - dir * 0.5, a1 = -Math.PI / 2 + dir * 0.5;
        const p0 = [c[0] + r * Math.cos(a0), c[1] + r * Math.sin(a0)];
        const p1 = [c[0] + r * Math.cos(a1), c[1] + r * Math.sin(a1)];
        out.push(`<path d="M${fmt(p0[0])} ${fmt(p0[1])} A${fmt(r)} ${fmt(r)} 0 0 ${dir > 0 ? 1 : 0} ${fmt(p1[0])} ${fmt(p1[1])}" fill="none" stroke="#0f766e" stroke-width="2.6" vector-effect="non-scaling-stroke"/>`);
        const tangent = [-Math.sin(a1) * dir, Math.cos(a1) * dir];
        out.push(this.headSvg(p1, tangent, u, '#0f766e', false));
      }
      return out.join('');
    }

    // 合わせる所の印：紙の線と同じ色で、少しだけ太い線（角どうしなら、小さな丸）
    alignSvg(g, u) {
      const c = 'rgba(70,50,30,0.8)';
      if (!Array.isArray(g.shape[0])) return `<circle cx="${fmt(g.shape[0])}" cy="${fmt(g.shape[1])}" r="${fmt(u * (g.role === 'via' || g.role === 'at' ? 1.1 : 0.7))}" fill="${c}"/>`;
      const [a, b] = g.shape;
      return `<line x1="${fmt(a[0])}" y1="${fmt(a[1])}" x2="${fmt(b[0])}" y2="${fmt(b[1])}" stroke="${c}" stroke-width="2.4" stroke-linecap="round" vector-effect="non-scaling-stroke"/>`;
    }

    headSvg(tip, dir, u, color, hollow) {
      const d = G.norm(dir);
      const n = [-d[1], d[0]];
      const s = u * 3.2;
      const back = G.sub(tip, G.mul(d, s));
      const p1 = G.add(back, G.mul(n, s * 0.55));
      const p2 = G.sub(back, G.mul(n, s * 0.55));
      return `<path d="${pathOf([tip, p1, p2])}" fill="${hollow ? '#fff' : color}" stroke="${color}" stroke-width="1.6" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>`;
    }

    // 弧を描く矢印（mountain は白抜きの矢じり、double は両向き）
    // cut：両はしを、点の印（丸）に隠れないように、この長さだけ手前で止める
    arrowSvg(from, to, u, color, hollow, double, bend, cut) {
      const v = G.sub(to, from);
      const L = G.len(v);
      const n = G.norm([v[1], -v[0]]);
      const ctrl = G.add(G.lerp(from, to, 0.5), G.mul(n, L * (bend || 0.32)));
      if (cut && L > cut * 3) [from, to] = [from, to].map((p) => G.add(p, G.mul(G.norm(G.sub(ctrl, p)), cut)));
      const out = [];
      out.push(`<path d="M${fmt(from[0])} ${fmt(from[1])} Q${fmt(ctrl[0])} ${fmt(ctrl[1])} ${fmt(to[0])} ${fmt(to[1])}" fill="none" stroke="#fff" stroke-width="5" opacity="0.7" stroke-linecap="round" vector-effect="non-scaling-stroke"/>`);
      out.push(`<path d="M${fmt(from[0])} ${fmt(from[1])} Q${fmt(ctrl[0])} ${fmt(ctrl[1])} ${fmt(to[0])} ${fmt(to[1])}" fill="none" stroke="${color}" stroke-width="2.4" stroke-linecap="round" vector-effect="non-scaling-stroke"/>`);
      out.push(this.headSvg(to, G.sub(to, ctrl), u, color, hollow));
      if (double) out.push(this.headSvg(from, G.sub(from, ctrl), u, color, hollow));
      return out.join('');
    }
  }

  O.Renderer = Renderer;
})(window.Origami = window.Origami || {});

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
  const fmt = (v) => (Math.round(v * 10000) / 10000).toString();
  const pathOf = (pts) => 'M' + pts.map((p) => fmt(p[0]) + ' ' + fmt(p[1])).join('L') + 'Z';

  function fitBox(bb, pad) {
    const w = bb.x1 - bb.x0, h = bb.y1 - bb.y0;
    const size = Math.max(w, h, 0.35) * (1 + pad) + 0.08;
    const cx = (bb.x0 + bb.x1) / 2, cy = (bb.y0 + bb.y1) / 2;
    return { x: cx - size / 2, y: cy - size / 2, w: size, h: size };
  }

  class Renderer {
    constructor(svg, opts) {
      this.svg = svg;
      this.opts = Object.assign({ pad: 0.3, guides: true, shadow: true }, opts || {});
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

    // items: [{pts, face, z, shade}], guides: エンジンの guides、markGroups: [{marks, alpha}] 描き込み
    render(items, guides, guideAlpha, markGroups) {
      const vb = this.vb;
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
      for (const it of sorted) {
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
        out.push(`<path d="${pathOf(it.pts)}" fill="${fill}" stroke="rgba(70,50,30,0.38)" stroke-width="1" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>`);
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
        for (const g of guides) out.push(this.guideSvg(g, u));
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
        const [a, b] = g.seg;
        out.push(`<line x1="${fmt(a[0])}" y1="${fmt(a[1])}" x2="${fmt(b[0])}" y2="${fmt(b[1])}" stroke="#fff" stroke-width="5" stroke-linecap="round" opacity="0.7" vector-effect="non-scaling-stroke"/>`);
        out.push(`<line x1="${fmt(a[0])}" y1="${fmt(a[1])}" x2="${fmt(b[0])}" y2="${fmt(b[1])}" stroke="${color}" stroke-width="2.4" stroke-dasharray="${dash}" vector-effect="non-scaling-stroke"/>`);
        if (g.arrow) out.push(this.arrowSvg(g.arrow[0], g.arrow[1], u, color, !valley, g.mode === 'crease'));
      } else if (g.type === 'flip') {
        const bb = g.bbox;
        const cx = (bb.x0 + bb.x1) / 2;
        const w = Math.max(bb.x1 - bb.x0, 0.2);
        const y = bb.y1 + u * 5;
        const from = [cx - w * 0.3, y], to = [cx + w * 0.3, y];
        out.push(this.arrowSvg(from, to, u, '#7c3aed', false, true, 0.45));
        out.push(`<text x="${fmt(cx)}" y="${fmt(y + u * 8.5)}" font-size="${fmt(u * 4.2)}" text-anchor="middle" fill="#7c3aed" font-weight="700">うら返す</text>`);
      } else if (g.type === 'rotate') {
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
    arrowSvg(from, to, u, color, hollow, double, bend) {
      const v = G.sub(to, from);
      const L = G.len(v);
      const n = G.norm([v[1], -v[0]]);
      const ctrl = G.add(G.lerp(from, to, 0.5), G.mul(n, L * (bend || 0.32)));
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

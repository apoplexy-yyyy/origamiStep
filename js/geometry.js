// 2D 幾何ユーティリティ（ベクトル、直線による凸多角形の分割、鏡映、回転）
(function (O) {
  'use strict';
  const EPS = 1e-9;
  const G = {};

  G.sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
  G.add = (a, b) => [a[0] + b[0], a[1] + b[1]];
  G.mul = (a, s) => [a[0] * s, a[1] * s];
  G.dot = (a, b) => a[0] * b[0] + a[1] * b[1];
  G.cross = (a, b) => a[0] * b[1] - a[1] * b[0];
  G.len = (a) => Math.hypot(a[0], a[1]);
  G.norm = (a) => { const l = G.len(a) || 1; return [a[0] / l, a[1] / l]; };
  G.lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

  // 点 p が直線 a→b のどちら側か（符号付き距離）
  G.side = (p, a, b) => {
    const d = G.norm(G.sub(b, a));
    return G.cross(d, G.sub(p, a));
  };

  // 直線 a→b の sign 側（sign=+1/-1）だけを残す（Sutherland–Hodgman）
  G.clip = (poly, a, b, sign) => {
    const out = [];
    const n = poly.length;
    if (!n) return out;
    // G.side と同じ計算。線の向きは1度だけ求める（コマごとに何万回も呼ばれるため）
    const d = G.norm(G.sub(b, a)), side = (p) => (d[0] * (p[1] - a[1]) - d[1] * (p[0] - a[0])) * sign;
    const first = side(poly[0]);
    let next = first;
    for (let i = 0; i < n; i++) {
      const p = poly[i];
      const q = poly[(i + 1) % n];
      const sp = next;
      const sq = next = i + 1 < n ? side(q) : first;
      if (sp >= -EPS) out.push(p);
      if ((sp > EPS && sq < -EPS) || (sp < -EPS && sq > EPS)) {
        const t = sp / (sp - sq);
        out.push(G.lerp(p, q, t));
      }
    }
    return G.clean(out);
  };

  // 重複点の除去
  G.clean = (poly) => {
    const out = [];
    for (const p of poly) {
      const last = out[out.length - 1];
      if (!last || Math.abs(last[0] - p[0]) > 1e-7 || Math.abs(last[1] - p[1]) > 1e-7) out.push(p);
    }
    while (out.length > 1) {
      const f = out[0], l = out[out.length - 1];
      if (Math.abs(f[0] - l[0]) < 1e-7 && Math.abs(f[1] - l[1]) < 1e-7) out.pop(); else break;
    }
    return out;
  };

  G.area = (poly) => {
    let s = 0;
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i], q = poly[(i + 1) % poly.length];
      s += p[0] * q[1] - q[0] * p[1];
    }
    return s / 2;
  };

  G.centroid = (poly) => {
    let cx = 0, cy = 0, a = 0;
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i], q = poly[(i + 1) % poly.length];
      const c = p[0] * q[1] - q[0] * p[1];
      a += c; cx += (p[0] + q[0]) * c; cy += (p[1] + q[1]) * c;
    }
    if (Math.abs(a) < EPS) {
      const s = poly.reduce((acc, p) => G.add(acc, p), [0, 0]);
      return G.mul(s, 1 / poly.length);
    }
    return [cx / (3 * a), cy / (3 * a)];
  };

  G.isValid = (poly) => poly.length >= 3 && Math.abs(G.area(poly)) > 1e-8;

  G.reflect = (p, a, b) => G.partialReflect(p, a, b, 1);

  // 折り線を軸に紙が起き上がって倒れる様子：垂直方向の距離に cos(πt) を掛ける
  G.partialReflect = (p, a, b, t) => {
    const d = G.norm(G.sub(b, a));
    const v = G.sub(p, a);
    const foot = G.add(a, G.mul(d, G.dot(v, d)));
    const perp = G.sub(p, foot);
    return G.add(foot, G.mul(perp, Math.cos(Math.PI * t)));
  };

  G.rotate = (p, c, ang) => {
    const s = Math.sin(ang), co = Math.cos(ang);
    const v = G.sub(p, c);
    return [c[0] + v[0] * co - v[1] * s, c[1] + v[0] * s + v[1] * co];
  };

  G.bbox = (polys) => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const poly of polys) for (const p of poly) {
      if (p[0] < x0) x0 = p[0]; if (p[1] < y0) y0 = p[1];
      if (p[0] > x1) x1 = p[0]; if (p[1] > y1) y1 = p[1];
    }
    return { x0, y0, x1, y1 };
  };

  G.bboxUnion = (a, b) => ({
    x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0),
    x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1),
  });

  O.G = G;
})(window.Origami = window.Origami || {});

// 完成形の立体表示（作品に finish3d があるときだけ使う）
//
// 完成した平らな形（上から見た図）を、まん中の線（axis）を背にした「本のページ」のように分ける。
//   左右の翼   … 少し上に持ち上げる（上反角）
//   胴体（hang）… まん中の線から下へぶら下げる
// それをななめ上から見た図に投影して、ゆっくり回す。
//
// finish3d: { axis: x, hang: (facet) => bool, hangDeg, dihedral }
(function (O) {
  'use strict';
  const D = Math.PI / 180;
  const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

  const BLEND = 1.8;      // 平らな図 → 立体 へ変わる秒数
  const ELEV_END = 14;    // 見下ろす角度（90 = 真上）。低めにして胴体が見えるように
  const YAW_END = -35;    // 立体になったときの向き
  const SPIN = 18;        // そのあと回る速さ（度/秒）

  function build(m) {
    const cfg = m.finish3d;
    if (cfg.type === 'wings') return buildWings(m);
    if (cfg.type === 'pakupaku') return buildPaku(m);
    const st = m.states[m.states.length - 1];
    const ys = st.flatMap((f) => f.pts.map((p) => p[1]));
    const cy = (Math.min(...ys) + Math.max(...ys)) / 2;
    let R = 0;
    const polys = st.map((f) => {
      const cx = f.pts.reduce((s, p) => s + p[0], 0) / f.pts.length;
      const hang = !!cfg.hang(f);
      for (const p of f.pts) R = Math.max(R, Math.hypot(p[0] - cfg.axis, p[1] - cy));
      return {
        face: f.face,
        z: f.z,
        side: cx < cfg.axis ? -1 : 1,
        hang,
        group: (cx < cfg.axis ? 'L' : 'R') + (hang ? 'h' : 'w'),
        pts: f.pts.map((p) => [p[0] - cfg.axis, p[1] - cy]),
      };
    });
    R *= 1.04;
    return {
      cfg, cy, polys,
      box: { x0: cfg.axis - R, y0: cy - R * 0.85, x1: cfg.axis + R, y1: cy + R * 0.85 },
    };
  }

  // t: 完成してからの秒数
  function frame(v, t) {
    if (v.wings) return frameWings(v, t);
    if (v.paku) return framePaku(v, t);
    const cfg = v.cfg;
    const b = ease(Math.min(1, t / BLEND));
    // 胴体は最初から真下にぶら下げておく（真上から見ると線になるので、平らな図と見た目は同じ）
    const hang = (cfg.hangDeg || 90) * D;
    const dih = b * (cfg.dihedral || 6) * D;
    const elev = (90 - b * (90 - ELEV_END)) * D;
    const yaw = (b * YAW_END + Math.max(0, t - BLEND) * SPIN) * D;
    const se = Math.sin(elev), ce = Math.cos(elev);
    const cyw = Math.cos(yaw), syw = Math.sin(yaw);

    // 模型の座標 (x, y, z上向き) → 画面 (sx, sy) と奥行き（大きいほど手前）
    const view = (x, y, z) => {
      const x2 = x * cyw - y * syw;
      const y2 = x * syw + y * cyw;
      return [x2, y2 * se - z * ce, y2 * ce + z * se];
    };

    const items = v.polys.map((pl) => {
      const phi = pl.side * (pl.hang ? -hang : dih);
      const c = Math.cos(phi), s = Math.sin(phi);
      const pts = pl.pts.map(([dx, y]) => {
        const q = view(dx * c, y, dx * s);
        return [q[0] + cfg.axis, q[1] + v.cy];
      });
      // ページ（まん中の線から外へ向かう向き）の奥行きで、ページどうしの前後を決める
      const out = view(pl.side * c, 0, pl.side * s)[2];
      // 紙の上向きの面がこちらを向いているか
      const nd = view(-s, 0, c)[2];
      const facing = nd >= 0;
      return {
        pts,
        face: facing ? pl.face : pl.face === 'front' ? 'back' : 'front',
        g: out,
        // 同じ面にある2つのページ（胴体の左右）は、こちらを向いている方を必ず手前に描く
        zt: facing ? 1000 + pl.z : -pl.z,
        shade: Math.min(1, (1 - Math.abs(nd)) * 0.9),
        hang: pl.hang,
      };
    });
    items.sort((a, b2) => a.g - b2.g || a.zt - b2.zt);
    items.forEach((it, i) => { it.z = i; });
    return items;
  }

  // ---- 羽を広げる（鶴）--------------------------------------------------------
  // 完成した平らな図は横から見た姿。羽（wingTags のついた、腰の線 hinge より上の面）を
  // hinge を蝶番に、手前の羽は手前へ、奥の羽は奥へ回して広げる。胴体・首・尾はそのまま。
  // 面は剛体として回すだけで、前後は O.Rigid.analyze で3次元の奥行きから決める。
  //   finish3d: { type: 'wings', hinge: y, wingTags: [...], spread: 度 }
  const W_ELEV = 28;      // 見下ろす角度
  const W_YAW = 40;       // 回りこむ角度

  function buildWings(m) {
    const cfg = m.finish3d;
    const st = m.states[m.states.length - 1];
    const bb = O.G.bbox(st.map((f) => f.pts));
    const c = [(bb.x0 + bb.x1) / 2, (bb.y0 + bb.y1) / 2];
    const isWing = (f) => cfg.wingTags.some((tg) => f.tags.includes(tg)) && O.G.centroid(f.pts)[1] < cfg.hinge - 1e-6;
    // 手前の羽と奥の羽：重なり順（z）の平均が大きい方が手前
    const avg = (tg) => {
      const z = st.filter((f) => isWing(f) && f.tags.includes(tg)).map((f) => f.z);
      return z.length ? z.reduce((a, b) => a + b, 0) / z.length : 0;
    };
    const frontTag = cfg.wingTags.slice().sort((a, b) => avg(b) - avg(a))[0];
    let R = 0;
    // 腰の線で面を上下に分ける（上の部分だけが羽といっしょに回りうる。分けた線は蝶番になる）
    const H = [[0, cfg.hinge], [1, cfg.hinge]];
    const parts = [];
    for (const f of st) {
      for (const sgn of [-1, 1]) {
        const pts = O.G.clip(f.pts, H[0], H[1], sgn);
        if (O.G.isValid(pts)) parts.push(Object.assign({}, f, { pts }));
      }
    }
    const above = (f) => O.G.centroid(f.pts)[1] < cfg.hinge - 1e-6;
    const polys = parts.map((f, i) => {
      for (const p of f.pts) R = Math.max(R, Math.hypot(p[0] - c[0], p[1] - c[1]));
      return {
        id: i, face: f.face, z: f.z, pts: f.pts, tags: f.tags,
        plate: isWing(f) ? (f.tags.includes(frontTag) ? 1 : -1) : 0,
        above: above(f),
      };
    });
    // 羽の外側に重なっている紙（足を細くしたときに羽の上へ折り重なった部分など）は、羽といっしょに回る。
    // そうしないと、広げた羽がその紙を突き抜けてしまう
    const overlaps = (a, b) => { const o = O.Rigid.overlap2(a.pts, b.pts); return o.length && Math.abs(O.G.area(o)) > 1e-9; };
    for (let changed = true; changed;) {
      changed = false;
      for (const p of polys) {
        if (p.plate || !p.above) continue;
        for (const w of polys) {
          if (!w.plate || !overlaps(p, w)) continue;
          if ((w.plate === 1 && p.z > w.z) || (w.plate === -1 && p.z < w.z)) { p.plate = w.plate; changed = true; break; }
        }
      }
    }
    // 表示枠：羽を広げた形の、中心からの3次元の距離の最大（カメラは中心まわりの回転だけなので、これで収まる）
    for (let k = 1; k <= 8; k++) {
      const ang = (k / 8) * (cfg.spread || 80) * D;
      for (const pl of polys) {
        if (!pl.plate) continue;
        const Rw = O.Rigid.axisRot([1, 0, 0], pl.plate === 1 ? -ang : ang);
        for (const p of pl.pts) {
          const q = O.Rigid.matVec(Rw, [p[0] - c[0], p[1] - cfg.hinge, 0]);
          R = Math.max(R, Math.hypot(q[0], q[1] + cfg.hinge - c[1], q[2]));
        }
      }
    }
    R *= 1.03;
    return { wings: true, cfg, c, polys, box: { x0: c[0] - R, y0: c[1] - R, x1: c[0] + R, y1: c[1] + R } };
  }

  function frameWings(v, t) {
    const R3 = O.Rigid, cfg = v.cfg, [cx, cy] = v.c;
    const b = ease(Math.min(1, t / BLEND));
    const spread = b * (cfg.spread || 80) * D;
    const elev = b * W_ELEV * D;
    const yaw = (b * W_YAW + Math.max(0, t - BLEND) * SPIN) * D;
    // カメラ：鉛直軸（y）まわりに yaw、そのあと上から見下ろすように x 軸まわりに傾ける
    const cam = R3.matMul(R3.axisRot([1, 0, 0], -elev), R3.axisRot([0, 1, 0], yaw));
    const wingRot = {
      0: R3.IDENT,
      1: R3.axisRot([1, 0, 0], -spread),   // 手前の羽：先が手前（+z）へ
      '-1': R3.axisRot([1, 0, 0], spread), // 奥の羽：先が奥へ
    };
    const toView = (Rw, p) => {
      const q = R3.matVec(Rw, [p[0] - cx, p[1] - cfg.hinge, 0]);
      return R3.matVec(cam, [q[0], q[1] + cfg.hinge - cy, q[2]]);
    };
    const items = v.polys.map((pl) => {
      const Rw = wingRot[pl.plate];
      const n = R3.matVec(cam, R3.matVec(Rw, [0, 0, 1]));
      const facing = n[2] >= 0;
      return {
        id: pl.id,
        p3: pl.pts.map((p) => toView(Rw, p)),
        // 同じ平面に重なるときだけ使う順位：見ている側から数えた重なり順
        rank: facing ? pl.z : -pl.z,
        face: facing ? pl.face : pl.face === 'front' ? 'back' : 'front',
        shade: Math.min(1, (1 - Math.abs(n[2])) * 0.8),
      };
    });
    const res = R3.analyze(items, null);
    res.order.forEach((idx, r) => { items[idx].z = r; });
    return items.map((it) => ({
      pts: it.p3.map((p) => [p[0] + cx, p[1] + cy]), face: it.face, z: it.z, shade: it.shade,
    }));
  }

  // ---- パクパク --------------------------------------------------------------
  // 完成した平らな正方形（中心 center、半分の大きさ half）を、まん中の点 C・ふちのまん中 M・角 K で
  // 8つの三角形に分け、紙の板として動かす。C を口の奥（いちばん下）にして、4つの角 K を上へ寄せると口が4つでき、
  // 角を2つずつ左右（または前後）に離すと口が開く。各時点の形は、辺の長さを保ったまま角を目標へ近づけて求める。
  //   finish3d: { type: 'pakupaku', center: [x, y], half }
  const P_ELEV = 16;      // 見下ろす角度（低めにして、下の方にある袋の口が見えるように）
  const P_PERIOD = 3.2;   // 開いて閉じて、反対向きに開いて閉じるまでの秒数

  function buildPaku(m) {
    const cfg = m.finish3d;
    const h = cfg.half;
    const V = O.Rigid.V;
    // 0: C、1..4: M（0°, 90°, 180°, 270°）、5..8: K（45°, 135°, 225°, 315°）
    const flat = [[0, 0, 0]];
    for (let i = 0; i < 4; i++) flat.push([h * Math.cos(i * 90 * D), h * Math.sin(i * 90 * D), 0]);
    for (let i = 0; i < 4; i++) flat.push([h * Math.SQRT2 * Math.cos((45 + i * 90) * D), h * Math.SQRT2 * Math.sin((45 + i * 90) * D), 0]);
    const tris = [];
    for (let i = 0; i < 4; i++) {
      const M1 = 1 + i, M2 = 1 + ((i + 1) % 4), K = 5 + i;
      tris.push([0, M1, K], [0, K, M2]);
    }
    const edges = [];
    const addE = (a, b) => { if (!edges.some((e) => (e[0] === a && e[1] === b) || (e[0] === b && e[1] === a))) edges.push([a, b, V.len(V.sub(flat[a], flat[b]))]); };
    for (const [a, b, c] of tris) { addE(a, b); addE(b, c); addE(a, c); }

    // 角 K の目標：s は口の開き（-1: 左右に開く、0: 閉じる、1: 前後に開く）
    const LK = h * Math.SQRT2;
    const target = (i, s, lift) => {
      const ang = (45 + i * 90) * D;
      let x = Math.cos(ang), y = Math.sin(ang);
      const r = 0.18 + 0.55 * Math.abs(s);           // 開いた向きには大きく、閉じた向きには小さく離す
      const xs = s < 0 ? r * 1.6 : 0.18, ys = s > 0 ? r * 1.6 : 0.18;
      const v = [x * xs, y * ys, 1];
      const n = V.len(v);
      const up = [v[0] / n * LK, v[1] / n * LK, v[2] / n * LK];
      const fl = [x * LK, y * LK, 0];
      return fl.map((f, k) => f + (up[k] - f) * lift);
    };
    const solve = (P, s, lift) => {
      for (let it = 0; it < 120; it++) {
        for (let i = 0; i < 4; i++) {
          const tg = target(i, s, lift);
          const k = P[5 + i];
          for (let c = 0; c < 3; c++) k[c] += (tg[c] - k[c]) * 0.3;
        }
        // ふちのまん中 M は外側へ押される（指の入ったふくろがふくらむ向き）
        for (let i = 0; i < 4; i++) {
          const mm = P[1 + i];
          const ang = i * 90 * D;
          mm[0] += Math.cos(ang) * 0.002; mm[1] += Math.sin(ang) * 0.002;
        }
        for (let rep = 0; rep < 4; rep++) {
          for (const [a, b, L] of edges) {
            const d = V.sub(P[b], P[a]);
            const len = V.len(d) || 1e-9;
            const corr = (len - L) / len / 2;
            const wa = a === 0 ? 0 : 1, wb = b === 0 ? 0 : 1;
            const tot = wa + wb;
            for (let c = 0; c < 3; c++) {
              P[a][c] += d[c] * corr * 2 * wa / tot;
              P[b][c] -= d[c] * corr * 2 * wb / tot;
            }
          }
        }
      }
      return P;
    };
    // 1周ぶんの形を前もって求める（前の形から少しずつ動かすので、なめらかにつながる）
    const N = 64;
    const loop = [];
    let P = flat.map((p) => p.slice());
    for (let k = 0; k <= 12; k++) P = solve(P, 0, k / 12);   // 平ら → 閉じた形
    const closed = P.map((p) => p.slice());
    const lift = [];
    P = flat.map((p) => p.slice());
    for (let k = 0; k <= 24; k++) { P = solve(P, 0, k / 24); lift.push(P.map((p) => p.slice())); }
    P = closed.map((p) => p.slice());
    for (let k = 0; k < N; k++) {
      const s = Math.sin((k / N) * 2 * Math.PI);           // 前後に開く → 閉じる → 左右に開く → 閉じる
      P = solve(P, s, 1);
      loop.push(P.map((p) => p.slice()));
    }
    const R = h * Math.SQRT2 * 1.15;
    const [cx, cy] = cfg.center;
    return { paku: true, cfg, tris, lift, loop, box: { x0: cx - R, y0: cy - R * 1.05, x1: cx + R, y1: cy + R * 0.75 } };
  }

  function framePaku(v, t) {
    const R3 = O.Rigid;
    const [cx, cy] = v.cfg.center;
    const b = Math.min(1, t / BLEND);
    let P;
    if (b < 1) P = v.lift[Math.round(ease(b) * (v.lift.length - 1))];
    else {
      const u = (((t - BLEND) / P_PERIOD) % 1) * v.loop.length;
      const i0 = Math.floor(u) % v.loop.length, i1 = (i0 + 1) % v.loop.length, f = u - Math.floor(u);
      P = v.loop[i0].map((p, k) => p.map((c, j) => c + (v.loop[i1][k][j] - c) * f));
    }
    const elev = (90 - ease(b) * (90 - P_ELEV)) * D;
    const yaw = (ease(b) * 30 + Math.max(0, t - BLEND) * SPIN * 0.6) * D;
    // 模型は z が上。カメラ：z 軸まわりに yaw、そのあと見下ろす（elev = 90 で真上）
    const cam = R3.matMul(R3.axisRot([1, 0, 0], -(90 * D - elev)), R3.axisRot([0, 0, 1], yaw));
    const V3 = R3.V;
    const toScreen = (p) => { const q = R3.matVec(cam, p); return { s: [cx + q[0], cy - q[1]], d: q[2] }; };
    const camDir = cam[2];   // 見ている人の向き（模型の座標）：画面の奥行き方向の行
    const poly = (pts3, extra) => {
      const sc = pts3.map(toScreen);
      const n = V3.cross(V3.sub(pts3[1], pts3[0]), V3.sub(pts3[2], pts3[0]));
      const nl = V3.len(n) || 1;
      const nd = V3.dot(n, camDir) / nl;   // 1 = こちらを真正面に向いている
      return Object.assign({ pts: sc.map((x) => x.s), face: 'front', depth: sc.reduce((a, x) => a + x.d, 0) / sc.length,
        shade: Math.min(0.85, (1 - Math.abs(nd)) * 0.75) }, extra || {});
    };
    // 指を入れる袋：外側の四角に重なる紙。四角の対角線（C から角 K へ向かう線）で折れた2枚の三角で、
    // 外の2辺（M-K-M）では下地とつながり、まん中の点 C の側に口が開いている。
    // 下地の四角は外から見て対角線が谷折り。袋の紙だけ、その折れ目を山折りに反転させて開く：
    // 袋の口の先 C' は、C を外の3点（M, K, M）を通る面で鏡に映した位置（紙の辺の長さは変わらない）
    const pop = ease(b);
    const groups = [];
    for (let i = 0; i < 4; i++) {
      const iC = 0, iM1 = 1 + i, iM2 = 1 + ((i + 1) % 4), iK = 5 + i;
      const C = P[iC], M1 = P[iM1], M2 = P[iM2], K = P[iK];
      // 袋の外向き：2枚の三角の法線の平均を、口の中（上）から離れる向きにそろえる
      let n = V3.add(V3.cross(V3.sub(M1, C), V3.sub(K, C)), V3.cross(V3.sub(K, C), V3.sub(M2, C)));
      const mid = V3.mul(V3.add(V3.add(M1, M2), V3.add(C, K)), 0.25);
      if (V3.dot(n, [mid[0], mid[1], -0.25]) < 0) n = V3.mul(n, -1);
      n = V3.mul(n, 1 / (V3.len(n) || 1));
      let np = V3.cross(V3.sub(K, M1), V3.sub(M2, M1));
      np = V3.mul(np, 1 / (V3.len(np) || 1));
      const mirror = V3.sub(C, V3.mul(np, 2 * V3.dot(V3.sub(C, M1), np)));
      // 立体になるとき、ぽこっと裏返る（とちゅうは元の位置と反転した位置のあいだ）
      const Cp = V3.add(C, V3.mul(V3.sub(mirror, C), pop));
      const base = [poly([C, M1, K]), poly([C, K, M2])];
      const hole = [poly([M1, C, Cp], { hole: true, shade: 0 }), poly([C, M2, Cp], { hole: true, shade: 0 })];
      const flap = [poly([Cp, M1, K]), poly([Cp, K, M2])];
      // 外側がこちらを向いていれば、下地 → 口 → 袋の紙 の順に重ねる（向いていなければ逆）
      const outward = V3.dot(n, camDir) > 0;
      const list = outward ? base.concat(hole, flap) : flap.concat(hole, base);
      groups.push({ list, depth: list.reduce((a, x) => a + x.depth, 0) / list.length });
    }
    groups.sort((a, c) => a.depth - c.depth);
    const items = [];
    for (const g of groups) for (const it of g.list) items.push(it);
    return items.map((it, i) => ({ pts: it.pts, face: it.face, z: i, shade: it.shade, hole: it.hole }));
  }

  O.View3D = { build, frame };
})(window.Origami = window.Origami || {});

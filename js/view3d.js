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
    if (cfg.type === 'fan') return buildFan(m);
    if (cfg.type === 'bend') return buildBend(m);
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
        src: O.Engine.paperPts(f),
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
    if (v.fan) return frameFan(v, t);
    if (v.bend) return frameBend(v, t);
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
        pts, src: pl.src, rig: pl.group,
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

  // ---- 折りすじで曲げて立たせる（4本足の動物など）------------------------------
  // 完成した平らな図は上から見た姿。線（lines）の外側の紙を下へ曲げて、足で立たせる。まん中の紙が背中になる。
  //   finish3d: { type: 'bend', lines: [{ line: [[x, y], [x, y]], out: [x, y] }], deg: 曲げる角度, tags: { 名前: 角度 }, yaw: 向き, elev: 見下ろす角度 }
  //     out: 曲げる側の点   tags: その名前の紙だけ、別の角度にする（足の上にかぶさる紙を、少しだけ開いておくときなど）
  //     open: true … 平らな図は横から見た姿。線の外側の紙を、つながった組ごとに分けて、手前の組は手前へ、奥の組は奥へ開く（シュモクザメの頭など）。
  //                 開くのは、out の点にある紙と、線の外側でそれにつながった紙だけ。線をまたぐ紙は、線で曲げる。模型の上下の軸のまわりに回して見せる
  // 面ごとに、手前へ開くなら 1、奥へ開くなら -1、開かないなら 0
  function openUp(st, l, at) {
    const G = O.G, off = (p) => G.dot(G.sub(p, l.a), l.n), inn = st.map((f) => f.pts.some((p) => off(p) > 1e-4));
    const js = O.Engine.joints(st).filter((q) => q.seg.some((p) => off(p) > 1e-4)), of = st.map(() => -1), parts = [];
    st.forEach((_, s) => {
      if (!inn[s] || of[s] >= 0) return;
      const part = [s];
      of[s] = parts.length;
      for (let n = 0; n < part.length; n++) for (const u of js) {
        const b = u.i === part[n] ? u.j : u.j === part[n] ? u.i : -1;
        if (b >= 0 && inn[b] && of[b] < 0) { of[b] = parts.length; part.push(b); }
      }
      parts.push(part);
    });
    const on = (f) => f.pts.every((p, i) => G.side(at, p, f.pts[(i + 1) % f.pts.length]) * G.area(f.pts) > 0);
    const hit = parts.map((part) => part.some((i) => on(st[i]))), use = (v) => v.filter((_, k) => hit[k]);
    const mid = parts.map((part) => part.reduce((t, i) => t + st[i].z, 0) / part.length), cut = (Math.max(...use(mid)) + Math.min(...use(mid))) / 2;
    return of.map((k) => (k < 0 || !hit[k] ? 0 : mid[k] > cut ? 1 : -1));
  }
  function buildBend(m) {
    const G = O.G, cfg = m.finish3d, st = m.states[m.states.length - 1];
    const bb = G.bbox(st.map((f) => f.pts)), c = [(bb.x0 + bb.x1) / 2, (bb.y0 + bb.y1) / 2];
    const lines = cfg.lines.map(({ line: [a, b], out }) => {
      const d = G.norm(G.sub(b, a)), n0 = [-d[1], d[0]], n = G.dot(n0, G.sub(out, a)) < 0 ? G.mul(n0, -1) : n0;
      return { a, b, n, sgn: Math.sign(G.side(out, a, b)) };
    });
    const polys = [];
    const add = (f, pts, k, up) => {
      if (!G.isValid(pts)) return;
      const tag = k < 0 ? null : Object.keys(cfg.tags || {}).find((x) => f.tags.includes(x));
      polys.push({ id: polys.length, face: f.face, z: f.z, pts, k, deg: (tag ? cfg.tags[tag] : cfg.deg || 90) * (up ? -1 : 1), group: k + '|' + (tag || '') + (up ? 'u' : ''), src: O.Engine.paperPts(Object.assign({}, f, { pts })) });
    };
    const ups = cfg.open ? lines.map((l, k) => openUp(st, l, cfg.lines[k].out)) : null;
    for (const [i, f] of st.entries()) {
      let rest = f.pts;
      lines.forEach((l, k) => {
        if (!G.isValid(rest) || (ups && !ups[k][i])) return;
        add(f, G.clip(rest, l.a, l.b, l.sgn), k, ups && ups[k][i] > 0);
        rest = G.clip(rest, l.a, l.b, -l.sgn);
      });
      add(f, rest, -1);
    }
    let R = 0;
    for (const f of st) for (const p of f.pts) R = Math.max(R, G.len(G.sub(p, c)));
    R *= 1.03;
    return { bend: true, cfg, c, lines, polys, box: { x0: c[0] - R, y0: c[1] - R * 0.8, x1: c[0] + R, y1: c[1] + R * 0.8 } };
  }

  function frameBend(v, t) {
    const G = O.G, cfg = v.cfg, b = ease(Math.min(1, t / BLEND));
    const elev = (90 - b * (90 - (cfg.elev || 24))) * D, yaw = (b * (cfg.yaw == null ? -25 : cfg.yaw) + Math.max(0, t - BLEND) * SPIN) * D;
    const se = Math.sin(elev), ce = Math.cos(elev), cy = Math.cos(yaw), sy = Math.sin(yaw);
    // 模型の座標（x, y, 上向き z）→ 画面と奥行き（大きいほど手前）
    // open のときは、横から見た図を立てたまま、上下の軸のまわりに回して、少し上から見る
    const tilt = b * (cfg.elev == null ? 20 : cfg.elev) * D, st = Math.sin(tilt), ct = Math.cos(tilt);
    const view = cfg.open ? (x, y, z) => { const x2 = x * cy + z * sy, z2 = z * cy - x * sy; return [x2, y * ct + z2 * st, z2 * ct - y * st]; }
      : (x, y, z) => { const x2 = x * cy - y * sy, y2 = x * sy + y * cy; return [x2, y2 * se - z * ce, y2 * ce + z * se]; };
    const items = v.polys.map((pl) => {
      const l = v.lines[pl.k], w = b * pl.deg * D;
      const p3 = pl.pts.map((p) => {
        const h = l ? G.dot(G.sub(p, l.a), l.n) : 0, q = l ? G.add(p, G.mul(l.n, h * (Math.cos(w) - 1))) : p;
        return view(q[0] - v.c[0], q[1] - v.c[1], -h * Math.sin(w));
      });
      const nz = l ? view(l.n[0] * Math.sin(w), l.n[1] * Math.sin(w), Math.cos(w))[2] : view(0, 0, 1)[2], up = nz >= 0;
      return { id: pl.id, p3, src: pl.src, rig: pl.group, group: pl.group, flip: !up, zs: pl.z, rank: up ? pl.z : -pl.z,
        face: up ? pl.face : pl.face === 'front' ? 'back' : 'front', shade: Math.min(1, (1 - Math.abs(nz)) * 0.8) };
    });
    O.Rigid.analyze(items, null).order.forEach((i, r) => { items[i].z = r; });
    return items.map((it) => ({ pts: it.p3.map((p) => [p[0] + v.c[0], p[1] + v.c[1]]), face: it.face, z: it.z, shade: it.shade, src: it.src, rig: it.rig }));
  }

  // ---- 羽を広げる（鶴）--------------------------------------------------------
  // 完成した平らな図は横から見た姿。羽（wingTags のついた、腰の線 hinge より上の面）を
  // hinge を蝶番に、手前の羽は手前へ、奥の羽は奥へ回して広げる。胴体・首・尾はそのまま。
  // 面は剛体として回すだけで、前後は O.Rigid.analyze で3次元の奥行きから決める。
  //   finish3d: { type: 'wings', hinge: y, wingTags: [...], spread: 度,
  //     flap: { amp: 羽ばたく幅（度）, period: 秒, tailTag, pivot, pull: 尾を引く角度 } }  … flap があれば、開いたあと羽ばたく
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
        id: i, face: f.face, z: f.z, pts: f.pts, tags: f.tags, src: O.Engine.paperPts(f),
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
      const ang = (k / 8) * ((cfg.spread || 80) + (cfg.flap ? cfg.flap.amp : 0)) * D;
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
    // 羽ばたき：尾を引く（beat が +）と、左右の羽がいっしょに下がる
    const flap = cfg.flap, beat = flap ? Math.sin(Math.max(0, t - BLEND) / flap.period * 2 * Math.PI) : 0;
    const spread = (b * (cfg.spread || 80) + (flap ? beat * flap.amp : 0)) * D;
    const tailRot = flap ? R3.axisRot([0, 0, 1], beat * flap.pull * D) : null;
    const elev = b * W_ELEV * D;
    const yaw = (b * W_YAW + Math.max(0, t - BLEND) * SPIN) * D;
    // カメラ：鉛直軸（y）まわりに yaw、そのあと上から見下ろすように x 軸まわりに傾ける
    const cam = R3.matMul(R3.axisRot([1, 0, 0], -elev), R3.axisRot([0, 1, 0], yaw));
    const wingRot = {
      0: R3.IDENT,
      1: R3.axisRot([1, 0, 0], -spread),   // 手前の羽：先が手前（+z）へ
      '-1': R3.axisRot([1, 0, 0], spread), // 奥の羽：先が奥へ
    };
    const toView = (Rw, p, tail) => {
      if (tail) {
        const r = R3.matVec(tailRot, [p[0] - flap.pivot[0], p[1] - flap.pivot[1], 0]);
        p = [r[0] + flap.pivot[0], r[1] + flap.pivot[1]];
      }
      const q = R3.matVec(Rw, [p[0] - cx, p[1] - cfg.hinge, 0]);
      return R3.matVec(cam, [q[0], q[1] + cfg.hinge - cy, q[2]]);
    };
    const items = v.polys.map((pl) => {
      const Rw = wingRot[pl.plate];
      const n = R3.matVec(cam, R3.matVec(Rw, [0, 0, 1]));
      const facing = n[2] >= 0;
      return {
        id: pl.id,
        p3: pl.pts.map((p) => toView(Rw, p, flap && !pl.plate && pl.tags.includes(flap.tailTag))),
        src: pl.src, rig: pl.plate,
        // 同じ平面に重なるときだけ使う順位：見ている側から数えた重なり順
        rank: facing ? pl.z : -pl.z,
        face: facing ? pl.face : pl.face === 'front' ? 'back' : 'front',
        shade: Math.min(1, (1 - Math.abs(n[2])) * 0.8),
      };
    });
    const res = R3.analyze(items, null);
    res.order.forEach((idx, r) => { items[idx].z = r; });
    return items.map((it) => ({
      pts: it.p3.map((p) => [p[0] + cx, p[1] + cy]), face: it.face, z: it.z, shade: it.shade, src: it.src, rig: it.rig,
    }));
  }

  // ---- じゃばらの羽を開く（おりはつる）----------------------------------------
  // できあがりは、足2本を上へ折ってじゃばらにした羽が、胴体の表とうらに重なっている。
  // それぞれの羽を、折り目でつながった1枚の紙として開く（折り目は首の側の角に集まっているので扇になる）。
  //   finish3d: { type: 'fan',
  //     base: じゃばらに折る前の状態の番号, hinge: その状態での羽の付け根の高さ,
  //     legs: 羽ごとの、その状態で表を向いている面のタグ, neckTag,
  //     spine: 首と尾の背（二つ折りの折り目）の x, pageTag: 二つ折りの片方だけに付いているタグ,
  //     pleat: じゃばらの折り目を開く角度, chest: 首を左右に開く角度, hump: 胴体の背のいちばん高いところの y }
  // 首も尾も、背で二つ折りになった紙。首は前へ、尾は後ろへ V字に開き、羽は開いた首の両わきの足元から出る。
  // 首と尾と羽の付け根の間は、胴体の横の面でふさぐ（向こうが透けて見えないように）。
  // 首と尾の足元の間は紙がなく、地面が見える
  const F_ELEV = 26, F_YAW = -42;

  function buildFan(m) {
    const cfg = m.finish3d, G = O.G, R3 = O.Rigid, V = R3.V;
    const last = m.states[m.states.length - 1], base = m.states[cfg.base];
    const paper = last.map((f) => O.Engine.paperPts(f)), basePaper = base.map((f) => O.Engine.paperPts(f));
    const inside = (P, p) => {
      let a = false, b = false;
      P.forEach((q, i) => { const s = G.side(p, q, P[(i + 1) % P.length]); if (s > 1e-9) a = true; if (s < -1e-9) b = true; });
      return !(a && b);
    };
    const parent = paper.map((P) => { const c = G.centroid(P); return base[basePaper.findIndex((q) => inside(q, c))]; });
    const isLeg = (p) => G.centroid(p.pts)[1] > cfg.hinge + 1e-6;
    const js = O.Engine.joints(last).map((q) => Object.assign({ len: G.len(G.sub(q.seg[0], q.seg[1])) }, q)).sort((a, b) => b.len - a.len);
    // 首を細くした折り目（首の側のふち）。羽の角もいっしょに折れているので、開くときに先に戻す
    const nk = last.map((f, i) => i).filter((i) => !isLeg(parent[i]) && parent[i].tags.includes(cfg.neckTag));
    const foot = nk.flatMap((i) => last[i].pts).reduce((a, p) => (p[0] + p[1] > a[0] + a[1] ? p : a));   // いちばん右下（くちばしの先ではない）
    const onCut = (q) => q.seg.every((p) => Math.abs(p[0] - foot[0]) < 0.008) || (!q.flat && Math.min(...q.seg.map((p) => p[0])) > foot[0] - 0.075 &&
      Math.abs(q.seg[0][1] - q.seg[1][1]) > 1.5 * Math.abs(q.seg[0][0] - q.seg[1][0]));

    // 足は紙が2枚重なっている。左右のまん中でつながっている方の1枚を使う
    const sheet = (tags, face) => last.map((f, i) => i).filter((i) => isLeg(parent[i]) && parent[i].face === face && tags.some((t) => parent[i].tags.includes(t)));
    const linked = (ids) => {
      const set = new Set(ids.slice(0, 1));
      for (let hit = true; hit;) {
        hit = false;
        for (const q of js) if (ids.includes(q.i) && ids.includes(q.j) && set.has(q.i) !== set.has(q.j)) { set.add(q.i); set.add(q.j); hit = true; }
      }
      return set.size === ids.length;
    };
    const fans = cfg.legs.map((tags) => {
      const ids = [sheet(tags, 'front'), sheet(tags, 'back')].find(linked) || sheet(tags, 'front');
      const own = js.filter((q) => ids.includes(q.i) && ids.includes(q.j));
      // 付け根：じゃばらに折る前の形で、hinge の線の上にある辺がいちばん長い面
      const at = (i) => {
        const M = parent[i].m || O.Engine.ID;
        return paper[i].map((p) => [0, 1].map((k) => M[0][k] + p[0] * (M[1][k] - M[0][k]) + p[1] * (M[2][k] - M[0][k])));
      };
      let root = null, seg = null, best = 0;
      for (const i of ids) {
        const B = at(i);
        B.forEach((p, k) => {
          const n = (k + 1) % B.length, q = B[n];
          if (Math.abs(p[1] - cfg.hinge) > 1e-4 || Math.abs(q[1] - cfg.hinge) > 1e-4) return;
          const L = Math.abs(p[0] - q[0]);
          if (L > best) { best = L; root = i; seg = [last[i].pts[k], last[i].pts[n]]; }
        });
      }
      const zs = ids.reduce((a, i) => a + last[i].z, 0) / ids.length;
      const side = zs > (last.length - 1) / 2 ? 1 : -1;     // 1 = 手前の羽
      // 付け根から、長い折り目を優先してたどる。首の側の角は、最後につなぐ
      const tree = [], seen = new Set([root]);
      for (const cut of [false, true]) {
        for (let hit = true; hit;) {
          hit = false;
          for (const q of cut ? own.filter((c) => !c.flat && onCut(c)).concat(own) : own) {
            if (seen.has(q.i) === seen.has(q.j) || (!cut && onCut(q) && !q.flat)) continue;
            const a = seen.has(q.i) ? q.i : q.j, b = a === q.i ? q.j : q.i;
            tree.push({ a, b, seg: q.seg, flat: q.flat, cut: cut && !q.flat && onCut(q), up: Math.sign(last[b].z - last[a].z) || 1 });
            seen.add(b); hit = true;
            break;
          }
        }
      }
      return { ids: [...seen], root, seg, side, tree };
    });
    const body = last.map((f, i) => i).filter((i) => !isLeg(parent[i]));
    // 胴体の面を、首の側・尾の側と、手前・奥のページに分ける
    const half = (i) => (G.centroid(parent[i].pts)[0] < 0.5 ? 'tail' : 'neck');
    const key = (i) => half(i) + parent[i].tags.includes(cfg.pageTag);
    const mean = {};
    // 前後は、首の細いふちを折り重ねる前の状態の重なり順で決める（あとで裏返した回数が奇数なら逆）
    const turned = m.steps.slice(cfg.base).filter((q) => q.type === 'flip' || q.flipBefore).length % 2 ? -1 : 1;
    for (const i of body) (mean[key(i)] = mean[key(i)] || []).push(parent[i].z * turned);
    for (const k of Object.keys(mean)) mean[k] = mean[k].reduce((a, b) => a + b, 0) / mean[k].length;
    // 頭（最後の手順で折った先）は開かない
    const hs = m.steps.length - 1, hf = m.steps[hs], before = m.states[hs];
    const isHead = (i) => {
      const c = G.centroid(paper[i]), f = before.find((q) => inside(O.Engine.paperPts(q), c));
      const M = f.m || O.Engine.ID, p = [0, 1].map((k) => M[0][k] + c[0] * (M[1][k] - M[0][k]) + c[1] * (M[2][k] - M[0][k]));
      return G.side(p, hf.line[0], hf.line[1]) * G.side(hf.tip, hf.line[0], hf.line[1]) > 0;
    };
    const page = {};
    for (const i of body) {
      const h = half(i);
      page[i] = { neck: h === 'neck', side: mean[key(i)] >= mean[h + !parent[i].tags.includes(cfg.pageTag)] ? 1 : -1, head: h === 'neck' && isHead(i) };
    }
    const v = { fan: true, cfg, last, paper, fans, body, page, foot, rear: Math.min(...body.flatMap((i) => last[i].pts.map((p) => p[0]))) };

    // 折り線 seg を軸に、線から離れた点 at が手前（+z）へ上がる向きに ang 回す変換
    v.hinge = (T, sg, at, ang) => {
      const u = V.norm(V.sub([sg[1][0], sg[1][1], 0], [sg[0][0], sg[0][1], 0]));
      const lift = V.cross(u, [at[0] - sg[0][0], at[1] - sg[0][1], 0])[2];
      const R = R3.axisRot(u, lift >= 0 ? ang : -ang), c = [sg[0][0], sg[0][1], 0];
      // p → c + R(p − c) のあとに T
      const d = V.sub(c, R3.matVec(R, c));
      return { R: R3.matMul(T.R, R), d: V.add(T.d, R3.matVec(T.R, d)) };
    };
    v.apply = (T, p) => V.add(T.d, R3.matVec(T.R, [p[0], p[1], 0]));
    const I = { R: R3.IDENT, d: [0, 0, 0] };
    // 羽の形：cut = 角を戻す割合、pleat = 折り目を開く角度、swing = 付け根で外へ倒す角度
    v.wingPose = (w, cut, pleat, swing) => {
      const T = {};
      T[w.root] = v.hinge(I, w.seg, G.centroid(last[w.root].pts), w.side * swing);
      for (const e of w.tree) {
        const ang = e.flat ? 0 : e.cut ? cut * Math.PI : pleat;
        T[e.b] = ang ? v.hinge(T[e.a], e.seg, G.centroid(last[e.b].pts), e.up * ang) : T[e.a];
      }
      return T;
    };
    // 広げた羽が体（首の付け根）より前に出ないように、扇の要を首の付け根に合わせる。
    // 首といっしょに折れていた角を戻すと、その分だけ要が前に出るので、羽を尾の側へずらす
    v.root = 1 - 2 * Math.min(...base.flatMap((f) => f.pts.map((p) => p[0])));   // 羽の付け根の長さ（左右対称な、じゃばらに折る前の幅）
    // 羽の先がいつも床（付け根の高さ）にあるように、倒す角度を決める
    for (const w of fans) {
      const ground = Math.max(w.seg[0][1], w.seg[1][1]);
      let far = null, fd = 0;
      for (const i of w.ids) for (const p of last[i].pts) { const d = Math.abs(p[0] - foot[0]); if (d > fd) { fd = d; far = [i, p]; } }
      w.swing = [];
      let prev = 0;
      const N = 16;
      for (let k = 0; k <= N; k++) {
        const pl = (k / N) * cfg.pleat * D;
        let bestS = prev, bv = Infinity;
        for (let s = prev; s <= prev + 24 * D; s += 0.5 * D) {
          const y = v.apply(v.wingPose(w, 1, pl, s)[far[0]], far[1])[1];
          const e = Math.abs(y - ground);
          if (e < bv - 1e-9) { bv = e; bestS = s; }
        }
        w.swing.push(k ? bestS : 0);
        prev = w.swing[k];
      }
    }
    // 表示枠：開いた形の、中心からの距離の最大
    const bb = G.bbox(last.map((f) => f.pts));
    v.c = [foot[0] - 0.1, (bb.y0 + bb.y1) / 2];
    let r = 0;
    for (const k of [1, 0.5, 0]) for (const it of fanItems(v, k)) for (const p of it.p) r = Math.max(r, V.len([p[0] - v.c[0], p[1] - v.c[1], p[2]]));
    r *= 1.03;
    v.box = { x0: v.c[0] - r, y0: v.c[1] - r * 0.95, x1: v.c[0] + r, y1: v.c[1] + r * 0.95 };
    return v;
  }

  // b: 開きぐあい（0 = 平らなできあがり、1 = 開いた形）。模型の座標での面
  function fanItems(v, b) {
    const R3 = O.Rigid, V = R3.V, out = [];
    const part = (a, z) => Math.max(0, Math.min(1, (b - a) / (z - a)));
    const cut = ease(part(0, 0.45)), open = part(0.1, 1);
    // 首を開く角度と、羽の付け根がまっすぐになるように決めた尾の開き。wide = 足元の開き（中心からの幅）
    const spine = v.cfg.spine, chest = open * v.cfg.chest * D;
    const wide = (v.foot[0] - spine) * Math.sin(chest), floor = v.cfg.hinge;
    const front = spine + (v.foot[0] - spine) * Math.cos(chest);
    // 羽の付け根の後ろのはし。尾は、その点まで届く向きに開く
    const rear = v.rear + (front - v.root - v.rear) * cut;
    const back = Math.asin(Math.min(1, wide / Math.hypot(spine - rear, wide)));
    for (const i of v.body) {
      const f = v.last[i], g = v.page[i];
      const Ry = R3.axisRot([0, 1, 0], g.neck ? -g.side * chest * (g.head ? 0 : 1) : g.side * back);
      const p = f.pts.map((q) => {
        // 細く折ったふちの、床より下に出る先は、足の中にしまう
        const r = R3.matVec(Ry, [q[0] - spine, q[1] > floor ? floor + (q[1] - floor) * (1 - cut) : q[1], 0]);
        return [r[0] + spine, r[1], r[2]];
      });
      out.push({ i, p, n: R3.matVec(Ry, [0, 0, 1]), face: f.face, z: f.z, rig: (g.neck ? 'neck' : 'tail') + g.side + (g.head ? 'h' : '') });
    }
    if (wide > 1e-4) {
      const top = [spine, v.cfg.hump, 0], F = (s) => [front, floor, s * wide], B = (s) => [rear, floor, s * wide];
      const panel = (p, rig) => { const u = V.norm(V.cross(V.sub(p[1], p[0]), V.sub(p[2], p[0]))); out.push({ i: -1, p, n: u, face: null, z: 0, rig }); };
      panel([F(1), B(1), top], 'side1'); panel([F(-1), top, B(-1)], 'side2');
    }
    v.fans.forEach((w, k) => {
      const s = open * (w.swing.length - 1), s0 = Math.min(w.swing.length - 2, Math.floor(s));
      const swing = w.swing[s0] + (w.swing[s0 + 1] - w.swing[s0]) * (s - s0);
      const T = v.wingPose(w, cut, open * v.cfg.pleat * D, swing);
      let tip = [-Infinity];
      for (const i of w.ids) for (const q of v.last[i].pts) { const p = v.apply(T[i], q); if (p[0] > tip[0]) tip = p; }
      // 開ききったとき、要が首の足元にぴったり重なるようにする（高さと横のずれは、開くにつれて少しずつ直す）
      if (b === 1) w.gap = [v.foot[1] - tip[1], -tip[2]];
      const gap = w.gap || [0, 0], over = Math.max(0, tip[0] - front);
      for (const i of w.ids) {
        const f = v.last[i];
        // 羽は紙が2枚重なっていて、外から見える面はどちらも色の面
        out.push({ i, p: f.pts.map((q) => V.add(v.apply(T[i], q), [-over, open * gap[0], open * gap[1] + w.side * wide])), n: R3.matVec(T[i].R, [0, 0, 1]), root: R3.matVec(T[w.root].R, [0, 0, 1]), face: null, z: f.z, rig: 'w' + k + ':' + i });
      }
    });
    return out;
  }

  function frameFan(v, t) {
    const R3 = O.Rigid, V = R3.V;
    const b = Math.min(1, t / (BLEND * 1.6)), e = ease(b);
    const yaw = (e * F_YAW - Math.max(0, t - BLEND * 1.6) * SPIN) * D;
    const cam = R3.matMul(R3.axisRot([1, 0, 0], -e * F_ELEV * D), R3.axisRot([0, 1, 0], yaw));
    const items = fanItems(v, b < 1 ? 0.5 - Math.cos(b * Math.PI) / 2 : 1).map((q, id) => {
      const nz = R3.matVec(cam, q.n)[2], rz = q.root ? R3.matVec(cam, q.root)[2] : nz;
      return {
        id, p3: q.p.map((p) => R3.matVec(cam, [p[0] - v.c[0], p[1] - v.c[1], p[2]])),
        rank: rz >= 0 ? q.z : -q.z,
        face: q.face ? (nz >= 0 ? q.face : q.face === 'front' ? 'back' : 'front') : 'front',
        shade: Math.min(1, (1 - Math.abs(nz)) * 0.8), src: q.i < 0 ? null : v.paper[q.i], rig: q.rig,
      };
    });
    const res = R3.analyze(items, null);
    return res.order.map((idx, z) => {
      const it = items[idx];
      return { pts: it.p3.map((p) => [p[0] + v.c[0], p[1] + v.c[1]]), face: it.face, z, shade: it.shade, src: it.src, rig: it.rig };
    });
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
    const camDir = cam[2];   // 見ている人の向き（模型の座標）：画面の奥行き方向の行
    // 面を、見ている人の座標（x 右、y 上、z 手前）の3次元の三角にする。前後は O.Rigid.analyze で奥行きから決める
    const items = [];
    // out: pts3 の回る向きから求めた法線が、外向き（1）か内向き（-1）か
    // cloth: 袋の紙（下地に重なる外側の紙）か。袋の中に向いた面は、袋の紙も下地も白い
    const tri = (pts3, out, cloth) => {
      const n = V3.cross(V3.sub(pts3[1], pts3[0]), V3.sub(pts3[2], pts3[0]));
      const nd = V3.dot(n, camDir) / (V3.len(n) || 1);   // 1 = こちらを真正面に向いている
      const outside = nd * out > 0;   // 外側（指を入れる側）から見ているか
      // 袋の紙と下地がぴったり重なるとき（立体になる直前）は、外側から見ていれば袋の紙が手前
      items.push({ id: items.length, p3: pts3.map((p) => R3.matVec(cam, p)), rank: cloth ? (outside ? 1 : -1) : 0,
        face: cloth === outside ? 'front' : 'back',
        shade: Math.min(0.85, (1 - Math.abs(nd)) * 0.75) });
    };
    // 指を入れる袋：外側の四角に重なる紙。四角の対角線（C から角 K へ向かう線）で折れた2枚の三角で、
    // 外の2辺（M-K-M）では下地とつながり、まん中の点 C の側に口が開いている。
    // 下地の四角は外から見て対角線が谷折り。袋の紙だけ、その折れ目を山折りに反転させて開く：
    // 袋の口の先 C' は、C を外の3点（M, K, M）を通る面で鏡に映した位置（紙の辺の長さは変わらない）
    const pop = ease(b);
    for (let i = 0; i < 4; i++) {
      const iC = 0, iM1 = 1 + i, iM2 = 1 + ((i + 1) % 4), iK = 5 + i;
      const C = P[iC], M1 = P[iM1], M2 = P[iM2], K = P[iK];
      // 袋の外向き：2枚の三角の法線の平均を、口の中（上）から離れる向きにそろえる
      const n = V3.add(V3.cross(V3.sub(M1, C), V3.sub(K, C)), V3.cross(V3.sub(K, C), V3.sub(M2, C)));
      const mid = V3.mul(V3.add(V3.add(M1, M2), V3.add(C, K)), 0.25);
      const out = V3.dot(n, [mid[0], mid[1], -0.25]) < 0 ? -1 : 1;
      let np = V3.cross(V3.sub(K, M1), V3.sub(M2, M1));
      np = V3.mul(np, 1 / (V3.len(np) || 1));
      const mirror = V3.sub(C, V3.mul(np, 2 * V3.dot(V3.sub(C, M1), np)));
      // 立体になるとき、ぽこっと裏返る（とちゅうは元の位置と反転した位置のあいだ）
      const Cp = V3.add(C, V3.mul(V3.sub(mirror, C), pop));
      tri([C, M1, K], out, false); tri([C, K, M2], out, false);
      tri([Cp, M1, K], out, true); tri([Cp, K, M2], out, true);
    }
    const res = R3.analyze(items, null);
    return res.order.map((idx, r) => {
      const it = items[idx];
      return { pts: it.p3.map((q) => [cx + q[0], cy - q[1]]), face: it.face, z: r, shade: it.shade };
    });
  }

  O.View3D = { build, frame };
})(window.Origami = window.Origami || {});

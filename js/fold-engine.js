// 折りエンジン：紙の状態（重なり順つき多角形の集合）に手順を適用し、アニメーション用データを作る
//
// 紙の状態 facet = { pts:[[x,y]...], face:'front'|'back', z:number, tags:[...] }
//
// 手順の共通オプション  morph:true  点を始め→終わりへまっすぐ動かす（翼を開くなど、紙がつながったまま動くとき）
//                      via:[p1,p2]  動く部分をいったんこの線で垂直に立て、そこから開いておさえる（つぶし折り）
//
// 手順（step）の種類
//   fold   : 折り線で折る。folds:[subFold...] を「同時に」適用（中割り折り・花弁折りなども表現できる）
//   crease : 折って戻す（折り筋をつける）。folds を順番に再生し、形は変えずに折り筋だけ残す
//   flip   : 裏返す（左右に返す）
//   rotate : 向きを変える（angle: 度、時計回り）
//   collapse : 付けておいた折りすじ（線分）に沿って、いっぺんに平らに畳む（水風船の基本形など）
//            creases:[{ line:[p,q], kind }]（line は線分。両はしまでしか紙を切らない）  fixed:[x,y] 動かさない部分の点
//   petal  : 花弁折り。面を3次元の剛体として、折り線を蝶番にしたリンク機構で動かす（下の「petal」参照）
//
// subFold のオプション
//   line:[p1,p2]  折り線     move:[x,y] 動かす側にある点     kind:'valley'|'mountain'
//   span:true     折り線を、line の2点の間だけにする。
//                 crease：2点の間にだけ折りすじが残る。fold：2点の間で紙が切り離せるとき、その先の部分だけを折る
//   only:['A&B',...] / except:[...]  タグで動かす層を選ぶ（'&' は AND、配列は OR）
//   pick:[0,1,...] / at:[x,y]  点 at（省略時は move）に重なっている層を上から数え、その番号の層だけを選ぶ（0 がいちばん上）
//   clip:[{line:[p1,p2], keep:[x,y]}]  動かす範囲をさらに半平面で制限
//   chain:[[p1,p2] | {c,deg,shift}, ...]  折った後に続けて行う鏡映（線）や回転（花弁折りの側面、翼を開くなど）
//   whole:true   折り線で切らず、選んだ部分をまるごと動かす（move は pick で層を数える点としてだけ使う）
//   tag:'name'   動かした部分にタグを付ける
//   tagSides:{TAG:[x,y],...}  crease で、指定点の側にある部分にタグを付ける
//   layer / z / zBelow / zAbove  折った後の重なり順の指定
//
// 紙のつながり：どの小手順にも選ばれていない層でも、動く部分と（元の紙で）辺がつながっていて
// 折り線の動く側にあれば、一緒に折る。つなぎ目が折り線や clip の線の上にあるときは、そこで曲がるだけなので一緒には動かない。
(function (O) {
  'use strict';
  const G = O.G;

  // m: 元の紙の座標 → 今の座標 の対応（(0,0),(1,0),(0,1) の行き先で表す）
  const ID = [[0, 0], [1, 0], [0, 1]];
  const clone = (f) => ({
    pts: f.pts.map((p) => [p[0], p[1]]), face: f.face, z: f.z, tags: f.tags.slice(), m: f.m || ID, force: f.force, pk: f.pk, from: f.from,
  });
  const flipFace = (face) => (face === 'front' ? 'back' : 'front');
  const matchExpr = (f, expr) => expr.split('&').every((t) => f.tags.includes(t.trim()));
  const selects = (f, sf) => {
    if (sf.pick && !(f.pk && f.pk.includes(sf))) return false;
    if (sf.only && !sf.only.some((e) => matchExpr(f, e))) return false;
    if (sf.except && sf.except.some((e) => matchExpr(f, e))) return false;
    return true;
  };

  // 点 p が凸多角形 poly の中（ふちの上を含む）にあるか
  function contains(poly, p) {
    let s = 0;
    for (let i = 0; i < poly.length; i++) {
      const q = poly[i], r = poly[(i + 1) % poly.length];
      const c = (r[0] - q[0]) * (p[1] - q[1]) - (r[1] - q[1]) * (p[0] - q[0]);
      if (Math.abs(c) < 1e-9) continue;
      const sg = c > 0 ? 1 : -1;
      if (!s) s = sg; else if (sg !== s) return false;
    }
    return true;
  }
  // pick の指定がある小手順について、選ばれた層に印（pk）を付ける
  function markPicks(work, subs) {
    for (const sf of subs) {
      if (!sf.pick) continue;
      const at = sf.at || sf.move;
      if (!at) throw new Error('pick には at か move が必要です');
      const hit = work.filter((f) => contains(f.pts, at)).sort((a, b) => b.z - a.z);
      const zs = Array.from(new Set(hit.map((f) => f.z)));  // 同じ高さの面は同じ層として数える
      const want = new Set(sf.pick.map((i) => zs[i]).filter((z) => z !== undefined));
      if (!want.size) throw new Error('pick で選んだ層が見つかりません');
      for (const f of hit) if (want.has(f.z)) f.pk = (f.pk || []).concat([sf]);
    }
  }

  // f を直線で分け、sign 側（mv）と反対側（st）を返す
  function halves(f, a, b, sign) {
    const P = G.clip(f.pts, a, b, sign);
    const N = G.clip(f.pts, a, b, -sign);
    const mv = G.isValid(P) ? Object.assign(clone(f), { pts: P }) : null;
    const st = G.isValid(N) ? Object.assign(clone(f), { pts: N }) : null;
    return { mv, st };
  }

  function applyOp(p, op, t) {
    if (op.type === 'reflect') return G.partialReflect(p, op.a, op.b, t);
    if (op.type === 'rotate') {
      const r = G.rotate(p, op.c, op.ang * t);
      return [r[0] + op.shift[0] * t, r[1] + op.shift[1] * t];
    }
    return p;
  }
  const applyOps = (p, ops, t) => ops.reduce((q, op) => applyOp(q, op, t), p);
  const reflectCount = (ops) => ops.filter((o) => o.type === 'reflect').length;

  // ---- 紙のつながり --------------------------------------------------------
  const aff = (m, p) => [
    m[0][0] + p[0] * (m[1][0] - m[0][0]) + p[1] * (m[2][0] - m[0][0]),
    m[0][1] + p[0] * (m[1][1] - m[0][1]) + p[1] * (m[2][1] - m[0][1]),
  ];
  function affInv(m, q) {
    const o = m[0], u = G.sub(m[1], o), v = G.sub(m[2], o), r = G.sub(q, o);
    const det = u[0] * v[1] - u[1] * v[0];
    return [(r[0] * v[1] - r[1] * v[0]) / det, (u[0] * r[1] - u[1] * r[0]) / det];
  }
  const origPoly = (f) => f.pts.map((p) => affInv(f.m || ID, p));

  // 面 f の、元の紙での形。描くときに、どの辺が折りすじか（となりの面とつながっているか）を見分けるのに使う。
  // 同じ面には同じ配列を返す（描く側が、前と同じ面の並びかどうかを配列で見分けられるように）
  const paperOf = new WeakMap();
  function paperPts(f) {
    if (!paperOf.has(f)) { const p = origPoly(f); p.ghost = ghostsOf(f); paperOf.set(f, p); }
    return paperOf.get(f);
  }

  // ---- 折りすじのない継ぎ目（ghost）----------------------------------------
  // 面はどれも凸多角形なので、紙の途中で終わる折りすじ（span）でも、計算のうえでは紙のふちまで切り分ける。
  // そのうち折りすじではない区間を、面のタグに '~x1,y1,x2,y2'（元の紙の座標）として付けておき、線を描かず、点もくっつかないようにする。
  // タグは、どの折り方でも面といっしょに受けつがれる
  const ghostTag = ([p, q]) => '~' + [...p, ...q].map((v) => +v.toFixed(10)).join(',');
  function ghostsOf(f) {
    return (f.tags || []).filter((t) => t[0] === '~').map((t) => { const v = t.slice(1).split(',').map(Number); return [[v[0], v[1]], [v[2], v[3]]]; });
  }
  // 線分 seg から、同じ直線にのっている線分 cuts の部分を除いた残り
  function minus(seg, cuts) {
    const [a, b] = seg, L = G.len(G.sub(b, a));
    if (L < 1e-9) return [];
    const d = G.mul(G.sub(b, a), 1 / L);
    let iv = [[0, L]];
    for (const [p, q] of cuts) {
      if (Math.abs(G.cross(d, G.sub(p, a))) > 1e-5 || Math.abs(G.cross(d, G.sub(q, a))) > 1e-5) continue;
      const t = [G.dot(G.sub(p, a), d), G.dot(G.sub(q, a), d)], lo = Math.min(...t), hi = Math.max(...t);
      iv = iv.flatMap(([x, y]) => [[x, Math.min(y, lo)], [Math.max(x, hi), y]]).filter(([x, y]) => y - x > 1e-5);
    }
    return iv.map(([x, y]) => [G.add(a, G.mul(d, x)), G.add(a, G.mul(d, y))]);
  }
  // 面のふちのうち、折りすじか紙のはしになっている区間（今の座標）
  function realEdges(f) {
    const src = origPoly(f), gh = ghostsOf(f);
    return f.pts.flatMap((p, i) => {
      const k = (i + 1) % f.pts.length;
      return gh.length ? minus([src[i], src[k]], gh).map((s) => s.map((v) => aff(f.m || ID, v))) : [[p, f.pts[k]]];
    });
  }
  // つながり q（joints の1つ）のうち、折りすじになっている区間（今の座標）
  function realSegs(facets, q) {
    const A = facets[q.i], gh = ghostsOf(A).concat(ghostsOf(facets[q.j]));
    return gh.length ? minus(q.seg.map((v) => affInv(A.m || ID, v)), gh).map((s) => s.map((v) => aff(A.m || ID, v))) : [q.seg];
  }
  // 元の紙の線分 real に折りすじが付いたので、そこを継ぎ目の印から外す
  function unghost(facets, real) {
    if (!real.length) return;
    for (const f of facets) if (f.tags.some((t) => t[0] === '~')) {
      f.tags = f.tags.filter((t) => t[0] !== '~').concat(ghostsOf(f).flatMap((g) => minus(g, real)).map(ghostTag));
    }
  }
  // 面 f の、直線 a–b にのっている辺（今の座標）。なければ null
  function edgeOn(f, a, b) {
    for (let i = 0; i < f.pts.length; i++) {
      const p = f.pts[i], q = f.pts[(i + 1) % f.pts.length];
      if (Math.abs(G.side(p, a, b)) < 1e-6 && Math.abs(G.side(q, a, b)) < 1e-6 && G.len(G.sub(q, p)) > 1e-5) return [p, q];
    }
    return null;
  }
  // 面の一覧を、止まっている図として描くときの形にする。loose: 重なりのゆるみ（下の loosen。0 = ぴったり、1 = ふつう）
  function still(facets, loose) {
    const items = facets.map((f) => ({ pts: f.pts, face: f.face, z: f.z, shade: 0, src: paperPts(f) }));
    return loose ? loosen(items, facets, facets, 0, loose) : items;
  }

  // 面の、元の紙での形とその範囲。同じ面を何度も調べるので、覚えておく
  const boxOfPts = new WeakMap();
  function origBox(f) {
    const m = f.m || ID, had = boxOfPts.get(f.pts);
    if (had && had.m === m) return had;
    const poly = origPoly(f), xs = poly.map((p) => p[0]), ys = poly.map((p) => p[1]);
    const box = { m, poly, x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
    boxOfPts.set(f.pts, box);
    return box;
  }
  // A と B が元の紙で共有している辺（元の座標の区間）の一覧
  function sharedSegs(A, B) {
    const a = origBox(A), b = origBox(B), segs = [];
    // 離れている面どうしは、調べるまでもない
    if (a.x1 < b.x0 - 1e-4 || b.x1 < a.x0 - 1e-4 || a.y1 < b.y0 - 1e-4 || b.y1 < a.y0 - 1e-4) return segs;
    const pa = a.poly, pb = b.poly;
    for (let i = 0; i < pa.length; i++) {
      const p = pa[i], q = pa[(i + 1) % pa.length];
      const L = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (L < 1e-9) continue;
      const d = [(q[0] - p[0]) / L, (q[1] - p[1]) / L];
      for (let j = 0; j < pb.length; j++) {
        const r = pb[j], w = pb[(j + 1) % pb.length];
        if (Math.abs(G.cross(d, G.sub(r, p))) > 1e-6 || Math.abs(G.cross(d, G.sub(w, p))) > 1e-6) continue;
        const t1 = G.dot(G.sub(r, p), d), t2 = G.dot(G.sub(w, p), d);
        const lo = Math.max(0, Math.min(t1, t2)), hi = Math.min(L, Math.max(t1, t2));
        if (hi - lo > 1e-5) segs.push([G.add(p, G.mul(d, lo)), G.add(p, G.mul(d, hi))]);
      }
    }
    return segs;
  }
  const near = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 1e-6;
  // A と B が、lines のどれの上でもない辺でつながっているか
  function linked(A, B, lines) {
    for (const [o1, o2] of sharedSegs(A, B)) {
      const c1 = aff(A.m || ID, o1), c2 = aff(A.m || ID, o2);
      if (!near(c1, aff(B.m || ID, o1)) || !near(c2, aff(B.m || ID, o2))) continue;
      if (lines.some(([a, b]) => Math.abs(G.side(c1, a, b)) < 1e-6 && Math.abs(G.side(c2, a, b)) < 1e-6)) continue;
      return true;
    }
    return false;
  }
  // 今も辺が重なってつながっている面の組。flat: 折れていない（折りすじだけ、同じ向きの面）
  function joints(facets) {
    const out = [];
    for (let i = 0; i < facets.length; i++) for (let j = i + 1; j < facets.length; j++) {
      const A = facets[i], B = facets[j];
      for (const [o1, o2] of sharedSegs(A, B)) {
        const c1 = aff(A.m || ID, o1), c2 = aff(A.m || ID, o2);
        if (!near(c1, aff(B.m || ID, o1)) || !near(c2, aff(B.m || ID, o2))) continue;
        out.push({ i, j, seg: [c1, c2], flat: A.face === B.face });
      }
    }
    return out;
  }
  // 折ると紙のつながりが切れるか（つながっていた辺の数が、折る前と折ったあとで変わる）。折りすじの交点の近くにできる、ごく短い辺は数えない
  function torn(pieces, post) {
    const count = (fs) => joints(fs).filter((q) => G.len(G.sub(q.seg[1], q.seg[0])) > 2e-3).length;
    return count(pieces) !== count(post);
  }
  // start（面の番号）から、ok(joint) のつながりをたどって着ける面の集まり
  function spread(js, start, ok) {
    const set = new Set(start);
    for (let changed = true; changed;) {
      changed = false;
      for (const q of js) {
        if (set.has(q.i) === set.has(q.j) || !ok(q)) continue;
        set.add(q.i); set.add(q.j); changed = true;
      }
    }
    return set;
  }
  // ---- 重なりのゆるみ（見せ方だけ）------------------------------------------
  // 本物の紙のように、折った紙が相手のふちにぴったり届かず、下の紙がほんの少しのぞくように描く。
  // 折った部分を、折り目のほうへ LOOSE だけ縮める。折り目の上の点は動かないので、紙は折り目でつながったまま見える。
  // 計算に使う形（facets）は変えない。描く直前に、点をずらすだけ
  const LOOSE = 0.022;
  const slackOf = new WeakMap();
  // 面ごとの、ゆるめたあとの頂点（元の紙の座標）。元の紙の座標で持つので、動いている途中の面にもそのまま使える
  function slack(facets) {
    if (slackOf.has(facets)) return slackOf.get(facets);
    const js = joints(facets), n = facets.length, comp = new Array(n).fill(-1), groups = [];
    // 平らにつながっている面は、いっしょに動かす
    for (let i = 0; i < n; i++) {
      if (comp[i] >= 0) continue;
      const set = [...spread(js.filter((q) => q.flat), [i], () => true)];
      for (const k of set) comp[k] = groups.length;
      groups.push({ area: set.reduce((s, k) => s + Math.abs(G.area(facets[k].pts)), 0), z: Math.min(...set.map((k) => (facets[k].z != null ? facets[k].z : facets[k].zStart))), T: null });
    }
    // いちばん大きい部分（同じなら下にある方）を動かさず、そこから折り目をたどって順に縮める
    const root = groups.reduce((a, b) => (b.area > a.area * 1.001 || (b.area > a.area * 0.999 && b.z < a.z) ? b : a));
    root.T = ID.map((p) => p.slice());
    const hinges = js.filter((q) => !q.flat && comp[q.i] !== comp[q.j]);
    const pull = (p, [a, b]) => { const d = G.norm(G.sub(b, a)), v = G.sub(p, a); return G.lerp(p, G.add(a, G.mul(d, G.dot(v, d))), LOOSE); };
    for (let more = true; more;) {
      const next = new Map();
      for (const q of hinges) {
        const A = groups[comp[q.i]], B = groups[comp[q.j]];
        if (!A.T === !B.T) continue;
        const from = A.T ? A : B, to = A.T ? B : A, w = G.len(G.sub(q.seg[1], q.seg[0]));
        // 折り目がいくつもあるときは、長さに応じた平均にする（左右対称の形が、対称のまま見えるように）
        const T = ID.map((p) => aff(from.T, pull(p, q.seg)));
        const e = next.get(to) || { w: 0, T: ID.map(() => [0, 0]) };
        e.w += w; e.T = e.T.map((p, k) => G.add(p, G.mul(T[k], w)));
        next.set(to, e);
      }
      for (const [g, e] of next) g.T = e.T.map((p) => G.mul(p, 1 / e.w));
      more = next.size > 0;
    }
    // 何度も折り重なった所で、ずれが積み重なって大きくなりすぎないように、全体の大きさに応じた上限でおさえる
    const bb = G.bbox(facets.map((f) => f.pts)), max = LOOSE * 0.6 * Math.max(bb.x1 - bb.x0, bb.y1 - bb.y0);
    const out = facets.map((f, i) => {
      const T = groups[comp[i]].T;
      return !T ? paperPts(f) : f.pts.map((p) => {
        const d = G.sub(aff(T, p), p), L = G.len(d);
        return affInv(f.m || ID, L < 1e-9 ? p : G.add(p, G.mul(d, max * Math.tanh(L / max) / L)));
      });
    });
    slackOf.set(facets, out);
    return out;
  }
  // 元の紙で同じ点にある頂点の組（pts）と、ほかの面の辺の途中にある頂点（mids）。面の並びごとに1度だけ調べる
  const seamsOf = new WeakMap();
  function seams(srcs) {
    const first = srcs.find(Boolean);
    if (!first) return { pts: [], mids: [] };
    const old = seamsOf.get(first);
    if (old && old.srcs.length === srcs.length && old.srcs.every((s, i) => s === srcs[i])) return old;
    const pts = [];
    srcs.forEach((src, i) => (src || []).forEach((at, j) => {
      let c = pts.find((x) => near(x.at, at));
      if (!c) pts.push(c = { at, vs: [] });
      c.vs.push([i, j]);
    }));
    const mids = [];
    for (const c of pts) srcs.forEach((src, i) => (src || []).forEach((a, j) => {
      const b = src[(j + 1) % src.length], d = G.sub(b, a), L = G.len(d);
      if (L < 1e-6 || near(c.at, a) || near(c.at, b) || Math.abs(G.cross(d, G.sub(c.at, a))) / L > 1e-6) return;
      const t = G.dot(G.sub(c.at, a), d) / (L * L);
      if (t > 0 && t < 1) mids.push({ vs: c.vs, i, j, t, L });
    }));
    mids.sort((a, b) => a.L - b.L);   // 長い辺を後に（いちばん長い辺に合わせる）
    const res = { srcs, pts, mids };
    seamsOf.set(first, res);
    return res;
  }
  // ゆるめる前（was）に重なっていた、つながっている点を、ゆるめた後も同じ位置にそろえる。
  // そろえないと、折りすじの両側の面が少し離れて、下の紙の白い色が見えてしまう
  // affs: 面ごとの、元の紙 → 今の画面 の変換。top: 面ごとの重なり順 [動く前, 動いた後]、t: 進み具合
  // motion: { key: 面ごとの、いっしょに動く部分の名前, e: 折り目の開き具合（0・1 = 平ら） }。止まっている図では null
  function weld(items, was, affs, top, t, motion) {
    const same = (p, q) => G.len(G.sub(p, q)) < 1e-4;
    const { pts, mids } = seams(items.map((it, i) => (was[i] ? it.src : null)));
    for (const c of pts) {
      let left = c.vs;
      while (left.length > 1) {
        const [i0, j0] = left[0], on = left.filter(([i, j]) => same(was[i][j], was[i0][j0]));
        const m = G.mul(on.reduce((e, [i, j]) => G.add(e, items[i].pts[j]), [0, 0]), 1 / on.length);
        for (const [i, j] of on) items[i].pts[j] = m;
        left = left.filter((v) => !on.includes(v));
      }
    }
    // 折っている最中の折り目（両側の面が同じ向きに見えているもの）は、重なっている層どうしでもそろえる。
    // 層ごとにずれていると、下の層の裏の色が、上の層の継ぎ目にはみ出してしまう。
    // 位置はいちばん手前の層に合わせる（見えている紙は動かない）。立ってくるにつれて、もとのゆるみに戻す
    const act = [];
    if (motion) for (const c of pts) {
      let w = 0;
      for (const [i] of c.vs) for (const [j] of c.vs) {
        const A = affs[i], B = affs[j];
        if (i >= j || !A || !B || motion.key[i] === motion.key[j] || A.det * B.det <= 0 || Math.max(...A.m.map((v, k) => Math.abs(v - B.m[k]))) < 1e-10) continue;
        const a = Math.abs(A.det), b = Math.abs(B.det);
        w = Math.max(w, Math.min(1, Math.min(a, b) / Math.max(a, b) / 0.3));
      }
      if (w > 0) act.push({ c, w, at: was[c.vs[0][0]][c.vs[0][1]] });
    }
    if (act.length > 1) {
      // 折り目になっている辺（どちらのはしも、折っている最中の点）
      const on = new Set(act.flatMap((a) => a.c.vs.map(([i, j]) => i + ',' + j))), edges = [];
      was.forEach((P, i) => {
        if (P && affs[i]) P.forEach((a, j) => {
          const k = (j + 1) % P.length;
          if (on.has(i + ',' + j) && on.has(i + ',' + k)) edges.push({ i, j, a, b: P[k], qa: items[i].pts[j], qb: items[i].pts[k] });
        });
      });
      // 動きはじめと終わりで急にずれないように、少しずつそろえる
      const ramp = Math.min(1, motion.e / 0.002, (1 - motion.e) / 0.002);
      // p を q に寄せる。折り目の向き d がわかっていれば、折り目と直角の向きにだけ寄せる
      const toward = (p, q, d, w) => {
        let v = G.sub(q, p);
        if (d) v = G.sub(v, G.mul(d, G.dot(v, d)));
        return G.add(p, G.mul(v, w));
      };
      const moves = [];
      for (const a of act) {
        // この点の上にある折り目のうち、いちばん手前の層のもの
        const hit = [];
        for (const e of edges) {
          const d = G.sub(e.b, e.a), L2 = G.dot(d, d);
          if (L2 < 1e-10) continue;
          const u = Math.max(0, Math.min(1, G.dot(G.sub(a.at, e.a), d) / L2));
          if (same(G.lerp(e.a, e.b, u), a.at)) hit.push({ i: e.i, q: G.lerp(e.qa, e.qb, u), e, u, L2 });
        }
        if (!hit.length) continue;
        const ref = [0, 1].map((n) => hit.reduce((x, y) => (top[y.i][n] > top[x.i][n] ? y : x)).q);
        const q = G.lerp(ref[0], ref[1], t);
        const dirs = hit.map((h) => G.norm(G.sub(h.e.b, h.e.a)));
        const d = dirs.every((x) => Math.abs(G.cross(x, dirs[0])) < 1e-3) ? dirs[0] : null;
        for (const [i, j] of a.c.vs) if (same(was[i][j], a.at)) moves.push([i, j, toward(items[i].pts[j], q, d, a.w * ramp)]);
        // この点が、ほかの層では折り目の途中（頂点がない）なら、その折り目はまっすぐのままなので、点のほうを乗せる
        const through = hit.filter((h) => h.u > 0 && h.u < 1 && !same(h.e.a, a.at) && !same(h.e.b, a.at));
        if (through.length) a.on = through.reduce((x, y) => (y.L2 > x.L2 ? y : x));
      }
      for (const [i, j, q] of moves) items[i].pts[j] = q;
      for (const a of act.filter((x) => x.on).sort((x, y) => x.on.L2 - y.on.L2)) {
        const { e, u } = a.on, P = items[e.i].pts;
        const q = G.lerp(P[e.j], P[(e.j + 1) % P.length], u);
        for (const [i, j] of a.c.vs) if (same(was[i][j], a.at)) items[i].pts[j] = toward(items[i].pts[j], q, G.norm(G.sub(e.b, e.a)), a.w * ramp);
      }
    }
    for (let k = 0; k < 2; k++) for (const e of mids) {
      const n = was[e.i].length, w = G.lerp(was[e.i][e.j], was[e.i][(e.j + 1) % n], e.t);
      const q = G.lerp(items[e.i].pts[e.j], items[e.i].pts[(e.j + 1) % n], e.t);
      for (const [i, j] of e.vs) if (same(was[i][j], w)) items[i].pts[j] = q;
    }
  }
  // items（描く面）を、before から after へ進み具合 t の分だけゆるめる。k: ゆるみの強さ
  function loosen(items, before, after, t, k, motion) {
    const s0 = slack(before), s1 = after === before ? s0 : slack(after);
    const was = items.map((it) => (it.cast || !it.src || it.src.length !== it.pts.length ? null : it.pts));
    const affs = items.map(() => null);
    items.forEach((it, i) => {
      if (it.cast || !it.src || !s0[i] || s0[i].length !== it.pts.length) return;
      // 元の紙の座標 → 今の画面の座標（いちばん大きい三角形をつくる3点で決める）
      const o = it.src, n = o.length;
      let best = 0, u = 1, v = 2;
      for (let a = 1; a < n; a++) for (let b = a + 1; b < n; b++) {
        const c = Math.abs(G.cross(G.sub(o[a], o[0]), G.sub(o[b], o[0])));
        if (c > best) { best = c; u = a; v = b; }
      }
      if (best < 1e-9) return;
      const eu = G.sub(o[u], o[0]), ev = G.sub(o[v], o[0]), det = G.cross(eu, ev);
      const pu = G.sub(it.pts[u], it.pts[0]), pv = G.sub(it.pts[v], it.pts[0]);
      affs[i] = {
        det: G.cross(pu, pv) / det,
        m: [0, 1].flatMap((c) => [(pu[c] * ev[1] - pv[c] * eu[1]) / det, (pv[c] * eu[0] - pu[c] * ev[0]) / det]),
      };
      it.pts = it.pts.map((p, j) => {
        const d = G.mul(G.sub(G.lerp(s0[i][j], s1[i][j], t), o[j]), k);
        return G.add(p, G.add(G.mul(pu, G.cross(d, ev) / det), G.mul(pv, G.cross(eu, d) / det)));
      });
    });
    items.forEach((it, i) => { if (was[i] === it.pts) it.pts = it.pts.slice(); });   // もとの形を書きかえないように
    const zOf = (f) => (f.z != null ? f.z : f.zStart);
    weld(items, was, affs, items.map((_, i) => (before[i] && after[i] ? [zOf(before[i]), zOf(after[i])] : [0, 0])), t, motion);
    return items;
  }

  // 花弁折りで層の名前（top）がないとき：左右の「ふち側の点」で手前の1枚を top、
  // その1枚とふちが折り目でつながっている層を flaps とする
  function autoPetalLayers(facets, step) {
    const js = joints(facets);
    const hits = step.kites.map((k) => facets.map((f, i) => i).filter((i) => contains(facets[i].pts, k.out))
      .reduce((a, b) => (a < 0 || facets[b].z > facets[a].z ? b : a), -1)).filter((i) => i >= 0);
    if (!hits.length) throw new Error('花弁折り：ふち側の点が、紙の上にありません');
    const top = spread(js, hits, (q) => q.flat);
    const [ha, hb] = step.hinge;
    const sg = Math.sign(G.side(step.lift, ha, hb));
    const low = (seg) => seg.some((p) => G.side(p, ha, hb) * sg > 1e-6);
    const join = js.filter((q) => !q.flat && top.has(q.i) !== top.has(q.j) && low(q.seg)).map((q) => (top.has(q.i) ? q.j : q.i));
    const flaps = spread(js, join, (q) => q.flat);
    return { isTop: (f) => top.has(facets.indexOf(f)), isFlap: (f) => flaps.has(facets.indexOf(f)) };
  }
  // 中割り折りで部分の名前（only）がないとき：足の側で、いちばん手前の層と、それに背でつながる層
  // （と、その間にはさまれた層）を選ぶ。見つからなければ null（足の側の層ぜんぶ）
  function autoReverseLayers(facets, step) {
    const [ha, hb] = step.hinge;
    const legSide = Math.sign(G.side(step.side, ha, hb));
    const onLeg = (i) => Math.sign(G.side(G.centroid(facets[i].pts), ha, hb)) === legSide;
    const onHinge = (q) => q.seg.every((p) => Math.abs(G.side(p, ha, hb)) < 1e-6);
    const js = joints(facets).filter((q) => onLeg(q.i) && onLeg(q.j));
    const hits = facets.map((f, i) => i).filter((i) => onLeg(i) && contains(facets[i].pts, step.side)).sort((a, b) => facets[b].z - facets[a].z);
    if (!hits.length) return null;
    const front = spread(js, [hits[0]], (q) => !onHinge(q));
    const mates = js.filter((q) => onHinge(q) && front.has(q.i) !== front.has(q.j)).map((q) => (front.has(q.i) ? q.j : q.i));
    if (!mates.length) return null;
    const pick = new Set([...front, ...spread(js, mates, (q) => !onHinge(q))]);
    const depth = Math.min(...hits.filter((i) => pick.has(i)).map((i) => facets[i].z));
    for (const i of hits) if (facets[i].z > depth && !pick.has(i)) for (const k of spread(js, [i], (q) => !onHinge(q))) pick.add(k);
    return (f) => pick.has(facets.indexOf(f));
  }

  // 点 at に重なっている層（上から 0,1,2…）を、折り線 line の動く側でくっついているものごとにまとめる。
  // くっついている層は、片方だけを折ることができない（もう片方も一緒に動く）
  function pickGroups(facets, line, at) {
    const [a, b] = line;
    const sign = Math.sign(G.side(at, a, b));
    if (!sign) return null;
    const hit = facets.filter((f) => contains(f.pts, at));
    const zs = Array.from(new Set(hit.map((f) => f.z))).sort((x, y) => y - x);
    const mv = facets.map((f) => halves(f, a, b, sign).mv).filter(Boolean);
    const root = mv.map((_, i) => i);
    const find = (i) => (root[i] === i ? i : (root[i] = find(root[i])));
    for (let i = 0; i < mv.length; i++) for (let j = i + 1; j < mv.length; j++) {
      if (find(i) !== find(j) && linked(mv[i], mv[j], [line])) root[find(i)] = find(j);
    }
    const byRoot = new Map();
    mv.forEach((f, i) => {
      if (!contains(f.pts, at)) return;
      const layer = zs.indexOf(f.z);
      if (layer < 0) return;
      const r = find(i);
      if (!byRoot.has(r)) byRoot.set(r, new Set());
      byRoot.get(r).add(layer);
    });
    // 同じ層が2つのまとまりに入ったら（同じ高さの別の面）、ひとつにまとめる
    let groups = Array.from(byRoot.values()).map((g) => Array.from(g));
    for (let merged = true; merged;) {
      merged = false;
      for (let i = 0; i < groups.length && !merged; i++) for (let j = i + 1; j < groups.length && !merged; j++) {
        if (groups[i].some((x) => groups[j].includes(x))) { groups[i] = Array.from(new Set(groups[i].concat(groups[j]))); groups.splice(j, 1); merged = true; }
      }
    }
    return groups.map((g) => g.sort((x, y) => x - y)).sort((x, y) => x[0] - y[0]);
  }
  // 動く部分とつながっている自由な層を、折り線の動く側で切って一緒に動かす
  function pullConnected(work, isMover, isFree, a, b, sign, lines, mark) {
    for (let changed = true; changed;) {
      changed = false;
      const movers = work.filter(isMover);
      const out = [];
      for (const f of work) {
        if (!isFree(f)) { out.push(f); continue; }
        const { mv, st } = halves(f, a, b, sign);
        if (mv && movers.some((M) => linked(M, mv, lines))) {
          mark(mv, !!st);
          out.push(mv);
          if (st) { st.claim = -1; out.push(st); }
          changed = true;
        } else out.push(f);
      }
      work = out;
    }
    return work;
  }

  // ---- 遠近感 --------------------------------------------------------------
  // 折り線を軸に起き上がった紙は、折り線からの距離 d に対して高さ d·sin(πt) だけ手前に来る。
  // 手前に来た点は、視点の中心から外へ少し広がって見える（紙の角が弧を描いてはみ出す）。
  function opsWithLift(p, ops, t, sign) {
    let q = p, h = 0;
    for (const op of ops) {
      if (op.type === 'reflect') h += Math.abs(G.side(q, op.a, op.b)) * Math.sin(Math.PI * t);
      q = applyOp(q, op, t);
    }
    return { q, h: h * sign };
  }
  function viewOf(cstep) {
    if (!cstep._view) {
      const bb = G.bbox(cstep.pieces.map((p) => p.pts));
      const size = Math.max(bb.x1 - bb.x0, bb.y1 - bb.y0, 0.2);
      cstep._view = { c: [(bb.x0 + bb.x1) / 2, (bb.y0 + bb.y1) / 2], f: 3 * size };
    }
    return cstep._view;
  }
  function project(q, h, view) {
    const k = view.f / (view.f - h);
    return [view.c[0] + (q[0] - view.c[0]) * k, view.c[1] + (q[1] - view.c[1]) * k];
  }

  // z を密な順位（0,1,2,...）に正規化
  function rankZ(values) {
    const uniq = Array.from(new Set(values.map((v) => Math.round(v * 1e6) / 1e6))).sort((a, b) => a - b);
    const map = new Map(uniq.map((v, i) => [v, i]));
    return values.map((v) => map.get(Math.round(v * 1e6) / 1e6));
  }

  function finish(pieces) {
    const post = pieces.map((pc) => ({
      pts: pc.pts.map((p) => applyOps(p, pc.ops, 1)),
      face: reflectCount(pc.ops) % 2 ? flipFace(pc.face) : pc.face,
      z: pc.zEnd,
      tags: pc.tags.slice(),
      m: (pc.m || ID).map((p) => applyOps(p, pc.ops, 1)),
    }));
    const ranks = rankZ(post.map((f) => f.z));
    post.forEach((f, i) => { f.z = ranks[i]; });
    return post;
  }

  // ---- fold ---------------------------------------------------------------
  // 2点の間の線2本（端の点 V を共有）で、同時にたたむ：
  //   2本目（S）の動く側の紙は S で折り返す。1本目（M）の動く側の紙は、M で折り返したうえで、さらに S で折り返す
  //   （赤の上に、緑が裏向きに、青が表向きに重なる）。
  //   M の向こうへ移る紙が、もとの折れ（S を M で折り返した線 H）で下の層とつながっていれば、その層も M で折り返す。
  //   動いた紙は、動かない紙の上に重なる。折り返しの回数が多い紙ほど上。あてはまらなければ null
  let swingFail = null;   // 3本以上で同時にたためなかった理由
  function spanSwing(facets, step) {
    const subs = step.folds || [step];
    if (subs.length < 2 || !subs.every((sf) => sf.span)) return null;
    const near6 = (p, q) => G.len(G.sub(p, q)) < 1e-6;
    if (subs.length > 2) {
      // 3本以上：線どうしが端の点でつながっているときだけ、同時にたたむ
      // 端の点が、ほかの線の途中にのっているときも、つながっているとみなす
      const upon = (p, [a, b]) => Math.abs(G.len(G.sub(p, a)) + G.len(G.sub(p, b)) - G.len(G.sub(a, b))) < 1e-6;
      const touch = (a, b) => a.line.some((p) => upon(p, b.line)) || b.line.some((p) => upon(p, a.line));
      const linked = (k) => {
        const seen = new Set([k]);
        for (let grew = true; grew;) {
          grew = false;
          subs.forEach((sf, i) => { if (!seen.has(i) && [...seen].some((j) => touch(sf, subs[j]))) { seen.add(i); grew = true; } });
        }
        return seen;
      };
      if (linked(0).size !== subs.length) {
        // 左右・上下など、つながっていない組がいくつもあるときは、どの組も4本以上で、層を選んであれば、組ごとに同時にたたむ（できなければ、ふつうの折り）
        if (!subs.every((sf, k) => sf.pick && linked(k).size > 3)) return null;
        const r = trySwing(facets, subs, false, false) || trySwing(facets, subs, false, true, true);
        return r && rigidSwing(facets, r, subs);
      }
      // 層を選んでいない線は、まずその点のすべての層、だめなら一番上の層だけを動かす
      const r = trySwing(facets, subs, false, false) || trySwing(facets, subs, false, true) || trySwing(facets, subs, false, true, true);
      if (r) return rigidSwing(facets, r, subs);
      const why = swingFail;
      // たためなかったときは、指定のまちがいから先に知らせる
      const name = (k) => `折り${k + 1}`;
      const onAny = (p, j) => { const [a, b] = subs[j].line, d = G.sub(b, a), L = G.len(d), t = G.dot(G.sub(p, a), d) / (L * L);
        return Math.abs(G.cross(G.mul(d, 1 / L), G.sub(p, a))) < 1e-4 && t > -1e-4 && t < 1 + 1e-4; };
      const tips = [];
      subs.forEach((sf, k) => {
        if (!sf.move) return;
        if (!facets.some((f) => contains(f.pts, sf.move))) throw new Error(`${name(k)}の「動かす側の点」が、紙の上にありません`);
        const j = subs.findIndex((_, j) => onAny(sf.move, j));
        if (j >= 0) tips.push(`${name(k)}の「動かす側の点」が${j === k ? 'その折り線' : name(j) + 'の折り線'}の上にあり、どちらの紙を動かすか決まりません。線から少し離れた、動かしたい紙の内側の点にしてください`);
      });
      const noPick = subs.map((sf, k) => (sf.move && !sf.pick ? name(k) : null)).filter(Boolean);
      if (noPick.length && why && why.code !== 'none') tips.unshift(`${noPick.join('・')}は「どの紙を折るか（動かす層）」を選んでいないので、その場所の層を全部曲げています。曲げたい層だけを選んでください`);
      const head = !why ? 'この「2点の間の線」の組み合わせでは、平らにたためません。'
        : why.code === 'all' ? '動かす紙が、折り線をまたがずに動かさない紙までつながってしまい、紙全体が動いてしまいます。'
        : why.code === 'none' ? '動かす紙が見つかりません。「動かす側の点」と「どの紙を折るか」を見直してください。'
        : `折り線が集まる所${why.at ? `（${why.at.map((v) => v.toFixed(3)).join(', ')} のあたり）` : ''}で、紙が平らに重なりません。`;
      if (!tips.length) tips.push(why && why.code === 'cross'
        ? '線の向きを見直してください。1つの点で曲げる線（前の手で折った所を開く線も数える）は偶数本で、山と谷の数の差が2になる必要があります'
        : '折り線と「どの紙を折るか」を見直してください');
      throw new Error(head + tips.map((t, i) => (tips.length > 1 ? `(${i + 1}) ` : '') + t).join('。') + '。');
    }
    if (!subs[0].line.some((p) => subs[1].line.some((q) => near6(p, q)))) return null;
    // 同じ直線の上の2本（両側を同じ線で折るなど）は、ふつうの折り
    const dir = (sf) => G.norm(G.sub(sf.line[1], sf.line[0]));
    if (Math.abs(G.cross(dir(subs[0]), dir(subs[1]))) < 1e-6) return null;
    const kindOf = (sf) => sf.kind || 'valley';
    // M は山折り、S は谷折り（同じ種類なら書いた順）
    const [M, S] = kindOf(subs[0]) === 'valley' && kindOf(subs[1]) === 'mountain' ? [subs[1], subs[0]] : subs;
    return trySwing(facets, [M, S], true);
  }
  // 動く紙が、1点 P に集まる4本の線でつながった3枚（X・M・Y）のときは、紙をのばさず、立体で回す（swingPose）。
  //   動かない紙 S と X・Y がつながり、M は X と Y につながる。向かい合う角度が等しいこと。あてはまらなければ、そのまま返す
  //   上下・左右など、つながっていないまとまりがいくつもあるときは、まとまりごとに回す
  function rigidSwing(facets, r, subs) {
    const js = joints(r.pieces).filter((q) => G.len(G.sub(q.seg[1], q.seg[0])) > 2e-3);
    const both = js.filter((q) => r.pieces[q.i].moved && r.pieces[q.j].moved), group = r.pieces.map(() => -1), swings = [];
    for (let i = 0; i < r.pieces.length; i++) {
      if (!r.pieces[i].moved || group[i] >= 0) continue;
      const mem = spread(both, [i], () => true);
      mem.forEach((k) => { group[k] = swings.length; });
      const w = swingPart(r, subs, js, mem);
      if (!w) return r;
      swings.push(w);
    }
    if (!swings.length) return r;
    const c = Object.assign({}, r, {
      pieces: r.pieces.map((pc, i) => Object.assign({}, pc, { id: i, group: Math.max(0, group[i]), plate: group[i] < 0 ? 'S' : swings[group[i]].plate[i] })),
      endRanked: true, swing: swings[0].swing, swings: swings.map((w) => w.swing),
    });
    c.adjSet = new Set(js.map((q) => q.i + '|' + q.j));
    // 始めと終わりが、平らな形と合うときだけ使う
    const fits = (w, at) => swingPose(c, w).every((it) => it.p3.every((p, k) => G.len(G.sub(p, at(it.pc, it.pc.pts[k]))) < 1e-4 && Math.abs(p[2]) < 1e-4));
    if (!fits(0, (_, p) => p) || !fits(Math.PI, (pc, p) => applyOps(p, pc.ops, 1))) return r;
    return c;
  }
  // つながって動く紙のまとまり mem を、4本の線で回す動き。あてはまらなければ null
  function swingPart(r, subs, js, mem) {
    const near = (p, q, e) => G.len(G.sub(p, q)) < (e || 1e-5);
    // 折ったあとの移り方が同じ紙は、いっしょに動く1枚
    const probe = [[0, 0], [1, 0], [0, 1]], go = r.pieces.map((pc) => probe.map((p) => applyOps(p, pc.ops, 1)));
    const plates = [];
    const of = r.pieces.map((pc, i) => {
      if (!mem.has(i)) return -1;
      let k = plates.findIndex((g) => g.every((p, j) => near(p, go[i][j])));
      if (k < 0) k = plates.push(go[i]) - 1;
      return k;
    });
    if (plates.length !== 3) return null;
    const links = new Map();
    for (const q of js) {
      const a = Math.min(of[q.i], of[q.j]), b = Math.max(of[q.i], of[q.j]);
      if (a === b) continue;
      const key = a + '|' + b;
      if (!links.has(key)) links.set(key, []);
      links.get(key).push(q.seg);
    }
    const M = [0, 1, 2].find((k) => !links.has('-1|' + k));
    if (M == null || links.size !== 4) return null;
    const [X, Y] = [0, 1, 2].filter((k) => k !== M), mk = (k) => Math.min(k, M) + '|' + Math.max(k, M);
    const segs = [links.get('-1|' + X), links.get(mk(X)), links.get('-1|' + Y), links.get(mk(Y))];
    if (segs.some((l) => !l)) return null;
    const P = [].concat(...subs.map((sf) => sf.line)).find((p) => segs.every((l) => l.some((e) => e.some((q) => near(p, q)))));
    if (!P) return null;
    const dirs = segs.map((l) => {
      const e = l.find((x) => x.some((q) => near(P, q))), d = G.norm(G.sub(near(P, e[0]) ? e[1] : e[0], P));
      return l.every((x) => x.every((q) => Math.abs(G.cross(d, G.sub(q, P))) < 1e-4)) ? [d[0], d[1], 0] : null;
    });
    if (dirs.some((d) => !d)) return null;
    const ang = (a, b) => Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1])));
    // 折り目が点 P の両側へのびているとき（頭ごと軸で折るなど）は、角度の合うほうの向きを使う
    const ways = dirs.map((d, k) => (segs[k].some((e) => e.some((q) => G.dot(d, G.sub(q, P)) < -1e-4)) ? [d, [-d[0], -d[1], 0]] : [d]));
    const fit = [];
    for (const a of ways[0]) for (const b of ways[1]) for (const c of ways[2]) for (const e of ways[3]) {
      if (Math.abs(ang(a, b) - ang(c, e)) < 1e-4 && Math.abs(ang(a, c) - ang(b, e)) < 1e-4) fit.push([a, b, c, e]);
    }
    // 平らに開いた4枚を畳むとき（つまみ折りなど）は、向かい合う角度の和が 180°。2本の線の曲がり方は、角度の半分の tan の比がいつも同じ
    const flat = !fit.length && ways.every((l) => l.length === 1) ? flatSwing(dirs, r.pieces, of, X, Y) : null;
    if (!fit.length && !flat) return null;
    const [hx, mx, hy, my] = flat ? dirs : fit[0];
    const name = { [-1]: 'S', [X]: 'X', [Y]: 'Y', [M]: 'M' };
    return {
      plate: of.map((k) => name[k]),
      swing: Object.assign({ P: [P[0], P[1], 0], hx, mx, hy, my, up: r.pieces.find((_, i) => of[i] === X).kind === 'mountain' ? -1 : 1 }, flat ? { flat } : {}),
    };
  }
  function flatSwing([hx, mx, hy, my], pieces, of, X, Y) {
    const R3 = O.Rigid, V3 = R3.V, ang = (a, b) => Math.acos(Math.max(-1, Math.min(1, V3.dot(a, b))));
    if (Math.abs(ang(hx, mx) + ang(hy, my) - Math.PI) > 1e-4 || Math.abs(ang(hx, hy) + ang(mx, my) - Math.PI) > 1e-4) return null;
    const kind = (k) => (pieces.find((_, i) => of[i] === k).kind === 'mountain' ? -1 : 1), rel = kind(X) * kind(Y);
    const lift = (h, m, w) => R3.matVec(R3.axisRot(h, (Math.sign(R3.matVec(R3.axisRot(h, 0.1), m)[2]) || 1) * w), m);
    // X を少し起こしたとき、M の角度が変わらない Y の起こし方
    // 紙の動き方は2通りあることがある（どちらの紙が先にたおれるか）。どちらにするかは、折り上がりの重なりで決める（swingSides）
    const ks = [], w = 1, to = lift(hx, mx, w), c0 = V3.dot(mx, my), f = (b) => V3.dot(to, lift(hy, my, rel * b)) - c0;
    for (let k = 1, n = 600; k < n; k++) {
      let a = Math.PI * k / n, b = Math.PI * (k + 1) / n;
      if (f(a) * f(b) > 0) continue;
      for (let i = 0; i < 60; i++) { const c = (a + b) / 2; if (f(a) * f(c) <= 0) b = c; else a = c; }
      ks.push(Math.tan(a / 2) / Math.tan(w / 2));
    }
    return ks.length ? { rel, k: ks[0], ks } : null;
  }
  // subs の線（2点の間）で同時にたたむ。pair のときは [山, 谷] の2本で、谷の線を山の線で折り返した位置もつなぎ目にする
  // sheet：選んだ層を、折りすじで分かれていても平らに続いている紙全体に広げる（折りすじの多い紙では、同じ1枚でも面ごとに高さがちがうため）
  function trySwing(facets, subs, pair, topOnly, sheet) {
    if (!topOnly) swingFail = null;
    const fail = (code, at) => { if (!pair && (!swingFail || topOnly)) swingFail = { code, at }; return null; };
    const [M, S] = subs;
    let base = facets;
    // 層を選んだ線は、選んだ層（同じ高さの面）だけを曲げる
    const zsetOf = (sf) => {
      if (pair || !sf.pick) return null;
      const at = sf.at || sf.move;
      if (!at) return null;
      const zs = Array.from(new Set(facets.filter((f) => contains(f.pts, at)).map((f) => f.z))).sort((x, y) => y - x);
      const set = new Set(sf.pick.map((i) => zs[i]).filter((z) => z !== undefined));
      if (sheet) {
        const seeds = facets.map((f, i) => i).filter((i) => set.has(facets[i].z) && contains(facets[i].pts, at));
        for (const i of spread(joints(facets).filter((q) => q.flat), seeds, () => true)) set.add(facets[i].z);
      }
      return set;
    };
    const zsets = subs.map(zsetOf);
    if (!pair) {
      // 線が面の中を通るときは、その面を線で2つに分けておく
      for (const [k, sf] of subs.entries()) {
        const [a, b] = sf.line, out = [];
        for (const f of base) {
          if (zsets[k] && !zsets[k].has(f.z)) { out.push(f); continue; }
          const crosses = Array.from({ length: 49 }, (_, k) => G.add(a, G.mul(G.sub(b, a), (k + 1) / 50)))
            .some((p) => contains(f.pts, p));
          const h = crosses ? halves(f, a, b, 1) : null;
          // 座標の誤差でできる細い切れはしは作らない
          const big = (g) => g && Math.abs(G.area(g.pts)) > 1e-5;
          if (big(h && h.mv) && big(h && h.st)) out.push(h.mv, h.st); else out.push(f);
        }
        base = out;
      }
    }
    const work = base.map((f) => Object.assign(clone(f), { claim: -1 }));
    try { markPicks(work, subs); } catch (e) { return null; }
    if (!pair) {
      for (const sf of subs) if (!sf.pick && sf.move) {
        const hit = work.filter((f) => contains(f.pts, sf.move));
        const top = Math.max(...hit.map((f) => f.z));
        for (const f of hit) if (!topOnly || f.z === top) f.pk = (f.pk || []).concat([sf]);
      }
    }
    const R = (l) => ({ type: 'reflect', a: l[0], b: l[1] });
    const segOf = (l) => { const L = G.len(G.sub(l[1], l[0])); return { l, a: l[0], L, d: G.mul(G.sub(l[1], l[0]), 1 / L) }; };
    const cs = subs.map((sf) => segOf(sf.line));
    if (pair) cs.push(segOf(S.line.map((p) => applyOps(p, [R(M.line)], 1))));
    const hIdx = pair ? 2 : -1;
    const tol = pair ? 1e-6 : 1e-5;   // 3本以上は、手で入れた座標の誤差を少し許す
    const on = (c, seg) => seg.every((p) => {
      const t = G.dot(G.sub(p, c.a), c.d);
      return Math.abs(G.cross(c.d, G.sub(p, c.a))) < tol && t > -tol && t < c.L + tol;
    });
    const js = joints(work);
    const which = (q) => cs.findIndex((c, k) => on(c, q.seg) &&
      (!zsets[k] || zsets[k].has(work[q.i].z) || zsets[k].has(work[q.j].z)));
    const free = js.filter((q) => which(q) < 0);
    const seeds = work.map((f, i) => i).filter((i) => work[i].pk);
    if (!seeds.length) return fail('none');
    const mov = spread(free, seeds, () => true);
    // H の上で動く紙とつながっている層も動く
    for (let more = true; more;) {
      more = false;
      for (const q of js) {
        if (which(q) !== hIdx || mov.has(q.i) === mov.has(q.j)) continue;
        spread(free, [mov.has(q.i) ? q.j : q.i], () => true).forEach((k) => mov.add(k));
        more = true;
      }
    }
    if (mov.size === work.length) return fail('all');
    // 動かない紙から、折り線をまたぐたびに、その線での折り返しを先に足す（近いほうから順に決める）
    const T = new Map();
    work.forEach((f, i) => { if (!mov.has(i)) T.set(i, []); });
    for (let grew = true; grew;) {
      grew = false;
      const next = new Map();
      for (const q of js) {
        if (T.has(q.i) === T.has(q.j)) continue;
        const [k, u] = T.has(q.i) ? [q.i, q.j] : [q.j, q.i];
        const w = which(q);
        const ops = w < 0 ? T.get(k) : [R(cs[w].l)].concat(T.get(k));
        if (!next.has(u) || ops.length < next.get(u).length) next.set(u, ops);
      }
      next.forEach((ops, u) => { T.set(u, ops); grew = true; });
    }
    if (T.size !== work.length) return fail('cross');
    // 行き先で、つながりが切れないこと
    for (const q of js) {
      const A = T.get(q.i), B = T.get(q.j);
      if (!q.seg.every((p) => G.len(G.sub(applyOps(p, A, 1), applyOps(p, B, 1))) < tol * 4)) return fail('cross', q.seg[0]);
    }
    const zs = work.map((f) => f.z), maxZ = Math.max(...zs);
    const ids = [...mov], lo = Math.min(...ids.map((i) => work[i].z)), span = Math.max(...ids.map((i) => work[i].z)) - lo + 1;
    const pieces = work.map((f, i) => ({
      pts: f.pts, face: f.face, tags: f.tags, m: f.m, zStart: f.z, zEnd: f.z, ops: [], moved: false, kind: null, sub: -1,
    }));
    const minZ = Math.min(...zs);
    const subOf = (op) => cs.findIndex((c) => op.a === c.l[0] && op.b === c.l[1]);
    for (const i of ids) {
      const pc = pieces[i], ops = T.get(i), frac = (work[i].z - lo) / span;
      if (!ops.length) return null;
      pc.ops = ops;
      pc.moved = true;
      if (pair) {
        pc.zEnd = maxZ + ops.length + (ops.length % 2 ? 1 - frac : frac) * 0.9;
        pc.zLift = maxZ + 1 + frac * 0.9;   // 折っている前半は元の順のまま
        pc.kind = 'valley';
        pc.sub = subOf(ops[0]) === 0 ? 0 : 1;
      } else {
        // 動かない紙に近い側の線（最後に足した折り返し）が山なら下へ、谷なら上へ重ねる
        const near = subs[subOf(ops[ops.length - 1])];
        const up = (near.kind || 'valley') !== 'mountain';
        const f2 = ops.length % 2 ? 1 - frac : frac;
        pc.zEnd = up ? maxZ + ops.length + f2 * 0.9 : minZ - ops.length - (1 - f2) * 0.9;
        pc.zLift = up ? maxZ + 1 + frac * 0.9 : null;
        pc.kind = up ? 'valley' : 'mountain';
        pc.sub = subOf(ops[0]);
      }
      const sf = subs[pc.sub];
      if (sf && sf.tag) pc.tags = pc.tags.concat([sf.tag]);
    }
    // 2回折り返す紙（青）の角のうち、1回だけ折り返す紙（その下の層や緑）とつながっている角は、
    // 動きの途中も相手の紙と同じ動きをさせる（つなぎ目が離れないように）
    const nearP = (p, q) => G.len(G.sub(p, q)) < 1e-6;
    for (const q of js) {
      for (const [i, j] of [[q.i, q.j], [q.j, q.i]]) {
        const A = pieces[i], B = pieces[j];
        if (!A.moved || A.ops.length < 2 || !B.moved || B.ops.length >= A.ops.length || (pair && B.ops.length !== 1)) continue;
        for (const p of q.seg) {
          const k = A.pts.findIndex((x) => nearP(x, p));
          if (k < 0) continue;
          A.vtx = A.vtx || A.pts.map(() => null);
          if (!A.vtx[k]) A.vtx[k] = B.ops;
        }
      }
    }
    // 2回折り返す紙どうしのつなぎ目では、片方の角の動きをもう片方にも写す
    for (let more = true; more;) {
      more = false;
      for (const q of js) {
        for (const [i, j] of [[q.i, q.j], [q.j, q.i]]) {
          const A = pieces[i], B = pieces[j];
          if (!A.vtx || !B.moved || B.ops.length < 2) continue;
          for (const p of q.seg) {
            const ka = A.pts.findIndex((x) => nearP(x, p)), kb = B.pts.findIndex((x) => nearP(x, p));
            if (ka < 0 || kb < 0 || !A.vtx[ka] || (B.vtx && B.vtx[kb])) continue;
            B.vtx = B.vtx || B.pts.map(() => null);
            B.vtx[kb] = A.vtx[ka];
            more = true;
          }
        }
      }
    }
    if (!pair) sameLift(pieces, js, true);
    const guides = subs.map((sf, k) => sf.noGuide ? null
      : foldGuide(pieces.filter((p) => p.moved && p.sub === k), sf, kindOf2(sf), 'fold'));
    return { pieces, post: finish(pieces), guides: guides.filter(Boolean) };
  }
  // つながっている紙が、片方は手前へ、もう片方は奥へ持ち上がると、動きの途中でつなぎ目が離れる。
  // そうなるときだけ、つながって動く紙ぜんぶの向きをそろえる（pc.lift）。動かない紙の上にあれば手前へ、下にあれば奥へ
  function sameLift(pieces, js, over) {
    const dir = (pc) => (pc.kind === 'mountain' ? -1 : 1);
    const lift = (pc, p) => { const k = pc.vtx ? pc.pts.findIndex((x) => G.len(G.sub(x, p)) < 1e-6) : -1; return opsWithLift(p, (k >= 0 && pc.vtx[k]) || pc.ops, 0.5, dir(pc)).h; };
    const both = js.filter((q) => pieces[q.i].moved && pieces[q.j].moved);
    for (const q of both) {
      const A = pieces[q.i], B = pieces[q.j];
      if (A.lift || dir(A) === dir(B) || q.seg.every((p) => Math.abs(lift(A, p) - lift(B, p)) < 1e-6)) continue;
      const all = [...spread(both, [q.i], () => true)].map((i) => pieces[i]);
      const n = all.reduce((t, pc) => t + pieces.reduce((k, u) => k + (!u.moved && u.zStart !== pc.zStart && overlaps(pc.pts, u.pts) ? Math.sign(pc.zStart - u.zStart) : 0), 0), 0), s = n < 0 ? -1 : 1;
      // hid: 始めに、動かない紙のかげに隠れている（前半は元の重なり順で描く）
      for (const pc of all) { pc.lift = s; pc.over = over; pc.hid = pieces.some((u) => !u.moved && (u.zStart - pc.zStart) * s > 0 && overlaps(pc.pts, u.pts)); }
    }
  }
  const kindOf2 = (sf) => sf.kind || 'valley';

  function compileFold(facets, step) {
    const swing = spanSwing(facets, step);
    if (swing) return swing;
    const subs = step.folds || [step];
    let work = facets.map((f) => Object.assign(clone(f), { claim: -1 }));
    markPicks(work, subs);

    subs.forEach((sf, k) => {
      if (sf.span) { work = claimSpan(work, sf, k); return; }
      const [a, b] = sf.line;
      const sign = sf.whole ? 1 : Math.sign(G.side(sf.move, a, b));
      const next = [];
      for (const f of work) {
        if (f.claim >= 0 || !selects(f, sf)) { next.push(f); continue; }
        // whole: 折り線で切らずに、選んだ部分をまるごと動かす
        let { mv, st } = sf.whole ? { mv: Object.assign(clone(f), { claim: -1 }), st: null } : halves(f, a, b, sign);
        if (st) { st.claim = -1; next.push(st); }
        if (mv && sf.clip) {
          for (const c of sf.clip) {
            const cs = Math.sign(G.side(c.keep, c.line[0], c.line[1]));
            const parts = halves(mv, c.line[0], c.line[1], cs);
            if (parts.st) { parts.st.claim = -1; next.push(parts.st); }
            mv = parts.mv;
            if (!mv) break;
          }
        }
        if (mv) { mv.claim = k; next.push(mv); }
      }
      work = next;
      if (!sf.whole) {
        const lines = [sf.line].concat((sf.clip || []).map((c) => c.line));
        // ほかの小手順が動かす部分は引っぱらない。ただし、選ばれていても、その小手順の動く側と
        // こちらの動く側が重ならなければ引っぱる（左右を同時に折るときに、左右が別々に決まるように）
        const takes = (f, s2) => {
          if (!selects(f, s2)) return false;
          if (s2 === sf || s2.whole) return true;
          const { mv } = halves(f, a, b, sign);
          return !mv || !!halves(mv, s2.line[0], s2.line[1], Math.sign(G.side(s2.move, s2.line[0], s2.line[1]))).mv;
        };
        work = pullConnected(work, (f) => f.claim === k, (f) => f.claim < 0 && !subs.some((s2) => takes(f, s2)),
          a, b, sign, lines, (f) => { f.claim = k; });
      }
    });

    const zs = work.map((f) => f.z);
    const maxZ = Math.max(...zs), minZ = Math.min(...zs);
    const pieces = work.map((f) => ({
      pts: f.pts, face: f.face, tags: f.tags, m: f.m, zStart: f.z, zEnd: f.z, ops: [], moved: false, kind: null, sub: -1,
    }));

    subs.forEach((sf, k) => {
      const ops = [{ type: 'reflect', a: sf.line[0], b: sf.line[1] }]
        .concat((sf.chain || []).map((l) => (Array.isArray(l)
          ? { type: 'reflect', a: l[0], b: l[1] }
          : { type: 'rotate', c: l.c, ang: (l.deg * Math.PI) / 180, shift: l.shift || [0, 0] })));
      const moved = pieces.filter((pc, i) => work[i].claim === k);
      if (!moved.length) return;
      const zmin = Math.min(...moved.map((p) => p.zStart));
      const zmax = Math.max(...moved.map((p) => p.zStart));
      const span = zmax - zmin + 1;
      const odd = reflectCount(ops) % 2 === 1;
      const kind = sf.kind || 'valley';
      const unclaimed = (expr) => pieces.filter((pc, i) => work[i].claim < 0 && matchExpr(pc, expr)).map((p) => p.zStart);
      for (const pc of moved) {
        // 折り終わりは重なりが逆順になる（奇数回の鏡映）。折っている前半は元の順のまま
        const fracEnd = odd ? (zmax - pc.zStart) / span : (pc.zStart - zmin) / span;
        const fracLift = (pc.zStart - zmin) / span;
        const zFor = (frac) => {
          if (sf.zBelow) { const r = unclaimed(sf.zBelow); return (r.length ? Math.min(...r) : minZ) - 0.9 + frac * 0.8; }
          if (sf.zAbove) { const r = unclaimed(sf.zAbove); return (r.length ? Math.max(...r) : maxZ) + 0.1 + frac * 0.8; }
          if (typeof sf.z === 'number') return sf.z + frac * 0.9;
          if (kind === 'mountain') return minZ - (sf.layer || 1) - 0.95 + frac * 0.9;
          return maxZ + (sf.layer || 1) + frac * 0.9;
        };
        pc.zEnd = zFor(fracEnd);
        pc.zLift = zFor(fracLift);
        pc.ops = ops;
        pc.moved = true;
        pc.kind = kind;
        pc.sub = k;
        if (sf.tag) pc.tags = pc.tags.concat([sf.tag]);
      }
    });

    // ownOrder: 重なり順は、呼んだ側で決める
    if (!swingWhole(pieces, subs) && !step.ownOrder && subs.some((sf) => sf.pick)) tuckUnder(pieces, subs);

    if (subs.some((sf) => (sf.kind || 'valley') !== (subs[0].kind || 'valley'))) sameLift(pieces, joints(pieces));
    const guides = subs.map((sf, k) => sf.noGuide ? null : foldGuide(pieces.filter((p) => p.sub === k), sf, sf.kind || 'valley', 'fold'));
    return { pieces, post: finish(pieces), guides: guides.filter(Boolean) };
  }

  // 2点の間だけの折り線（span）で折る部分を選ぶ。2点の間にかかる紙を切り、そこから先につながっている紙を動かす
  function claimSpan(work, sf, k) {
    const [a, b] = sf.line, sign = Math.sign(G.side(sf.move, a, b)), L = G.len(G.sub(b, a)), d = G.norm(G.sub(b, a));
    const at = (p) => G.dot(G.sub(p, a), d);
    const range = (seg) => { const t = seg.map(at); return [Math.min(...t), Math.max(...t)]; };
    const within = ([lo, hi]) => Math.min(hi, L) - Math.max(lo, 0) > 1e-5;
    const parts = [], from = [], side = [];
    let half = false;
    work.forEach((f, n) => {
      const { mv, st } = halves(f, a, b, sign);
      const edge = mv && edgeOn(mv, a, b), r = edge && range(edge), on = r && within(r);
      if (!mv || !st || !on || f.claim >= 0) { parts.push(f); from.push(n); side.push(on && !st ? 1 : st && !mv && edgeOn(st, a, b) && within(range(edgeOn(st, a, b))) ? -1 : 0); return; }
      const over = r[0] < -1e-4 || r[1] > L + 1e-4;
      mv.claim = st.claim = -1;
      parts.push(mv, st); from.push(n, n); side.push(over ? 2 : 1, -1);
    });
    const onSpan = (q) => q.seg.every((p) => Math.abs(G.side(p, a, b)) < 1e-6) && within(range(q.seg));
    const js = joints(parts).filter((q) => parts[q.i].claim < 0 && parts[q.j].claim < 0 && !onSpan(q));
    const seeds = parts.map((_, i) => i).filter((i) => side[i] > 0 && parts[i].claim < 0 && selects(parts[i], sf));
    const got = spread(js, seeds, () => true);
    for (const i of got) if (side[i] === 2 || side[i] < 0) half = true;
    if (half) throw new Error('2点の間の線だけでは、その先の紙が切り離せないので折れません。線の両はしを紙のふちに合わせるか、「2点を通る線」を使ってください');
    const out = [];
    parts.forEach((f, i) => {
      if (got.has(i)) { f.claim = k; out.push(f); return; }
      // どちらの側も動かない紙は、切らずに元のまま残す
      const twin = from[i] === from[i + 1] ? i + 1 : from[i] === from[i - 1] ? i - 1 : -1;
      if (twin < 0 || got.has(twin)) out.push(f);
      else if (twin > i) out.push(work[from[i]]);
    });
    return out;
  }

  // 2つの凸多角形が、面積をもって重なっているか
  function overlaps(P, Q) {
    // 範囲が離れていれば、調べるまでもない
    for (const k of [0, 1]) {
      let p0 = Infinity, p1 = -Infinity, q0 = Infinity, q1 = -Infinity;
      for (const p of P) { if (p[k] < p0) p0 = p[k]; if (p[k] > p1) p1 = p[k]; }
      for (const q of Q) { if (q[k] < q0) q0 = q[k]; if (q[k] > q1) q1 = q[k]; }
      if (p1 <= q0 || q1 <= p0) return false;
    }
    let out = P;
    const c = G.centroid(Q);
    for (let i = 0; i < Q.length && out.length >= 3; i++) {
      const a = Q[i], b = Q[(i + 1) % Q.length];
      if (G.len(G.sub(b, a)) < 1e-9) continue;
      out = G.clip(out, a, b, Math.sign(G.side(c, a, b)) || 1);
    }
    return out.length >= 3 && Math.abs(G.area(out)) > 1e-6;
  }
  // 折り線で切らずに動かす紙（whole）と、普通に折る紙が、同じ線を軸にいっしょに回るとき：
  // 全体が1つのかたまりとして裏返るので、前半は元の順のまま、後半は動く紙どうしがちょうど逆順になる
  // （うしろに折ってあった角が、上のふちを折ると表へ回って出てくる、など）。当てはまらなければ false
  function swingWhole(pieces, subs) {
    if (subs.length < 2 || !subs.some((sf) => sf.whole)) return false;
    const [a, b] = subs[0].line, kind = subs[0].kind || 'valley', L = G.len(G.sub(b, a));
    const same = subs.every((sf) => (sf.kind || 'valley') === kind && !sf.chain && !sf.layer && !sf.zBelow && !sf.zAbove &&
      typeof sf.z !== 'number' && sf.line.every((p) => Math.abs(G.side(p, a, b)) < 1e-6 * L));
    const moved = pieces.filter((p) => p.moved);
    if (!same || !moved.length) return false;
    const all = pieces.map((p) => p.zStart), zs = moved.map((p) => p.zStart);
    const base = kind === 'mountain' ? Math.min(...all) - 1 - (Math.max(...zs) - Math.min(...zs)) : Math.max(...all) + 1;
    for (const p of pieces) { p.zHold = p.zStart; p.zEnd = p.moved ? base + Math.max(...zs) - p.zStart : p.zStart; }
    return true;
  }

  // pick で一部の層だけを折るとき、折らない層が上（山折りなら下）にのっていたら、それをめくって
  // 折ってから戻したことになる。折った部分は、その層の下へ入れる。
  //   cover: 折る部分の上にのっていて、動かない層
  // 重なり順は面ごとの前後の条件（重なる組だけ）から決め直す。条件が食い違えば、元の決め方のまま
  function tuckUnder(pieces, subs) {
    const n = pieces.length;
    const cover = new Map();   // 小手順の番号 → その上にのっている面
    const js = joints(pieces).filter((q) => q.flat && !pieces[q.i].moved && !pieces[q.j].moved);
    subs.forEach((sf, k) => {
      if (!sf.pick || sf.zBelow || sf.zAbove || typeof sf.z === 'number' || sf.chain) return;
      const dir = (sf.kind || 'valley') === 'mountain' ? -1 : 1;
      const mine = pieces.filter((p) => p.moved && p.sub === k);
      const hit = [];
      pieces.forEach((u, i) => {
        if (u.moved) return;
        const rel = mine.filter((p) => overlaps(p.pts, u.pts)).map((p) => Math.sign(u.zStart - p.zStart) * dir);
        if (rel.length && rel.every((r) => r > 0)) hit.push(i);
      });
      if (hit.length) cover.set(k, spread(js, hit, () => true));
    });
    if (!cover.size) return;
    const end = pieces.map((p) => p.pts.map((q) => applyOps(q, p.ops, 1)));
    const dirOf = (p) => (p.kind === 'mountain' ? -1 : 1);
    // i が j より上なら正。late: 折り終わりの順（動く面どうしは逆順になっている）
    const above = (i, j, late) => {
      const A = pieces[i], B = pieces[j];
      if (A.moved === B.moved) return A.moved && (late || A.sub !== B.sub) ? A.zEnd - B.zEnd : A.zStart - B.zStart;
      const [m, u, sg] = A.moved ? [A, j, 1] : [B, i, -1];
      const c = cover.get(m.sub);
      return sg * dirOf(m) * (c && c.has(u) ? -1 : 1);
    };
    const order = (late) => {
      const up = pieces.map(() => []), deg = new Array(n).fill(0);
      for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
        if (!overlaps(end[i], end[j]) && (late || !overlaps(pieces[i].pts, pieces[j].pts))) continue;
        const r = above(i, j, late);
        if (!r) continue;
        const [lo, hi] = r > 0 ? [j, i] : [i, j];
        up[lo].push(hi); deg[hi]++;
      }
      const rank = new Array(n), left = new Set(pieces.map((_, i) => i));
      for (let r = 0; r < n; r++) {
        let best = -1;
        for (const i of left) if (!deg[i] && (best < 0 || pieces[i].zEnd < pieces[best].zEnd)) best = i;
        if (best < 0) return null;
        rank[best] = r; left.delete(best);
        for (const j of up[best]) deg[j]--;
      }
      return rank;
    };
    const A = order(false), B = order(true);
    if (!A || !B) return;
    pieces.forEach((p, i) => { p.zHold = A[i]; p.zEnd = B[i]; });
  }

  // 折り線（実際に折れる範囲）と矢印を求める
  function foldGuide(moved, sf, kind, mode) {
    if (!moved.length) return null;
    const [a, b] = sf.line;
    const d = G.norm(G.sub(b, a));
    let onLine = [];
    let all = [];
    for (const pc of moved) for (const p of pc.pts) {
      const proj = G.dot(G.sub(p, a), d);
      all.push(proj);
      if (Math.abs(G.side(p, a, b)) < 1e-6) onLine.push(proj);
    }
    const use = onLine.length >= 2 ? onLine : all;
    const lo = Math.min(...use) - 0.025, hi = Math.max(...use) + 0.025;
    const seg = sf.span ? [a, b] : [G.add(a, G.mul(d, lo)), G.add(a, G.mul(d, hi))];
    // 矢印：動く部分の重心 → 移動先
    let area = 0, c = [0, 0];
    for (const pc of moved) {
      const ar = Math.abs(G.area(pc.pts));
      c = G.add(c, G.mul(G.centroid(pc.pts), ar));
      area += ar;
    }
    const from = sf.arrowFrom || G.mul(c, 1 / (area || 1));
    const ops = moved[0].ops && moved[0].ops.length ? moved[0].ops : [{ type: 'reflect', a, b }];
    const to = sf.arrowTo || applyOps(from, ops, 1);
    return { type: 'line', seg, kind, mode, arrow: G.len(G.sub(to, from)) > 0.02 ? [from, to] : null };
  }

  // ---- crease（折って戻す）--------------------------------------------------
  // 折りすじで move がないとき：折り線から遠いほうの角までの距離が短い側を、折って戻す側にする
  // （線が紙のふちにあって片側に紙がなければ、線だけを付ける）
  function autoCreaseMove(facets, sf) {
    const [a, b] = sf.line;
    let pos = null, neg = null;
    for (const f of facets) for (const p of f.pts) {
      const d = G.side(p, a, b);
      if (d > 1e-6 && (!pos || d > pos.d)) pos = { d, p };
      if (d < -1e-6 && (!neg || -d > neg.d)) neg = { d: -d, p };
    }
    if (!pos || !neg) return null;
    return (pos.d <= neg.d + 1e-9 ? pos : neg).p;
  }

  // 折って戻したあと、折りすじが1本も付かなかった面は、切り分けずに元の1枚へ戻す
  // （2点の間だけの折りすじでも、動かすためには線の先まで切るので、そのままだと関係のない継ぎ目が残る）
  function rejoin(facets, work, pieces, marks) {
    const groups = facets.map(() => []);
    work.forEach((f, i) => { if (f.from != null) groups[f.from].push(i); });
    if (work.some((f) => f.from == null)) return pieces;
    const back = new Map(), drop = new Set();
    groups.forEach((g, n) => {
      if (g.length < 2 || g.some((i) => work[i].tags.some((t) => t[0] !== '~' && !facets[n].tags.includes(t)))) return;
      const poly = origPoly(facets[n]);
      const inside = (p) => poly.every((q, k) => { const r = poly[(k + 1) % poly.length]; return Math.abs(G.side(p, q, r)) > 1e-7; });
      const folded = g.some((i) => { const ps = origPoly(work[i]); return ps.some((p, k) => {
        const q = ps[(k + 1) % ps.length], L = G.len(G.sub(q, p));
        return L > 1e-5 && inside(G.lerp(p, q, 0.5)) && minus([p, q], marks).reduce((t, x) => t + G.len(G.sub(x[1], x[0])), 0) < L - 1e-5;
      }); });
      if (folded) return;
      const f = clone(facets[n]);
      unghost([f], marks);
      back.set(g[0], Object.assign({}, pieces[g[0]], { pts: f.pts, tags: f.tags, m: f.m }));
      g.slice(1).forEach((i) => drop.add(i));
    });
    return pieces.map((p, i) => back.get(i) || p).filter((_, i) => !drop.has(i));
  }

  function compileCrease(facets, step) {
    const subs = (step.folds || [step]).map((sf) => {
      if (sf.move) return sf;
      const move = autoCreaseMove(facets, sf);
      return move ? Object.assign({}, sf, { move }) : sf;
    });
    let work = facets.map((f, n) => Object.assign(clone(f), { from: n }));
    const marks = [];   // この手順で本当に付いた折りすじ（元の紙の座標）
    markPicks(work, subs);
    subs.forEach((sf, k) => {
      const [a, b] = sf.line;
      const next = [], cuts = [], real = [];
      // 新しく切った所（cut）と、前からある継ぎ目・折りすじのうち、この折りすじがかかる所（real）を集める。元の紙の座標
      const note = (g, cut) => {
        const seg = g && edgeOn(g, a, b);
        if (!seg) return;
        const inv = (s) => s.map((p) => affInv(g.m || ID, p));
        const rest = sf.span ? minus(seg, [[a, b]]) : [];
        if (cut) cuts.push(...rest.map(inv));
        real.push(...minus(seg, rest).map(inv));
      };
      for (const f of work) {
        if (!selects(f, sf)) { next.push(f); continue; }
        const { mv, st } = halves(f, a, b, 1);
        if (mv || st) note(mv || st, !!(mv && st));
        for (const part of [mv, st]) {
          if (!part) continue;
          if (sf.tagSides) {
            const c = G.centroid(part.pts);
            for (const [tag, pt] of Object.entries(sf.tagSides)) {
              if (Math.sign(G.side(pt, a, b)) === Math.sign(G.side(c, a, b))) part.tags.push(tag);
            }
          }
          next.push(part);
        }
      }
      work = next;
      if (sf.move) {
        const sign = Math.sign(G.side(sf.move, a, b));
        const forced = (f) => !!(f.force && f.force.includes(k));
        work = pullConnected(work,
          (f) => forced(f) || (selects(f, sf) && Math.sign(G.side(G.centroid(f.pts), a, b)) === sign),
          (f) => !forced(f) && !selects(f, sf),   // 折りは1本ずつ順にするので、ほかの折りで動く紙も、つながっていればいっしょに動く
          a, b, sign, [sf.line], (f, cut) => { f.force = (f.force || []).concat([k]); note(f, cut); });
      }
      unghost(work, real);
      marks.push(...real);
      // 切った線の両側の面に、印を付ける
      for (const c of cuts) for (const f of work) {
        const e = edgeOn({ pts: origPoly(f) }, c[0], c[1]);
        if (e && minus(e, [c]).reduce((t, x) => t + G.len(G.sub(x[1], x[0])), 0) < G.len(G.sub(e[1], e[0])) - 1e-5) f.tags = f.tags.concat([ghostTag(c)]);
      }
    });

    const pieces = work.map((f) => {
      const c = G.centroid(f.pts);
      const segOps = subs.map((sf, k) => {
        if (!sf.move) return null;
        const [a, b] = sf.line;
        if (f.force && f.force.includes(k)) return { type: 'reflect', a, b, kind: sf.kind };
        if (!selects(f, sf)) return null;
        return Math.sign(G.side(sf.move, a, b)) === Math.sign(G.side(c, a, b)) ? { type: 'reflect', a, b, kind: sf.kind } : null;
      });
      return { pts: f.pts, face: f.face, tags: f.tags, m: f.m, zStart: f.z, zEnd: f.z, ops: [], segOps, moved: false };
    });

    const guides = subs.map((sf, k) => {
      if (!sf.move) return null;
      const moved = pieces.filter((p) => p.segOps[k]).map((p) => Object.assign({}, p, { ops: [p.segOps[k]] }));
      return foldGuide(moved, sf, sf.kind || 'valley', 'crease');
    });
    return { pieces, post: finish(rejoin(facets, work, pieces, marks)), guides: guides.filter(Boolean), segments: subs.length };
  }

  // ---- refold（ひだをずらして、紙を引き出す）--------------------------------
  // かくれているひだを開いたりずらしたりして、紙を引き出す。引き出したあとの形を、元の紙の区画（regions）ごとに書く。
  //   regions: [{ poly: [[x,y],…]（元の紙の座標。凸多角形）, m: [[x,y],[x,y],[x,y]]（元の紙の (0,0),(1,0),(0,1) の行き先） または turn: 度（pivot のまわりに回すだけ） }]
  //   pivot: [x,y]  ずらす折りすじがぜんぶ通る点（今の座標）。どの紙も、この点からの距離を保ったまま回るので、のびたり離れたりしない
  // どの区画にも入らない紙は動かない
  function compileRefold(facets, step) {
    const spin = (q, a) => { const d = G.sub(q, step.pivot), c = Math.cos(a), k = Math.sin(a); return G.add(step.pivot, [d[0] * c - d[1] * k, d[0] * k + d[1] * c]); };
    let work = facets.map((f) => ({ f: clone(f), src: origPoly(f), to: null }));
    for (const r of step.regions) {
      const next = [], n = r.poly.length, mid = G.centroid(r.poly);
      for (const w of work) {
        if (w.to || !overlaps(w.src, r.poly)) { next.push(w); continue; }
        // 区画のふちで切り分ける。中に残ったものだけが動く
        let rest = w;
        for (let i = 0; i < n; i++) {
          const a = r.poly[i], b = r.poly[(i + 1) % n], sign = Math.sign(G.side(mid, a, b)), h = halves(Object.assign(clone(rest.f), { pts: rest.src }), a, b, sign);
          if (!h.mv || Math.abs(G.area(h.mv.pts)) < 1e-9 || !h.st || Math.abs(G.area(h.st.pts)) < 1e-9) continue;
          const e = edgeOn(h.mv, a, b), extra = e ? minus(e, [[a, b]]).map(ghostTag) : [];
          const make = (pts) => ({ f: Object.assign(clone(rest.f), { pts: pts.map((q) => aff(rest.f.m || ID, q)), tags: rest.f.tags.concat(extra) }), src: pts, to: null });
          next.push(make(h.st.pts)); rest = make(h.mv.pts);
        }
        const m0 = rest.f.m || ID;
        rest.to = r.m || m0.map((q) => spin(q, r.turn * Math.PI / 180));
        if (r.tag && !rest.f.tags.includes(r.tag)) rest.f.tags.push(r.tag);
        next.push(rest);
      }
      work = next;
    }
    const hand = (m) => Math.sign(G.cross(G.sub(m[1], m[0]), G.sub(m[2], m[0])));
    const pieces = work.map(({ f, src, to }) => {
      const m0 = f.m || ID, moved = !!to && to.some((q, i) => G.len(G.sub(q, m0[i])) > 1e-7);
      return { pts: f.pts, face: f.face, tags: f.tags, m: m0, zStart: f.z, zEnd: f.z, ops: [], moved, src, to: moved ? to : m0 };
    });
    const post = pieces.map((pc) => ({ pts: pc.src.map((q) => aff(pc.to, q)), face: hand(pc.to) === hand(pc.m) ? pc.face : flipFace(pc.face), z: pc.zStart, tags: pc.tags.slice(), m: pc.to }));
    const js = joints(pieces);
    if (torn(pieces, post)) throw new Error('引き出したあとの形（regions）で、紙のつながりが切れています');
    const ranks = rankZ(post.map((f) => f.z));
    post.forEach((f, i) => { f.z = ranks[i]; pieces[i].zEnd = ranks[i]; });
    const arrow = step.arrow || null;
    const guides = arrow ? [{ type: 'line', seg: step.show || null, kind: 'valley', mode: 'fold', arrow }] : [];
    return { type: 'refold', pieces, post, guides, adjSet: new Set(js.map((q) => q.i + '|' + q.j)) };
  }
  // 引き出している途中：どの点も、pivot からの距離を保って回る
  function refoldFrame(cstep, t) {
    const o = cstep.pivot, u = ease(t);
    return cstep.pieces.map((pc, i) => {
      const b = cstep.post[i];
      if (!pc.moved) return { id: i, pts: pc.pts, face: pc.face, z: t > 0.5 ? b.z : pc.zStart, shade: 0 };
      const pts = pc.pts.map((p, k) => {
        const d = G.sub(p, o), e = G.sub(b.pts[k], o), r = G.len(d);
        if (r < 1e-9) return p;
        const a = Math.atan2(G.cross(d, e), G.dot(d, e)) * u, c = Math.cos(a), s = Math.sin(a);
        return G.add(o, [d[0] * c - d[1] * s, d[0] * s + d[1] * c]);
      });
      return { id: i, pts, face: Math.sign(G.area(pts)) === Math.sign(G.area(pc.pts)) ? pc.face : flipFace(pc.face), z: t > 0.5 ? b.z : pc.zStart, shade: 0 };
    });
  }
  // ---- refold おわり

  // ---- flip / rotate ------------------------------------------------------
  function compileFlip(facets, step) {
    const bb = G.bbox(facets.map((f) => f.pts));
    const cx = typeof step.axis === 'number' ? step.axis : (bb.x0 + bb.x1) / 2;
    const op = { type: 'reflect', a: [cx, 0], b: [cx, 1] };
    const pieces = facets.map((f) => ({
      pts: f.pts, face: f.face, tags: f.tags, m: f.m, zStart: f.z, zEnd: -f.z, ops: [op], moved: true, kind: 'flip',
    }));
    return { pieces, post: finish(pieces), guides: [{ type: 'flip', bbox: bb }] };
  }

  function compileRotate(facets, step) {
    const bb = G.bbox(facets.map((f) => f.pts));
    const c = [(bb.x0 + bb.x1) / 2, (bb.y0 + bb.y1) / 2];
    const to = step.center || c;
    const op = { type: 'rotate', c, ang: (step.angle * Math.PI) / 180, shift: G.sub(to, c) };
    const pieces = facets.map((f) => ({
      pts: f.pts, face: f.face, tags: f.tags, m: f.m, zStart: f.z, zEnd: f.z, ops: [op], moved: true, kind: 'rotate',
    }));
    return { pieces, post: finish(pieces), guides: [{ type: 'rotate', bbox: bb, angle: step.angle }] };
  }

  // 形は変えず、顔などの描き込み（marks）だけを加える
  function compileDecorate(facets) {
    const pieces = facets.map((f) => ({
      pts: f.pts, face: f.face, tags: f.tags, m: f.m, zStart: f.z, zEnd: f.z, ops: [], moved: false,
    }));
    return { pieces, post: finish(pieces), guides: [] };
  }

  // ---- petal（花弁折り）---------------------------------------------------
  // 面を3次元の剛体として動かす。頂点の補間はせず、各面は回転だけで動く。
  //   hinge: 持ち上げる蝶番の線（H）   lift: 持ち上げる側の点
  //   kites: [{ line, out }]  左右の折りすじ（out はふち側の点）
  //   top:   持ち上げる層   flaps: その下で、ふちが top とつながっている層   tag: 持ち上げた部分のタグ
  // 面（板）は5種類：center（中央、H を軸に回る）、side_i（中央のふち側。中央と flap_i の両方につながる）、
  // flap_i（下の層のふち側。動かない部分と折りすじでつながる）、ground（動かない）。
  // 折りすじはすべて V_i（kite_i と H の交点）を通るので、各側は V_i を中心とする球面4節リンクになり、
  // 中央の角度 θ を決めると side_i と flap_i の向きがただ1つに決まる（自由度1）。
  function compilePetal(facets, step) {
    const [ha, hb] = step.hinge;
    const signH = Math.sign(G.side(step.lift, ha, hb));
    const kites = step.kites.map((k) => ({ a: k.line[0], b: k.line[1], out: Math.sign(G.side(k.out, k.line[0], k.line[1])) }));
    const pieces = [];
    let nid = 0;
    const add = (f, plate) => pieces.push({
      id: nid++, plate, pts: f.pts, face: f.face, tags: f.tags.slice(), m: f.m || ID, zStart: f.z, zEnd: f.z,
      ops: [], moved: plate !== 'ground', kind: plate === 'ground' ? null : 'valley',
    });
    const auto = step.top ? null : autoPetalLayers(facets, step);
    for (const f of facets) {
      const isTop = auto ? auto.isTop(f) : selects(f, { only: step.top });
      const isFlap = !isTop && (auto ? auto.isFlap(f) : selects(f, { only: step.flaps }));
      if (!isTop && !isFlap) { add(clone(f), 'ground'); continue; }
      const { mv: low, st: high } = halves(f, ha, hb, signH);
      if (high) add(high, 'ground');
      if (!low) continue;
      let rest = [low];
      kites.forEach((k, i) => {
        const next = [];
        for (const g of rest) {
          const { mv: out, st: inn } = halves(g, k.a, k.b, k.out);
          if (out) add(out, (isTop ? 'side' : 'flap') + i);
          if (inn) next.push(inn);
        }
        rest = next;
      });
      for (const g of rest) add(g, isTop ? 'center' : 'ground');
    }

    // 折り終わり（θ = π）は鏡映で正確に表す
    const R = (a, b) => ({ type: 'reflect', a, b });
    for (const pc of pieces) {
      const m = /^(side|flap)(\d)$/.exec(pc.plate);
      if (pc.plate === 'center') pc.ops = [R(ha, hb)];
      else if (m) {
        const k = kites[+m[2]];
        pc.ops = m[1] === 'side' ? [R(k.a, k.b), R(ha, hb)] : [R(k.a, k.b)];
      }
      if ((pc.plate === 'center' || /^side/.test(pc.plate)) && step.tag) pc.tags.push(step.tag);
    }

    // 折りすじでつながった面どうし（元の紙で辺を共有し、今もその辺が重なっている）
    const adj = [];
    for (let i = 0; i < pieces.length; i++) for (let j = i + 1; j < pieces.length; j++) {
      for (const seg of sharedSegs(pieces[i], pieces[j])) {
        const ok = seg.every((o) => near(aff(pieces[i].m, o), aff(pieces[j].m, o)));
        if (ok) { adj.push({ a: pieces[i].id, b: pieces[j].id, seg }); break; }
      }
    }

    // リンク機構の定数
    const P3 = (p) => [p[0], p[1], 0];
    const hd = G.norm(G.sub(hb, ha));
    const sides = kites.map((k) => {
      const Vt = lineX(k.a, k.b, ha, hb);
      let kd = G.norm(G.sub(k.b, k.a));
      if (Math.sign(G.side(G.add(Vt, kd), ha, hb)) !== signH) kd = G.mul(kd, -1);
      // h: V から中央側へ向かう H の向き
      const other = kites.map((k2) => lineX(k2.a, k2.b, ha, hb)).find((p) => !near(p, Vt)) || step.lift;
      let h = hd;
      if (G.dot(G.sub(other, Vt), h) < 0) h = G.mul(h, -1);
      // e0: side と flap の境目（H を kite で折り返した向き）
      const e0 = G.sub(G.mul(kd, 2 * G.dot(h, kd)), h);
      return { V: P3(Vt), k: P3(kd), e0: P3(e0), cosA: G.dot(kd, e0) };
    });
    const R3 = O.Rigid;
    const axis = P3(hd);
    // 持ち上げる向き（lift の点が手前 +z に来る向き）
    const c0 = P3(lineX(kites[0].a, kites[0].b, ha, hb));
    const dirSign = R3.applyT({ R: R3.axisRot(axis, 0.01), c: c0 }, P3(step.lift))[2] > 0 ? 1 : -1;
    const kin = { axis, dirSign, c0, sides };
    // 枝の選び方：θ が小さいとき e が e0 の近くにある方
    sides.forEach((sd) => {
      sd.sigma = 1;
      const e = linkE(kin, sd, 1e-3);
      sd.sigma = 1;
      const ep = linkE(kin, sd, 1e-3);
      sd.sigma = -1;
      const em = linkE(kin, sd, 1e-3);
      sd.sigma = R3.V.len(R3.V.sub(ep, sd.e0)) <= R3.V.len(R3.V.sub(em, sd.e0)) ? 1 : -1;
      void e;
    });

    const cstep = { type: 'petal', pieces, adj, kin };
    cstep.adjSet = new Set(adj.map((x) => x.a + '|' + x.b));

    // 折り終わりの重なり順：θ = π の直前の幾何から決める（重なっていない面どうしは元の順）
    const near1 = petalPose(cstep, Math.PI * (1 - 1e-4)).map(tagGroup);
    const res = R3.analyze(near1, null);
    res.order.forEach((idx, r) => { pieces[idx].zEnd = r; });
    cstep.endRanked = true;

    const guides = [
      foldGuide(pieces.filter((p) => p.plate === 'center'), { line: step.hinge }, 'valley', 'fold'),
    ].concat(kites.map((k, i) => {
      const mv = pieces.filter((p) => p.plate === 'side' + i).map((p) => Object.assign({}, p, { ops: [R(k.a, k.b)] }));
      const g = foldGuide(mv, { line: [k.a, k.b] }, 'mountain', 'fold');
      if (g) g.arrow = null;
      return g;
    })).filter(Boolean);

    // 段階（停止して確かめる位置）：θ の値
    const D = Math.PI / 180;
    cstep.stages = step.stages || { A: 0, B: 60 * D, C: 120 * D, D: 160 * D, E: Math.PI };
    cstep.stageT = {};
    for (const [k, th] of Object.entries(cstep.stages)) cstep.stageT[k] = petalTimeOf(th);
    cstep.poseAt = (t) => petalPose(cstep, Math.PI * ease(t));
    return Object.assign(cstep, { post: finish(pieces), guides });
  }

  // 2直線の交点
  function lineX(a, b, c, d) {
    const r = G.sub(b, a), s = G.sub(d, c);
    const t = G.cross(G.sub(c, a), s) / G.cross(r, s);
    return G.add(a, G.mul(r, t));
  }

  // 中央が θ だけ回ったときの、side と flap の境目の向き e（球面4節リンクの解）
  // e は kF（回った kite の向き）と k（動かない kite の向き）の両方と角 α をなす
  function linkE(kin, sd, theta) {
    const V = O.Rigid.V;
    if (theta <= 0) return sd.e0;
    const Rc = O.Rigid.axisRot(kin.axis, kin.dirSign * theta);
    const k = sd.k, kF = O.Rigid.matVec(Rc, k);
    const g = Math.max(-1, Math.min(1, V.dot(k, kF)));
    const a = sd.cosA / (1 + g);
    const w = V.cross(k, kF);
    const ww = V.dot(w, w);
    const c2 = ww < 1e-18 ? 0 : Math.max(0, (1 - 2 * a * a * (1 + g)) / ww);
    return V.norm(V.add(V.mul(V.add(k, kF), a), V.mul(w, sd.sigma * Math.sqrt(c2))));
  }

  // 各面の剛体変換
  function petalTransforms(cstep, theta) {
    const R3 = O.Rigid, kin = cstep.kin;
    const Rc = R3.axisRot(kin.axis, kin.dirSign * theta);
    const T = { ground: { R: R3.IDENT, c: [0, 0, 0] }, center: { R: Rc, c: kin.c0 } };
    kin.sides.forEach((sd, i) => {
      const kF = R3.matVec(Rc, sd.k);
      const e = linkE(kin, sd, theta);
      T['side' + i] = { R: R3.frameRot(sd.k, sd.e0, kF, e), c: sd.V };
      T['flap' + i] = { R: R3.frameRot(sd.k, sd.e0, sd.k, e), c: sd.V };
    });
    return T;
  }

  // θ での各面の3次元の位置。
  // rank は「同じ平面に重なったときだけ使う」重なり順位：折り始めの半分は元の順、後半は折り上がりの順
  // （平面が一致するのは折り始めと折り終わりの近くだけなので、それぞれの平らな状態の順に合わせる）
  function petalPose(cstep, theta) {
    const T = petalTransforms(cstep, theta);
    const late = theta > Math.PI / 2 && cstep.endRanked;
    return cstep.pieces.map((pc) => {
      const tr = T[pc.plate];
      return { id: pc.id, pc, T: tr, rank: late ? pc.zEnd : pc.zStart, R: tr.R, p3: pc.pts.map((p) => O.Rigid.applyT(tr, p)) };
    });
  }

  function petalFrame(cstep, theta, opts) {
    return frameFromPose(cstep, petalPose(cstep, theta), null, theta > Math.PI / 2, opts);
  }

  // 同じ剛体に乗っている面の印：group（剛体の名前。いまだけ別の剛体と一緒に動いていれば with の名前）、flip（裏返っているか）、zs（元の重なり順）
  // 面の法線（元は +z）の z 成分。たわんだ紙（bent）は、その場の実際の形の向きで決める（正なら始めと同じ面が見えている）
  const faceUp = (it) => (it.bent ? G.area(it.p3) / G.area(it.pc.pts) : it.R[2][2]);
  function tagGroup(it) {
    it.group = it.with || it.pc.plate;
    it.flip = faceUp(it) < 0;
    it.zs = it.pc.zStart;
    return it;
  }

  // 剛体の位置（pose）から1フレームを作る（petal・reverse 共通）
  //   cam: 見る向きの回転 { R, c }（なければ真上から）  late: 折り終わりに近い（同じ平面の順位に折り上がりの順を使う）
  //   opts.check で衝突・交差を調べ、該当する面に hit を付ける。opts.prevRels で前のフレームからのすり抜けも調べる
  // 長い角を細くする畳む（kin.two）で、内側へ降りてくる左右の紙（X）が、着くまでの間の重なり順。
  // 折り上がりでは本体の角の三角の下に入るが、三角とは辺が接するだけで重ならない。斜めから見ている間だけ見かけが重なり、
  // そのときは、まだ上にある X が手前になる
  function landingRanks(cstep) {
    if (cstep.landing) return cstep.landing;
    const map = new Map();
    if (cstep.kin && cstep.kin.two) {
      const of = (re) => cstep.pieces.filter((pc) => re.test(pc.plate)), xs = of(/^SX/).sort((a, b) => a.zEnd - b.zEnd);
      const top = Math.max(...of(/^SF/).map((pc) => pc.zEnd)), tip = Math.min(...of(/^(ST|SY)/).map((pc) => pc.zEnd));
      if (xs.length && xs[0].zEnd < top && top < tip) xs.forEach((pc, i) => map.set(pc, top + (tip - top) * (i + 1) / (xs.length + 1)));
    }
    return (cstep.landing = map);
  }
  function frameFromPose(cstep, pose, cam, late, opts) {
    const R3 = O.Rigid;
    if (cam) for (const it of pose) { it.p3 = it.p3.map((p) => R3.applyT(cam, p)); it.R = R3.matMul(cam.R, it.R); }
    const landing = landingRanks(cstep);
    // 裏返っているか（flip）は、見る向き（カメラ）から判断する
    for (const it of pose) {
      it.rank = it.at != null ? it.at : late && cstep.endRanked ? (landing.has(it.pc) ? landing.get(it.pc) : it.pc.zEnd) : it.pc.zStart;
      tagGroup(it);
    }
    // 長い角を細くする畳む（kin.two）は、畳み終わり近くで、先と左右の紙がほとんど同じ平面に並ぶ。
    // 奥行きの差がごく小さいと、座標の丸めで前後が入れ替わるので、その差は「同じ平面」として重なり順（rank）で決める
    const tol = cstep.kin && cstep.kin.two ? 1e-4 : undefined;
    // 外の紙の外側が見えているとき（手前の半分は表向き、奥の半分は裏向き）は、外の紙が手前
    const fixed = cstep.cover && (cstep.cover.size || pose.tucked) ? (A, B) => {
      const near = pose.tie && pose.tie(A, B);
      if (near) return near;
      const q = pose.tucked && pose.tucked.get(A.id + '|' + B.id);
      if (q) {
        const nz = (cstep.wrap.zone[A.id][0] === 'T' || cstep.wrap.zone[A.id][0] === 'X' ? B : A).R[2][2];   // 首・胴の側の向き
        return Math.abs(nz) < 0.12 ? null : q * (nz > 0 ? 1 : -1);
      }
      const o = cstep.cover.get(A.id + '|' + B.id);
      if (!o) return 0;
      // ほぼ真横を向いている一瞬は、面が線にしか見えないので、前後を決めない
      if ((A.R[2][2] > 0) !== (B.R[2][2] > 0) || Math.min(Math.abs(A.R[2][2]), Math.abs(B.R[2][2])) < 0.12) return null;
      return o * ((A.R[2][2] > 0) === (cstep.wrap.half[A.id] > 0) ? 1 : -1);
    } : pose.tie || null;
    const view = viewOf(cstep);
    // 2点の間の線で回す動きは、描くときと同じ遠近をつけた形で前後を調べる（遠近で初めて重なって見える所も決まるように。平面は平面のまま移る）
    const seen = cstep.swings ? pose.map((it) => Object.assign({}, it, {
      p3: it.p3.map((p) => project([p[0], p[1]], p[2], view).concat([p[2] * view.f / (view.f - p[2])])),
    })) : pose;
    const res = O.Rigid.analyze(seen, cstep.adjSet, { check: !!(opts && opts.check), tol, fixed, loose: cstep.wrap && cstep.wrap.root.soft ? pose.tie : null, rest: pose.rest, sure: pose.sure });
    const hits = new Set();
    for (const is of res.issues) if (is.type !== 'zfight') { hits.add(is.a); if (is.b != null) hits.add(is.b); }
    const zOf = new Array(pose.length);
    res.order.forEach((idx, r) => { zOf[idx] = r; });
    const items = pose.map((it, i) => {
      const nz = faceUp(it);
      return {
        id: it.id,
        pts: it.p3.map((p) => project([p[0], p[1]], p[2], view)),
        p3: it.p3,
        face: nz < 0 ? flipFace(it.pc.face) : it.pc.face,
        z: zOf[i],
        shade: it.pc.moved ? Math.min(1, 1 - Math.abs(nz)) : 0,
        hit: hits.has(it.id),
      };
    });
    items.issues = res.issues;
    items.rels = res.rels;
    // 前のフレーム（opts.prevRels）から前後が入れ替わった組 = すり抜け
    if (opts && opts.prevRels) {
      for (const c of O.Rigid.crossings(opts.prevRels, res.rels)) {
        items.issues.push(c);
        for (const it of items) if (it.id === c.a || it.id === c.b) it.hit = true;
      }
    }
    return items;
  }

  // ---- reverse（中割り折り）------------------------------------------------
  // 2つ折りになった部分（足など）の先を、折り線で裏返して内側へ押し込む。面はすべて剛体で、回転だけで動く。
  //   line: 中割りの折り線   tip: 押し込む側（先）の点   only: 対象の層   hinge: 背（2つ折りの折り目）の線
  //   side: hinge のどちら側の部分を開くか（足のある側の点）
  //   splitHinge: true … hinge の線をまたぐ面をその線で分ける（胴体も背の線で開く。頭の中割り折りなど）
  //   splitHinge: 'soft' … 同じく分けるが、分けた線は動かすあいだ紙がたわむだけなので、折りすじとして描かない
  // 対象の層は、背（hinge）で「手前の半分」と「奥の半分」に分かれ、手前の半分は折り線（line）で先とつながる。
  // 背と折り線が交わる点 P は4本の折りすじの集まる点になり、
  //   手前の半分 F・奥の半分 B は hinge を軸に開き（角度 a）、先 TF・TB は F・B に折り線でつながったまま、
  //   背の先側の向き s が、F・B の両方の折り線と同じ角度をなすように決まる。
  // 剛体のままで先の山谷を反転できるのは、開く角度 a が 90°（左右合わせて180°、平らに開ききった）ときだけ。
  // そこで  A 折る前 → B 開く → C 開ききって立ち上げる → D 折り線を反転して内側へ押し込む → E 平らに畳む  と動かす。
  // 手前の半分・奥の半分は、背以外でつながっている面をすべて含む（つながりを保つため、足の付け根の上の羽や胴体も一緒に開く）。
  function compileReverse(facets, step, strict) {
    const [la, lb] = step.line;
    const [ha, hb] = step.hinge;
    const tipSign = Math.sign(G.side(step.tip, la, lb));
    const legSide = Math.sign(G.side(step.side, ha, hb));
    if (step.splitHinge) {
      facets = facets.flatMap((f) => {
        const { mv, st } = halves(f, ha, hb, 1);
        if (!mv || !st) return [f];
        const e = step.splitHinge === 'soft' && edgeOn(mv, ha, hb);
        if (!e) return [mv, st];
        const tag = ghostTag(e.map((p) => affInv(f.m || ID, p)));
        return [mv, st].map((h) => Object.assign({}, h, { tags: h.tags.concat([tag]) }));
      });
    }
    const auto = step.only ? null : autoReverseLayers(facets, step);
    const pieces = [];
    let nid = 0;
    const add = (f, isTip) => pieces.push({
      id: nid++, plate: null, isTip, pts: f.pts, face: f.face, tags: f.tags.slice(), m: f.m || ID,
      zStart: f.z, zEnd: f.z, ops: [], moved: false, kind: null,
    });
    for (const f of facets) {
      const onLeg = Math.sign(G.side(G.centroid(f.pts), ha, hb)) === legSide;
      if (onLeg && (auto ? auto(f) : selects(f, { only: step.only }))) {
        const { mv, st } = halves(f, la, lb, tipSign);
        if (mv) add(mv, true);
        if (st) add(st, false);
      } else add(clone(f), false);
    }
    const onLeg = (pc) => Math.sign(G.side(G.centroid(pc.pts), ha, hb)) === legSide;
    const onHinge = (seg, pc) => seg.every((o) => Math.abs(G.side(aff(pc.m, o), ha, hb)) < 1e-6);

    // つながり（元の紙で辺を共有し、今もその辺が重なっている）
    const adj = [];
    for (let i = 0; i < pieces.length; i++) for (let j = i + 1; j < pieces.length; j++) {
      for (const seg of sharedSegs(pieces[i], pieces[j])) {
        if (seg.every((o) => near(aff(pieces[i].m, o), aff(pieces[j].m, o)))) { adj.push({ a: pieces[i].id, b: pieces[j].id, seg }); break; }
      }
    }
    // 足の側の面を、背（hinge）の上以外のつながりでまとめる → 手前の半分・奥の半分
    const comp = new Map();
    const leg = pieces.filter(onLeg);
    for (const pc of leg) comp.set(pc.id, pc.id);
    const find = (x) => { while (comp.get(x) !== x) x = comp.get(x); return x; };
    for (const ad of adj) {
      const A = pieces[ad.a], B = pieces[ad.b];
      if (!comp.has(A.id) || !comp.has(B.id) || onHinge(ad.seg, A)) continue;
      comp.set(find(A.id), find(B.id));
    }
    const tips = leg.filter((p) => p.isTip);
    if (!tips.length) throw new Error('中割り：先になる層がありません');
    const topTip = tips.reduce((a, b) => (b.zStart > a.zStart ? b : a));
    const botTip = tips.reduce((a, b) => (b.zStart < a.zStart ? b : a));
    const cF = find(topTip.id), cB = find(botTip.id);
    if (cF === cB) throw new Error('中割り：手前と奥の半分が背以外でつながっています');
    const meanZ = (c) => { const z = leg.filter((p) => find(p.id) === c).map((p) => p.zStart); return z.reduce((a, b) => a + b, 0) / z.length; };
    const mid = (meanZ(cF) + meanZ(cB)) / 2;
    for (const pc of pieces) {
      if (!onLeg(pc)) { pc.plate = 'ground'; continue; }
      const c = find(pc.id);
      const front = c === cF || (c !== cB && meanZ(c) > mid);
      pc.plate = (pc.isTip ? 'T' : '') + (front ? 'F' : 'B');
      pc.moved = true;
      pc.kind = 'valley';
    }
    // 前の半分と奥の半分が、背以外でつながっていないこと（つながっていたら開けない）
    for (const ad of adj) {
      const A = pieces[ad.a], B = pieces[ad.b];
      const sa = A.plate.replace('T', ''), sb = B.plate.replace('T', '');
      if (A.plate !== 'ground' && B.plate !== 'ground' && sa !== sb && !onHinge(ad.seg, A)) {
        throw new Error('中割り：手前と奥が背以外でつながっています（面' + A.id + '・面' + B.id + '）');
      }
    }
    // 折り終わり：先だけが折り線で裏返る
    for (const pc of pieces) if (pc.isTip && pc.plate !== 'ground') pc.ops = [{ type: 'reflect', a: la, b: lb }];
    if (step.tag) for (const pc of pieces) if (pc.isTip && pc.plate !== 'ground') pc.tags.push(step.tag);

    if (strict && torn(pieces, finish(pieces))) throw new Error('中割り：紙のつながりが切れるので折れません');

    // 機構の定数
    const R3 = O.Rigid;
    const P2 = lineX(la, lb, ha, hb);
    const P = [P2[0], P2[1], 0];
    let bd = G.norm(G.sub(hb, ha));
    if (G.dot(bd, G.sub(step.tip, P2)) > 0) bd = G.mul(bd, -1);     // b: 背の、先と反対（付け根）の向き
    let ld = G.norm(G.sub(lb, la));
    if (Math.sign(G.side(G.add(P2, ld), ha, hb)) !== legSide) ld = G.mul(ld, -1); // ℓ: 折り線の、足の側の向き
    let rd = [-bd[1], bd[0]];
    if (Math.sign(G.side(G.add(P2, rd), ha, hb)) !== legSide) rd = G.mul(rd, -1);
    const b = [bd[0], bd[1], 0], l0 = [ld[0], ld[1], 0], r = [rd[0], rd[1], 0], s0 = [-bd[0], -bd[1], 0];
    const cc = -G.dot(ld, bd), Lr = G.dot(ld, rd);
    // 手前の半分が手前（+z）へ開く向き
    const sigma = R3.matVec(R3.axisRot(b, 0.1), r)[2] > 0 ? 1 : -1;
    // 見る向き：開いた口がいつも手前を向くように回す（逆へ回すと、口が奥へ開いて背中しか見えない）。
    // ほかの部分につながっていない2つ折りは、大きく回して、口の中と折りこまれる先をよく見せる
    const turn = Math.abs(step.yaw == null ? (pieces.some((p) => p.plate === 'ground') ? 40 : 60) : step.yaw);
    const kin = { P, b, l0, r, s0, cc, Lr, sigma, yaw: sigma * turn * Math.PI / 180 };
    const cstep = { type: 'reverse', pieces, adj, kin, visible: step.visible, adjSet: new Set(adj.map((x) => x.a + '|' + x.b)) };
    cstep.poseAt = (t) => reversePoseA(cstep, ...reverseParams(t));
    cstep.camAt = (t) => ({ R: R3.axisRot(b, kin.yaw * Math.sin(Math.PI * t)), c: P });

    // 折り上がりの重なり順：畳み終わる直前（反転した側、a がわずか）の幾何から決める
    const nearEnd = reversePoseA(cstep, 1e-3, true);
    for (const it of nearEnd) { it.rank = it.pc.zStart; tagGroup(it); }
    const res = R3.analyze(nearEnd, null);
    res.order.forEach((idx, k) => { pieces[idx].zEnd = k; });
    cstep.endRanked = true;

    // 段階（時刻 t）：A 折る前 / B 開く(a=45°) / C 開ききる(a=90°) / D 反転して押し込む(a=45°) / E 畳んだ完成
    cstep.stageT = { A: 0, B: 0.25, C: 0.5, D: 0.75, E: 1 };
    const guides = [foldGuide(pieces.filter((p) => p.isTip && p.plate !== 'ground').map((p) => Object.assign({}, p)),
      { line: step.line }, 'valley', 'fold')].filter(Boolean);
    return Object.assign(cstep, { post: finish(pieces), guides });
  }

  // 時刻 t → 開く角度 a と、反転したかどうか
  // ---- かぶせ折り（wrap）------------------------------------------------------
  // 同じ線で、手前の半分を谷折り・奥の半分を山折りにする手順を、紙がつながったままの動きにする：
  //   2つ折りを背（手前と奥がつながる線）を軸に開く → 先が背を越えて外側へ返る → 閉じて、先が外からかぶさる
  // 手前と奥はいつも左右対称なので、背は中央の面（z = 0）の中にある。手前の半分だけ計算し、奥はその鏡映にする。
  // 前の手順でもかぶせ折りをしていて、背が途中で曲がっているとき（首 → 頭）は、曲がり角の折り目を通して、付け根の側もいっしょに開く。
  // 先が返る間だけ、実物の紙がしなうのと同じように、先の形をわずかにゆがめる（開く角 WRAP_OPEN が大きいほど、ゆがみは小さい）
  const WRAP_OPEN = 66 * Math.PI / 180;
  // 背が曲がった先の中割り折り。手前の半分を山折り・奥の半分を谷折りにして、先を2枚の間へ入れる。できない形なら null
  function compileReverseBent(facets, step) {
    const [la, lb] = step.line, [ha, hb] = step.hinge, P = lineX(la, lb, ha, hb);
    const tipSign = Math.sign(G.side(step.tip, la, lb)), legSide = Math.sign(G.side(step.side, ha, hb));
    const onHinge = (q) => q.seg.every((p) => Math.abs(G.side(p, ha, hb)) < 1e-6);
    let ld = G.norm(G.sub(lb, la)), sd = G.norm(G.sub(hb, ha));
    if (Math.sign(G.side(G.add(P, ld), ha, hb)) !== legSide) ld = G.mul(ld, -1);
    if (Math.sign(G.side(G.add(P, sd), la, lb)) !== tipSign) sd = G.mul(sd, -1);
    if (G.dot(ld, sd) < -1e-9) return null;                    // この傾きでは、中へ入らない（ちょうど直角なら、背の上へまっすぐもどるので入る）
    // 折り線と背の間の、先のすぐ内側の点で、重なっている紙を調べる
    const at = G.add(P, G.mul(G.norm(G.add(ld, sd)), Math.min(0.01, 0.1 * G.dot(G.sub(step.tip, P), sd))));
    const hit = facets.map((f, i) => i).filter((i) => contains(facets[i].pts, at)).sort((i, j) => facets[j].z - facets[i].z);
    const z = (i) => facets[i].z;
    // 折り線より先の側でのつながりだけを見る（先がほかの紙の中に隠れていても、外側の紙と分けられるように）
    const js = joints(facets).filter((q) => q.seg.some((p) => G.side(p, la, lb) * tipSign > 1e-6));
    let best = null;
    // 折りこむ先の点をふくむ紙があれば、その紙だけを動かす（まわりを包む首などは動かさない）
    const nose = (i) => facets[i].pts.some((p) => G.len(G.sub(p, step.tip)) < 1e-4), own = step.open && hit.some(nose);
    for (const q of js) {
      if (!onHinge(q)) continue;
      if (own && !(nose(q.i) && nose(q.j))) continue;
      const cut = (z(q.i) + z(q.j)) / 2, side = (i) => z(i) > cut;
      if (!hit.includes(q.i) || !hit.includes(q.j)) continue;
      const all = spread(js.filter((r) => hit.includes(r.i) && hit.includes(r.j)), [q.i, q.j], () => true);
      if (js.some((r) => all.has(r.i) && all.has(r.j) && side(r.i) !== side(r.j) && !onHinge(r))) continue;
      const F = hit.filter((i) => all.has(i) && side(i)), B = hit.filter((i) => all.has(i) && !side(i));
      const gap = Math.abs(F.length - B.length);
      if (F.length && B.length && (!best || gap < best.gap)) best = { F, B, gap, cut, q };
    }
    if (!best) return null;
    const side0 = (i) => z(i) > best.cut;
    let lift = 0, raised = () => false;
    const zq = (i) => z(i) + (raised(i) ? lift : 0);
    const zs = [...new Set(hit.map(z))], pick = (list) => [...new Set(list.map((i) => zs.indexOf(z(i))))].sort((a, b) => a - b);
    const folds = [['mountain', best.F], ['valley', best.B]].map(([kind, list]) => Object.assign({ kind, line: step.line, move: at, pick: pick(list) }, step.tag ? { tag: step.tag } : {}));
    const c = compileFold(facets, { type: 'fold', folds, ownOrder: true });
    // 先は、手前の半分のすぐ裏と、奥の半分のすぐ手前に入る（折り返すので、順は逆になる）
    // 動くほうが残りより大きいのは、先ではなく胴のほうを折ろうとしている（折り線が、先と反対へ傾いている）
    const size = (on) => c.pieces.reduce((t, pc) => t + (pc.moved === on ? Math.abs(G.area(pc.pts)) : 0), 0);
    if (size(true) > size(false)) return null;
    // 先の中に、前の手順で折りこんだ紙があるときも、手前の半分と奥の半分に分ける
    // 高さの数字は、重なっていない紙どうしでは前後を表さない。元の紙で背の線の両側にきれいに分かれるなら、どちら側かで分ける
    const [sa, sb] = best.q.seg.map((p) => affInv(facets[best.q.i].m || ID, p)), sl = G.len(G.sub(sb, sa));
    const off = (poly) => { const v = poly.map((p) => G.side(p, sa, sb) / sl), x = Math.min(...v), y = Math.max(...v); return x < -1e-4 && y > 1e-4 ? 0 : x + y > 0 ? 1 : -1; };
    const upper = off(origPoly(facets[best.q.i])) * (side0(best.q.i) ? 1 : -1), clean = sl > 1e-3 && c.pieces.every((pc) => !pc.moved || off(origPoly(pc)));
    const known = best.F.every((i) => off(origPoly(facets[i])) === upper) && best.B.every((i) => off(origPoly(facets[i])) === -upper);
    for (const pc of c.pieces) if (pc.moved) { pc.sub = (clean && known ? off(origPoly(pc)) === upper : pc.zStart > best.cut) ? 0 : 1; pc.kind = folds[pc.sub].kind; }
    // 手前の半分の番号が、奥の半分の番号とまざっているときは、重なり順を変えずに、手前の半分（とその上の紙）をまとめて上へ寄せる
    const zOf = (sub) => c.pieces.filter((pc) => pc.moved && pc.sub === sub).map((pc) => pc.zStart);
    if (O.Layers && Math.min(...zOf(0)) <= Math.max(...zOf(1))) {
      const Q = c.pieces, high = new Set(Q.map((_, i) => i).filter((i) => Q[i].moved && Q[i].sub === 0));
      const over = Array.from(O.Layers.overlapPairs(Q)).filter(([, area]) => area > 1e-7).map(([k]) => k.split('|').map(Number)).map(([i, j]) => (Q[i].zStart > Q[j].zStart ? [i, j] : [j, i]));
      for (let more = true; more;) { more = false; for (const [i, j] of over) if (high.has(j) && !high.has(i)) { high.add(i); more = true; } }
      if (![...high].some((i) => Q[i].moved && Q[i].sub === 1)) {
        const all = Q.map((pc) => pc.zStart), up = Math.max(...all) - Math.min(...all) + 1;
        for (const i of high) { Q[i].zStart += up; Q[i].zEnd += up; }
        lift = up; raised = (pt) => best.F.includes(pt);
      }
    }
    if (typeof wrapKin(c, { folds }) === 'string') return null;   // 動かせない形なら、時間のかかる重なりの計算をしない
    const mv = c.pieces.filter((pc) => pc.moved), F = mv.filter((pc) => pc.kind === 'mountain'), B = mv.filter((pc) => pc.kind === 'valley');
    // 入る所：折り返した先と重なる紙のうち、手前の半分のいちばん奥と、奥の半分のいちばん手前の間。
    // 手前の半分か奥の半分かは、もとの紙で、背の線のどちら側にあるかで分かる
    let lo = Math.min(...best.F.map(zq)), hi = Math.max(...best.B.map(zq));
    const [pa, pb] = best.q.seg.map((p) => affInv(facets[best.q.i].m || ID, p)), onSide = (pc) => Math.sign(G.side(G.centroid(origPoly(pc)), pa, pb));
    const front = onSide(F[0]), ends = mv.map((pc) => pc.pts.map((p) => applyOps(p, pc.ops, 1)));
    const met = c.pieces.filter((pc) => !pc.moved && ends.some((e) => Math.abs(G.area(O.Rigid.overlap2(e, pc.pts))) > 1e-6));
    const lo2 = Math.min(lo, ...met.filter((pc) => onSide(pc) === front).map((pc) => pc.zStart)), hi2 = Math.max(hi, ...met.filter((pc) => onSide(pc) !== front).map((pc) => pc.zStart));
    if (lo2 > hi2) { lo = lo2; hi = hi2; }
    // ほかの紙と同じ高さにならないように、紙と紙の間へまとめて入れる。間がいくつもあるときは、
    // 手前の半分と奥の半分がいちばんきれいに分かれる所（手前の紙が上に、奥の紙が下に来る所）から順にさがす
    const still = c.pieces.filter((pc) => !pc.moved).map((pc) => ({ z: pc.zStart, f: onSide(pc) === front }));
    const gapsIn = (from, to) => {
      const v = [...new Set([from, ...still.map((o) => o.z).filter((x) => x > from && x < to), to])].sort((x, y) => x - y);
      return v.slice(1).map((b, i) => { const m = (b + v[i]) / 2; return { a: v[i], b, n: still.filter((o) => (o.z > m) !== o.f).length, d: Math.abs(m - (lo + hi) / 2) }; }).sort((x, y) => x.n - y.n || x.d - y.d);
    };
    const lay = (list, a, b) => { const v = [...new Set(list.map((pc) => pc.zStart))].sort((x, y) => y - x); for (const pc of list) pc.zEnd = a + (b - a) * (v.indexOf(pc.zStart) + 1) / (v.length + 1); };
    const put = ({ a, b }) => { const g = b - a; lay(F, a + g * 0.55, a + g * 0.95); lay(B, a + g * 0.05, a + g * 0.45); };
    put(gapsIn(hi, lo)[0]);
    if (O.Layers) {
      // そこでは紙が突き抜けるとき（首の中に、もとの胴の角が壁のように残っているなど）は、
      // 折り線でつながる紙の内側で、突き抜けない間をさがす（先の手前と奥は、いっしょのまま）
      const flat = finish(c.pieces), conds = O.Layers.conditions(flat, O.Layers.joints(flat));
      const bad = () => conds.filter((q) => q.vars.reduce((r, [i, j]) => r * Math.sign(c.pieces[i].zEnd - c.pieces[j].zEnd), 1) < 0).length;
      if (bad()) {
        const all = gapsIn(Math.max(...best.B.map(zq)), Math.min(...best.F.map(zq)));
        // どこにも入らなければ、もとの所へ入れて、重なり順の直し（settle）にまかせる
        if (!all.some((g) => { put(g); return !bad(); })) put(gapsIn(hi, lo)[0]);
      }
    }
    for (const pc of c.pieces) { delete pc.zLift; delete pc.zHold; }
    c.post = finish(c.pieces);
    c.type = 'reverse';
    settle(c, Object.assign({}, step, { type: 'fold' }));
    if (c.layerIssue) return null;      // どう重ねても紙が突き抜ける形
    wrapMotion(c, { folds, tilt: step.tilt });
    return c.wrap ? c : null;
  }
  function wrapMotion(c, step) {
    const why = wrapKin(c, step);
    if (typeof why === 'string') { c.wrapIssue = why; return; }
    const k = why, R3 = O.Rigid, P = c.pieces;
    c.wrap = k;
    c.adjSet = new Set(k.js.map((q) => q.i + '|' + q.j));
    c.endRanked = true;
    const at2 = (v) => [v[0], v[1], 0];
    // 平面の2方向 u, v と点 o を、立体の U, V と点 Q へうつす
    const mapOf = (u, v, U, V, o, Q) => {
      const det = G.cross(u, v), R = R3.frameRot(at2(u), at2(v), U, V);
      const dir = (p) => { const x = G.cross(p, v) / det, y = G.cross(u, p) / det; return [0, 1, 2].map((i) => x * U[i] + y * V[i]); };
      return { R, dir, pt: (p) => R3.V.add(Q, dir(G.sub(p, o))) };
    };
    const rot2 = (v, w) => [v[0] * Math.cos(w) - v[1] * Math.sin(w), v[0] * Math.sin(w) + v[1] * Math.cos(w)];
    // 曲がり角の折り目 l と背 s のなす角は変わらない。背は中央の面の中
    const bend = ({ l, s, o }, near, turn) => {
      const L = near.dir(l), m = [L[0], L[1]], ml = G.len(m), w = Math.acos(Math.max(-1, Math.min(1, G.dot(l, s) / ml)));
      return mapOf(l, s, L, at2(rot2(G.mul(m, 1 / ml), Math.sign(G.cross(l, s)) * w * (turn == null ? 1 : turn))), o, near.pt(o));
    };
    // wrap: 'near' … 奥の紙は平らなまま止めておき、手前の束だけを、折り線の上で手前へ開く
    k.hold = step.wrap === 'near' && k.root.only;
    if (k.hold) {
      const q = R3.matVec(R3.axisRot(at2(k.root.b), 0.1), [k.root.r[0] * Math.cos(0.1), k.root.r[1] * Math.cos(0.1), -Math.sin(0.1)]);
      k.turn = Math.abs(q[2]) < 1e-6 ? 1 : -1;   // 奥の面が、平らな面へもどる向き
    }
    c.cover = wrapCover(P, k);
    if (k.inside || k.necks.length) c.tuck = wrapTuck(P, c.post, k, k.inside);
    if (k.necks.length) c.tuck0 = wrapTuck(P, P.map((pc) => ({ z: pc.zStart })), k, true);
    c.poseAt = (t) => {
      const up = ease(Math.min(1, t / 0.42)), down = ease(Math.min(1, Math.max(0, (t - 0.58) / 0.42)));
      const a = WRAP_OPEN * (k.hold ? 0.5 : 1) * (up - down), over = ease(Math.min(1, Math.max(0, (t - 0.25) / 0.5)));
      const root = k.root, T = {};
      T.R = mapOf(root.b, root.r, at2(root.b), [root.r[0] * Math.cos(a), root.r[1] * Math.cos(a), Math.sin(a)], root.o, at2(root.o));
      let near = T.R;
      const loose = root.soft && ((p) => {
        const d = G.sub(p, root.o), u = G.dot(d, root.b), v = G.dot(d, root.r), w = a * root.near(p);
        const q = G.add(root.o, G.add(G.mul(root.b, u), G.mul(root.r, v * Math.cos(w))));
        return [q[0], q[1], v * Math.sin(w)];
      });
      for (const nk of k.necks) near = T[nk.name] = bend(nk, near);
      const L = near.dir(k.l), s3 = near.dir(k.s), m = G.norm([L[0], L[1]]), s = [s3[0], s3[1]];
      // 先は、中割り折りなら開いた口の側へ、かぶせ折りなら背の側へ回る。折り線が背とちょうど直角のときも、丸めの誤差で逆に回らないようにする
      const sm = G.dot(s, m), n = (Math.abs(sm) < 1e-6 ? !k.inside : sm < 0) ? G.mul(m, -1) : m, half = Math.atan2(G.cross(s, n), G.dot(s, n));
      T.T = mapOf(k.l, k.s, L, at2(rot2(s, 2 * half * over)), k.o, near.pt(k.o));
      let end = T.T;
      for (const x of k.outs) end = T[x.name] = bend(x, end, 1 - 2 * over);   // 先が裏返ると、その先の曲がりも逆向きになる
      const HR = k.hold && R3.axisRot(at2(root.b), a * k.turn), hold = (q) => R3.V.add(at2(root.o), R3.matVec(HR, R3.V.sub(q, at2(root.o))));
      const pose = P.map((pc, i) => {
        if (k.hold && k.zone[i] === 'R' && k.half[i] < 0) return { id: i, pc, bent: false, with: 'RB', R: R3.IDENT, p3: pc.pts.map(at2) };
        const M = T[k.zone[i]], back = k.half[i] < 0, S = [1, 1, -1];
        if (k.hold) {
          const mR = back ? M.R.map((row, x) => row.map((v, y) => v * S[x] * S[y])) : M.R, body = k.zone[i] === 'R';
          return { id: i, pc, bent: body, with: k.zone[i] + (back ? 'B' : 'F'), R: R3.matMul(HR, mR),
            p3: pc.pts.map((p) => { if (body && root.near(p) <= 0) return at2(p); const q = body ? loose(p) : M.pt(p); return hold(back ? [q[0], q[1], -q[2]] : q); }) };
        }
        return { id: i, pc, bent: !!loose && k.zone[i] === 'R' && !(root.only && pc.pts.some((p) => root.near(p) > 0 && Math.abs(G.dot(G.sub(p, root.o), root.r)) > 1e-9)), with: k.zone[i] + (back ? 'B' : 'F'), R: back ? M.R.map((row, x) => row.map((v, y) => v * S[x] * S[y])) : M.R,
          p3: pc.pts.map((p) => { const q = loose && k.zone[i] === 'R' ? loose(p) : M.pt(p); return back ? [q[0], q[1], -q[2]] : q; }) };
      });
      // たわんだ紙どうしの前後は、始めの重なりのまま。先は、中割り折りなら手前と奥の間を、かぶせ折りなら両外を通る
      if (loose) {
        const soft = (i) => k.zone[i] === 'R', face = (it) => it.side || (it.side = (it.bent || !root.only ? G.area(it.p3) * G.area(it.pc.pts) : it.R[2][2]) > 0 ? 1 : -1);   // 見る人から見て、始めと同じ向きか
        // 動かない紙（胴など）どうしの重なりは、コマが変わっても同じなので、1度だけ調べる
        const far = k.calm || (k.calm = P.map((pc, i) => soft(i) && pc.pts.every((p) => root.near(p) <= 0 || Math.abs(G.dot(G.sub(p, root.o), root.r)) < 1e-9))), met = k.met || (k.met = new Map());
        pose.rest = (X, Y) => {
          // 折り線の上だけを開く形では、付け根の紙がねじれた形になるので、もとの形で重なっていた同じ半分の組は、いつも重なっているとみなす
          if (!(far[X.id] && far[Y.id]) && !(root.only && soft(X.id) && soft(Y.id) && k.half[X.id] === k.half[Y.id])) return null;
          const id = X.id * P.length + Y.id;
          if (!met.has(id)) met.set(id, overlaps(X.pc.pts, Y.pc.pts));
          return met.get(id);
        };
        pose.sure = root.only;
        pose.tie = (X, Y) => {
          const p = soft(X.id), q = soft(Y.id);
          // 奥を止めておく形では、先は、止まっている奥の紙の束の手前を通る（始めも終わりも手前にあるもの）
          if (k.hold && p !== q && k.half[p ? X.id : Y.id] < 0) {
            const d = Math.sign(X.pc.zStart - Y.pc.zStart);
            if (d && d === Math.sign(c.post[X.id].z - c.post[Y.id].z)) return d;
          }
          // 折り線の上だけを開く形では、開かない紙との前後は、始めの重なりのまま
          if (root.only && p && q && k.half[X.id] !== k.half[Y.id]) return k.half[X.id];
          if (root.only && p && q && (far[X.id] || far[Y.id])) return Math.sign(X.pc.zStart - Y.pc.zStart);
          if (p && q) {
            if (face(X) === face(Y)) return face(X) * Math.sign(X.pc.zStart - Y.pc.zStart);
            // 開いた側から見ているときは内側の紙ほど手前、背の側から見ているときは外側の紙ほど手前
            const d = Math.abs(X.pc.zStart - root.mid) - Math.abs(Y.pc.zStart - root.mid), f = k.half[X.id] > 0 ? X : Y;
            if (k.half[X.id] !== k.half[Y.id]) return face(f) * Math.sign(d);
            // 同じ半分の紙は、ほぼ同じ向きに開く。真横に近くて食い違うときは、大きいほうの紙の向きで決める
            return face(Math.abs(G.area(X.pc.pts)) > Math.abs(G.area(Y.pc.pts)) ? X : Y) * Math.sign(X.pc.zStart - Y.pc.zStart);
          }
          const tipOf = (i) => k.zone[i] === 'T' || k.zone[i][0] === 'X', u = tipOf(X.id), v = tipOf(Y.id);
          if (u === v) return 0;
          if (root.only && k.half[X.id] !== k.half[Y.id]) return k.half[X.id];   // 手前の半分と奥の半分
          return v ? face(X) * (k.inside ? k.half[X.id] : -k.half[Y.id]) : -face(Y) * (k.inside ? k.half[Y.id] : -k.half[X.id]);
        };
      }
      pose.tucked = over >= 1 ? c.tuck : over <= 0 ? c.tuck0 : null;   // 入る前と、入ったあと
      return pose;
    };
    // かぶせ折りは背の側から見る（先が背を越えて、両側へかぶさるのが見える）。中割り折りも、背を押しこむ所が見えるように、同じ側から見る。胴の背を軸に傾けるので、胴は動かない
    const ax = at2(k.root.b), dir = Math.sign(R3.matVec(R3.axisRot(ax, 0.1), at2(k.root.r))[2]) || 1;
    // tilt: 傾ける角度（度）。負にすると逆の側（開いた口の側）から見る
    const tilt = (step.tilt == null ? 58 : step.tilt) * Math.PI / 180;
    c.camAt = (t) => ({ R: R3.axisRot(ax, -dir * tilt * Math.sin(Math.PI * t)), c: at2(k.root.o) });
  }
  // 首（N…）の外側に、胴（R）についた紙（腕など）がかぶさっている組。首を起こすと、角がわずかに腕へ当たる。
  // 実物では腕がたわんでよけるので、首と胴の紙は、動いている間も、折る前の外・内の重なりを保つ
  function wrapCover(P, k) {
    const cover = new Map();
    if (!k.necks.length) return cover;
    P.forEach((a, i) => P.forEach((b, j) => {
      const h = k.half[i];
      if (i === j || k.zone[i] === k.zone[j] || !/^[RN]/.test(k.zone[i]) || k.zone[j][0] !== 'N' || k.half[j] !== h || a.zStart === b.zStart) return;
      const o = O.Rigid.overlap2(a.pts, b.pts);
      if (o.length && Math.abs(G.area(o)) > 1e-6) { const o1 = (a.zStart > b.zStart ? 1 : -1) * h; cover.set(i + '|' + j, o1); cover.set(j + '|' + i, -o1); }
    }));
    return cover;
  }
  // 先と、同じ半分の首・胴：先が中に入っている間は、平らなときの重なりを保つ（閉じかけのときに、内側でわずかに触れるため）
  // withTip: false … かぶせ折りのあとは、先が外に出ているので、首・胴どうしだけを決める
  function wrapTuck(P, post, k, withTip) {
    const tuck = new Map(), inTip = (i) => k.zone[i][0] === 'T' || k.zone[i][0] === 'X';
    P.forEach((_, i) => P.forEach((__, j) => {
      if (i === j || inTip(j) || k.half[i] !== k.half[j] || k.zone[i] === k.zone[j] || (inTip(i) && !withTip)) return;
      // 平らなときに重ならない組も、閉じかけのときだけ触れることがあるので、同じように並びで決める
      const d = Math.sign(post[i].z - post[j].z);
      if (d) { tuck.set(i + '|' + j, d); tuck.set(j + '|' + i, -d); }
    }));
    return tuck;
  }
  // かぶせ折りの骨組み。この形でなければ、その理由（文字）を返す
  // 胴まで開けない形（しっぽが曲がっているなど）は、折る所の近くだけを開く（soft）。付け根へ向かって開き方が小さくなるので、紙はわずかにたわむ
  function wrapKin(c, step) {
    const full = step.wrap === 'near' ? '近くだけを開ける形ではありません' : wrapKinOf(c, step);
    if (step.wrap !== 'near' && typeof full !== 'string') return full;
    for (let m = 3; m >= 0; m--) {
      const k = wrapKinOf(c, step, m);
      if (typeof k !== 'string') return k;
    }
    return full;
  }
  function wrapKinOf(c, step, soft) {
    const fs2 = step.folds || [];
    let P = c.pieces;
    if (fs2.length !== 2 || new Set(fs2.map((f) => f.kind || 'valley')).size !== 2) return '同じ線の谷折りと山折りの2つが要ります';
    const [la, lb] = fs2[0].line;
    if (!fs2[1].line.every((p) => Math.abs(G.side(p, la, lb)) < 1e-6 * G.len(G.sub(lb, la)) + 1e-9)) return '2つの折り線が同じ線ではありません';
    const tip = P.map((pc) => pc.moved), ids = P.map((_, i) => i);
    let F = ids.filter((i) => tip[i] && P[i].kind === 'valley').map((i) => P[i].zStart), B = ids.filter((i) => tip[i] && P[i].kind === 'mountain').map((i) => P[i].zStart);
    if (!F.length || !B.length) return '同じ線の谷折りと山折りの2つが要ります';
    const inside = Math.min(...B) > Math.max(...F);   // 手前が山折り・奥が谷折り＝中割り折り
    if (inside) [F, B] = [B, F];
    if (Math.min(...F) <= Math.max(...B)) {
      // 高さの数字は、重なっていない紙どうしでは前後を表さない。谷折りの紙と、その上に重なっている紙をまとめて上へ寄せれば、
      // 重なり順を変えずに分けられるかを見る
      const [up, down] = inside ? ['mountain', 'valley'] : ['valley', 'mountain'], high = new Set(ids.filter((i) => tip[i] && P[i].kind === up));
      const over = Array.from(O.Layers.overlapPairs(P)).filter(([, area]) => area > 1e-7).map(([k]) => k.split('|').map(Number)).map(([i, j]) => (P[i].zStart > P[j].zStart ? [i, j] : [j, i]));
      for (let more = true; more;) { more = false; for (const [i, j] of over) if (high.has(j) && !high.has(i)) { high.add(i); more = true; } }
      if (ids.some((i) => high.has(i) && tip[i] && P[i].kind === down)) return '谷折りの紙と山折りの紙が、手前と奥に分かれていません';
      const lift = Math.max(...P.map((pc) => pc.zStart)) - Math.min(...P.map((pc) => pc.zStart)) + 1;
      P = P.map((pc, i) => (high.has(i) ? Object.assign({}, pc, { zStart: pc.zStart + lift }) : pc));
      const zOf = (kind) => ids.filter((i) => tip[i] && P[i].kind === kind).map((i) => P[i].zStart);
      F = zOf(up); B = zOf(down);
    }
    const js = O.Layers.joints(P);
    // 手前の半分と奥の半分の境目：先の手前と奥のあいだで、紙のつながりがいちばん少ない高さ（同じなら、まん中に近い所）
    const lo = Math.max(...B), hi = Math.min(...F), zs = [...new Set(P.map((pc) => pc.zStart))].filter((z) => z >= lo && z <= hi).sort((x, y) => x - y);
    const cuts = zs.slice(1).map((z, i) => (z + zs[i]) / 2), cross = (z) => js.filter((q) => (P[q.i].zStart > z) !== (P[q.j].zStart > z)).length;
    const mid = cuts.map((z) => ({ z, n: cross(z), d: Math.abs(z - (lo + hi) / 2) })).sort((x, y) => x.n - y.n || x.d - y.d)[0].z;
    let half = P.map((pc) => (pc.zStart > mid ? 1 : -1));
    // 背は、中割り折りやかぶせ折りをくり返しても、もとの紙では1本のまっすぐな線のまま。
    // 先の手前と奥がその線の両側にきれいに分かれるなら、ほかの紙も、その線のどちら側かで手前と奥に分ける
    for (const q of js) {
      if (!tip[q.i] || !tip[q.j] || (F.includes(P[q.i].zStart) === F.includes(P[q.j].zStart))) continue;
      const [a, b] = q.seg.map((p) => affInv(P[q.i].m || ID, p));
      if (G.len(G.sub(b, a)) < 1e-3) continue;
      const side = P.map((pc) => origPoly(pc).map((p) => G.side(p, a, b) / G.len(G.sub(b, a))));
      if (side.some((v) => Math.min(...v) < -1e-4 && Math.max(...v) > 1e-4)) continue;
      const one = side.map((v) => (v.reduce((x, y) => x + y, 0) > 0 ? 1 : -1)), up = one[P.findIndex((pc, i) => tip[i] && F.includes(pc.zStart))];
      if (P.every((pc, i) => !tip[i] || (one[i] === up) === F.includes(pc.zStart))) {
        half = one.map((v) => v * up);
        // 前の手順で先が裏へ回っていると、先と胴とで手前・奥が逆になる。胴のほうに合わせる（合わせないと、動く間だけ胴の裏が見える）
        const zs2 = P.map((pc) => pc.zStart), zm = (Math.min(...zs2) + Math.max(...zs2)) / 2;
        // 高さの数字は、重なっていない紙どうしでは前後を表さないので、実際に重なっている手前と奥の紙でくらべる。重なっていなければ、番号のまん中でくらべる
        const vote = Array.from(O.Layers.overlapPairs(P)).reduce((v, [k, area]) => { const [i, j] = k.split('|').map(Number); return tip[i] || tip[j] || half[i] === half[j] ? v : v + area * half[i] * Math.sign(P[i].zStart - P[j].zStart); }, 0);
        const same = Math.abs(vote) > 1e-6 ? vote : P.reduce((v, pc, i) => v + (tip[i] ? 0 : half[i] * Math.sign(pc.zStart - zm)), 0);
        if (same < 0) half = half.map((v) => -v);
        break;
      }
    }
    const on = (seg, l) => seg.every((p) => Math.abs(G.cross(l.d, G.sub(p, l.a))) < 2e-4);
    const lineOf = (seg) => ({ a: seg[0], d: G.norm(G.sub(seg[1], seg[0])) });
    const long = (q) => G.len(G.sub(q.seg[1], q.seg[0]));
    const spine = js.filter((q) => half[q.i] !== half[q.j]).sort((x, y) => long(y) - long(x));
    // 先の背は、折り線までとどいているもの（先の中がすでに折ってあると、背はその先でも曲がっている）
    const reach = (q) => Math.min(...q.seg.map((p) => Math.abs(G.cross(G.norm(G.sub(lb, la)), G.sub(p, la))))) < 2e-3;
    const tipSpine = spine.filter((q) => tip[q.i] && tip[q.j]), top = tipSpine.find(reach) || tipSpine[0];
    if (!top) return '先の手前と奥が、背でつながっていません';
    const L0 = lineOf(top.seg), fold = { a: la, d: G.norm(G.sub(lb, la)) };
    if (spine.some((q) => tip[q.i] !== tip[q.j] && !on(q.seg, L0))) return '先の手前と奥が、背以外でつながっています';
    const meet = (x, y) => { const w = G.cross(x.d, y.d); return Math.abs(w) < 1e-6 ? null : G.add(x.a, G.mul(x.d, G.cross(G.sub(y.a, x.a), y.d) / w)); };
    const o = meet(L0, fold);
    if (!o) return '折り線が背と交わりません';
    const far = (l, from, list) => { const v = list.flatMap((i) => P[i].pts).reduce((s, p) => s + G.dot(G.sub(p, from), l.d) * 1, 0); return v < 0 ? G.mul(l.d, -1) : l.d; };
    const tips = ids.filter((i) => tip[i]), rest = ids.filter((i) => !tip[i]);
    const s = far(L0, o, tips), l = far(fold, o, tips);
    const perp = (d, list, from) => { const r = [-d[1], d[0]], v = list.flatMap((i) => P[i].pts).reduce((x, p) => x + G.dot(G.sub(p, from), r), 0); return v < 0 ? G.mul(r, -1) : r; };
    // 先のとなりから、同じ半分の中のつながりをたどる。背がほかの線へ曲がる所では、その曲がり角の折り目で止まり、次の部分へ移る
    const zone = P.map((_, i) => (tip[i] ? 'T' : null)), necks = [], lines = [L0], lineFor = { T: L0 };
    let other = spine.filter((q) => !tip[q.i] && !tip[q.j] && !on(q.seg, L0)), root = { o, b: G.mul(s, -1) }, from = o, last = 'T';
    const flood = (name, cut) => {
      const todo = [], take = (i) => { if (!zone[i]) { zone[i] = name; todo.push(i); } };
      for (const q of js) if (half[q.i] === half[q.j] && (zone[q.i] === last) !== (zone[q.j] === last)) take(zone[q.i] === last ? q.j : q.i);
      while (todo.length) {
        const i = todo.pop();
        for (const q of js) if ((q.i === i || q.j === i) && half[q.i] === half[q.j] && !(cut && on(q.seg, cut) && !q.flat)) take(q.i === i ? q.j : q.i);
      }
    };
    let away = G.mul(s, -1);
    while (other.length && !(soft != null && necks.length >= soft)) {
      const L = lines[lines.length - 1];
      // 次の背：今の背の、先と反対の端から始まるもの
      const end = [from].concat(spine.filter((q) => on(q.seg, L) && !(tip[q.i] && tip[q.j])).flatMap((q) => q.seg)).reduce((x, p) => (G.dot(G.sub(p, x), away) > 0 ? p : x));
      const next = other.map((q) => { const l = lineOf(q.seg), v = meet(L, l); return { q, l, v, d: v ? Math.min(...q.seg.map((p) => G.len(G.sub(p, end)))) : 9 }; })
        .sort((x, y) => (x.d > 2e-3) - (y.d > 2e-3) || long(y.q) - long(x.q))[0];
      if (!next.v || lines.length > 6) return '背の曲がり方をたどれません';
      const L1 = next.l, v = next.v, name = 'N' + lines.length;
      const cand = [G.norm(G.add(L.d, L1.d)), G.norm(G.sub(L.d, L1.d))].map((d) => ({ a: v, d }));
      const score = (x) => js.filter((q) => half[q.i] === half[q.j] && !q.flat && !tip[q.i] && !tip[q.j] && on(q.seg, x)).reduce((w, q) => w + long(q), 0);
      const cut = cand.sort((x, y) => score(y) - score(x))[0];
      if (!score(cut)) return '背の曲がり角に、折り目がありません';
      const segs = js.filter((q) => half[q.i] === half[q.j] && on(q.seg, cut)).flatMap((q) => q.seg), w = segs.reduce((x, p) => x + G.dot(G.sub(p, v), cut.d), 0);
      const mine = other.filter((q) => on(q.seg, L1)), along = mine.flatMap((q) => q.seg).reduce((x, p) => x + G.dot(G.sub(p, v), L1.d), 0);
      flood(name, cut);
      necks.unshift({ name, o: v, l: w < 0 ? G.mul(cut.d, -1) : cut.d, s: G.norm(G.sub(from, v)) });
      root = { o: v, b: along < 0 ? G.mul(L1.d, -1) : L1.d };
      away = root.b;
      lineFor[name] = L; lines.push(L1); from = v; last = name;
      other = other.filter((q) => !on(q.seg, L1));
    }
    lineFor.R = lines[lines.length - 1];
    // 先の中の折り目（前の手順の中割り折りなど）：そこから先は、折り目を通して先といっしょに開く
    const outs = [];
    let beyond = tipSpine.filter((q) => !on(q.seg, L0)), Lt = L0;
    for (let prev = 'T'; beyond.length; prev = outs[outs.length - 1].name) {
      const next = beyond.map((q) => { const l = lineOf(q.seg), v = meet(Lt, l); return { q, l, v, d: v ? Math.min(...q.seg.map((p) => G.len(G.sub(p, v)))) : 9 }; })
        .sort((x, y) => (x.d > 2e-3) - (y.d > 2e-3) || long(y.q) - long(x.q))[0];
      if (!next.v || outs.length > 4) return '先の背の曲がり方をたどれません';
      const v = next.v, name = 'X' + (outs.length + 1), inT = (i) => zone[i] === prev;
      const score = (x) => js.filter((q) => half[q.i] === half[q.j] && !q.flat && inT(q.i) && inT(q.j) && on(q.seg, x)).reduce((w, q) => w + long(q), 0);
      const cut = [G.norm(G.add(Lt.d, next.l.d)), G.norm(G.sub(Lt.d, next.l.d))].map((d) => ({ a: v, d })).sort((x, y) => score(y) - score(x))[0];
      if (!score(cut)) return '先の背の曲がり角に、折り目がありません';
      // 根元の側（折り線・前の折り目にとどく紙）から、この折り目をこえずに届く紙を残し、あとを次の部分にする
      const base = outs.length ? outs[outs.length - 1].cut : fold;
      const keep = new Set(js.filter((q) => half[q.i] === half[q.j] && inT(q.i) !== inT(q.j) && on(q.seg, base)).map((q) => (inT(q.i) ? q.i : q.j)));
      const near2 = spread(js.filter((q) => half[q.i] === half[q.j] && inT(q.i) && inT(q.j)), [...keep], (q) => q.flat || !on(q.seg, cut));
      ids.forEach((i) => { if (inT(i) && !near2.has(i)) zone[i] = name; });
      const pts = ids.filter((i) => zone[i] === name).flatMap((i) => P[i].pts), sum = (d) => pts.reduce((x, p) => x + G.dot(G.sub(p, v), d), 0);
      if (!pts.length) return '先の中の折り目で、紙が分かれません';
      const dirTo = (d) => (sum(d) < 0 ? G.mul(d, -1) : d);
      outs.push({ name, o: v, l: dirTo(cut.d), s: dirTo(next.l.d), cut });
      lineFor[prev] = Lt; Lt = next.l; lineFor[name] = Lt;
      beyond = beyond.filter((q) => !on(q.seg, Lt));
    }
    if (tipSpine.some((q) => !on(q.seg, lineFor[zone[q.i]]))) return '先の手前と奥が、背以外でつながっています';
    ids.forEach((i) => { if (!zone[i]) zone[i] = 'R'; });
    if (spine.some((q) => !tip[q.i] && !tip[q.j] && !(soft != null && zone[q.i] === 'R') && !on(q.seg, lineFor[zone[q.i]]))) return '手前と奥が、背以外でつながっています';
    root.r = perp(root.b, ids.filter((i) => zone[i] === 'R'), root.o);
    if (soft != null) {
      // 背から離れた頂点のうち、折る所の近くのものだけを開く。近い組と遠い組の境は、背にそっていちばん間のあいた所
      if (necks.length < soft || !other.length) return '近くだけを開く形ではありません';
      const far2 = [...new Set(ids.filter((i) => zone[i] === 'R').flatMap((i) => P[i].pts).map((p) => G.sub(p, root.o)).filter((d) => Math.abs(G.dot(d, root.r)) > 1e-4).map((d) => +G.dot(d, root.b).toFixed(6)))].sort((x, y) => x - y);
      // 折り線がななめで、組の間に背の折れる点（0）がはさまるときは、先の側を開き、胴の側を閉じておく
      const at = far2.slice(1).map((v, i) => [far2[i], v].sort((x, y) => (x * y < 0 ? x - y : Math.abs(x) - Math.abs(y)))).filter(([x]) => Math.abs(x) < 0.1).sort((x, y) => Math.abs(y[1] - y[0]) - Math.abs(x[1] - x[0]))[0];
      // 開き方を少しずつ小さくする長さがないとき（すぐそばに、前に折った角があるなど）は、付け根で、折り線の上だけを開く
      // 開く範囲に、曲がった背（手前と奥がつながる所）が入ると、そこで紙が離れてしまうので、そのときも折り線の上だけを開く
      const torn2 = at && spine.some((q) => zone[q.i] === 'R' && zone[q.j] === 'R' && q.seg.some((p) => { const d = G.sub(p, root.o); return Math.abs(G.dot(d, root.r)) > 0.01 && (at[1] - G.dot(d, root.b)) / (at[1] - at[0]) > 0.01; }));
      const tight = step.wrap === 'near' || !at || torn2 || Math.abs(at[1] - at[0]) < 0.05;
      if (tight && soft) return '近くだけを開ける長さがありません';
      root.soft = tight ? [0, 1] : at;
      // 開き方（0〜1）。折り線がななめで、背の折れる点より先の側までもどるときは、折り線の上の点だけを開く（首がすぐ胴につながる形で、しっぽなどを開かないように）
      const reachL = Math.max(...tips.flatMap((i) => P[i].pts).filter((p) => Math.abs(G.cross(l, G.sub(p, o))) < 1e-5).map((p) => G.dot(G.sub(p, o), l)));
      root.only = tight || (at[0] < 0 && at[1] > 0);
      // 開くのは折り線の上の点なので、開く向きは、折り線のある側で決める（胴が背の反対側にあると、手前と奥が逆になる）
      if (root.only && G.dot(root.r, l) < -1e-9) root.r = G.mul(root.r, -1);
      root.near = root.only
        ? (p) => { const d = G.sub(p, o), v = G.dot(d, l); return Math.abs(G.cross(l, d)) < 1e-5 && v > -1e-6 && v < reachL + 1e-6 ? 1 : 0; }
        : (p) => Math.max(0, Math.min(1, (at[1] - G.dot(G.sub(p, root.o), root.b)) / (at[1] - at[0])));
      // 手前の半分と奥の半分の境の高さ（開く所の紙で見る）
      const base = at ? at[0] : 0;
      const near2 = (h) => ids.filter((i) => zone[i] === 'R' && half[i] === h && P[i].pts.some((p) => Math.abs(G.dot(G.sub(p, root.o), root.b) - base) < 1e-3 && Math.abs(G.dot(G.sub(p, root.o), root.r)) > 1e-4)).map((i) => P[i].zStart);
      const hi = near2(1), lo = near2(-1), all = (h) => ids.filter((i) => zone[i] === 'R' && half[i] === h).map((i) => P[i].zStart);
      root.mid = (Math.min(...(hi.length ? hi : all(1))) + Math.max(...(lo.length ? lo : all(-1)))) / 2;
    }
    return { js, half, zone, o, s, l, r: perp(s, tips, o), necks, outs, root, inside };
  }

  function reverseParams(t) {
    if (t <= 0.5) return [(Math.PI / 2) * ease(2 * t), false];
    return [(Math.PI / 2) * (1 - ease(2 * t - 1)), true];
  }

  // 開く角度 a、反転前（flipped=false）/後 での各面の位置
  function reversePoseA(cstep, a, flipped) {
    const R3 = O.Rigid, k = cstep.kin, V = R3.V;
    const RF = R3.axisRot(k.b, k.sigma * a), RB = R3.axisRot(k.b, -k.sigma * a);
    // 先の背の向き s：反転前は背の向きのまま、反転後は tan(θ/2) = Lr·cos a / cc
    const th = flipped ? 2 * Math.atan2(k.Lr * Math.cos(a), k.cc) : 0;
    const s = V.add(V.mul(k.s0, Math.cos(th)), V.mul(k.r, Math.sin(th)));
    const T = {
      ground: { R: R3.IDENT, c: k.P },
      F: { R: RF, c: k.P },
      B: { R: RB, c: k.P },
      TF: { R: R3.frameRot(k.l0, k.s0, R3.matVec(RF, k.l0), s), c: k.P },
      TB: { R: R3.frameRot(k.l0, k.s0, R3.matVec(RB, k.l0), s), c: k.P },
    };
    return cstep.pieces.map((pc) => {
      const tr = T[pc.plate];
      // 反転する前の先は、付いている半分と同じ板として動く（裏返って見えるときの前後も、板ごと逆になる）
      return { id: pc.id, pc, T: tr, R: tr.R, with: !flipped && pc.isTip && T['T' + pc.plate.slice(1)] ? pc.plate.slice(1) : undefined, p3: pc.pts.map((p) => R3.applyT(tr, p)) };
    });
  }

  // ---- collapse（折りすじに沿って畳む）--------------------------------------
  // 1. 折りすじの線分で面を切る（面を横切る部分が線分の中に収まるときだけ）
  // 2. 動かさない面から、となりの面へたどる。折りすじをまたぐたびに、その線での鏡映を足す
  //    （同じ面に別の道で着いて位置が食い違えば、その折りすじでは平らに畳めない）
  // 3. 重なり順：谷折りをまたぐと上、山折りをまたぐと下（裏返っている面から見ると逆）
  // 動きは、左右対称な形（水風船の基本形・正方基本形）なら剛体として立体で動かす（collapseKin）。
  // それ以外は、つながった点が離れないように、各点を始め→終わりへまっすぐ動かす（morph）
  // 手で付けた折りすじが、畳む線とほんの少しずれていると、細い切れ端ができて畳めない。
  // ずれた折りすじのある1枚を、いったん切れ目のない形に戻し、ずれた折りすじ以外で切り直す
  function tidyCreases(facets, creases) {
    const js = joints(facets).filter((q) => q.flat);
    const off = (c, p) => Math.abs(G.cross(c.d, G.sub(p, c.a)));
    const span = (c, p) => { const t = G.dot(G.sub(p, c.a), c.d); return t > -0.04 && t < c.L + 0.04; };
    const close = (seg) => creases.some((c) => seg.every((p) => off(c, p) < 0.04 && span(c, p)) &&
      Math.abs(G.cross(c.d, G.norm(G.sub(seg[1], seg[0])))) < 0.07);
    const exact = (seg) => creases.some((c) => seg.every((p) => off(c, p) < 1e-7));
    const done = new Set(), out = [];
    facets.forEach((f, i) => {
      if (done.has(i)) return;
      const ids = Array.from(spread(js, [i], () => true)).sort((a, b) => a - b);
      ids.forEach((k) => done.add(k));
      const mine = js.filter((q) => ids.includes(q.i));
      const keep = () => ids.forEach((k) => out.push(facets[k]));
      if (!mine.some((q) => close(q.seg) && !exact(q.seg))) return keep();
      const named = (g) => JSON.stringify(g.tags.filter((t) => t[0] !== '~')), tags = named(f);
      if (ids.some((k) => facets[k].z !== f.z || named(facets[k]) !== tags)) return keep();
      const allTags = Array.from(new Set(ids.flatMap((k) => facets[k].tags)));
      // 1枚の形（へこみのある形は、元のまま）
      const P = [].concat(...ids.map((k) => facets[k].pts)).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
      const half = (list) => {
        const h = [];
        for (const p of list) {
          while (h.length > 1 && G.cross(G.sub(h[h.length - 1], h[h.length - 2]), G.sub(p, h[h.length - 1])) <= 1e-9) h.pop();
          h.push(p);
        }
        h.pop();
        return h;
      };
      const pts = half(P).concat(half(P.slice().reverse()));
      const sum = ids.reduce((t, k) => t + Math.abs(G.area(facets[k].pts)), 0);
      if (Math.abs(Math.abs(G.area(pts)) - sum) > 1e-5) return keep();
      let parts = [Object.assign(clone(f), { pts, tags: allTags })];
      const longFirst = mine.slice().sort((x, y) => G.len(G.sub(y.seg[1], y.seg[0])) - G.len(G.sub(x.seg[1], x.seg[0])));
      for (const { seg } of longFirst) {
        if (close(seg) || G.len(G.sub(seg[1], seg[0])) < 2e-3) continue;
        const L = G.len(G.sub(seg[1], seg[0])), d = G.norm(G.sub(seg[1], seg[0]));
        // 折りすじは面ごとに分かれているので、同じ直線の上の続きもまとめて見る
        const line = mine.filter((q) => q.seg.every((p) => Math.abs(G.cross(d, G.sub(p, seg[0]))) < 1e-6));
        const ts = [].concat(...line.map((q) => q.seg.map((p) => G.dot(G.sub(p, seg[0]), d))));
        const lo = Math.min(0, ...ts) - 1e-6, hi = Math.max(L, ...ts) + 1e-6;
        parts = parts.flatMap((g) => {
          const { mv, st } = halves(g, seg[0], seg[1], 1);
          if (!mv || !st) return [g];
          const cut = mv.pts.filter((p) => Math.abs(G.cross(d, G.sub(p, seg[0]))) < 1e-6);
          return cut.length >= 2 && cut.every((p) => { const t = G.dot(G.sub(p, seg[0]), d); return t > lo && t < hi; }) ? [mv, st] : [g];
        });
      }
      out.push(...parts);
    });
    return out;
  }

  // 紙の中の点に、折りすじが奇数本（3本など）しか集まっていないと、平らに畳めない。
  // 実際の紙では、足りない1本は折りながら自然にできるので、その線を足してから畳む。
  // 足す線の向きは、まわりの角を1つおきに足すと 180° になる向き（候補はふつう3つ）。
  // 線は、その点から紙のふちまで引く。山・谷は、山と谷の本数の差が2になるほう。
  // 候補の組み合わせを、短い線から順に試し、畳めた最初のものを使う。足した線も、図に折りすじとして出す
  function compileCollapse(facets, step) {
    const given = (step.creases || []).filter((c) => c.line);
    const covered = (p) => facets.some((f) => contains(f.pts, p));
    const inside = (p) => Array.from({ length: 16 }, (_, k) => k * Math.PI / 8).every((t) => covered([p[0] + 1e-4 * Math.cos(t), p[1] + 1e-4 * Math.sin(t)]));
    const nearP = (p, q) => G.len(G.sub(p, q)) < 1e-6;
    const verts = [];
    for (const c of given) for (const p of c.line) if (!verts.some((q) => nearP(p, q))) verts.push(p);
    const ang = (v) => (Math.atan2(v[1], v[0]) + 2 * Math.PI) % (2 * Math.PI);
    const choices = [];
    for (const V of verts) {
      if (!inside(V)) continue;
      const rays = [];
      for (const c of given) {
        const [a, b] = c.line, d = G.sub(b, a), L = G.len(d);
        const u = G.dot(G.sub(V, a), d) / (L * L), off = Math.abs(G.cross(G.mul(d, 1 / L), G.sub(V, a)));
        if (off > 1e-6 || u < -1e-6 || u > 1 + 1e-6) continue;
        if (u > 1e-6) rays.push({ t: ang(G.sub(a, V)), kind: c.kind || 'valley' });
        if (u < 1 - 1e-6) rays.push({ t: ang(G.sub(b, V)), kind: c.kind || 'valley' });
      }
      if (rays.length % 2 === 0) continue;
      rays.sort((x, y) => x.t - y.t);
      const n = rays.length, sec = rays.map((r, i) => ((rays[(i + 1) % n].t - r.t) + 2 * Math.PI) % (2 * Math.PI) || 2 * Math.PI);
      const m = rays.filter((r) => r.kind === 'mountain').length, kind = Math.abs(m + 1 - (n - m)) === 2 ? 'mountain' : 'valley';
      const opts = [];
      for (let k = 0; k < n; k++) {
        // 区間 k を x と sec[k]−x に分けたときの、1つおきの角の和（x について1次）
        const alt = (x) => { const s2 = sec.slice(0, k).concat([x, sec[k] - x], sec.slice(k + 1)); return s2.filter((_, i) => i % 2 === 0).reduce((p, q) => p + q, 0); };
        const f0 = alt(0), f1 = alt(sec[k]);
        if (Math.abs(f1 - f0) < 1e-12) continue;
        const x = (Math.PI - f0) / (f1 - f0) * sec[k];
        if (x < 1e-3 || x > sec[k] - 1e-3) continue;
        const t = rays[k].t + x, d = [Math.cos(t), Math.sin(t)];
        // 紙のふちまで延ばす
        let lo = 0, hi = 1e-3;
        while (hi < 3 && covered(G.add(V, G.mul(d, hi)))) { lo = hi; hi += 2e-3; }
        for (let i = 0; i < 40; i++) { const mid = (lo + hi) / 2; if (covered(G.add(V, G.mul(d, mid)))) lo = mid; else hi = mid; }
        if (lo < 1e-3) continue;
        opts.push({ line: [V, G.add(V, G.mul(d, lo))], kind, auto: true });
      }
      // 短い線から試す（自然にできる折りすじは、近くのふちで止まる）
      if (opts.length) choices.push(opts.sort((p, q) => G.len(G.sub(p.line[1], V)) - G.len(G.sub(q.line[1], V))));
    }
    if (!choices.length || choices.length > 4) return collapseCore(facets, step);
    let first = null;
    const pick = (i, acc) => {
      if (i === choices.length) {
        try { return collapseCore(facets, Object.assign({}, step, { creases: given.concat(acc) })); } catch (e) { first = first || e; return null; }
      }
      for (const o of choices[i]) { const r = pick(i + 1, acc.concat([o])); if (r) return r; }
      return null;
    };
    // 足さなくても畳めるなら、足さない
    try { return collapseCore(facets, step); } catch (e) { first = e; }
    const r = pick(0, []);
    if (r) return r;
    throw first;
  }
  function collapseCore(facets, step) {
    const creases = (step.creases || []).map((c) => {
      const [a, b] = c.line;
      const L = G.len(G.sub(b, a));
      if (L < 1e-9) throw new Error('畳む：折りすじの長さが 0 です');
      return { a, b, L, d: G.mul(G.sub(b, a), 1 / L), kind: c.kind || 'valley' };
    });
    if (!creases.length) throw new Error('畳む：折りすじがありません');
    const along = (c, p) => G.dot(G.sub(p, c.a), c.d) / c.L;            // 線分の上での位置（0〜1）
    const onLine = (c, p) => Math.abs(G.cross(c.d, G.sub(p, c.a))) < 1e-6;
    const onSeg = (c, p) => onLine(c, p) && along(c, p) > -1e-6 && along(c, p) < 1 + 1e-6;
    const joinsAlong = (js, i, c) => js.some((q) => (q.i === i || q.j === i) && q.seg.every((p) => onSeg(c, p)));

    const tips = tipFold(creases, step.fixed);
    const base = tidyCreases(facets, creases).map(clone);
    // 同じ直線の上で続いている折りすじ（まん中は谷、その先は山、など）は、つなげて切る
    const spans = creases.map((c) => {
      const r = [0, c.L];
      for (let more = true; more;) {
        more = false;
        for (const e of creases) {
          if (!onLine(c, e.a) || !onLine(c, e.b)) continue;
          const u = [e.a, e.b].map((p) => G.dot(G.sub(p, c.a), c.d)), lo = Math.min(...u), hi = Math.max(...u);
          if (hi < r[0] - 1e-6 || lo > r[1] + 1e-6 || (lo > r[0] - 1e-9 && hi < r[1] + 1e-9)) continue;
          r[0] = Math.min(r[0], lo); r[1] = Math.max(r[1], hi); more = true;
        }
      }
      return r;
    });
    const inSpan = (c, k, p) => { const u = G.dot(G.sub(p, c.a), c.d); return u > spans[k][0] - 1e-6 && u < spans[k][1] + 1e-6; };
    // skip: 折らずに残す面と折りすじの組（'面の番号|折りすじの番号'）
    const split = (skip) => {
      let list = base.map((f, src) => ({ f, src }));
      creases.forEach((c, k) => {
        list = list.flatMap(({ f, src }) => {
          if (skip.has(src + '|' + k)) return [{ f, src }];
          const { mv, st } = halves(f, c.a, c.b, 1);
          // 切り口（線の上にある頂点）が、線分の中に収まるか
          const cut = mv && st ? mv.pts.filter((p) => onLine(c, p)) : [];
          return cut.length >= 2 && cut.every((p) => inSpan(c, k, p)) ? [{ f: mv, src }, { f: st, src }] : [{ f, src }];
        });
      });
      return list;
    };
    const skip = new Set();
    let parts = split(skip);
    // 斜めの折りすじ k の、外側にあるか
    const outer = (f, k) => { const c = creases[k], g = G.centroid(f.pts), w = tips.wings.find((q) => q.rays.P === k || q.rays.N === k); return G.side(g, c.a, c.b) * G.side(G.add(w.at, w.out), c.a, c.b) > 0; };
    if (step.full && tips) {
      // 外側の紙のうち、角 L につながっていないもの（手前に重なった小さな四角など）は、折らずに残す
      const fs = parts.map((x) => x.f), js = joints(fs).filter((q) => G.len(G.sub(q.seg[1], q.seg[0])) > 2e-3);
      for (const w of tips.wings) for (const s of ['P', 'N']) {
        const k = w.rays[s], c = creases[k], mid = G.lerp(c.a, c.b, 0.5), half = Math.sign(G.side(mid, creases[tips.axis].a, creases[tips.axis].b));
        const here = fs.map((f) => Math.sign(G.side(G.centroid(f.pts), creases[tips.axis].a, creases[tips.axis].b)) === half && outer(f, k));
        const link = js.filter((q) => here[q.i] && here[q.j] && !q.seg.every((p) => onSeg(c, p)));
        const hold = spread(link, fs.map((f, i) => i).filter((i) => here[i] && fs[i].pts.some((p) => near(p, w.at))), () => true);
        // この角の側にある紙だけ（反対の角の先は、向こうの折りすじで決める）
        fs.forEach((f, i) => { if (here[i] && !hold.has(i) && joinsAlong(js, i, c)) skip.add(parts[i].src + '|' + k); });
      }
      if (skip.size) parts = split(skip);
    }
    // 座標の誤差でできた、面積がほぼ 0 の細い切れはしは捨てる（ちがう折り線をまたいでつながり、畳めないと判定してしまうので）
    parts = parts.filter((x) => Math.abs(G.area(x.f.pts)) > 1e-6);
    const work = parts.map((x) => x.f);

    // となりどうし（元の紙で辺を共有し、今もその辺が重なっている）と、その辺がどの折りすじの上か
    const out = (i, k) => !skip.has(parts[i].src + '|' + k) && outer(work[i], k);
    const n = work.length;
    const adj = work.map(() => []);
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      for (const [o1, o2] of sharedSegs(work[i], work[j])) {
        const c1 = aff(work[i].m || ID, o1), c2 = aff(work[i].m || ID, o2);
        if (!near(c1, aff(work[j].m || ID, o1)) || !near(c2, aff(work[j].m || ID, o2))) continue;
        const ci = creases.findIndex((c, k) => onSeg(c, c1) && onSeg(c, c2) && (!tips || !tips.rays.includes(k) || out(i, k) !== out(j, k)));
        // 折りすじの交点の近くの、ごく短い辺は、つながりとして数えない
        if (ci < 0 && G.len(G.sub(c2, c1)) < 2e-3) continue;
        adj[i].push({ j, ci });
        adj[j].push({ j: i, ci });
        break;
      }
    }

    const fixed = step.fixed;
    if (!fixed) throw new Error('畳む：動かさない部分の点がありません');
    const start = work.map((f, i) => i).filter((i) => contains(work[i].pts, fixed));
    if (!start.length) throw new Error('畳む：動かさない部分の点が、紙の上にありません');
    const ops = new Array(n).fill(null), h = new Array(n).fill(0);
    const queue = [];
    const plate = new Array(n).fill('P');
    for (const i of start) { ops[i] = []; queue.push(i); }
    const endOf = (i, o) => work[i].pts.map((p) => applyOps(p, o, 1));
    while (queue.length) {
      const i = queue.shift();
      const flipped = reflectCount(ops[i]) % 2 === 1;
      for (const { j, ci } of adj[i]) {
        const c = ci >= 0 ? creases[ci] : null;
        // 同じ折りすじを行って戻る道では、写しが打ち消し合う
        const o = !c ? ops[i] : tips && ops[i][0] && ops[i][0].a === c.a && ops[i][0].b === c.b ? ops[i].slice(1) : [{ type: 'reflect', a: c.a, b: c.b }].concat(ops[i]);
        if (ops[j]) {
          const A = endOf(j, ops[j]), B = endOf(j, o);
          if (A.some((p, k) => !near(p, B[k]) && G.len(G.sub(p, B[k])) > 1e-5)) {
            throw new Error('この折りすじの組み合わせでは、平らに畳めません（折りすじや山・谷を見直してください）');
          }
          continue;
        }
        ops[j] = o;
        if (tips) plate[j] = tips.cross(plate[i], ci);
        h[j] = h[i] + (c ? (c.kind === 'mountain' ? -1 : 1) * (flipped ? -1 : 1) : 0);
        queue.push(j);
      }
    }

    // 先を外へかぶせながら半分に折るとき：動く半分が上、先は両方の紙を外からはさむ
    if (tips) plate.forEach((p, i) => { h[i] = tips.up * (p === 'P' ? 0 : p === 'N' ? 1 : p.endsWith('P') ? -1 : 2); });

    const pieces = work.map((f, i) => ({
      pts: f.pts, face: f.face, tags: f.tags, m: f.m, zStart: f.z,
      // 裏返る面どうしは、重なりが逆になる
      zEnd: h[i] * (n + 1) + (ops[i] && reflectCount(ops[i]) % 2 ? -f.z : f.z),
      ops: ops[i] || [], moved: !!(ops[i] && ops[i].length), kind: null,
    }));
    if (step.tag) for (const pc of pieces) if (pc.moved) pc.tags = pc.tags.concat([step.tag]);
    const guides = creases.map((c) => ({ type: 'line', seg: [c.a, c.b], kind: c.kind, mode: 'fold', arrow: null }));
    const cstep = { type: 'collapse', pieces, post: finish(pieces), guides, morph: true };
    if (tips) {
      pieces.forEach((pc, i) => { pc.id = i; pc.plate = plate[i]; pc.moved = plate[i] !== 'P'; });
      cstep.kin = tips;
      cstep.tipFold = true;
      cstep.endRanked = true;
      cstep.adjSet = new Set();
      adj.forEach((list, i) => list.forEach(({ j }) => { if (i < j) cstep.adjSet.add(i + '|' + j); }));
      const off = tipPose(cstep, Math.PI * (1 - 1e-6)).some((it, i) => it.p3.some((p, k) => {
        const q = applyOps(pieces[i].pts[k], pieces[i].ops, 1);
        return Math.hypot(p[0] - q[0], p[1] - q[1], p[2]) > 1e-3;
      }));
      if (off) throw new Error('この折りすじの組み合わせでは、平らに畳めません（折りすじや山・谷を見直してください）');
      // 矢印：折り上げる側のふちのまん中と、左右の先
      const ax = creases[tips.axis], d = (p) => Math.abs(G.side(p, ax.a, ax.b));
      const pts = pieces.filter((pc) => pc.plate === 'N').flatMap((pc) => pc.pts), mx = Math.max(...pts.map(d));
      const e = pts.filter((p) => d(p) > mx - 1e-6).sort((u, v) => G.dot(G.sub(u, v), ax.d));
      const from = G.lerp(e[0], e[e.length - 1], 0.5);
      guides[tips.axis].arrow = [from, G.reflect(from, ax.a, ax.b)];
      for (const w of tips.wings) {
        const r = creases[w.rays.P], far = pieces.filter((pc) => pc.plate === w.name + 'P').flatMap((pc) => pc.pts)
          .reduce((m, p) => (G.dot(G.sub(p, w.at), w.out) > G.dot(G.sub(m, w.at), w.out) ? p : m));
        guides.push({ type: 'line', seg: null, kind: 'valley', mode: 'fold', arrow: [far, G.reflect(far, r.a, r.b)] });
      }
      return cstep;
    }
    const rise = (i) => Math.sign(h[i] - h[start[0]]);
    const kin = collapseKin(creases, work, fixed, rise) || petalKin(creases, pieces, fixed);
    if (kin) {
      pieces.forEach((pc, i) => { pc.id = i; pc.plate = kin.plateOf ? kin.plateOf(pc) : 'S' + kin.sectorOf(G.centroid(pc.pts)); });
      // 重なり順：先（T）＞ 先の裏へ折りこまれる紙（Y）＞ 内側へ入った左右の紙（X）＞ 本体
      if (kin.two) {
        // 内側へ入った左右の紙（X）は、折り返したつなぎ目の紙のすぐ上に入り、その上に重なっている紙（角の小さい三角など）の下にもぐる
        const isX = (i) => /^SX/.test(pieces[i].plate);
        let base = -Infinity, lo = Infinity;
        pieces.forEach((pc, i) => {
          if (!isX(i)) return;
          lo = Math.min(lo, pc.zEnd);
          for (const { j } of adj[i]) if (pieces[j].plate === 'SF') base = Math.max(base, pieces[j].zStart);
        });
        if (base > -Infinity) pieces.forEach((pc, i) => { if (isX(i)) pc.zEnd = base + 0.5 + 0.4 * (pc.zEnd - lo) / (2 * n + 2); });
        else for (const pc of pieces) if (/^SX/.test(pc.plate)) pc.zEnd -= (n + 1) / 2;
        // 先（T）の裏へ折りこまれる紙（Y）は、先のすぐ下に入る（本体の下へ回りこむと、先とのつなぎ目で紙が交差する）
        const ti = pieces.findIndex((pc) => pc.plate === 'ST'), hT = ti < 0 ? 0 : h[ti], sg = Math.sign(hT) || 1;
        pieces.forEach((pc, i) => { if (/^SY/.test(pc.plate)) pc.zEnd += (hT - h[i]) * (n + 1) - sg * (n + 1) / 4; });
        cstep.post = finish(pieces);
      }
      cstep.kin = kin;
      // 畳み終わりが、平らに畳んだ形と合うことを確かめてから使う
      const end = collapsePose(cstep, Math.PI * (1 - 1e-5));
      const fits = end.every((it, i) => it.p3.every((p, k) => {
        const q = applyOps(pieces[i].pts[k], pieces[i].ops, 1);
        return Math.hypot(p[0] - q[0], p[1] - q[1], p[2]) < 1e-3;
      }));
      if (fits) {
        cstep.endRanked = true;
        cstep.adjSet = new Set();
        adj.forEach((list, i) => list.forEach(({ j }) => { if (i < j) cstep.adjSet.add(i + '|' + j); }));
      } else delete cstep.kin;
    }
    return cstep;
  }

  // 左右の先を外へかぶせながら半分に折る形（はかまの足など）か。ちがえば null
  //   まん中の折りすじ1本（axis）と、その端 L ごとに、左右対称な斜めの折りすじ2本（内向きに θ）と、外へのびる折りすじ1本
  //   板は、動かない半分 P・折り上げる半分 N・先 W0P など（L の番号と、どちらの半分の側か）。先の2枚は、斜めの折りすじの外側ぜんぶ
  function tipFold(creases, fixed) {
    if (!fixed) return null;
    const R3 = O.Rigid, V = R3.V, p3 = (v) => [v[0], v[1], 0], same = (p, q) => G.len(G.sub(p, q)) < 1e-5;
    for (let k = 0; k < creases.length; k++) {
      const ax = creases[k], wings = [], used = new Set([k]), own = Math.sign(G.side(fixed, ax.a, ax.b));
      if (!own) continue;
      for (const [L, far] of [[ax.a, ax.b], [ax.b, ax.a]]) {
        const ex = G.norm(G.sub(far, L)), at = [];
        creases.forEach((c, i) => { if (i !== k) for (const [p, q] of [[c.a, c.b], [c.b, c.a]]) if (same(p, L)) at.push({ i, q, d: G.norm(G.sub(q, p)) }); });
        if (!at.length) continue;
        const out = at.find((r) => G.dot(r.d, ex) < -1 + 1e-9), rays = at.filter((r) => r !== out);
        if (at.length !== 3 || !out) { wings.length = 0; break; }
        const P = rays.find((r) => Math.sign(G.side(r.q, ax.a, ax.b)) === own), N = rays.find((r) => Math.sign(G.side(r.q, ax.a, ax.b)) === -own);
        const cos = P && G.dot(P.d, ex);
        if (!P || !N || cos < 0.05 || cos > 0.99 || Math.abs(cos - G.dot(N.d, ex)) > 1e-5) { wings.length = 0; break; }
        at.forEach((r) => used.add(r.i));
        wings.push({ name: 'W' + wings.length, at: L, out: out.d, L: p3(L), ex: p3(ex), ray: { P: p3(P.d), N: p3(N.d) }, cos, rays: { P: P.i, N: N.i }, tip: out.i });
      }
      if (!wings.length || used.size !== creases.length) continue;
      // 紙の形から、先はまん中の折りすじと逆向きにしか折れないので、そろえておく
      const up = ax.kind === 'mountain' ? -1 : 1;
      creases.forEach((c, i) => { if (i !== k) c.kind = up > 0 ? 'mountain' : 'valley'; });
      const dir = p3(ax.d), w = wings[0];
      const spin = (Math.sign(R3.matVec(R3.axisRot(dir, 0.1), w.ray.N)[2]) || 1) * up;   // N が起き上がる回転の向き
      const cross = (p, ci) => {
        if (ci === k) return p === 'P' ? 'N' : p === 'N' ? 'P' : p;
        for (const q of wings) {
          if (ci === q.tip) return p.endsWith('P') ? q.name + 'N' : q.name + 'P';
          for (const s of ['P', 'N']) if (ci === q.rays[s]) return p === s ? q.name + s : s;
        }
        return p;
      };
      return { axis: k, rays: wings.flatMap((q) => [q.rays.P, q.rays.N]), wings, up, spin, dir, a: p3(ax.a), cross };
    }
    return null;
  }
  // 半分が θ 起き上がったときの位置（θ = π で折り終わり）。先は、斜めの折りすじ2本との角度が変わらない向きへ回る
  function tipPose(cstep, theta) {
    const R3 = O.Rigid, V = R3.V, kin = cstep.kin, T = {};
    // まず両方の半分を θ/2 ずつ起こした左右対称な形で求め、P が紙の面にとどまるように戻す
    const half = theta / 2, back = R3.axisRot(kin.dir, kin.spin * half), z = [0, 0, kin.up];
    const put = (R, c) => ({ R: R3.matMul(back, R), c });
    const H = { P: R3.axisRot(kin.dir, -kin.spin * half), N: R3.axisRot(kin.dir, kin.spin * half) };
    T.P = put(H.P, kin.a);
    T.N = put(H.N, kin.a);
    for (const w of kin.wings) {
      const s = Math.sqrt(1 - w.cos * w.cos) * Math.sin(half);
      const phi = -2 * Math.atan2(w.cos, s), tip = V.add(V.mul(w.ex, Math.cos(phi)), V.mul(z, Math.sin(phi))), out = V.mul(w.ex, -1);
      for (const h of ['P', 'N']) T[w.name + h] = put(R3.frameRot(w.ray[h], out, R3.matVec(H[h], w.ray[h]), tip), w.L);
    }
    return cstep.pieces.map((pc) => { const tr = T[pc.plate]; return { id: pc.id, pc, T: tr, R: tr.R, p3: pc.pts.map((p) => R3.applyT(tr, p)) }; });
  }

  // 1点 V で交わる3本の直線のうち、1本（m）だけ折り方が逆で、残りの2本が m について鏡写しのとき、
  // 動かない面の向かい側の面を、m を軸に手前へ起こして倒す。左右の面は、その間へ折りこまれる。
  // 6本の折りすじにはさまれた面（sector）は、重なった層ごと、それぞれ1つの剛体として動く
  function collapseKin(creases, work, fixed, rise) {
    const meet = (c, e) => { const den = G.cross(c.d, e.d); return Math.abs(den) < 1e-6 ? null : G.add(c.a, G.mul(c.d, G.cross(G.sub(e.a, c.a), e.d) / den)); };
    let P = null;
    for (const e of creases) if (!P) P = meet(creases[0], e);
    if (!P || creases.some((c) => Math.abs(G.cross(c.d, G.sub(P, c.a))) > 1e-5)) return null;
    const rays = [];
    for (const c of creases) for (const e of [c.a, c.b]) {
      const v = G.sub(e, P);
      if (G.len(v) < 1e-5) continue;
      const a = Math.atan2(v[1], v[0]);
      if (!rays.some((r) => Math.abs(r.a - a) < 1e-5)) rays.push({ a, d: G.norm(v), kind: c.kind });
    }
    if (rays.length !== 6) return null;
    rays.sort((x, y) => x.a - y.a);
    if ([0, 1, 2].some((i) => G.len(G.add(rays[i].d, rays[i + 3].d)) > 1e-4 || rays[i].kind !== rays[i + 3].kind)) return null;
    const k = [0, 1, 2].find((i) => rays[i].kind !== rays[(i + 1) % 3].kind && rays[i].kind !== rays[(i + 2) % 3].kind);
    if (k == null) return null;
    // r[0], r[3] が m。面 i は r[i] と r[i+1] の間：1 と 4 が広い面、0・5 と 2・3 が左右の面
    const r = rays.map((_, i) => rays[(k + i) % 6].d);
    const c0 = G.dot(r[0], r[1]);
    if (Math.abs(c0 - G.dot(r[0], r[5])) > 1e-4 || c0 < Math.cos(Math.PI / 4) - 1e-4) return null;
    const a0 = Math.atan2(r[0][1], r[0][0]);
    const angs = r.map((d) => { const x = Math.atan2(d[1], d[0]) - a0; return x < -1e-9 ? x + 2 * Math.PI : Math.max(0, x); });
    const sectorOf = (p) => {
      let x = Math.atan2(p[1] - P[1], p[0] - P[0]) - a0;
      while (x < 0) x += 2 * Math.PI;
      while (x >= 2 * Math.PI) x -= 2 * Math.PI;
      for (let i = 5; i >= 0; i--) if (x >= angs[i]) return i;
      return 0;
    };
    const base = sectorOf(fixed);
    if (base !== 1 && base !== 4) return null;
    const top = base === 1 ? 4 : 1;
    const ti = work.findIndex((f) => sectorOf(G.centroid(f.pts)) === top);
    if (ti < 0) return null;
    const up = rise(ti) || 1;
    const R3 = O.Rigid, p3 = (v) => [v[0], v[1], 0];
    const axis = p3(r[0]);
    const away = G.norm(G.add(r[top], r[(top + 1) % 6]));   // 起き上がる面の、もとの向き
    const dir = Math.sign(R3.matVec(R3.axisRot(axis, 0.1), p3(away))[2]) * up;
    // 起き上がる高さ
    const reach = Math.max(...work.filter((f) => sectorOf(G.centroid(f.pts)) === top).map((f) => Math.max(...f.pts.map((p) => G.dot(G.sub(p, P), away)))));
    // 見る向き：起き上がった面が、早めに動かない面の手前へ重なって見える側へ傾ける。
    // 重なりが見えないうちは、手前に起きているのか奥へ倒れているのか、見分けがつかないため
    const cam = -Math.sign(G.dot(R3.matVec(R3.axisRot(axis, 0.1), [0, 0, up]), away));
    // 左右それぞれ：m（共通の折りすじ）、動かない面のふち b、起き上がる面のふち t
    const sides = [0, 3].map((mi) => {
      const x = r[(mi + 1) % 6], y = r[(mi + 5) % 6];
      const xBase = base === (mi === 0 ? 1 : 4);
      return { m: p3(r[mi]), b: p3(xBase ? x : y), t: p3(xBase ? y : x), sb: xBase ? mi : (mi + 5) % 6, st: xBase ? (mi + 5) % 6 : mi, sigma: 1 };
    });
    const kin = { P: [P[0], P[1], 0], axis, dir, cam, up, reach, away, sides, base, top, cos: c0, sectorOf };
    // 左右の面が内側へ入る方の解を選ぶ（畳み終わりは、m をふち b で折り返した向き）
    for (const sd of sides) {
      const want = R3.V.sub(R3.V.mul(sd.b, 2 * R3.V.dot(sd.m, sd.b)), sd.m);
      const gap = (sg) => { sd.sigma = sg; return R3.V.len(R3.V.sub(collapseEdge(kin, sd, Math.PI - 0.05).u, want)); };
      sd.sigma = gap(1) <= gap(-1) ? 1 : -1;
    }
    return kin;
  }
  // 起き上がる面が θ 回ったときの、m の折りすじの向き u（b と t の両方と同じ角度をなす）
  function collapseEdge(kin, sd, theta) {
    const R3 = O.Rigid, V = R3.V;
    const t = R3.matVec(R3.axisRot(kin.axis, kin.dir * theta), sd.t);
    const c = V.dot(sd.b, t), a = kin.cos / (1 + c), w = V.cross(sd.b, t), ww = V.dot(w, w);
    const q = ww < 1e-18 ? 0 : Math.sqrt(Math.max(0, (1 - 2 * a * a * (1 + c)) / ww));
    return { t, u: V.norm(V.add(V.mul(V.add(sd.b, t), a), V.mul(w, sd.sigma * q))) };
  }
  // 4本の折りすじが集まる点 A・B が、1本の折りすじ（ちょうつがい H）でつながる形（長い角を細くする、など）。
  // 動かない面 F の向かい（H の反対側）の面 T が、H を軸に起き上がって倒れる。
  // A・B のそれぞれで、残りの2つの面（F どなりの X・T どなりの Y）は、その間の折りすじ m で折れながら内側へ入る。
  // m の向き u は、X 側の折りすじ b（動かない）と、Y 側の折りすじ t（T といっしょに回る）の両方と、平らなときと同じ角度をなす
  function petalKin(creases, pieces, fixed) {
    const near = (p, q) => G.len(G.sub(p, q)) < 1e-5;
    const ang = (v) => (Math.atan2(v[1], v[0]) + 2 * Math.PI) % (2 * Math.PI);
    const raysAt = (V) => {
      const rs = [];
      for (const c of creases) {
        const d = G.sub(c.b, c.a), u = G.dot(G.sub(V, c.a), d) / G.dot(d, d);
        if (Math.abs(G.cross(c.d, G.sub(V, c.a))) > 1e-5 || u < -1e-5 || u > 1 + 1e-5) continue;
        for (const e of [c.a, c.b]) if (!near(e, V) && !rs.some((r) => Math.abs(r.t - ang(G.sub(e, V))) < 1e-5)) rs.push({ t: ang(G.sub(e, V)), d: G.norm(G.sub(e, V)), kind: c.kind });
      }
      return rs.sort((x, y) => x.t - y.t);
    };
    const R3 = O.Rigid, V3 = R3.V, p3 = (v) => [v[0], v[1], 0];
    for (const H of creases) {
      const ends = [H.a, H.b].map((V) => ({ V, rays: raysAt(V) }));
      if (ends.some((e) => e.rays.length !== 4)) continue;
      const own = Math.sign(G.side(fixed, H.a, H.b));
      if (!own) continue;
      // 各点で：H の光線 h、F（fixed の側で H どなり）・X・Y・T の順に並ぶ光線
      const corners = ends.map(({ V, rays }) => {
        const toOther = G.norm(G.sub(V === H.a ? H.b : H.a, V));
        const hi = rays.findIndex((r) => G.dot(r.d, toOther) > 1 - 1e-6);
        if (hi < 0) return null;
        // H のとなりの光線のうち、fixed の側にある方へ回る向き
        const nxt = rays[(hi + 1) % 4], prv = rays[(hi + 3) % 4];
        const step = Math.sign(G.side(G.add(V, nxt.d), H.a, H.b)) === own ? 1 : Math.sign(G.side(G.add(V, prv.d), H.a, H.b)) === own ? 3 : 0;
        if (!step) return null;
        const r = [0, 1, 2, 3].map((k) => rays[(hi + k * step) % 4].d);   // r0 = H, r1 = b（F|X）, r2 = m（X|Y）, r3 = t（Y|T）
        // F は r0–r1、X は r1–r2、Y は r2–r3、T は r3–r0 の間
        // 点 p が、光線 a から b へ（step の向きに）回る間にあるか
        const turn = (from, to) => { const x = (ang(to) - ang(from) + 4 * Math.PI) % (2 * Math.PI); return step === 1 ? x : (2 * Math.PI - x) % (2 * Math.PI); };
        const inside = (p, a, b) => { const x = turn(a, G.sub(p, V)); return x > 1e-9 && x < (turn(a, b) || 2 * Math.PI) - 1e-9; };
        return { V, r, inside, mk: rays[(hi + 2 * step) % 4].kind };
      });
      if (corners.some((c) => !c)) continue;
      const axis = p3(G.norm(G.sub(H.b, H.a)));
      // 形から見た板（目安）。重なった層によっては、別の板といっしょに動くものもあるので、最後は畳み終わりの位置で決める
      const guessOf = (pc) => {
        if (!pc.moved) return 'SF';
        const g = G.centroid(pc.pts);
        if (corners.every((c) => c.inside(g, c.r[3], c.r[0]))) return 'ST';
        // 点 A・B のどちらの側か（H のまん中で H に直角な線で分ける）
        const mid = G.lerp(H.a, H.b, 0.5), k = G.dot(G.sub(g, mid), G.sub(H.a, mid)) > 0 ? 0 : 1, c = corners[H.a === corners[0].V ? k : 1 - k];
        if (c.inside(g, c.r[1], c.r[2])) return 'SX' + k;
        if (c.inside(g, c.r[2], c.r[3])) return 'SY' + k;
        return null;
      };
      const guess = pieces.map(guessOf);
      const ti = guess.indexOf('ST');
      if (ti < 0) continue;
      // 起き上がる向き：畳み終わりで、倒れた先が動かない紙より上にあれば手前へ（重なった層ごとに裏表が違うので、1枚では決めない）
      const topZ = (nm) => Math.max(...pieces.filter((pc, i) => guess[i] === nm).map((pc) => pc.zEnd));
      const up = topZ('ST') > topZ('SF') ? 1 : -1;
      const away = G.norm(G.sub(G.centroid(pieces[ti].pts), G.lerp(H.a, H.b, 0.5)));
      const dir = Math.sign(R3.matVec(R3.axisRot(axis, 0.1), p3(away))[2]) * up || 1;
      const reach = Math.max(...pieces.filter((pc, i) => guess[i] === 'ST').flatMap((pc) => pc.pts.map((p) => Math.abs(G.side(p, H.a, H.b)))));
      const cam = -Math.sign(G.dot(R3.matVec(R3.axisRot(axis, 0.1), [0, 0, up]), away)) || 1;
      const sides = corners.map((c, k) => ({ V: p3(c.V), b: p3(c.r[1]), m: p3(c.r[2]), t: p3(c.r[3]), cb: G.dot(c.r[1], c.r[2]), ct: G.dot(c.r[3], c.r[2]), mk: c.mk, sigma: 1, k: H.a === corners[0].V ? k : 1 - k }));
      const names = ['SF', 'ST', 'SX0', 'SY0', 'SX1', 'SY1'];
      const kin = { two: true, P: p3(G.lerp(H.a, H.b, 0.5)), A: p3(H.a), axis, dir, cam, up, reach, away, sides, base: 'F', top: 'T' };
      // 左右の解（sigma）の組ごとに、どの面も、どれかの板の畳み終わりの位置に合うか
      // 解は2つある。m の折り方（山なら Y が X の奥へ、谷なら手前へ）に合う方を先に試す（左右で同じ動きになる）
      const pref = sides.map((sd) => {
        for (const sg of [1, -1]) {
          sd.sigma = sg;
          const th = 0.3 * Math.PI, t = R3.matVec(R3.axisRot(axis, dir * th), sd.t), u = petalEdge(sd, t);
          const nX = R3.matVec(R3.frameRot(sd.b, sd.m, sd.b, u), [0, 0, 1]);
          const y = R3.matVec(R3.frameRot(sd.t, sd.m, t, u), V3.norm(V3.add(sd.m, sd.t)));
          if (Math.sign(V3.dot(y, nX)) === (sd.mk === 'mountain' ? -1 : 1)) return sg;
        }
        return 1;
      });
      for (const sg of [[pref[0], pref[1]], [pref[0], -pref[1]], [-pref[0], pref[1]], [-pref[0], -pref[1]]]) {
        sides.forEach((sd, i) => { sd.sigma = sg[i]; });
        const probe = { kin, pieces: [] };
        const fitsOn = (pc, name) => {
          probe.pieces = [Object.assign({}, pc, { plate: name })];
          const it = collapsePose(probe, Math.PI * (1 - 1e-5))[0];
          return it.p3.every((p, k) => { const q = applyOps(pc.pts[k], pc.ops, 1); return Math.hypot(p[0] - q[0], p[1] - q[1], p[2]) < 1e-3; });
        };
        const plates = pieces.map((pc, i) => (guess[i] && fitsOn(pc, guess[i]) ? guess[i] : names.find((nm) => fitsOn(pc, nm)) || null));
        if (plates.some((p) => !p)) continue;
        const byPiece = new Map(pieces.map((pc, i) => [pc, plates[i]]));
        kin.plateOf = (pc) => byPiece.get(pc);
        return kin;
      }
    }
    return null;
  }
  // b・t（回ったあと）の両方と、決まった角度（cos が cb・ct）をなす向き u
  function petalEdge(sd, t) {
    const V = O.Rigid.V, c = V.dot(sd.b, t), den = 1 - c * c;
    if (den < 1e-12) return sd.m;
    const al = (sd.cb - c * sd.ct) / den, be = (sd.ct - c * sd.cb) / den;
    const base = V.add(V.mul(sd.b, al), V.mul(t, be)), w = V.cross(sd.b, t);
    const q = Math.sqrt(Math.max(0, (1 - V.dot(base, base)) / Math.max(1e-18, V.dot(w, w))));
    return V.norm(V.add(base, V.mul(w, sd.sigma * q)));
  }
  function collapsePose(cstep, theta) {
    const R3 = O.Rigid, kin = cstep.kin, T = {};
    if (kin.two) {
      const Rt = R3.axisRot(kin.axis, kin.dir * theta), C = {};
      T.SF = R3.IDENT; T.ST = Rt; C.SF = kin.A; C.ST = kin.A;
      for (const sd of kin.sides) {
        const t = R3.matVec(Rt, sd.t), u = petalEdge(sd, t);
        T['SX' + sd.k] = R3.frameRot(sd.b, sd.m, sd.b, u);
        T['SY' + sd.k] = R3.frameRot(sd.t, sd.m, t, u);
        C['SX' + sd.k] = C['SY' + sd.k] = sd.V;
      }
      return cstep.pieces.map((pc) => {
        const tr = { R: T[pc.plate], c: C[pc.plate] };
        return { id: pc.id, pc, T: tr, R: tr.R, p3: pc.pts.map((p) => R3.applyT(tr, p)) };
      });
    }
    T['S' + kin.base] = R3.IDENT;
    T['S' + kin.top] = R3.axisRot(kin.axis, kin.dir * theta);
    for (const sd of kin.sides) {
      const { t, u } = collapseEdge(kin, sd, theta);
      T['S' + sd.sb] = R3.frameRot(sd.b, sd.m, sd.b, u);
      T['S' + sd.st] = R3.frameRot(sd.t, sd.m, t, u);
    }
    return cstep.pieces.map((pc) => {
      const tr = { R: T[pc.plate], c: kin.P };
      return { id: pc.id, pc, T: tr, R: tr.R, p3: pc.pts.map((p) => R3.applyT(tr, p)) };
    });
  }

  // ---- pull（引き出す）------------------------------------------------------
  // 両わきを内側へ折った紙を、さらに二つ折りにすると、その間に角がはさまれる。この角をつまんで外へ引き出し、平らにする
  //（カエルの後ろ足、だまし舟のような折り方）。
  // 引き出す所の外側の角 P では、元の紙の1点のまわりの4つの部分が、上から a・b・c・d の順に重なっている。
  //   a–b と c–d は、わきの折り目 V でつながる（b・c が、内側へ折りこまれたわきの紙）
  //   b–c と d–a は、二つ折りの折り目 H でつながる
  // b と c に、V と H のまん中を通る折りすじ（m）がついて、m より H 側の b2・c2 が平らに開いた1枚になり、
  // m より V 側の b1 は V で外へ開く。c1 と a・d は元の位置にもどる。
  // 紙が何枚も重なっているときは、重なりの1枚ごとに同じことが起きる（ring）。
  function pullSpots(facets) {
    const js = joints(facets).filter((q) => G.len(G.sub(q.seg[1], q.seg[0])) > 2e-3);
    const spots = [], seen = new Set();
    const key = (p) => p.map((v) => Math.round(v * 1e4)).join();
    const at = (seg, p) => (near5(seg[0], p) ? seg[1] : near5(seg[1], p) ? seg[0] : null);
    for (const q0 of js) for (const P of q0.seg) {
      if (q0.flat) continue;
      const O0 = affInv(facets[q0.i].m || ID, P), k0 = key(O0);
      if (seen.has(k0)) continue;
      seen.add(k0);
      // 元の紙の点 O0 に集まる面と、そこから出る折り目
      const ids = facets.map((g, i) => i).filter((i) => origPoly(facets[i]).some((p) => near5(p, O0)));
      const mine = js.filter((q) => ids.includes(q.i) && ids.includes(q.j) && at(q.seg, P) && near5(affInv(facets[q.i].m || ID, P), O0));
      const bent = mine.filter((q) => !q.flat);
      if (bent.length !== 4) continue;
      const left = new Set(ids), secs = [];
      while (left.size) {
        const set = spread(mine.filter((q) => q.flat), [left.values().next().value], () => true);
        for (const i of set) left.delete(i);
        secs.push([...set]);
      }
      if (secs.length !== 4) continue;
      const z = (c) => Math.max(...c.map((i) => facets[i].z));
      secs.sort((x, y) => z(y) - z(x));
      const link = (x, y) => { const q = bent.find((e) => (x.includes(e.i) && y.includes(e.j)) || (x.includes(e.j) && y.includes(e.i))); return q && G.norm(G.sub(at(q.seg, P), P)); };
      const [a, b, c, d] = secs, V1 = link(a, b), H1 = link(b, c), V2 = link(c, d), H2 = link(d, a);
      if (!V1 || !H1 || !V2 || !H2 || G.dot(V1, V2) < 0.98 || !near5(H1, H2)) continue;
      // V と H が直角でないと、a–b の V と c–d の V は少しずれる。m を H から h/2 の向きにとれば、それでも平らになる
      const h = Math.acos(Math.max(-1, Math.min(1, G.dot(V1, H1))));
      if (h < 0.2 || h > Math.PI / 2 + 0.1) continue;
      let sp = spots.find((x) => near5(x.P, P) && near5(x.V, V1) && near5(x.H, H1));
      if (!sp) spots.push(sp = { P, V: V1, H: H1, m: G.norm(G.add(V1, H1)), h, rings: [], z: -Infinity });
      sp.rings.push({ a, b, c, d, z: [a, b, c, d].map(z) });
      sp.z = Math.max(sp.z, z(a));
    }
    return spots;
  }
  const near5 = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 1e-5;

  // 引き出す：ほかの形で引き出せないときは、三角の袋を開いてつぶす形（squash-pull）を探す
  function compilePull(facets, step) {
    try { return compilePullBase(facets, step); } catch (e) {
      const pts = (step.pulls || []).map((p) => p.at).filter(Boolean);
      if (!pts.length) throw e;
      const got = [];
      for (const p of pts) {
        const sp = squashPullSpots(facets, p).filter((q) => !got.includes(q) && q.near(p) <= 0.03).sort((x, y) => x.near(p) - y.near(p))[0];
        if (!sp) throw e;
        got.push(sp);
      }
      const r = squashPullStep(facets, got, step);
      if (!r) throw e;
      return r;
    }
  }
  // 三角の袋：三角 ABC の辺のうち2本 L1・L2 を使う。L1 で中の紙を開きながら、L2 で外へ倒すと、
  // 中の紙が L2 の向こうへ広がって、三角が倍の大きさにつぶれる。
  // 2つの折りを同時に動かすことで表す（together）。そのまま倒すだけ・開くだけになる組み合わせは除く
  function squashPullStep(facets, sps, step) {
    const f1 = sps.map((sp) => sp.f1), f2 = sps.map((sp) => sp.f2);
    const seq = { type: 'sequence', together: true, parts: [{ type: 'fold', folds: f1 }, { type: 'fold', folds: f2 }] };
    let r;
    try {
      const chain = chainParts(facets, seq);
      // 2つの折りで表すと、袋どうしの上下が逆になってしまう。本当は、袋ごとに開くだけなので、
      // 袋どうしの上下はもとのまま。袋の中の紙は、外へ倒した側（T2）では1回返るので逆、開いた先（T3）ではもとの順
      const jsAll = joints(facets);
      for (const sp of sps) {
        const refl = (p, l) => applyOps(p, [{ type: 'reflect', a: l[0], b: l[1] }], 1);
        const T2 = sp.tri.map((p) => refl(p, sp.L2)), L1b = sp.f1.line.map((p) => refl(p, sp.L2)), T3 = T2.map((p) => refl(p, L1b));
        const items = [];
        chain.post.forEach((f, i) => {
          const o = G.centroid(origPoly(f)), w = facets.findIndex((h) => contains(origPoly(h), o));
          if (w < 0 || near5(aff(facets[w].m || ID, o), aff(f.m || ID, o))) return;
          const c = G.centroid(f.pts), area = contains(T2, c) ? 2 : contains(T3, c) ? 3 : 0;
          if (area) items.push({ i, w, area });
        });
        // 袋：動いた紙どうしの、外へ倒す線の上ではないつながり
        const ws = new Set(items.map((x) => x.w)), root = new Map([...ws].map((w) => [w, w]));
        const find = (x) => (root.get(x) === x ? x : (root.set(x, find(root.get(x))), root.get(x)));
        const onL2 = (seg) => seg.every((p) => Math.abs(G.cross(G.norm(G.sub(sp.L2[1], sp.L2[0])), G.sub(p, sp.L2[0]))) < 1e-6);
        for (const q of jsAll) if (ws.has(q.i) && ws.has(q.j) && !onL2(q.seg)) root.set(find(q.i), find(q.j));
        const top = new Map();
        for (const w of ws) top.set(find(w), Math.max(top.get(find(w)) ?? -Infinity, facets[w].z));
        for (const area of [2, 3]) {
          const xs = items.filter((x) => x.area === area);
          const zs = xs.map((x) => chain.post[x.i].z).sort((p, q) => p - q);
          const key = (x) => top.get(find(x.w)) * 1e4 + (area === 2 ? -1 : 1) * facets[x.w].z;
          xs.sort((p, q) => key(p) - key(q)).forEach((x, k) => { chain.post[x.i].z = zs[k]; });
        }
      }
      r = compileTogether(facets, chain);
    } catch (err) { return null; }
    if (r.apart || r.type !== 'together') return null;
    // 重なりの順は、動きの途中も、できあがりの順（袋ごとに開く）で決める
    // 開いた先（T3）へ移る紙は、2回折り返すかわりに、台に平らについたまま角のまわりを回る（写真のように、下にくっついて開く）
    const spin = r.pieces.map((pc, i) => {
      const o = [0, 0], ex = [1, 0], ey = [0, 1];
      const to = (q) => aff(r.post[i].m || ID, affInv(pc.m || ID, q));
      const q0 = to(o), a = G.sub(to(ex), q0), b = G.sub(to(ey), q0);
      if (a[0] * b[1] - a[1] * b[0] < 0) return null;
      const ang = Math.atan2(a[1], a[0]);
      if (Math.abs(ang) < 1e-6) return null;
      // 回転の中心 c：c = q0 + L c  →  (I - L) c = q0
      const m00 = 1 - a[0], m01 = -b[0], m10 = -a[1], m11 = 1 - b[1], det = m00 * m11 - m01 * m10;
      const c = [(q0[0] * m11 - m01 * q0[1]) / det, (m00 * q0[1] - m10 * q0[0]) / det];
      return { ang, c };
    });
    // 平らに回る紙と、立ち上がる紙のつなぎ目（折りすじ）
    const seams = joints(r.pieces.map((pc) => ({ pts: pc.pts, face: pc.face, z: pc.zStart, m: pc.m, tags: pc.tags })))
      .filter((q) => spin[q.i] || spin[q.j]);
    // 回る紙が、立ち上がる紙と、回る中心（角）を通る折りすじでつながっていれば、その折りすじでつながったまま動かす：
    // 角は止まったまま、折りすじの先は立ち上がる紙といっしょに持ち上がり、残りの角は台の上をすべる（紙の形は変わらない）
    const V3 = O.Rigid.V;
    // ただし、動かない層の下にある紙は持ち上がれないので、台についたまま平らに回すだけにする
    const under = (i) => r.pieces.some((pc, j) => !pc.moved && pc.zStart > r.pieces[i].zStart && O.Rigid.overlap2(pc.pts, r.pieces[i].pts).length >= 3 &&
      Math.abs(G.area(O.Rigid.overlap2(pc.pts, r.pieces[i].pts))) > 1e-6);
    const hinge = spin.map((sp, i) => {
      if (!sp || under(i)) return null;
      for (const q of seams) {
        const o = q.i === i ? q.j : q.j === i ? q.i : -1;
        if (o < 0 || spin[o] || !r.pieces[o].moved) continue;
        const e = q.seg.findIndex((p) => G.len(G.sub(p, sp.c)) < 1e-6);
        if (e < 0) continue;
        const pts = r.pieces[i].pts, far = pts.reduce((k, p, n) => (G.len(G.sub(p, sp.c)) > G.len(G.sub(pts[k], sp.c)) ? n : k), 0);
        const tip = q.seg[1 - e];
        if (G.len(G.sub(pts[far], tip)) < 1e-6) continue;
        return { o, piv: q.seg[e], tip, far: pts[far] };
      }
      return null;
    });
    const frameOf = (a, b, c) => {
      const e1 = V3.norm(V3.sub(b, a)), w = V3.sub(c, a), e2 = V3.norm(V3.sub(w, V3.mul(e1, V3.dot(w, e1))));
      return [e1, e2, V3.cross(e1, e2)];
    };
    // 台についたまま回る紙（持ち上がらない紙）の角は、立ち上がる紙のふち（もう1つの角 → 先の角）の上をすべるように回す
    const fit = spin.map((sp, i) => {
      if (!sp || hinge[i]) return null;
      for (const q of seams) {
        const o = q.i === i ? q.j : q.j === i ? q.i : -1;
        if (o < 0 || spin[o] || !r.pieces[o].moved) continue;
        const e = q.seg.findIndex((p) => G.len(G.sub(p, sp.c)) < 1e-6);
        const xo = r.pieces[o].pts.find((p) => q.seg.every((s_) => G.len(G.sub(s_, p)) > 1e-6));
        if (e >= 0 && xo) return { o, tip: q.seg[1 - e], xo };
      }
      return null;
    });
    const angleAt = (pose, t) => {
      const out = new Map();
      fit.forEach((f, i) => {
        if (!f) return;
        const sp = spin[i], key = sp.c.map((v) => v.toFixed(6)).join(','), rr = G.len(G.sub(f.tip, sp.c));
        const a3 = mv3(pose[f.o].T, f.tip), c3 = mv3(pose[f.o].T, f.xo), a = [a3[0], a3[1]], c = [c3[0], c3[1]];
        // c → a の線分の上で、回る中心から rr の点
        const d = G.sub(a, c), w = G.sub(c, sp.c), A2 = d[0] * d[0] + d[1] * d[1], B2 = 2 * (d[0] * w[0] + d[1] * w[1]), C2 = w[0] * w[0] + w[1] * w[1] - rr * rr;
        const disc = B2 * B2 - 4 * A2 * C2;
        if (A2 < 1e-12 || disc < 0) return;
        const us = [(-B2 - Math.sqrt(disc)) / (2 * A2), (-B2 + Math.sqrt(disc)) / (2 * A2)].filter((u) => u >= -1e-6 && u <= 1 + 1e-6);
        if (!us.length) return;
        const P = G.add(c, G.mul(d, us[0])), u0 = G.sub(f.tip, sp.c), u1 = G.sub(P, sp.c);
        let th = Math.atan2(u0[0] * u1[1] - u0[1] * u1[0], u0[0] * u1[0] + u0[1] * u1[1]);
        if (Math.sign(th) !== Math.sign(sp.ang) && Math.abs(th) > 1e-6) return;
        out.set(key, th);
      });
      return out;
    };
    const pose0 = r.poseAt;
    r.poseAt = (t) => {
      const raw = pose0(t), fitted = t > 0 && t < 1 ? angleAt(raw, t) : new Map();
      const pose = raw.map((it, i) => {
        const sp = spin[i];
        if (sp) {
          const key = sp.c.map((v) => v.toFixed(6)).join(','), th = fitted.has(key) ? fitted.get(key) : sp.ang * ease(Math.max(0, Math.min(1, t)));
          const co = Math.cos(th), si = Math.sin(th);
          const R = [[co, -si, 0], [si, co, 0], [0, 0, 1]];
          const T = { R, d: [sp.c[0] - (co * sp.c[0] - si * sp.c[1]), sp.c[1] - (si * sp.c[0] + co * sp.c[1]), 0] };
          Object.assign(it, { T, R, p3: it.pc.pts.map((p) => mv3(T, p)) });
        }
        return Object.assign(it, { at: t < 0.5 ? it.pc.zStart : it.pc.zEnd, with: 'sq' + it.id });
      });
      pose.forEach((it, i) => {
        const h = hinge[i];
        if (!h) return;
        const P = [h.piv[0], h.piv[1], 0], A = mv3(pose[h.o].T, h.tip), C = mv3(it.T, h.far);
        // 紙は少したわむ：もとの三角 (piv, tip, far) を、(P, A, C) へ移す1次の写像で、紙の各点を動かす
        const e1 = G.sub(h.tip, h.piv), e2 = G.sub(h.far, h.piv), det = e1[0] * e2[1] - e1[1] * e2[0];
        const f1 = V3.sub(A, P), f2 = V3.sub(C, P);
        // 紙の点 p = piv + a e1 + b e2  →  P + a f1 + b f2
        const inv = [[e2[1] / det, -e2[0] / det], [-e1[1] / det, e1[0] / det]];
        const M = [0, 1, 2].map((k) => [f1[k] * inv[0][0] + f2[k] * inv[1][0], f1[k] * inv[0][1] + f2[k] * inv[1][1], k === 2 ? 1 : 0]);
        const T = { R: M, d: V3.sub(P, O.Rigid.matVec(M, [h.piv[0], h.piv[1], 0])) };
        // 面の向き（表裏・かげ）は、もとの三角から今の三角への回転で決める
        const F0 = frameOf(P, [h.tip[0], h.tip[1], 0], [h.far[0], h.far[1], 0]), F1 = frameOf(P, A, C);
        const R = [0, 1, 2].map((r_) => [0, 1, 2].map((c_) => F1.reduce((s_, f, k) => s_ + f[r_] * F0[k][c_], 0)));
        Object.assign(it, { T, R, p3: it.pc.pts.map((p) => mv3(T, p)) });
      });
      return pose;
    };
    // それでも離れるつなぎ目は、本当はそこで紙が曲がってつながっているので、離れた折りすじのあいだを紙（つなぎの面）で埋める
    const pose1 = r.poseAt, base = r.pieces.length;
    r.poseAt = (t) => {
      const pose = pose1(t);
      let k = 0;
      for (const q of seams) {
        const A = pose[q.i], B = pose[q.j];
        const a = q.seg.map((p) => mv3(A.T, p)), b = q.seg.map((p) => mv3(B.T, p));
        const gap = Math.max(...a.map((p, e) => O.Rigid.V.len(O.Rigid.V.sub(p, b[e]))));
        if (gap < 1e-4) continue;
        const own = spin[q.i] ? A : B;   // 色と向きは、平らに回る紙（曲がっていく紙）にそろえる
        let tris = [[a[0], a[1], b[1]], [a[0], b[1], b[0]]];
        // 台についたまま回る紙と、立ち上がる紙の、角（回る中心）を通るつなぎ目：
        // あいだに見えるのは、立ち上がる紙のもう1つの角（中心 C）・回る中心・回る紙の角を結ぶ、台の上の三角
        const yi = spin[q.i] ? q.i : spin[q.j] ? q.j : -1, xi = yi === q.i ? q.j : q.i;
        if (yi >= 0 && !spin[xi] && r.pieces[xi].moved) {
          const e = q.seg.findIndex((p) => G.len(G.sub(p, spin[yi].c)) < 1e-6);
          const xo = r.pieces[xi].pts.find((p) => q.seg.every((s_) => G.len(G.sub(s_, p)) > 1e-6));
          if (e >= 0 && xo) {
            const Y = pose[yi], X = pose[xi], c0 = mv3(X.T, xo);
            tris = [[[c0[0], c0[1], 0], [spin[yi].c[0], spin[yi].c[1], 0], mv3(Y.T, q.seg[1 - e])]];
          }
        }
        tris = tris.filter((tr) => O.Rigid.V.len(O.Rigid.V.cross(O.Rigid.V.sub(tr[1], tr[0]), O.Rigid.V.sub(tr[2], tr[0]))) > 1e-7);
        for (const p3 of tris) {
          const pc = { id: base + k, pts: p3.map((p) => [p[0], p[1]]), face: own.pc.face, tags: [], zStart: own.pc.zStart, zEnd: own.pc.zEnd, moved: true, plate: 'seam' + k };
          pose.push({ id: base + k, pc, R: own.R, T: own.T, p3, at: (A.at + B.at) / 2, with: 'seam' + k });
          k++;
        }
      }
      return pose;
    };
    r.squashPull = true;
    // 矢印：三角から、開いて広がる先へ（折り線は、外へ倒す線だけ）
    r.guides = sps.map((sp) => ({ type: 'line', seg: sp.L2, kind: 'valley', mode: 'fold', arrow: [G.lerp(sp.at, sp.to, 0.05), G.lerp(sp.at, sp.to, 0.95)] }));
    if (step.tag) r.post.forEach((f) => { if (f.moved && !f.tags.includes(step.tag)) f.tags.push(step.tag); });
    return r;
  }
  // at を指定すると、その点を含む（近い）三角だけを調べる
  const squashCache = new WeakMap();
  function squashPullSpots(facets, at) {
    // 同じ形を何度も調べないように、ぜんぶの三角の結果を覚えておく
    if (!squashCache.has(facets)) squashCache.set(facets, squashPullSearch(facets));
    const all = squashCache.get(facets);
    return at ? all.filter((sp) => sp.near(at) <= 0.03) : all;
  }
  function squashPullSearch(facets, at) {
    const js = joints(facets).filter((q) => !q.flat && G.len(G.sub(q.seg[1], q.seg[0])) > 2e-3);
    const segs = [];
    for (const q of js) if (!segs.some((s) => (near5(s[0], q.seg[0]) && near5(s[1], q.seg[1])) || (near5(s[0], q.seg[1]) && near5(s[1], q.seg[0])))) segs.push(q.seg);
    const has = (a, b) => segs.some((s) => (near5(s[0], a) && near5(s[1], b)) || (near5(s[0], b) && near5(s[1], a)));
    const tris = [], seen = new Set(), key = (t) => t.map((p) => p.map((v) => Math.round(v * 1e4)).join()).sort().join('|');
    for (const s of segs) for (const t of segs) {
      if (s === t) continue;
      for (const B of s) for (const B2 of t) {
        if (!near5(B, B2)) continue;
        const A = near5(s[0], B) ? s[1] : s[0], C = near5(t[0], B) ? t[1] : t[0];
        if (!has(A, C) || Math.abs(G.area([A, B, C])) < 1e-4) continue;
        const k = key([A, B, C]);
        if (seen.has(k)) continue;
        seen.add(k);
        const T = [A, B, C], g = G.centroid(T);
        if (at && !contains(T, at) && G.len(G.sub(at, g)) > 0.03) continue;
        tris.push(T);
      }
    }
    const out = [];
    const refl = (p, l) => applyOps(p, [{ type: 'reflect', a: l[0], b: l[1] }], 1);
    const inside = (P, c) => contains(P, c);
    for (const T of tris) {
      const g = G.centroid(T), area = Math.abs(G.area(T));
      const sides = [[T[0], T[1]], [T[1], T[2]], [T[2], T[0]]];
      let found = null;
      for (const L1 of sides) for (const L2 of sides) {
        if (found || L1 === L2) continue;
        // 倒した先 T2 と、その隣に開く T3（L1 の像で T2 を折り返した三角）
        const T2 = T.map((p) => refl(p, L2)), L1b = L1.map((p) => refl(p, L2)), T3 = T2.map((p) => refl(p, L1b));
        for (const span of [true, false]) for (const g1 of pickGroups(facets, L1, g) || []) {
          if (found) break;
          const a = { kind: 'valley', line: L1, move: g, pick: g1 };
          if (span) a.span = true;
          let post1;
          try { post1 = compileFold(facets, { type: 'fold', folds: [a] }).post; } catch (e) { continue; }
          for (const g2 of pickGroups(post1, L2, g) || []) {
            const b = { kind: 'valley', line: L2, move: g, pick: g2 };
            let post2;
            try { post2 = compileFold(post1, { type: 'fold', folds: [b] }).post; } catch (e) { continue; }
            // 動いた紙は、ぜんぶ T2 か T3 に入り、T3 にも T2 にも紙があること（三角が倍の大きさにつぶれた形）
            let in2 = 0, in3 = 0, bad = false;
            for (const f of post2) {
              if (Math.abs(G.area(f.pts)) < 1e-6) continue;
              const o = G.centroid(origPoly(f)), was = facets.find((h) => contains(origPoly(h), o));
              if (was && near5(aff(was.m || ID, o), aff(f.m || ID, o))) continue;
              const c = G.centroid(f.pts);
              if (inside(T2, c)) in2++; else if (inside(T3, c)) in3++; else { bad = true; break; }
            }
            if (bad || !in2 || !in3) continue;
            let r;
            try { r = compileSequence(facets, { type: 'sequence', together: true, parts: [{ type: 'fold', folds: [a] }, { type: 'fold', folds: [b] }] }); } catch (e) { continue; }
            if (r.type !== 'together') continue;
            found = { at: g, tri: T, f1: a, f2: b, area, L2, to: G.centroid(T3), near: (p) => (contains(T, p) ? 0 : G.len(G.sub(p, g))) };
            break;
          }
        }
      }
      if (found) out.push(found);
    }
    return out;
  }
  function compilePullBase(facets, step) {
    const pts = (step.pulls || []).map((p) => p.at).filter(Boolean);
    if (!pts.length) throw new Error('引き出す：引き出す所の点がありません');
    const all = pullSpots(facets);
    // 折り目の角がそこになければ、束を回して引き出す形（swing）を探す
    if (pts.length === 1 && !all.some((sp) => G.len(G.sub(sp.P, pts[0])) <= 0.02)) {
      const sp = swingSpots(facets).find((q) => G.len(G.sub(q.at, pts[0])) <= 0.02);
      if (sp) return compileSwing(facets, step, sp);
    }
    // 折りこまれた角を、耳のように引き出す形（ear）。左右の角が同じ点に重なることがあるので、別々の角を順に割り当てる
    if (!pts.some((p) => all.some((sp) => G.len(G.sub(sp.P, p)) <= 0.02))) {
      const ears = earSpots(facets), got = [];
      for (const p of pts) {
        const far = (q) => Math.min(G.len(G.sub(q.at, p)), G.len(G.sub(q.P, p)) + 1e-3);
        const sp = ears.filter((q) => !got.includes(q) && far(q) <= 0.02).sort((x, y) => far(x) - far(y))[0];
        if (sp) got.push(sp);
      }
      if (got.length === pts.length) return compileEar(facets, step, got);
    }
    const pulls = pts.map((p) => {
      const sp = all.slice().sort((x, y) => G.len(G.sub(x.P, p)) - G.len(G.sub(y.P, p)) || y.z - x.z)[0];
      if (!sp || G.len(G.sub(sp.P, p)) > 0.02) throw new Error('引き出す：その点には、間にはさまれた角がありません（二つ折りの折り目と、わきの折り目が交わる、外側の角を選んでください）');
      return sp;
    });
    if (new Set(pulls).size !== pulls.length) throw new Error('引き出す：同じ角が2回選ばれています');

    const js = joints(facets), n = facets.length;
    const info = facets.map(() => null);   // { i: どの pull, part: 'b'|'c', z: 折ったあとの高さ, za }
    pulls.forEach((sp, i) => sp.rings.forEach((r) => {
      for (const part of ['b', 'c']) for (const k of spread(js.filter((q) => q.flat), r[part], () => true)) {
        if (info[k]) throw new Error('引き出す：この角は、紙のつながり方が合わないので引き出せません');
        info[k] = { i, part, z: r.z[1], za: r.z[0] };
      }
    }));
    const pieces = [];
    const add = (f, plate, ops, zEnd) => pieces.push({
      id: pieces.length, plate, pts: f.pts, face: f.face, m: f.m || ID, zStart: f.z, zEnd, ops, moved: ops.length > 0, kind: null,
      tags: ops.length && step.tag ? f.tags.concat([step.tag]) : f.tags.slice(),
    });
    const ref = (P, d) => ({ type: 'reflect', a: P, b: G.add(P, d) });
    facets.forEach((f, k) => {
      const w = info[k];
      if (!w) return add(clone(f), 'D', [], f.z);
      const { P, V, H, m } = pulls[w.i];
      const { mv, st } = halves(f, P, G.add(P, m), Math.sign(G.cross(m, H)));   // mv: H の側
      if (w.part === 'b') {
        if (st) add(st, 'b1' + w.i, [ref(P, V)], w.za);
        if (mv) add(mv, 'b2' + w.i, [ref(P, m), ref(P, V)], w.z);
      } else {
        if (st) add(st, 'D', [], f.z);
        if (mv) add(mv, 'c2' + w.i, [ref(P, m)], w.z);
      }
    });
    const post = finish(pieces);
    const size = (fs) => joints(fs).filter((q) => G.len(G.sub(q.seg[1], q.seg[0])) > 2e-3).length;
    if (size(pieces) !== size(post)) throw new Error('引き出す：この角は、ほかの部分とつながっているので引き出せません');

    const guides = pulls.map((sp) => {
      // 矢印：つまむ角 → 引き出した先
      const far = [].concat(...pieces.filter((pc) => pc.plate === 'b1' + pulls.indexOf(sp)).map((pc) => pc.pts))
        .reduce((x, p) => { const t = Math.abs(G.cross(sp.m, G.sub(p, sp.P))) < 1e-5 ? G.dot(G.sub(p, sp.P), sp.m) : 0; return Math.max(x, t); }, 0);
      const C = G.add(sp.P, G.mul(sp.m, far)), seg = [sp.P, C];
      return { type: 'line', seg, kind: 'valley', mode: 'pull', arrow: [G.lerp(sp.P, C, 0.8), G.lerp(sp.P, applyOps(C, [ref(sp.P, sp.V)], 1), 0.95)] };
    });
    const cstep = { type: 'pull', pieces, post, guides, morph: true };
    const kin = pullKin(pieces, pulls);
    if (kin) {
      cstep.kin = kin;
      const okAt = (phi) => {
        const pose = pullPose(cstep, phi);
        return pose && kin.links.every(({ i, j, seg }) => seg.every((p) => O.Rigid.V.len(O.Rigid.V.sub(O.Rigid.applyT(pose[i].T, p), O.Rigid.applyT(pose[j].T, p))) < 4e-3));
      };
      const end = pullPose(cstep, Math.PI * (1 - 1e-6));
      const fits = end && end.every((it) => it.p3.every((p, k) => { const q = applyOps(it.pc.pts[k], it.pc.ops, 1); return Math.hypot(p[0] - q[0], p[1] - q[1], p[2]) < 1e-3; }));
      if (fits && [0.1, 0.5, 1, 1.5, 2, 2.5, 3].every(okAt)) {
        cstep.endRanked = true;
        cstep.adjSet = new Set(kin.links.map((q) => q.i + '|' + q.j));
      } else delete cstep.kin;
    }
    return cstep;
  }

  // 途中の動き：二つ折りの片方（L）を H を軸に起こしてから、すき間の角を外へ出しながら、また閉じる。
  // L が立つ前に角を出そうとすると、開いてくる紙が L を突き抜けてしまう（角が出せる L の開きの範囲を計算して決めた）。
  // 紙の面はどれも剛体のまま、折り目のまわりの回転だけで動く。立体にできない形なら null（平らなまま動かす）
  function pullKin(pieces, pulls) {
    const { P, H } = pulls[0];
    const onH = (p) => Math.abs(G.cross(H, G.sub(p, P))) < 1e-5;
    if (pulls.some((sp) => !onH(sp.P) || Math.abs(G.cross(H, sp.H)) > 1e-5)) return null;
    const js = joints(pieces);
    const still = (k) => pieces[k].plate === 'D';
    const links = js.filter((q) => still(q.i) && still(q.j) && !q.seg.every(onH));
    // b1 と V でつながっている側が a
    const aOf = js.filter((q) => !q.flat && pieces[q.i].plate.startsWith('b1') !== pieces[q.j].plate.startsWith('b1') && (still(q.i) || still(q.j))).map((q) => (still(q.i) ? q.i : q.j));
    const L = spread(links, aOf, () => true);
    const rest = pieces.map((_, k) => k).filter((k) => still(k) && !L.has(k));
    const touch = js.some((q) => (q.seg.every(onH)) && L.has(q.i) !== L.has(q.j) && still(q.i) && still(q.j));
    if (!L.size || !rest.length || !touch) return null;
    for (const k of L) pieces[k].plate = 'L';
    const p3 = (q) => [q[0], q[1], 0];
    const kin = { pulls: pulls.map((sp) => ({ P: p3(sp.P), V: p3(sp.V), H: p3(sp.H), m: p3(sp.m), h: sp.h, sign: 1 })), axis: p3(H), P: p3(P),
      links: js.map((q) => ({ i: q.i, j: q.j, seg: q.seg })) };
    // H の折り目の向きの解は2つある。はじめに H に近い方を選べば、途中で入れ替わらずに最後までつながる
    for (const sp of kin.pulls) {
      const off = (sg) => { const e = pullEdge(kin, Object.assign({}, sp, { sign: sg }), Math.PI * 0.35); return e ? O.Rigid.V.len(O.Rigid.V.sub(e.u, sp.H)) : 9; };
      sp.sign = off(1) <= off(-1) ? 1 : -1;
    }
    return kin;
  }
  // 動きの進み w（0〜π）→ L の開き psi と、b1 の回転 phi
  const PULL_OPEN = 94 * Math.PI / 180;
  function pullAngles(w) {
    const u = w / Math.PI, k = 0.3;
    if (u <= k) { const x = u / k; return { psi: PULL_OPEN * x * x * (3 - 2 * x), phi: 0 }; }
    const q = (u - k) / (1 - k), e = q < 0.005 ? 0 : q * q * (2 - q);   // ごくわずかな間は、前後を決められるほど離れないので 0 とみなす
    return { psi: PULL_OPEN * (1 - e * e * e), phi: Math.PI * e };
  }
  // w だけ進んだときの、L の回転 RL、b1 の回転 Rb、b1 側の m の向き Db、H の折り目の向き u
  function pullEdge(kin, sp, w0) {
    const { psi, phi } = pullAngles(w0);
    const R3 = O.Rigid, V3 = R3.V;
    const tilt = (axis, v) => Math.sign(R3.matVec(R3.axisRot(axis, 0.1), v)[2]) || 1;
    const RL = R3.axisRot(kin.axis, tilt(kin.axis, sp.V) * psi);
    // b1：L にのったまま V を軸に、L の下を通って外へ開く
    const Rb = R3.matMul(RL, R3.axisRot(sp.V, -tilt(sp.V, sp.H) * phi));
    const Db = R3.matVec(Rb, sp.m), dot = V3.dot(Db, sp.m);
    // u は Db・m の両方と h/2 の角度をなす
    const al = Math.cos(sp.h / 2) / (1 + dot), w = V3.cross(Db, sp.m), ww = V3.dot(w, w);
    const rest = 1 - 2 * al * al * (1 + dot);
    if (rest < -0.03) return null;   // V と H が直角より少し開いているときは、わずかなすき間で済むので通す
    const g = ww < 1e-18 ? 0 : sp.sign * Math.sqrt(Math.max(0, rest) / ww);
    return { RL, Rb, Db, u: V3.norm(V3.add(V3.mul(V3.add(Db, sp.m), al), V3.mul(w, g))) };
  }
  function pullPose(cstep, w) {
    const R3 = O.Rigid, kin = cstep.kin, T = { D: { R: R3.IDENT, c: kin.P } };
    // 角を出しはじめるまでは、b は帯 L に、c は動かない部分 D に、ぴったり重なったまま動く。
    // 帯が裏返って見えるようになったら、重なりも逆順に見えるように、同じ剛体として前後を決める
    const closed = pullAngles(w).phi === 0;
    for (const [i, sp] of kin.pulls.entries()) {
      const e = pullEdge(kin, sp, w);
      if (!e) return null;
      T.L = { R: e.RL, c: kin.P };
      T['b1' + i] = { R: e.Rb, c: sp.P };
      T['b2' + i] = { R: R3.frameRot(sp.m, sp.H, e.Db, e.u), c: sp.P };
      T['c2' + i] = { R: R3.frameRot(sp.m, sp.H, sp.m, e.u), c: sp.P };
    }
    return cstep.pieces.map((pc) => {
      const tr = T[pc.plate];
      return { id: pc.id, pc, with: closed ? { b: 'L', c: 'D' }[pc.plate[0]] : null, T: tr, R: tr.R, p3: pc.pts.map((p) => R3.applyT(tr, p)) };
    });
  }

  // ---- swing（手前の束を、角のまわりに回して引き出す）------------------------
  // 1つの点 P から出る折り目だけで畳まれた部分（水風船の基本形など）で、手前に重なった束 M を、
  // P のまわりに回して横へ引き出す。束と残り S は、裏返る2枚 X・Y だけでつながっている。
  //   X：S 側の折り目 hx を軸に裏返り、M 側の折り目は mx → hx の反対側へ。Y も同じ（my → hy の反対側）
  //   どちらも同じ角度 turn だけ M の側を進めるときだけ、束は形を変えずに回れる（平行四辺形の4節リンク）
  // 返す形：{ P, at: つまむ角, turn, up: 束が上なら 1・下なら -1, role: 面ごとの 'M'|'X'|'Y'|'S', hx, hy, mx, my }
  const signedAngle = (a, b) => Math.atan2(G.cross(a, b), G.dot(a, b));
  function swingSpots(facets) {
    const js = joints(facets), n = facets.length;
    // 折れていないつながりでまとめた1枚ごとの番号
    const id = new Array(n).fill(-1), sheets = [];
    for (let i = 0; i < n; i++) if (id[i] < 0) { const g = Array.from(spread(js.filter((q) => q.flat), [i], () => true)); g.forEach((k) => { id[k] = sheets.length; }); sheets.push(g); }
    // 1枚ずつの組ごとに、共有する折り目
    const bonds = new Map();
    for (const q of js) {
      const a = id[q.i], b = id[q.j];
      if (q.flat || a === b) continue;
      const k = Math.min(a, b) + '|' + Math.max(a, b);
      if (!bonds.has(k)) bonds.set(k, { a: Math.min(a, b), b: Math.max(a, b), segs: [] });
      bonds.get(k).segs.push(q.seg);
    }
    const edges = Array.from(bonds.values());
    const near2 = sheets.map(() => []);
    edges.forEach((e) => { near2[e.a].push({ to: e.b, segs: e.segs }); near2[e.b].push({ to: e.a, segs: e.segs }); });
    const straight = (segs) => {       // ぜんぶ同じ直線にのっていれば、その直線
      const [p, q] = segs.reduce((m, x) => (G.len(G.sub(x[1], x[0])) > G.len(G.sub(m[1], m[0])) ? x : m));
      return segs.every((x) => x.every((r) => Math.abs(G.cross(G.norm(G.sub(q, p)), G.sub(r, p))) < 1e-5)) ? [p, q] : null;
    };
    // 裏返れる1枚：ちょうど2か所の折り目でつながっていて、その折り目が1点 P で交わる
    const flips = [];
    sheets.forEach((g, k) => {
      if (near2[k].length !== 2) return;
      const [l0, l1] = near2[k].map((q) => straight(q.segs));
      if (!l0 || !l1) return;
      const P = lineX(l0[0], l0[1], l1[0], l1[1]);
      if (!P || !isFinite(P[0]) || !isFinite(P[1])) return;
      const ray = (segs) => {          // P から折り目の向き。折り目が P の両側へのびていたら使えない
        const far = [].concat(...segs).reduce((m, p) => (G.len(G.sub(p, P)) > G.len(G.sub(m, P)) ? p : m));
        const d = G.norm(G.sub(far, P));
        return [].concat(...segs).every((p) => G.dot(G.sub(p, P), d) > -1e-5) ? d : null;
      };
      const d0 = ray(near2[k][0].segs), d1 = ray(near2[k][1].segs);
      if (d0 && d1) flips.push({ k, P, side: [{ to: near2[k][0].to, d: d0 }, { to: near2[k][1].to, d: d1 }] });
    });
    const out = [];
    const over = (i, j) => overlaps(facets[i].pts, facets[j].pts);
    for (let i = 0; i < flips.length; i++) for (let j = i + 1; j < flips.length; j++) {
      const A = flips[i], B = flips[j];
      if (G.len(G.sub(A.P, B.P)) > 1e-5) continue;
      // X・Y を外すと、ちょうど2つに分かれること
      const reach = (from) => {
        const set = new Set([from]), todo = [from];
        while (todo.length) for (const q of near2[todo.pop()]) if (q.to !== A.k && q.to !== B.k && !set.has(q.to)) { set.add(q.to); todo.push(q.to); }
        return set;
      };
      if (A.side.some((q) => q.to === B.k) || B.side.some((q) => q.to === A.k)) continue;
      const c0 = reach(A.side[0].to);
      if (c0.has(A.side[1].to) || c0.size + reach(A.side[1].to).size + 2 !== sheets.length) continue;
      for (const m of [0, 1]) {
        const M = m === 0 ? c0 : reach(A.side[1].to), S = m === 0 ? reach(A.side[1].to) : c0;
        const bm = B.side.findIndex((q) => M.has(q.to));
        if (bm < 0 || !S.has(B.side[1 - bm].to)) continue;
        const mx = A.side[m].d, hx = A.side[1 - m].d, my = B.side[bm].d, hy = B.side[1 - bm].d, P = A.P;
        const tx = 2 * signedAngle(mx, hx), ty = 2 * signedAngle(my, hy);
        if (Math.abs(tx - ty) > 2e-4 || Math.abs(tx) < 0.05 || Math.abs(signedAngle(mx, my)) < 1e-3) continue;
        const role = facets.map((_, f) => (id[f] === A.k ? 'X' : id[f] === B.k ? 'Y' : M.has(id[f]) ? 'M' : 'S'));
        // 束は、重なっているほかの紙よりぜんぶ上（またはぜんぶ下）にあること
        let up = 0, mixed = false;
        for (let f = 0; f < n && !mixed; f++) for (let g = 0; g < n; g++) {
          if (role[f] !== 'M' || role[g] === 'M' || facets[f].z === facets[g].z || !over(f, g)) continue;
          const s = Math.sign(facets[f].z - facets[g].z);
          if (up && s !== up) { mixed = true; break; }
          up = s;
        }
        if (mixed || !up) continue;
        // つまむ角：束の中でいちばん遠い点のうち、回る向きの先頭にあるもの
        const pts = [].concat(...facets.filter((_, f) => role[f] === 'M').map((f) => f.pts));
        const R = Math.max(...pts.map((p) => G.len(G.sub(p, P))));
        const mid = G.norm(G.add(mx, my));
        const at = pts.filter((p) => G.len(G.sub(p, P)) > R - 1e-4)
          .reduce((x, p) => (!x || signedAngle(mid, G.sub(p, P)) * Math.sign(tx) > signedAngle(mid, G.sub(x, P)) * Math.sign(tx) + 1e-6 ? p : x), null);
        out.push({ P, at, turn: tx, up, role, mx, hx, my, hy, z: Math.max(...facets.filter((_, f) => role[f] === 'M').map((f) => f.z)) });
      }
    }
    return out.sort((x, y) => y.up - x.up || Math.abs(x.turn) - Math.abs(y.turn) || y.z - x.z);
  }

  // 折り上がりの重なり順：閉じる直前の立体での前後から決める（nearEnd: 閉じる直前の位置）
  function endOrder(cstep, nearEnd, err) {
    const pieces = cstep.pieces;
    for (const it of nearEnd) { it.rank = it.pc.zStart; tagGroup(it); }
    const rels = O.Rigid.analyze(nearEnd, null).rels;
    // 平らにつながった面は同じ高さにそろえる。前後が食い違って決められないときは、面ごとの順にする
    const post = finish(pieces);
    const flat = joints(post).filter((q) => q.flat), n = pieces.length, root = pieces.map((_, i) => i);
    const find = (i) => (root[i] === i ? i : (root[i] = find(root[i])));
    flat.forEach((q) => { root[find(q.i)] = find(q.j); });
    const above = new Map();          // 下の1枚 → その上にあるもの
    rels.forEach((r, k) => {
      const [a, b] = k.split('|').map(Number), lo = find(r > 0 ? b : a), hi = find(r > 0 ? a : b);
      if (lo !== hi) { if (!above.has(lo)) above.set(lo, new Set()); above.get(lo).add(hi); }
    });
    const heads = Array.from(new Set(root.map((_, i) => find(i)))), level = new Map(), busy = new Set();
    const minZ = (h) => Math.min(...pieces.filter((_, i) => find(i) === h).map((pc) => pc.zStart));
    const order = [];
    const visit = (h) => {
      if (level.has(h)) return;
      if (busy.has(h)) throw new Error(err);
      busy.add(h);
      for (const u of above.get(h) || []) visit(u);
      level.set(h, 1); order.unshift(h);
    };
    heads.sort((a, b) => minZ(b) - minZ(a)).forEach(visit);
    for (let i = 0; i < n; i++) pieces[i].zEnd = order.indexOf(find(i));
    return finish(pieces);
  }
  function compileSwing(facets, step, sp) {
    const { P, turn, role, hx, hy } = sp;
    const ref = (d) => ({ type: 'reflect', a: P, b: G.add(P, d) });
    const ops = { M: [{ type: 'rotate', c: P, ang: turn, shift: [0, 0] }], X: [ref(hx)], Y: [ref(hy)], S: [] };
    const pieces = facets.map((f, i) => ({
      id: i, plate: role[i], pts: f.pts, face: f.face, m: f.m || ID, zStart: f.z, zEnd: f.z, ops: ops[role[i]], moved: role[i] !== 'S', kind: null,
      tags: role[i] !== 'S' && step.tag ? f.tags.concat([step.tag]) : f.tags.slice(),
    }));
    const p3 = (q) => [q[0], q[1], 0];
    const cstep = { type: 'pull', pieces, swing: { P: p3(P), mx: p3(sp.mx), my: p3(sp.my), hx: p3(hx), hy: p3(hy), up: sp.up } };
    cstep.adjSet = new Set(joints(facets).map((q) => q.i + '|' + q.j));
    const post = endOrder(cstep, swingPose(cstep, Math.PI - 1e-3), '角を引き出す：この角は、紙の重なりがからんでいて引き出せません');
    const size = (fs) => joints(fs).filter((q) => G.len(G.sub(q.seg[1], q.seg[0])) > 2e-3).length;
    if (size(pieces) !== size(post)) throw new Error('角を引き出す：この角は、ほかの部分とつながっているので引き出せません');
    cstep.post = post;
    cstep.endRanked = true;
    cstep.guides = [{ type: 'line', seg: null, kind: 'valley', mode: 'fold', arrow: [sp.at, applyOps(sp.at, ops.M, 1)] }];
    return cstep;
  }
  // w（0〜π）だけ裏返したときの立体の位置
  // w はまとまりごとの配列でもよい
  // ---- いったん開いてから折る（step.open）---------------------------------
  // 2つ折りの形を中心の折り目で開き、しっぽ（先）の付け根を内側で段に折って下げながら、また閉じる。形（post）は、閉じたまま折ったときと同じ。
  //   mid: 紙の中心線（紙の座標。これより手前の半分が、手前へ開く）  at: 首の点  body: 胴の背の先  head: 頭の背の先
  //   stem: 首の帯と頭のさかいの線  cut: 首の帯と胴のさかいの線（いくつでも）  bend: 首の帯が開くときにたわむ線の先
  //   tail: しっぽの付け根の点  folds: 段折りの2本の線の先（胴に近いほうから）  angle: 開く角度（度）
  // 手前の半分は、2点の間の線で回す動き（swingPlates）と同じ4本の線で開く。しっぽは、付け根の点のまわりの球面三角形で決まるので、紙はのびない。
  function openMotion(c, o) {
    const R3 = O.Rigid, V3 = R3.V, at3 = (v) => [v[0], v[1], 0], dir = (p, q) => at3(G.norm(G.sub(q, p)));
    // 首の帯は、開くあいだだけ bend の線でたわむ（折りすじは描かない）
    const js0 = joints(c.pieces);
    const onL = (p, [a, b]) => Math.abs(G.side(p, a, b)) < 1e-5 * G.len(G.sub(b, a)) + 1e-9;
    const paperSide = (pc) => Math.sign(G.side(affInv(pc.m || ID, G.centroid(pc.pts)), o.mid[0], o.mid[1]));
    const sides = c.pieces.map(paperSide), top = c.pieces.reduce((b, pc, i) => (pc.zStart > c.pieces[b].zStart ? i : b), 0);
    const front = sides.map((v) => v === sides[top]);
    const lineOf = (q, ls) => !q.flat && ls.some((l) => q.seg.every((p) => onL(p, l)));
    const parts = (js) => {
      const g = front.map(() => -1);
      let n = 0;
      front.forEach((f, i) => { if (f && g[i] < 0) { spread(js, [i], () => true).forEach((k) => { g[k] = n; }); n++; } });
      return g;
    };
    const inner = js0.filter((q) => front[q.i] && front[q.j]);
    const bodyG = parts(inner.filter((q) => !lineOf(q, o.cut)));
    const headG = parts(inner.filter((q) => !lineOf(q, o.cut) && !lineOf(q, [o.stem])));
    const P = o.at;
    const inHead = c.pieces.map((pc, i) => front[i] && pc.pts.some((p) => G.len(G.sub(p, o.tip)) < 1e-5));
    const isBody = c.pieces.map((pc, i) => front[i] && pc.pts.some((p) => G.len(G.sub(p, o.tail)) < 1e-5));
    const bodies = new Set(bodyG.filter((g, i) => isBody[i])), heads = new Set(headG.filter((g, i) => inHead[i]));
    const plate = c.pieces.map((pc, i) => {
      const f = front[i];
      if (pc.ops.length) return (pc.ops.length > 1 ? 'T' : 'W') + (f ? 'f' : 'b');
      return !f ? 'S' : bodies.has(bodyG[i]) ? 'Y' : heads.has(headG[i]) ? 'X' : 'M';
    });
    const bend = [P, o.bend], headSide = Math.sign(G.side(o.head, P, o.bend));
    const pieces = [], post = [];
    c.pieces.forEach((pc, i) => {
      const add = (pts, pl, seam) => {
        const tag = seam ? [ghostTag(seam.map((p) => affInv(pc.m || ID, p)))] : [];
        pieces.push(Object.assign({}, pc, { pts, plate: pl, tags: pc.tags.concat(tag) }));
        post.push(Object.assign({}, c.post[i], { pts: pts.map((p) => applyOps(p, pc.ops, 1)), tags: c.post[i].tags.concat(tag) }));
      };
      if (plate[i] !== 'M') { add(pc.pts, plate[i]); return; }
      const h = halves(pc, bend[0], bend[1], headSide), big = (g) => g && Math.abs(G.area(g.pts)) > 1e-7;
      if (big(h.mv) && big(h.st)) { const e = edgeOn(h.mv, bend[0], bend[1]); add(h.mv.pts, 'X', e); add(h.st.pts, 'M', e); }
      else add(pc.pts, big(h.mv) ? 'X' : 'M');
    });
    c.pieces = pieces; c.post = post;
    const js = joints(pieces).filter((q) => G.len(G.sub(q.seg[1], q.seg[0])) > 2e-3);
    c.adjSet = new Set(js.map((q) => q.i + '|' + q.j));
    c.opens = true; c.endRanked = true;
    // つなぎ目で同じ点にある頂点の組
    const knot = new Map();
    for (const q of js) for (const p of q.seg) {
      const vs = [q.i, q.j].map((i) => [i, pieces[i].pts.findIndex((x) => G.len(G.sub(x, p)) < 1e-6)]);
      if (vs.some(([, v]) => v < 0)) continue;
      const [a, b] = vs.map((x) => knot.get(x.join()) || [x]), all = a === b ? a : a.concat(b);
      all.forEach((x) => knot.set(x.join(), all));
    }
    const knots = [...new Set(knot.values())].filter((l) => new Set(l.map(([i]) => pieces[i].plate)).size > 1);
    const k = { P: at3(P), hx: dir(P, o.head), mx: dir(P, o.bend), hy: dir(P, o.body), my: dir(P, o.cut[0][1]), up: 1 };
    const down = V3.norm(V3.sub(k.my, V3.mul(k.hy, V3.dot(k.my, k.hy))));   // 背から見た、体の側
    if (R3.matVec(swingPlates(k, 0.5).Y.R, down)[2] < 0) k.up = -1;
    const v0 = dir(o.tail, o.folds[0]), m0 = dir(o.tail, o.folds[1]), h = k.hy, c0 = at3(o.tail);
    const ang = (a, b) => Math.acos(Math.max(-1, Math.min(1, V3.dot(a, b))));
    const tau = ang(m0, h), inward = Math.sign(R3.matVec(R3.axisRot(v0, 0.1), m0)[2]) || 1;
    const step = (t, a, b) => ease(Math.max(0, Math.min(1, (t - a) / (b - a))));
    c.poseAt = (t) => {
      const w = (o.angle || 120) * Math.PI / 180 * (step(t, 0, 0.36) - step(t, 0.62, 1)), u = step(t, 0.34, 0.64);
      const T = swingPlates(k, w), y = R3.matVec(T.Y.R, down);
      const phi = Math.atan2(y[2], V3.dot(y, down)), e = R3.matVec(R3.axisRot(h, (V3.dot(V3.cross(h, down), y) < 0 ? -1 : 1) * Math.abs(phi) / 2), down);
      // 段の折り目 m：胴とつながる折り目 v0 を軸に、内側（開いた側）へ 0〜180度 起きて裏返る
      const m = R3.matVec(R3.axisRot(v0, inward * Math.PI * u), m0);
      // しっぽの背は、開いた体のまん中の面の中で、m との角度 tau を保って下がる
      const A = V3.dot(m, h), B = V3.dot(m, e);
      const th = Math.atan2(B, A) - Math.acos(Math.max(-1, Math.min(1, Math.cos(tau) / Math.hypot(A, B))));
      const tl = V3.add(V3.mul(h, Math.cos(th)), V3.mul(e, Math.sin(th)));
      const n = V3.norm(V3.cross(h, e)), mir = (v) => V3.sub(v, V3.mul(n, 2 * V3.dot(v, n)));
      T.Wb = { R: R3.frameRot(v0, m0, v0, m), c: c0 };
      T.Tb = { R: R3.frameRot(h, m0, tl, m), c: c0 };
      T.Wf = { R: R3.frameRot(v0, m0, mir(v0), mir(m)), c: c0 };
      T.Tf = { R: R3.frameRot(h, m0, tl, mir(m)), c: c0 };
      // 付け根の点は背の上にあるので、どの板の回転でも動かない
      const p3 = pieces.map((pc) => pc.pts.map((p) => R3.applyT(T[pc.plate], p)));
      for (const s of knots) {   // 折りこんだ角の、わずかなたわみ：首の側の点を、胴の側にそろえる
        const [f0, v0] = s.find(([f]) => pieces[f].plate === 'Y') || s[0];
        for (const [f, v] of s) if (pieces[f].plate === 'M') p3[f][v] = p3[f0][v0];
      }
      // 開いて裏返った半分どうしが同じ平面に並ぶときの前後は、もとの重なりの逆になる
      const view = viewOf(c), away = (pl) => V3.dot(R3.matVec(T[pl].R, [0, 0, 1]), V3.sub([view.c[0], view.c[1], view.f], k.P)) < 0;   // 見る人から見て裏返っているか
      const turned = (pl) => (/^[YWT]/.test(pl) ? pl[1] !== 'b' && away('Y') : away(pl));
      return pieces.map((pc, i) => ({ id: i, pc, R: T[pc.plate].R, p3: p3[i], at: (turned(pc.plate) ? -1 : 1) * (t > 0.5 ? pc.zEnd : pc.zStart) }));
    };
    // 始めと終わりが、平らな形と合うときだけ使う
    const fits = (t, at) => c.poseAt(t).every((it) => it.p3.every((p, v) => G.len(G.sub(p, at[it.id].pts[v])) < 1e-3 && Math.abs(p[2]) < 1e-3));
    return fits(0, pieces) && fits(1, post);
  }
  // 頭だけを下側から少し開き、鼻先を2枚の間へ押しこみながら段に折って、また閉じる（open.nose）。形（post）は、閉じたまま折ったときと同じ。
  //   mid: 紙の中心線（紙の座標）  tip: 鼻先  head: 頭の背の、首の側の先  stem: 頭と首のさかいの線
  //   at: 段の2本の線が集まる、下のふちの点  folds: 2本の線が背と交わる点（首に近いほうから）  angle: 開く角度（度）
  // 手前と奥は、背をふくむ面について対称に動く。首に近いほど開き方を小さくするので、頭の紙はわずかにたわみ、首から後ろは動かない。
  function noseMotion(c, o) {
    const R3 = O.Rigid, V3 = R3.V, P = c.pieces, [A, B] = o.folds, Q = o.at, T = o.tip;
    const side = P.map((pc) => Math.sign(G.side(affInv(pc.m || ID, G.centroid(pc.pts)), o.mid[0], o.mid[1])));
    const top = P.reduce((b, pc, i) => (pc.zStart > P[b].zStart ? i : b), 0), front = side.map((v) => v === side[top]);
    const js = joints(P), onStem = (q) => q.seg.every((p) => Math.abs(G.side(p, o.stem[0], o.stem[1])) < 1e-6);
    const inner = js.filter((q) => front[q.i] === front[q.j] && (q.flat || !onStem(q)));
    const head = spread(inner, P.map((_, i) => i).filter((i) => P[i].moved), () => true);
    const zone = P.map((pc, i) => (pc.ops.length > 1 ? 'N' : pc.ops.length ? 'W' : head.has(i) ? 'H' : 'S'));
    // 背の向き a（鼻先 → 首）と、それに直角で頭のある向き y
    const a = G.norm(G.sub(o.head, T)), y0 = [-a[1], a[0]], y = G.dot(G.sub(Q, T), y0) > 0 ? y0 : G.mul(y0, -1);
    const uv = (p) => [G.dot(G.sub(p, T), a), G.dot(G.sub(p, T), y)];   // 背の上の位置と、背からの離れ
    const sA = Math.max(...c.post.flatMap((f, i) => (zone[i] === 'W' ? f.pts.map((p) => uv(p)[0]) : []))), sEnd = uv(o.head)[0], pt = (u, v, h) => { const q = G.add(T, G.add(G.mul(a, u), G.mul(y, v))); return [q[0], q[1], h]; };
    const turn = (p, half) => {   // 頭の点：背のまわりに half だけ開く
      const [u, v] = uv(p), k = Math.max(0, Math.min(1, (sEnd - u) / (sEnd - sA)));
      return v <= 0 ? pt(u, v, 0) : pt(u, v * Math.cos(half * k), v * Math.sin(half * k));
    };
    const rot = (v, w) => [v[0] * Math.cos(w) - v[1] * Math.sin(w), v[0] * Math.sin(w) + v[1] * Math.cos(w)];
    const lenAB = G.len(G.sub(B, A)), lenBT = G.len(G.sub(T, B)), lenQT = G.len(G.sub(T, Q)), hand = Math.sign(G.side(T, B, Q));
    const part = (t, x0, x1) => ease(Math.max(0, Math.min(1, (t - x0) / (x1 - x0))));
    // 3点のうつり先から、同じ面の点をうつす
    const plane = (f, g) => {
      const e1 = G.sub(f[1], f[0]), e2 = G.sub(f[2], f[0]), det = G.cross(e1, e2), E1 = V3.sub(g[1], g[0]), E2 = V3.sub(g[2], g[0]);
      return {
        R: R3.frameRot([e1[0], e1[1], 0], [e2[0], e2[1], 0], E1, E2),
        pt: (p) => { const d = G.sub(p, f[0]), x = G.cross(d, e2) / det, z = G.cross(e1, d) / det; return V3.add(g[0], V3.add(V3.mul(E1, x), V3.mul(E2, z))); },
      };
    };
    const at3 = (p) => [p[0], p[1], 0];
    c.opens = true; c.endRanked = true;
    c.adjSet = new Set(js.map((q) => q.i + '|' + q.j));
    c.poseAt = (t) => {
      const half = (o.angle || 80) * Math.PI / 360 * (part(t, 0, 0.32) - part(t, 0.68, 1)), u = part(t, 0.24, 0.72);
      const Q3 = turn(Q, half), Q2 = [Q3[0], Q3[1]];
      // 背のうちの段の部分 AB は、2枚の間を通って反対側へ押しこまれる
      const b0 = G.norm(G.sub(B, A)), q = G.norm(G.sub(Q2, A)), beta = Math.atan2(G.cross(b0, q), G.dot(b0, q));
      const B2 = G.add(A, G.mul(rot(b0, 2 * beta * u), lenAB));
      // 鼻先は、B と Q からの長さを保つ
      const d = G.sub(Q2, B2), L = G.len(d), r2 = lenQT * lenQT - Q3[2] * Q3[2], x = (lenBT * lenBT - r2 + L * L) / (2 * L), z = Math.sqrt(Math.max(0, lenBT * lenBT - x * x));
      const n = [-d[1] / L, d[0] / L], cand = [1, -1].map((k) => G.add(G.add(B2, G.mul(d, x / L)), G.mul(n, k * z)));
      const T2 = cand.find((p) => Math.sign(G.side(p, B2, Q2)) === hand) || cand[0];
      const W = plane([A, Q, B], [at3(A), Q3, at3(B2)]), N = plane([B, Q, T], [at3(B2), Q3, at3(T2)]);
      const H = { R: R3.axisRot([a[0], a[1], 0], (G.cross(a, y) > 0 ? 1 : -1) * half), pt: (p) => turn(p, half) }, S = { R: R3.IDENT, pt: at3 };
      const M = { W, N, H, S };
      const pose = P.map((pc, i) => {
        const m = M[zone[i]], f = front[i], k = [1, 1, -1];
        return { id: i, pc, with: zone[i] + (f ? 'f' : 'b'), R: f ? m.R : m.R.map((row, e) => row.map((v, g) => v * k[e] * k[g])),
          p3: pc.pts.map((p) => { const v = m.pt(p); return f ? v : [v[0], v[1], -v[2]]; }) };
      });
      // たわんだ頭の紙どうしと、首から後ろの紙の前後は、始めの重なりのまま
      // 鼻先は頭の2枚の間にあるので、手前の頭より奥、奥の頭より手前
      const calm = (i) => zone[i] === 'H' || zone[i] === 'S';
      pose.tie = (X, Y) => {
        const p = calm(X.id), q = calm(Y.id);
        return p && q ? Math.sign(X.pc.zStart - Y.pc.zStart) : p ? (front[X.id] ? 1 : -1) : q ? (front[Y.id] ? -1 : 1) : 0;
      };
      return pose;
    };
    const ax = [a[0], a[1], 0], tilt = Math.sign(R3.matVec(R3.axisRot(ax, 0.1), at3(y))[2]) || 1;
    c.camAt = (t) => ({ R: R3.axisRot(ax, tilt * (o.tilt == null ? 30 : o.tilt) * Math.PI / 180 * Math.sin(Math.PI * t)), c: at3(A) });
    const fits = (t, at) => c.poseAt(t).every((it) => it.p3.every((p, v) => G.len(G.sub(p, at[it.id].pts[v])) < 1e-3 && Math.abs(p[2]) < 1e-3));
    return fits(0, P) && fits(1, c.post);
  }
  // 2つ折りの胴の背を少し開き、首の付け根を間へ押しこみながら首を持ち上げて閉じる（open.neck）。形（post）は、閉じたまま折ったときと同じ。
  //   mid: 紙の中心線（紙の座標）  at: 首と胴の背（折り目）の上で、段の2本の線が集まる点  crease: 胴の側の線の先  fold: 首の側の線の先
  //   neck: 首の先  tail: しっぽ { at: 付け根の点（背の折り目の上）, crease: 付け根の折り目の先, tip: しっぽの先 }  angle: 開く角度（度）
  // 手前と奥は、背をふくむ面について対称に動く。どの紙も板のままで、のびない。しっぽは、開いた胴に合わせて少しだけ上下する
  // 段の紙は、胴の側の線のまわりに半回転する。その線で折り返してある前脚は、同じ1枚なので、いっしょに前へ出る
  function neckMotion(c, o) {
    const R3 = O.Rigid, V3 = R3.V, P = c.pieces, C = o.at;
    const side = P.map((pc) => Math.sign(G.side(affInv(pc.m || ID, G.centroid(pc.pts)), o.mid[0], o.mid[1])));
    const top = P.reduce((b, pc, i) => (pc.zStart > P[b].zStart ? i : b), 0), front = side.map((v) => v === side[top]);
    // 折り返しが奇数回なら段の紙（と前脚）、偶数回なら首
    const zone = P.map((pc) => (!pc.ops.length ? 'S' : reflectCount(pc.ops) % 2 ? 'K' : 'N'));
    // 背の折り目の向き a（しっぽ → 首）と、それに直角で胴のある向き y
    const a = G.norm(G.sub(o.neck, C)), y0 = [-a[1], a[0]], y = G.dot(G.sub(o.crease, C), y0) > 0 ? y0 : G.mul(y0, -1);
    const uv = (p, o0) => [G.dot(G.sub(p, o0 || C), a), G.dot(G.sub(p, o0 || C), y)], to = (u, v, h) => { const q = G.add(C, G.add(G.mul(a, u), G.mul(y, v))); return [q[0], q[1], h]; };
    const v3 = (u, v, h) => V3.sub(to(u, v, h), [C[0], C[1], 0]), at3 = (p) => [p[0], p[1], 0];
    const Q = o.tail.at, onQ = (q) => q.seg.every((p) => Math.abs(G.side(p, Q, o.tail.crease)) < 1e-6), js = joints(P);
    // しっぽ：先をふくみ、付け根の折り目の手前までつながる紙
    spread(js.filter((q) => zone[q.i] === 'S' && zone[q.j] === 'S' && !onQ(q)), P.map((_, i) => i).filter((i) => zone[i] === 'S' && P[i].pts.some((p) => G.len(G.sub(p, o.tail.tip)) < 1e-5)), () => true).forEach((i) => { zone[i] = 'T'; });
    const e = uv(o.crease), m0 = uv(o.fold), th = Math.atan2(m0[1], m0[0]), M0 = v3(Math.cos(th), Math.sin(th), 0), A3 = v3(1, 0, 0);
    const hinge0 = V3.norm(v3(e[0], e[1], 0)), spin = -(Math.sign(R3.matVec(R3.axisRot(hinge0, 0.1), M0)[2]) || 1);
    const f0 = uv(o.tail.crease, Q), t0 = uv(o.tail.tip, Q), F0 = v3(...G.norm(f0), 0), T0 = v3(...G.norm(t0), 0), tau = Math.acos(V3.dot(F0, T0));
    const part = (t, x0, x1) => ease(Math.max(0, Math.min(1, (t - x0) / (x1 - x0))));
    // 背をふくむ面の中で、折り目 m との角度 w を保つ向き
    const keep = (m, w, k) => { const mu = V3.dot(m, A3), mv = V3.dot(m, v3(0, 1, 0)), psi = Math.atan2(mv, mu) + k * Math.acos(Math.max(-1, Math.min(1, Math.cos(w) / Math.hypot(mu, mv)))); return v3(Math.cos(psi), Math.sin(psi), 0); };
    c.opens = true; c.endRanked = true;
    c.adjSet = new Set(js.map((q) => q.i + '|' + q.j));
    c.poseAt = (t) => {
      const half = (o.angle || 60) * Math.PI / 360 * (part(t, 0, 0.28) - part(t, 0.74, 1)), w = Math.PI * part(t, 0.16, 0.84);
      const tip = R3.axisRot(A3, (G.cross(a, y) > 0 ? 1 : -1) * half), hinge = R3.matVec(tip, hinge0);
      const K = R3.matMul(R3.axisRot(hinge, spin * w), tip), m = R3.matVec(K, M0);
      // 首の背は、2枚のまん中の面の上で、段の線との角度を保つ
      const N = R3.frameRot(M0, A3, m, keep(m, th, -1)), F1 = R3.matVec(tip, F0), T = R3.frameRot(F0, T0, F1, keep(F1, tau, 1));
      const R = { K, N, T, S: tip }, flip = [1, 1, -1];
      const pose = P.map((pc, i) => {
        const z = zone[i], f = front[i];
        return { id: i, pc, with: z + (f ? 'f' : 'b'), R: f ? R[z] : R[z].map((row, x) => row.map((n, g) => n * flip[x] * flip[g])),
          p3: pc.pts.map((p) => { const q = R3.applyT({ R: R[z], c: at3(z === 'T' ? Q : C) }, at3(p)); return f ? q : [q[0], q[1], -q[2]]; }) };
      });
      // 段の紙のうち、始めに胴の内側にはさまっている角は、たわんで抜けてくる。胴との前後は、始めから終わりまで変わらない
      pose.tie = (A, B) => {
        const [k, q] = zone[A.id] === 'K' ? [A.id, B.id] : [B.id, A.id];
        return zone[k] === 'K' && zone[q] === 'S' && front[k] === front[q] && (P[k].zStart < P[q].zStart) === front[k] && overlaps(P[k].pts, P[q].pts) ? Math.sign(A.pc.zStart - B.pc.zStart) : 0;
      };
      return pose;
    };
    const ax = A3, tilt = Math.sign(R3.matVec(R3.axisRot(ax, 0.1), v3(0, 1, 0))[2]) || 1;
    c.camAt = (t) => ({ R: R3.axisRot(ax, tilt * (o.tilt == null ? 24 : o.tilt) * Math.PI / 180 * Math.sin(Math.PI * t)), c: at3(C) });
    const fits = (t, at) => c.poseAt(t).every((it) => it.p3.every((p, v) => G.len(G.sub(p, at[it.id].pts[v])) < 1e-3 && Math.abs(p[2]) < 1e-3));
    return fits(0, P) && fits(1, c.post);
  }
  // 両側へかぶせてある首を、胴を本のように開いて、付け根の三角といっしょに2枚の間へ通し、細くしながら持ち上げて閉じる（open.slim）。
  // 形（post）は、閉じたまま折ったときと同じ。座標は手順の前の形のもの
  //   mid: 紙の中心線（紙の座標）  at: 胴の背の、開いても動かない点  top: 首をかぶせた線が背と交わる点  arm: その線の、背と反対の端（手の先）
  //   cross: 折り線が集まる点  tip: 首の先  cuts: cross から首のふちへの2本の線の先（首に近いほうから）
  //   tail: しっぽ { at: かぶせた線が背と交わる点, tip: しっぽの先 }  angle: 開く角度（度）
  // 手前と奥は、背をふくむ面について対称に動く。cross のまわりの面は、どれも板のままで、のびない：
  //   背の点 top が at のまわりに回るのにつれて、cross・首の先の順に、辺の長さから位置が決まる
  function slimMotion(c, o) {
    const R3 = O.Rigid, V3 = R3.V, P = c.pieces, C = o.at, len = (p, q) => G.len(G.sub(p, q));
    const side = P.map((pc) => Math.sign(G.side(affInv(pc.m || ID, G.centroid(pc.pts)), o.mid[0], o.mid[1])));
    const lead = P.reduce((b, pc, i) => (pc.zStart > P[b].zStart ? i : b), 0), front = side.map((v) => v === side[lead]);
    const js = joints(P), on = (q, a, b) => q.seg.every((p) => Math.abs(G.side(p, a, b)) < 1e-6), has = (i, p) => P[i].pts.some((v) => len(v, p) < 1e-5);
    // 首（かぶせてある紙）は、動く紙のうち、かぶせた線をこえずに首の先とつながるもの
    const ids = P.map((_, i) => i), flap = spread(js.filter((q) => P[q.i].moved && P[q.j].moved && !on(q, o.top, o.arm)), ids.filter((i) => P[i].moved && has(i, o.tip)), () => true);
    const tail = spread(js.filter((q) => !P[q.i].moved && !P[q.j].moved && !on(q, o.tail.at, o.arm)), ids.filter((i) => !P[i].moved && has(i, o.tail.tip)), () => true);
    const Q = o.cross, beside = (p, a, r) => G.side(p, Q, a) * G.side(r, Q, a) > 0;
    const [N1, N2] = o.cuts;
    const zone = P.map((pc, i) => {
      if (!pc.moved) return tail.has(i) ? 'L' : 'S';
      const m = G.centroid(pc.pts);
      if (!flap.has(i)) return beside(m, C, o.arm) ? 'B' : 'A';
      return !beside(m, o.tip, N1) ? 'F' : beside(m, N1, o.tip) ? 'N' : beside(m, N2, N1) ? 'M' : 'H';
    });
    // at から手の先への向き a と、それに直角で top のある向き b
    const a = G.norm(G.sub(o.arm, C)), b0 = [-a[1], a[0]], b = G.dot(G.sub(o.top, C), b0) > 0 ? b0 : G.mul(b0, -1);
    const v3 = (u, v, h) => [a[0] * u + b[0] * v, a[1] * u + b[1] * v, h], at3 = (p) => [p[0], p[1], 0], C3 = at3(C);
    const lCA = len(C, o.top), lCQ = len(C, Q), lCP = len(C, o.arm), lAT = len(o.top, o.tip), lQT = len(Q, o.tip);
    const angQ = (p, q) => { const u = G.norm(G.sub(p, Q)), v = G.norm(G.sub(q, Q)); return Math.acos(Math.max(-1, Math.min(1, G.dot(u, v)))); };
    const g1 = angQ(o.tip, N1), g2 = angQ(N1, N2), g3 = angQ(N2, o.arm);
    const cA = G.dot(G.norm(G.sub(o.top, C)), G.norm(G.sub(Q, C))), cP = G.dot(a, G.norm(G.sub(Q, C)));
    const hand0 = Math.sign(G.cross(G.sub(Q, o.top), G.sub(o.tip, o.top)));
    // 3点のうつり先から、同じ面の点をうつす
    const plane = (f, g) => {
      const e1 = G.sub(f[1], f[0]), e2 = G.sub(f[2], f[0]), det = G.cross(e1, e2), E1 = V3.sub(g[1], g[0]), E2 = V3.sub(g[2], g[0]);
      return {
        R: R3.frameRot([e1[0], e1[1], 0], [e2[0], e2[1], 0], E1, E2),
        pt: (p) => { const d = G.sub(p, f[0]), x = G.cross(d, e2) / det, z = G.cross(e1, d) / det; return V3.add(g[0], V3.add(V3.mul(E1, x), V3.mul(E2, z))); },
      };
    };
    // 首のふちの側の3枚は、2本の線で同じ角度 w ずつ、逆向きに折れる。はしからはしまでの角度が合う w を探す
    const chain = (w, k) => {
      const X = [1, 0, 0], Z = [0, 0, 1], M1 = R3.matVec(R3.axisRot(Z, g1), X);
      const R1 = R3.axisRot(M1, k * w), n1 = R3.matVec(R1, Z), M2 = R3.matVec(R3.axisRot(n1, g2), M1);
      const n2 = R3.matVec(R3.axisRot(M2, -k * w), n1);
      return [X, M1, M2, R3.matVec(R3.axisRot(n2, g3), M2)];
    };
    const part = (t, x0, x1) => ease(Math.max(0, Math.min(1, (t - x0) / (x1 - x0))));
    const lift = o.lift || 1;
    const solve = (h, psi) => {
      const pa = v3(Math.cos(h), 0, Math.sin(h)), aa = v3(Math.cos(psi), Math.sin(psi), 0), u = V3.dot(pa, aa);
      // cross：背・手の先との角度を保つ向き。はじめは上、終わりは2枚の間
      // 閉じきる直前は aa と pa がほとんど同じ向きになる。小さい数どうしの割り算で誤差が広がらないよう、aa と、それに直角な向き pp で表す
      const n = V3.cross(aa, pa), nl = Math.hypot(...n), gap = V3.sub(pa, aa), cPA = Math.abs(cP - cA) < 1e-6 ? 0 : cP - cA;
      const pp = nl < 1e-9 ? [0, 0, 0] : V3.mul(V3.sub(pa, V3.mul(aa, u)), 1 / nl), y = nl < 1e-9 ? 0 : (cPA + cA * V3.dot(gap, gap) / 2) / nl;
      const up = v3(0, 1, 0), s = V3.mul(nl < 1e-9 ? up : V3.mul(n, (V3.dot(n, up) > 0 ? 1 : -1) / nl), -Math.sqrt(Math.max(0, 1 - cA * cA - y * y)));
      const q = V3.add(V3.add(V3.mul(aa, cA), V3.mul(pp, y)), s);
      const P3 = V3.add(C3, V3.mul(pa, lCP)), A3 = V3.add(C3, V3.mul(aa, lCA)), Q3 = V3.add(C3, V3.mul(q, lCQ));
      // 首の先：背の面の中で、top・cross からの長さを保つ
      const d = [Q3[0] - A3[0], Q3[1] - A3[1]], L = G.len(d), rq = lQT * lQT - Q3[2] * Q3[2], e = (lAT * lAT - rq + L * L) / (2 * L), z = Math.sqrt(Math.max(0, lAT * lAT - e * e));
      const n2 = [-d[1] / L, d[0] / L], T3 = [1, -1].map((k) => [A3[0] + d[0] * e / L + n2[0] * k * z, A3[1] + d[1] * e / L + n2[1] * k * z, 0]).find((p) => Math.sign(G.cross(d, G.sub(p, A3))) === hand0) || [A3[0], A3[1], 0];
      const td = V3.norm(V3.sub(T3, Q3)), pd = V3.norm(V3.sub(P3, Q3)), want = V3.dot(td, pd);
      let lo = 0, hi = Math.PI;
      for (let i = 0; i < 50; i++) { const m = (lo + hi) / 2; if (V3.dot(chain(m, 1)[0], chain(m, 1)[3]) < want) lo = m; else hi = m; }
      const k = lift, ch = chain((lo + hi) / 2, k);
      const flat = Math.hypot(...V3.cross(td, pd)) < 1e-9, R = flat ? R3.IDENT : R3.frameRot(ch[0], ch[3], td, pd);
      const N3 = V3.add(Q3, V3.mul(R3.matVec(R, ch[1]), len(Q, N1))), M3 = V3.add(Q3, V3.mul(R3.matVec(R, ch[2]), len(Q, N2)));
      return { P3, A3, Q3, T3, N3, M3 };
    };
    // しっぽ：背の面の中で、かぶせた線との角度を保つ
    const B = o.tail.at, F0 = G.norm(G.sub(o.arm, B)), T0 = G.norm(G.sub(o.tail.tip, B)), tau = G.dot(F0, T0);
    const tailTip = (P3) => {
      const m = V3.norm(V3.sub(P3, at3(B))), ml = Math.hypot(m[0], m[1]), psi = Math.atan2(m[1], m[0]), w = Math.acos(Math.max(-1, Math.min(1, tau / ml))), k = Math.sign(G.cross(F0, T0));
      return [B[0] + Math.cos(psi + k * w) * len(B, o.tail.tip), B[1] + Math.sin(psi + k * w) * len(B, o.tail.tip), 0];
    };
    c.opens = true; c.endRanked = true;
    c.adjSet = new Set(js.map((q) => q.i + '|' + q.j));
    c.poseAt = (t) => {
      const h = (o.angle || 120) * Math.PI / 360 * (part(t, 0, 0.36) - part(t, 0.72, 1)), psi = Math.PI / 2 * (1 - part(t, 0.2, 0.74));
      const { P3, A3, Q3, T3, N3, M3 } = solve(h, psi), B3 = at3(B);
      const M = {
        S: plane([C, o.arm, B], [C3, P3, B3]), L: plane([B, o.arm, o.tail.tip], [B3, P3, tailTip(P3)]),
        A: plane([C, o.top, Q], [C3, A3, Q3]), B: plane([C, Q, o.arm], [C3, Q3, P3]), F: plane([Q, o.top, o.tip], [Q3, A3, T3]),
        N: plane([Q, o.tip, N1], [Q3, T3, N3]), M: plane([Q, N1, N2], [Q3, N3, M3]), H: plane([Q, N2, o.arm], [Q3, M3, P3]),
      };
      const flip = [1, 1, -1];
      const pose = P.map((pc, i) => {
        const m = M[zone[i]], f = front[i];
        return { id: i, pc, with: zone[i] + (f ? 'f' : 'b'), R: f ? m.R : m.R.map((row, x) => row.map((v, g) => v * flip[x] * flip[g])),
          p3: pc.pts.map((p) => { const v = m.pt(p); return f ? v : [v[0], v[1], -v[2]]; }) };
      });
      // しっぽの付け根は、足と胴の間にはさまったまま、わずかにたわむ。足・胴との前後は、始めから終わりまで変わらない
      pose.tie = (X, Y) => (zone[X.id] + zone[Y.id] === 'SL' || zone[X.id] + zone[Y.id] === 'LS') && front[X.id] === front[Y.id] ? Math.sign(X.pc.zStart - Y.pc.zStart) : 0;
      return pose;
    };
    const ax = [a[0], a[1], 0], tilt = Math.sign(R3.matVec(R3.axisRot(ax, 0.1), [b[0], b[1], 0])[2]) || 1;
    c.camAt = (t) => ({ R: R3.axisRot(ax, -tilt * (o.tilt == null ? 30 : o.tilt) * Math.PI / 180 * Math.sin(Math.PI * t)), c: C3 });
    const fits = (t, at) => c.poseAt(t).every((it) => it.p3.every((p, v) => G.len(G.sub(p, at[it.id].pts[v])) < 1e-3 && Math.abs(p[2]) < 1e-3));
    return fits(0, P) && fits(1, c.post);
  }
  // 2つ折りの胴を下側から少し開き、しっぽを平らなまま下げながら、付け根を2枚の間へ押しこんで閉じる（open.sink）。形（post）は、閉じたまま折ったときと同じ。
  //   mid: 紙の中心線（紙の座標）  at: 段の2本の線が集まる、上のふちの点  axis: 胴の上のふちの、反対の端  fold: 胴の側の線の先  back: しっぽの側の線の先（手前と奥がつながっている点）
  // 手前と奥の胴は、上のふちを軸に対称に開く。しっぽと back は、まん中の面の中で at のまわりに回るだけ。どの紙も板のままで、のびない
  function sinkMotion(c, o) {
    const R3 = O.Rigid, P = c.pieces, C = o.at, at3 = (p) => [p[0], p[1], 0], C3 = at3(C);
    const side = P.map((pc) => Math.sign(G.side(affInv(pc.m || ID, G.centroid(pc.pts)), o.mid[0], o.mid[1])));
    const lead = P.reduce((b, pc, i) => (pc.zStart > P[b].zStart ? i : b), 0), front = side.map((v) => v === side[lead]);
    const a = G.norm(G.sub(o.axis, C)), y0 = [-a[1], a[0]], y = G.dot(G.sub(o.fold, C), y0) > 0 ? y0 : G.mul(y0, -1);
    const ang = (p) => Math.atan2(G.dot(G.sub(p, C), y), G.dot(G.sub(p, C), a)), v3 = (u, v, h) => [a[0] * u + y[0] * v, a[1] * u + y[1] * v, h];
    const js = joints(P), top = (q) => q.seg.every((p) => Math.abs(G.side(p, C, o.axis)) < 1e-6);
    // 胴：開く紙。動く紙ととなり合う、動かない紙から、上のふちをこえずにつながるもの
    const seed = js.filter((q) => P[q.i].moved !== P[q.j].moved).map((q) => (P[q.i].moved ? q.j : q.i));
    const body = spread(js.filter((q) => !P[q.i].moved && !P[q.j].moved && !top(q)), seed, () => true);
    // 胴の外側に重なっている紙（足など）は、胴といっしょに開く
    const zs = [...body].map((i) => P[i].zStart), outer = (i) => P[i].zStart > Math.max(...zs) || P[i].zStart < Math.min(...zs);
    P.forEach((pc, i) => { if (!pc.moved && !body.has(i) && outer(i) && G.dot(G.sub(G.centroid(pc.pts), C), y) > 0) body.add(i); });
    const zone = P.map((pc, i) => (pc.moved ? (reflectCount(pc.ops) % 2 ? 'K' : 'T') : body.has(i) ? 'S' : 'N'));
    const f0 = ang(o.fold), b0 = ang(o.back), w = Math.abs(b0 - f0), F2 = v3(Math.cos(f0), Math.sin(f0), 0), B2 = v3(Math.cos(b0), Math.sin(b0), 0);
    const spin = Math.sign(R3.matVec(R3.axisRot(at3(a), 0.1), at3(y))[2]) || 1, turn = Math.sign(G.cross(a, y));
    c.opens = true; c.endRanked = true;
    c.adjSet = new Set(js.map((q) => q.i + '|' + q.j));
    c.poseAt = (t) => {
      const b = b0 + 2 * (f0 - b0) * ease(t), ch = (Math.cos(w) - Math.cos(b) * Math.cos(f0)) / (Math.sin(b) * Math.sin(f0)), h = Math.acos(Math.max(-1, Math.min(1, ch)));
      const S = R3.axisRot(at3(a), spin * h), F3 = R3.matVec(S, F2), B3 = v3(Math.cos(b), Math.sin(b), 0);
      const M = { S, K: R3.frameRot(F2, B2, F3, B3), T: R3.axisRot([0, 0, 1], turn * (b - b0)), N: R3.IDENT }, flip = [1, 1, -1];
      return P.map((pc, i) => {
        const m = M[zone[i]], f = front[i];
        return { id: i, pc, with: zone[i] + (f ? 'f' : 'b'), R: f ? m : m.map((row, u) => row.map((v, g) => v * flip[u] * flip[g])),
          p3: pc.pts.map((p) => { const q = R3.applyT({ R: m, c: C3 }, at3(p)); return f ? q : [q[0], q[1], -q[2]]; }) };
      });
    };
    c.camAt = (t) => ({ R: R3.axisRot(at3(a), -spin * (o.tilt == null ? 20 : o.tilt) * Math.PI / 180 * Math.sin(Math.PI * t)), c: C3 });
    const fits = (t, at) => c.poseAt(t).every((it) => it.p3.every((p, v) => G.len(G.sub(p, at[it.id].pts[v])) < 1e-3 && Math.abs(p[2]) < 1e-3));
    return fits(0, P) && fits(1, c.post);
  }
  // 段の線をずらして、外側の部分（たてがみ・頭・しっぽなど）を平らなまま回す（open.turn）。どのコマも平らに折りたたまれた形で、
  // 段の内側の折り目だけが、前の線から新しい線へすべっていく。外側の部分は、2本の線が交わる点のまわりに回る
  function turnMotion(c) {
    const R3 = O.Rigid, P = c.pieces, at3 = (p) => [p[0], p[1], 0];
    const two = P.find((pc) => pc.moved && pc.ops.length === 2);
    if (!two || P.some((pc) => pc.moved && pc.ops.length > 2)) return false;
    // ops は先にかかるほうから：前の線（開く折り目）、新しい線
    const [V, N] = two.ops, d1 = G.sub(V.b, V.a), d2 = G.sub(N.b, N.a), k = G.cross(d1, d2);
    if (Math.abs(k) < 1e-9) return false;
    const C = G.add(V.a, G.mul(d1, G.cross(G.sub(N.a, V.a), d2) / k));
    const near = (p) => Math.abs(G.side(p, V.a, V.b)) < 1e-6, on = (p) => Math.abs(G.side(p, N.a, N.b)) < 1e-6;
    // すべる折り目が通る紙は、2本の線の間におさまっていること
    if (P.some((pc) => pc.moved && pc.ops.length === 1 && !pc.pts.every((p) => near(p) || on(p)))) return false;
    const vN = G.norm(G.sub(N.b, N.a)), vV = G.norm(G.sub(V.b, V.a));
    let w = 2 * Math.atan2(G.cross(vV, vN), G.dot(vV, vN));
    w = Math.atan2(Math.sin(w), Math.cos(w));
    const C3 = at3(C), over = R3.axisRot(at3(vN), Math.PI);
    c.opens = true; c.endRanked = true;
    c.adjSet = new Set(joints(P).map((q) => q.i + '|' + q.j));
    c.poseAt = (t) => {
      const R = R3.axisRot([0, 0, 1], w * ease(t)), go = (p) => R3.applyT({ R, c: C3 }, at3(p));
      const pose = P.map((pc, i) => {
        const slid = pc.moved && pc.ops.length === 1;
        return { id: i, pc, at: c.post[i].z, R: slid ? (t < 0.5 ? R3.IDENT : over) : pc.moved ? R : R3.IDENT,
          p3: pc.pts.map((p) => (!pc.moved || (slid && on(p)) ? at3(p) : go(p))) };
      });
      // 前後は折り上がりの順で決める。すべる折り目の紙だけは、細くなって向きが変わるまで、始めの順のままにする
      const slid = (it) => it.pc.moved && it.pc.ops.length === 1, was = (X, Y) => Math.sign(X.pc.zStart - Y.pc.zStart);
      pose.tie = (X, Y) => (t < 0.5 && slid(X) + slid(Y) && overlaps(X.pc.pts, Y.pc.pts) ? was(X, Y) : 0);
      return pose;
    };
    const fits = (t, at) => c.poseAt(t).every((it) => it.p3.every((p, v) => G.len(G.sub(p, at[it.id].pts[v])) < 1e-3));
    return fits(0, P) && fits(1, c.post);
  }
  // 手順の inside: true（2つ折りの手前と奥を、同時に内側へ折る）。実物では2枚を少し開いて、手前の紙は手前のまま、奥の紙は奥のまま入れるので、
  // すれちがわない。重なっている組の前後を、始め（または折り上がり）の順のまま変えない。始めと終わりで前後が変わる組だけは、動きから決める
  function insideOrder(cstep) {
    if (cstep.insideMap && cstep.insideMap.post === cstep.post) return cstep.insideMap.map;
    const P = cstep.pieces, Q = cstep.post, map = new Map();
    for (let i = 0; i < P.length; i++) for (let j = i + 1; j < P.length; j++) {
      if (!P[i].moved && !P[j].moved) continue;
      const a = overlaps(P[i].pts, P[j].pts) ? Math.sign(P[i].zStart - P[j].zStart) : 0;
      const b = overlaps(Q[i].pts, Q[j].pts) ? Math.sign(Q[i].z - Q[j].z) : 0;
      const v = a && b ? (a === b ? a : 0) : a || b;
      if (v) { map.set(i + '|' + j, [v, !!a]); map.set(j + '|' + i, [-v, !!a]); }
    }
    // 途中でだけ重なる組も、手前のまとまりは手前のまま（まとまりどうしの前後が、ほかの組ですべて同じ向きのとき）
    const vote = new Map(), gk = (i, j) => P[i].group + '|' + P[j].group;
    for (const [k, [v]] of map) {
      const [i, j] = k.split('|').map(Number);
      if (P[i].moved && P[j].moved && P[i].group !== P[j].group) vote.set(gk(i, j), vote.has(gk(i, j)) && vote.get(gk(i, j)) !== v ? 0 : v);
    }
    for (let i = 0; i < P.length; i++) for (let j = 0; j < P.length; j++) {
      const v = i !== j && P[i].moved && P[j].moved && !map.has(i + '|' + j) && vote.get(gk(i, j));
      if (v) map.set(i + '|' + j, [v, false]);
    }
    cstep.insideMap = { post: Q, map };
    return map;
  }
  function swingPose(cstep, w) {
    swingSides(cstep);
    const T = (cstep.swings || [cstep.swing]).map((k, g) => swingPlates(k, Array.isArray(w) ? w[g] : w));
    return cstep.pieces.map((pc) => {
      const tr = T[pc.group || 0][pc.plate];
      return { id: pc.id, pc, T: tr, R: tr.R, p3: pc.pts.map((p) => O.Rigid.applyT(tr, p)) };
    });
  }
  // 時刻 t に、まとまりごとにどれだけ回っているか（0〜π）。折り上がりで重なるまとまりどうしは、
  // 同時にたおすとぶつかるので、下になるほうを少し先に、上になるほうを少しあとにする
  const SWING_LAG = 0.17, SWING_MIN = 1e-3;
  const sameSwing = (p, q) => {
    const eq = (a, b) => a.every((v, i) => Math.abs(v - b[i]) < 1e-6);
    return eq(p.P, q.P) && ((eq(p.hx, q.hx) && eq(p.hy, q.hy)) || (eq(p.hx, q.hy) && eq(p.hy, q.hx)));
  };
  function swingTurns(cstep, t) {
    const n = cstep.swings ? cstep.swings.length : 1, post = cstep.post;
    if (n < 2) return [Math.PI * ease(t)];
    if (!cstep.meets) {
      cstep.meets = [];
      // 同じ点に集まる同じ線で動くまとまり（重なった紙や、手前と奥の紙）は、時間をずらさず、いっしょに動かす
      for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) {
        if (sameSwing(cstep.swings[a], cstep.swings[b])) continue;
        const of = (g) => post.map((_, i) => i).filter((i) => cstep.pieces[i].moved && cstep.pieces[i].group === g);
        for (const i of of(a)) {
          const j = of(b).find((k) => overlaps(post[i].pts, post[k].pts));
          if (j != null) { cstep.meets.push([a, b, i, j]); break; }
        }
      }
    }
    const level = Array(n).fill(0);
    for (let r = 0; r < n; r++) for (const [a, b, i, j] of cstep.meets) {
      const [lo, hi] = post[i].z < post[j].z ? [a, b] : [b, a];
      level[hi] = Math.min(n - 1, Math.max(level[hi], level[lo] + 1));
    }
    const top = Math.max(...level), lag = top ? SWING_LAG : 0;
    return level.map((l) => Math.PI * ease(Math.max(0, Math.min(1, (t - (top ? lag * l / top : 0)) / (1 - lag)))));
  }
  // 起き上がる向き（up）は、折り上がりの重なりで決める。1本の線で手前の紙と奥の紙を同時に曲げると、
  // 線の山谷だけでは、どちらへ起きるか決まらない（ふくろを開いてつぶすときなど）。重なり順が後で直されたら、決め直す
  function swingSides(cstep) {
    if (!cstep.swings || !cstep.post) return;
    if (!cstep.rests) {
      const T = cstep.swings.map((k) => swingPlates(Object.assign({}, k, { up: 1 }), 0.5)), all = cstep.pieces.map((_, i) => i);
      const still = all.filter((i) => !cstep.pieces[i].moved);
      cstep.rests = [];
      for (const i of all) {
        const pc = cstep.pieces[i];
        if (pc.plate !== 'X' && pc.plate !== 'Y') continue;
        const h = O.Rigid.applyT(T[pc.group][pc.plate], G.centroid(pc.pts).concat([0]))[2];
        const on = still.filter((j) => overlaps(cstep.post[i].pts, cstep.post[j].pts));
        if (on.length && Math.abs(h) > 1e-6) cstep.rests.push([pc.group, i, on, Math.sign(h) * Math.abs(G.area(pc.pts))]);
      }
    }
    const vote = cstep.swings.map(() => 0);
    for (const [g, i, on, h] of cstep.rests) for (const j of on) vote[g] += h * Math.sign(cstep.post[i].z - cstep.post[j].z);
    cstep.swings.forEach((k, g) => { if (Math.abs(vote[g]) > 1e-9) k.up = Math.sign(vote[g]); });
    // つまみ折りで X と Y が同じ側へたおれるときは、折り上がりで外側（動かない紙から遠いほう）になる紙を、あとからかぶせる
    cstep.swings.forEach((k, g) => {
      if (!k.flat || k.flat.ks.length < 2 || k.flat.rel < 0) return;
      const of = (n) => cstep.pieces.map((_, i) => i).filter((i) => cstep.pieces[i].group === g && cstep.pieces[i].plate === n);
      let v = 0;
      for (const i of of('X')) for (const j of of('Y')) if (overlaps(cstep.post[i].pts, cstep.post[j].pts)) v += Math.sign(cstep.post[i].z - cstep.post[j].z);
      if (v) k.flat.k = Math[v * k.up > 0 ? 'max' : 'min'](...k.flat.ks);
    });
  }
  // 動かない紙の下から引き出される紙は、紙がたわんで抜けてくる。板のまま持ち上げると、動き始めたとたんに
  // 上の紙を突き抜けて手前へ飛び出して見えるので、抜けきるまで（重なって見えなくなるまで）は、始めの前後のままにする。
  // 折り終わりに、動かない紙の下へ入る紙も同じ（入り始めてからは、折り上がりの前後にする）
  const SWING_STEPS = 48;
  function swingHidden(cstep) {
    swingSides(cstep);
    const key = cstep.swings.map((k) => k.up + (k.flat ? '/' + k.flat.k : '')).join();
    if (cstep.hidden && cstep.hidden.key === key) return cstep.hidden;
    const P = cstep.pieces, all = P.map((_, i) => i), out = new Map();
    const poses = Array.from({ length: SWING_STEPS - 1 }, (_, n) => swingPose(cstep, Math.PI * (n + 1) / SWING_STEPS));
    const view = viewOf(cstep), flat = (it) => it.p3.map((p) => project([p[0], p[1]], p[2], view)), height = (it) => it.p3.reduce((t, p) => t + p[2], 0) / it.p3.length;
    const still = all.filter((i) => !P[i].moved);
    for (const i of all) {
      if (!P[i].moved) continue;
      for (const [end, z, pts] of [[false, (q) => P[q].zStart, (q) => P[q].pts], [true, (q) => cstep.post[q].z, (q) => cstep.post[q].pts]]) {
        const order = end ? poses.slice().reverse() : poses, h = Math.sign(height(order[0][i]));
        for (const j of still) {
          if ((z(i) - z(j)) * h >= 0 || !overlaps(pts(i), pts(j))) continue;
          let n = order.findIndex((pose) => !overlaps(flat(pose[i]), P[j].pts));
          if (n < 0 || n > SWING_STEPS / 2) n = SWING_STEPS / 2;
          const w = Math.PI * (n + 1) / SWING_STEPS, id = i + '|' + j, had = out.get(id) || {};
          out.set(id, Object.assign(had, end ? { from: Math.PI - w, last: Math.sign(z(i) - z(j)) } : { to: w, first: Math.sign(z(i) - z(j)) }));
        }
      }
    }
    // 同じまとまりの紙は、いっしょに抜けきる（1枚ずつ切りかえると、前後がひと回りして決まらなくなる）
    const team = cstep.swings.map((k, g) => cstep.swings.findIndex((q, h) => h === g || (q.up === k.up && sameSwing(k, q))));
    cstep.swings.forEach((_, g) => {
      const mine = (i) => team[P[i].group] === g;
      const own = [...out].filter(([id]) => mine(+id.split('|')[0])).map(([, q]) => q);
      const to = Math.max(0, ...own.map((q) => q.to || 0)), from = Math.min(Math.PI, ...own.map((q) => (q.last ? q.from : Math.PI)));
      for (const q of own) { if (q.to) q.to = to; if (q.last) q.from = from; }
      // 始め（終わり）には重なっていなくても、途中でその紙にかかる仲間は、同じ側を通る
      for (const [id, q] of [...out]) {
        const [m, j] = id.split('|').map(Number);
        if (!mine(m)) continue;
        for (const i of all) {
          if (i === m || !P[i].moved || !mine(i)) continue;
          const had = out.get(i + '|' + j) || {};
          if (q.to && !had.to && !overlaps(P[i].pts, P[j].pts)) Object.assign(had, { to, first: q.first });
          if (q.last && !had.last && !overlaps(cstep.post[i].pts, cstep.post[j].pts)) Object.assign(had, { from, last: q.last });
          if (had.to || had.last) out.set(i + '|' + j, had);
        }
      }
    });
    cstep.hidden = { key, map: out };
    return cstep.hidden;
  }
  function swingPlates(k, w) {
    const R3 = O.Rigid, V3 = R3.V;
    const tilt = Math.sign(R3.matVec(R3.axisRot(k.hx, 0.1), k.mx)[2]) || 1;
    if (k.flat) {
      const q = Math.sqrt(k.flat.k), turn = (v) => (w >= Math.PI ? Math.PI : 2 * Math.atan(v * Math.tan(w / 2))), ty = Math.sign(R3.matVec(R3.axisRot(k.hy, 0.1), k.my)[2]) || 1;
      const X = R3.axisRot(k.hx, tilt * k.up * turn(1 / q)), Y = R3.axisRot(k.hy, ty * k.up * k.flat.rel * turn(q));
      return {
        S: { R: R3.IDENT, c: k.P }, X: { R: X, c: k.P }, Y: { R: Y, c: k.P },
        M: { R: R3.frameRot(k.mx, k.my, R3.matVec(X, k.mx), R3.matVec(Y, k.my)), c: k.P },
      };
    }
    const RX = R3.axisRot(k.hx, tilt * k.up * w), mx = R3.matVec(RX, k.mx);
    // 向かい合う辺の長さが等しいので、hx ↔ my・mx ↔ hy を入れかえる半回転の軸がある
    const a = V3.norm(V3.add(mx, k.hy)), my = V3.sub(V3.mul(a, 2 * V3.dot(a, k.hx)), k.hx);
    return {
      S: { R: R3.IDENT, c: k.P },
      X: { R: RX, c: k.P },
      Y: { R: R3.frameRot(k.hy, k.my, k.hy, my), c: k.P },
      M: { R: R3.frameRot(k.mx, k.my, mx, my), c: k.P },
    };
  }

  // ---- ear（折りこまれた角を、耳のように引き出す）--------------------------
  // わきを折った紙（下の1枚 S と、折り返した F）を、折り目の途中の点 O を通る線で、2枚いっしょに折った形
  //（魚の基本形をつくる途中など）。F の角は、折った部分の下にはさまれている。この角を引き出して、わきを平らに開く。
  //   O から出る折り目：S–F が a、F–X が d、X–U が b、U–S が c（c と d は同じ向き h に重なる。a と b は重ならない）
  //   F に、角を通る折りすじ f と、それより a 側の折りすじ e がつく。e・f の間（L1）は e で折り返り、
  //   f・d の間（L2）・X・U は、平らにつながった1枚になる（c は折れたまま）
  // O のまわりの角度：S・F が A、X・U が B = π − A（B < A）。平らに畳めるのは、e と f の間が B のとき
  // 返す形：{ P, at: つまむ点, O, a, b, h, e, f, B, phi（f と d の間）, up, role: 面ごとの 'S'|'F'|'X'|'U' }
  function earSpots(facets) {
    const js = joints(facets).filter((q) => G.len(G.sub(q.seg[1], q.seg[0])) > 2e-3);
    const out = [], seen = new Set();
    const at = (seg, p) => (near5(seg[0], p) ? seg[1] : near5(seg[1], p) ? seg[0] : null);
    const sheetOf = (set) => spread(js.filter((q) => q.flat), set, () => true);
    const ang = (u, v) => Math.acos(Math.max(-1, Math.min(1, G.dot(u, v))));
    for (const q0 of js) for (const O0 of q0.seg) {
      if (q0.flat) continue;
      const paper = affInv(facets[q0.i].m || ID, O0), k0 = paper.map((v) => Math.round(v * 1e4)).join();
      if (seen.has(k0)) continue;
      seen.add(k0);
      const bent = js.filter((q) => !q.flat && at(q.seg, O0) && near5(affInv(facets[q.i].m || ID, O0), paper))
        .map((q) => ({ i: q.i, j: q.j, d: G.norm(G.sub(at(q.seg, O0), O0)) }));
      if (bent.length !== 4) continue;
      const sheets = [];
      const idx = (i) => { let k = sheets.findIndex((s) => s.has(i)); if (k < 0) { sheets.push(sheetOf([i])); k = sheets.length - 1; } return k; };
      bent.forEach((q) => { q.s = [idx(q.i), idx(q.j)]; });
      if (sheets.length !== 4 || bent.some((q) => q.s[0] === q.s[1])) continue;
      const link = (x, y) => bent.filter((q) => q.s.includes(x) && q.s.includes(y));
      const near = (k) => bent.filter((q) => q.s[0] === k || q.s[1] === k);
      if ([0, 1, 2, 3].some((k) => near(k).length !== 2)) continue;
      const other = (q, k) => (q.s[0] === k ? q.s[1] : q.s[0]);
      for (let u = 0; u < 4; u++) for (const c of near(u)) {
        const s = other(c, u), b = near(u).find((q) => q !== c), x = other(b, u);
        const d = near(x).find((q) => q !== b), f = other(d, x), a = link(f, s)[0];
        if (!a || f === u || f === s || !near5(c.d, d.d)) continue;
        const h = c.d, B = ang(b.d, h), A = ang(a.d, h);
        if (B < 0.15 || A - B < 0.15 || Math.abs(A + B - Math.PI) > 1e-4) continue;
        // S・F・X・U の順に重なっていること
        const at0 = (k, v) => { const p = G.add(O0, G.mul(v, 1e-3)); const fs = [...sheets[k]].filter((i) => contains(facets[i].pts, p)); return fs.length ? facets[fs[0]].z : null; };
        const side = G.norm(G.add(G.mul(b.d, 0.63), h)), z = [at0(s, side), at0(f, side), at0(x, side), at0(u, side)];
        if (z.includes(null)) continue;
        const up = Math.sign(z[3] - z[0]);
        if (!up || [0, 1, 2].some((i) => (z[i + 1] - z[i]) * up <= 0)) continue;
        // U の上に、ほかの紙がかぶさっていないこと
        const role = facets.map((_, i) => (sheets[u].has(i) ? 'U' : sheets[x].has(i) ? 'X' : sheets[f].has(i) ? 'F' : 'S'));
        if (facets.some((g, i) => role[i] === 'S' && [...sheets[u]].some((k) => (g.z - facets[k].z) * up > 0 && overlaps(g.pts, facets[k].pts)))) continue;
        // F の角のうち、引き出せる向きにあるもの（いちばん遠い角）
        const turn = Math.sign(G.cross(a.d, h));
        const dir = (p) => { const v = G.sub(p, O0), t = Math.atan2(G.cross(a.d, v) * turn, G.dot(a.d, v)); return t < -1e-6 ? t + 2 * Math.PI : t; };
        const pts = [].concat(...[...sheets[f]].map((i) => facets[i].pts));
        // 角：ほかの点がぜんぶ片側にある、とがった所（辺の途中の点は除く）
        const corner = (p) => {
          const vs = pts.filter((q) => !near5(p, q)).map((q) => G.norm(G.sub(q, p)));
          const r = vs[0], g = vs.map((v) => Math.atan2(G.cross(r, v), G.dot(r, v)));
          return Math.max(...g) - Math.min(...g) < Math.PI - 0.05;
        };
        const P = pts.filter((p) => G.len(G.sub(p, O0)) > 0.01 && dir(p) > B + 0.05 && dir(p) < A - 0.05 && corner(p))
          .reduce((m, p) => (!m || G.len(G.sub(p, O0)) > G.len(G.sub(m, O0)) + 1e-6 ? p : m), null);
        if (!P) continue;
        const t = dir(P), ray = (w) => G.sub(G.rotate(G.add(O0, a.d), O0, w * turn), O0);
        out.push({ P, at: G.lerp(P, O0, 0.12), O: O0, a: a.d, b: b.d, h, e: ray(t - B), f: ray(t), te: t - B, tf: t, dir, B, phi: A - t, up, role, z: z[3] });
      }
    }
    return out.sort((x, y) => y.z * y.up - x.z * x.up || y.up - x.up);
  }
  function compileEar(facets, step, sps) {
    const ref = (O0, d) => ({ type: 'reflect', a: O0, b: G.add(O0, d) });
    const zs = facets.map((f) => f.z), hi = Math.max(...zs), lo = Math.min(...zs), pieces = [];
    facets.forEach((f0, n) => {
      const i = sps.findIndex((sp) => sp.role[n] !== 'S');
      const add = (f, plate, ops, lv) => pieces.push({
        id: pieces.length, plate, pts: f.pts, face: f.face, m: f.m || ID, zStart: f.z, zEnd: !lv ? f.z : sps[i].up > 0 ? hi + lv : lo - lv, ops, moved: plate !== 'S', kind: null,
        tags: lv && step.tag ? f.tags.concat([step.tag]) : f.tags.slice(),
      });
      if (i < 0) return add(clone(f0), 'S', [], 0);
      const sp = sps[i], O0 = sp.O;
      if (sps.some((q, k) => k !== i && q.role[n] !== 'S')) throw new Error('角を引き出す：この2つの角は、同時には引き出せません');
      if (sp.role[n] === 'U') return add(clone(f0), 'U' + i, [], 2);
      if (sp.role[n] === 'X') return add(clone(f0), 'X' + i, [ref(O0, sp.b)], 2);
      // F：e・f の折りすじで分ける
      let parts = [clone(f0)];
      for (const r of [sp.e, sp.f]) parts = parts.flatMap((f) => {
        const { mv, st } = halves(f, O0, G.add(O0, r), 1);
        return mv && st && [mv, st].every((g) => G.dot(G.sub(G.centroid(g.pts), O0), r) > 0 || sp.dir(G.centroid(g.pts)) > sp.te) ? [mv, st] : [f];
      });
      for (const f of parts) {
        const t = sp.dir(G.centroid(f.pts));
        if (t < sp.te || t > sp.tf + sp.phi + 1e-6) add(f, 'F' + i, [], 0);
        else if (t < sp.tf) add(f, 'L' + i, [ref(O0, sp.e)], 1);
        else add(f, 'M' + i, [ref(O0, sp.h), ref(O0, sp.b)], 2);
      }
    });
    const post = finish(pieces);
    const size = (fs) => joints(fs).filter((q) => G.len(G.sub(q.seg[1], q.seg[0])) > 2e-3).length;
    if (size(pieces) !== size(post)) throw new Error('角を引き出す：この角は、ほかの部分とつながっているので引き出せません');
    const p3 = (v) => [v[0], v[1], 0];
    const cstep = { type: 'pull', pieces, post, endRanked: true, adjSet: new Set(joints(pieces).map((q) => q.i + '|' + q.j)),
      ears: sps.map((sp) => ({ O: p3(sp.O), a: p3(sp.a), b: p3(sp.b), h: p3(sp.h), e: p3(sp.e), f: p3(sp.f), B: sp.B, phi: sp.phi, up: sp.up, hand: Math.sign(G.cross(sp.a, sp.h)) * sp.up })),
      guides: sps.map((sp) => ({ type: 'line', seg: null, kind: 'valley', mode: 'fold', arrow: [sp.P, applyOps(sp.P, [ref(sp.O, sp.e)], 1)] })) };
    // 重なりの前後が、折る前・折った後と食い違わず、途中でも紙どうしが突き抜けない動かし方を選ぶ
    const order = (fs, z) => {
      const out = [];
      fs.forEach((f, i) => fs.forEach((g, j) => { if (j > i && z(i) !== z(j) && overlaps(f.pts, g.pts)) out.push([i + '|' + j, z(i) > z(j) ? 1 : -1]); }));
      return out;
    };
    const first = order(pieces, (i) => pieces[i].zStart), last = order(post, (i) => post[i].z);
    const bad = () => {
      let prev = null;
      for (let i = 0; i <= 30; i++) {
        const w = i === 0 ? 0.03 : i === 30 ? Math.PI - 0.03 : Math.PI * i / 30;
        const fr = frameFromPose(cstep, earPose(cstep, w), null, w > Math.PI / 2, { check: true, prevRels: prev });
        if (fr.issues.length || cstep.ears.some((k) => k.miss > 1e-5)) return true;
        if ((i === 0 ? first : i === 30 ? last : []).some(([k, v]) => fr.rels.get(k) && fr.rels.get(k) !== v)) return true;
        prev = fr.rels;
      }
      return false;
    };
    const ways = [];
    for (const lift of [2.1, 2.3, 1.9, 1.6]) for (const from of [0.3, 0.2, 0.4]) for (const open of [0.2, 0, 0.4]) ways.push({ lift, from, open, peak: 0.8 });
    if (!ways.some((v) => { cstep.ears.forEach((k) => Object.assign(k, v)); return !bad(); })) {
      throw new Error('角を引き出す：ほかの紙にぶつかるので、この角は引き出せません');
    }
    return cstep;
  }
  // w（0〜π）だけ、角が e を軸に起き上がったときの立体の位置。S は動かない
  function earPose(cstep, w) {
    const R3 = O.Rigid, V = R3.V, T = { S: { R: R3.IDENT, c: [0, 0, 0] } };
    // p・q（間の角度 D）から、それぞれ角度 x・y にある向き。s で、どちら側に出るかを選ぶ
    const meet = (p, q, x, y, s) => {
      const c = V.dot(p, q), n = V.cross(p, q), nn = V.dot(n, n);
      if (nn < 1e-14) return p;
      const u = (Math.cos(x) - c * Math.cos(y)) / nn, v = (Math.cos(y) - c * Math.cos(x)) / nn;
      const r = V.add(V.mul(p, u), V.mul(q, v));
      return V.norm(V.add(r, V.mul(n, s * Math.sqrt(Math.max(0, 1 - V.dot(r, r)) / nn))));
    };
    cstep.ears.forEach((k, i) => {
      const turn = (axis, v, a) => R3.axisRot(axis, (Math.sign(R3.matVec(R3.axisRot(axis, 0.1), v)[2]) || 1) * k.up * a);
      // はじめは、2枚重なった上の部分（U と X）をいっしょに起こす（角は、まだ動けない）。
      // 起きてきたら、X を U から開きながら、間にはさまれていた角を引き出し、U を倒して平らにもどす
      const u = w / Math.PI, go = Math.max(0, (u - k.from) / (1 - k.from)), open = go * go * (3 - 2 * go);
      const RU = turn(k.h, k.b, k.lift * Math.sin(Math.PI * Math.pow(u, k.peak)));
      const RX = R3.matMul(RU, R3.axisRot(k.b, (Math.sign(R3.matVec(R3.axisRot(k.b, 0.1), k.h)[2]) || 1) * -k.up * Math.PI * open));
      const RF = turn(k.a, k.e, k.open * Math.sin(Math.PI * go) * Math.sin(Math.PI * go));
      const d = R3.matVec(RX, k.h), e = R3.matVec(RF, k.e);
      const far = Math.atan2(V.len(V.cross(d, e)), V.dot(d, e));
      k.miss = Math.max(0, far - k.B - k.phi, Math.abs(k.B - k.phi) - far);
      const f = meet(e, d, k.B, k.phi, k.hand);
      T['F' + i] = { R: RF, c: k.O };
      T['U' + i] = { R: RU, c: k.O };
      T['X' + i] = { R: RX, c: k.O };
      T['L' + i] = { R: R3.frameRot(k.e, k.f, e, f), c: k.O };
      T['M' + i] = { R: R3.frameRot(k.h, k.f, d, f), c: k.O };
    });
    return cstep.pieces.map((pc) => {
      const tr = T[pc.plate], i = pc.plate.slice(1);
      // X が U から開きはじめるまでは、ぴったり重なった1つの剛体として前後を決める
      return { id: pc.id, pc, with: pc.plate[0] === 'X' && w / Math.PI <= cstep.ears[i].from ? 'U' + i : null, T: tr, R: tr.R, p3: pc.pts.map((p) => R3.applyT(tr, p)) };
    });
  }

  // ---- squash（袋を開いてつぶす）------------------------------------------
  // やっこさんのそでのように、四角い袋の切れ目を開き、長方形につぶす。step = { to: 袋の外側の角 }（両わきの角は、形から見つける）
  // 両わきの角 P のまわりの重なりは pull と同じ a・b・c・d。うらへ回った c・d は動かない。
  //   b（袋の底）は、両わきの角を結ぶ線 m で、内側の半分を外へ折り重ねる
  //   a（袋の表）は、m より H 側が H を軸に外へ開き、V 側は b の内側の半分とつながったまま外へ出る
  // 開ける袋：向かい合う2つの角（spots）と、外側の角 to
  function pockets(facets) {
    const all = pullSpots(facets), out = [];
    all.forEach((x, i) => all.slice(i + 1).forEach((y) => {
      const d = G.sub(y.P, x.P), l = G.len(d);
      if (l < 1e-3 || G.dot(x.m, d) < 0.998 * l || G.dot(y.m, d) > -0.998 * l) return;
      const c = G.cross(x.H, y.H);
      if (Math.abs(c) < 1e-3) return;
      const t = G.cross(d, y.H) / c, u = G.cross(d, x.H) / c;
      if (t > 1e-3 && u > 1e-3) out.push({ spots: [x, y], to: G.add(x.P, G.mul(x.H, t)), z: Math.min(x.z, y.z) });
    }));
    return out;
  }
  function compileSquash(facets, step) {
    if (!step.to) throw new Error('開いてつぶす：袋の外側の角の点がありません');
    const hit = pockets(facets).filter((q) => G.len(G.sub(q.to, step.to)) < 0.02).sort((x, y) => y.z - x.z)[0];
    if (!hit) throw new Error('開いてつぶす：その点には、開ける袋がありません（切れ目のある四角い袋の、外側の角を選んでください）');
    const spots = hit.spots;
    const js = joints(facets), info = facets.map(() => null), top = Math.max(...facets.map((f) => f.z)) + 1;
    spots.forEach((sp, i) => {
      const r = sp.rings.slice().sort((x, y) => y.z[0] - x.z[0])[0];
      for (const part of ['a', 'b']) for (const k of spread(js.filter((q) => q.flat), r[part], () => true)) info[k] = { i, part };
    });
    const pieces = [], ref = (P, d) => ({ type: 'reflect', a: P, b: G.add(P, d) });
    const add = (f, plate, ops, zEnd) => pieces.push({
      id: pieces.length, plate, pts: f.pts, face: f.face, m: f.m || ID, zStart: f.z, zEnd, ops, moved: ops.length > 0, kind: null,
      tags: ops.length && step.tag ? f.tags.concat([step.tag]) : f.tags.slice(),
    });
    facets.forEach((f, k) => {
      const w = info[k];
      if (!w) return add(clone(f), 'D', [], f.z);
      const { P, V, H, m } = spots[w.i];
      const { mv, st } = halves(f, P, G.add(P, m), Math.sign(G.cross(m, V)));   // mv: 内側（V の側）
      if (w.part === 'b') {
        if (st) add(st, 'D', [], f.z);
        if (mv) add(mv, 'in', [ref(P, m)], top + 1);
      } else {
        if (st) add(st, 'out' + w.i, [ref(P, H)], top);
        if (mv) add(mv, 'mid' + w.i, [ref(P, V), ref(P, m)], top + 1);
      }
    });
    const post = finish(pieces);
    const size = (fs) => joints(fs).filter((q) => G.len(G.sub(q.seg[1], q.seg[0])) > 2e-3).length;
    if (size(pieces) !== size(post)) throw new Error('開いてつぶす：この袋は、ほかの部分とつながっているので開けません');
    const p3 = (q) => [q[0], q[1], 0];
    const inner = [].concat(...pieces.filter((pc) => pc.plate === 'in').map((pc) => pc.pts));
    const { P, m, V } = spots[0];
    const tip = inner.reduce((x, p) => (Math.abs(G.cross(m, G.sub(p, P))) > Math.abs(G.cross(m, G.sub(x, P))) ? p : x));
    const links = joints(pieces);
    return {
      type: 'squash', pieces, post, morph: true, endRanked: true,
      guides: [{ type: 'line', seg: [spots[0].P, spots[spots.length - 1].P], kind: 'valley', mode: 'fold', arrow: [tip, applyOps(tip, [ref(P, m)], 1)] }],
      adjSet: new Set(links.map((q) => q.i + '|' + q.j)),
      kin: { spots: spots.map((sp) => ({ P: p3(sp.P), V: p3(sp.V), H: p3(sp.H), m: p3(sp.m) })), P: p3(P), m: p3(m), side: p3(V), links },
    };
  }
  // 開き具合 phi（0〜π）。角 P のまわりの折りは1つの自由度で動くので、外へ開く角度から、残りの面の向きがすべて決まる
  function squashPose(cstep, phi) {
    const R3 = O.Rigid, V3 = R3.V, kin = cstep.kin, T = { D: { R: R3.IDENT, c: kin.P } };
    const a = Math.max(1e-4, Math.min(Math.PI - 1e-6, phi));
    for (const [i, sp] of kin.spots.entries()) {
      const up = Math.sign(R3.matVec(R3.axisRot(sp.H, 0.1), sp.V)[2]) || 1;
      const R = R3.axisRot(sp.H, up * a), D = R3.matVec(R, sp.m);
      // V の折り目の向き u：D と m の両方から同じ角度にある、H でないほうの解
      const n = V3.norm(V3.cross(D, sp.m)), u = V3.sub(sp.H, V3.mul(n, 2 * V3.dot(sp.H, n)));
      T['out' + i] = { R, c: sp.P };
      T['mid' + i] = { R: R3.frameRot(sp.m, sp.V, D, u), c: sp.P };
      if (!i) T.in = { R: R3.frameRot(sp.m, sp.V, sp.m, u), c: sp.P };
    }
    return cstep.pieces.map((pc) => {
      const tr = T[pc.plate];
      return { id: pc.id, pc, T: tr, R: tr.R, p3: pc.pts.map((p) => R3.applyT(tr, p)) };
    });
  }

  // sequence: いくつかの動き（例：うら返す → 谷折り）を1つの手順として続けて再生する
  // together:true なら、続けてではなく同時に動かす。紙がちぎれずに同時に動かせないときは続けて動かし、理由を apart に入れる
  function compileSequence(facets, step) {
    const seq = chainParts(facets, step);
    if (!step.together || seq.parts.length < 2) return seq;
    const r = compileTogether(facets, seq);
    return r.apart ? Object.assign(seq, r) : r;
  }

  // ---- together（まとめた手順を同時に動かす）--------------------------------
  // 剛体の動き { R, d }：x → R x + d
  const mv3 = (T, p) => O.Rigid.V.add(O.Rigid.matVec(T.R, [p[0], p[1], p[2] || 0]), T.d);
  const mul3 = (A, B) => ({ R: O.Rigid.matMul(A.R, B.R), d: mv3(A, B.d) });
  const inv3 = (T) => {
    const R = [0, 1, 2].map((i) => [T.R[0][i], T.R[1][i], T.R[2][i]]);
    return { R, d: O.Rigid.V.mul(O.Rigid.matVec(R, T.d), -1) };
  };
  // 1つの面の動き ops を、割合 e まで進めた剛体の動き。signs は、折り線ごとの回る向き
  function opsMotion(ops, signs, e) {
    const R3 = O.Rigid;
    return ops.reduce((T, op, k) => {
      let R, c, shift = [0, 0, 0];
      if (op.type === 'reflect') {
        const d = G.norm(G.sub(op.b, op.a));
        R = R3.axisRot([d[0], d[1], 0], signs[k] * Math.PI * e);
        c = [op.a[0], op.a[1], 0];
      } else {
        R = R3.axisRot([0, 0, 1], op.ang * e);
        c = [op.c[0], op.c[1], 0];
        if (op.shift) shift = [op.shift[0] * e, op.shift[1] * e, 0];
      }
      return mul3({ R, d: R3.V.add(R3.V.sub(c, R3.matVec(R, c)), shift) }, T);
    }, { R: R3.IDENT, d: [0, 0, 0] });
  }
  // seq：続けて動かすときの計算結果。最後の面の1つ1つについて、それぞれの動きを取り出して重ねる。
  // 重ね方は動きごとに2通り（前の動きといっしょに折り線も動く・動かない）あり、つなぎ目が離れないものを使う。
  // 同時だとぶつかるときは、動き始めを少しずつずらす
  function compileTogether(facets, seq) {
    const { parts, post } = seq, R3 = O.Rigid;
    if (parts.some((p) => !['fold', 'flip', 'rotate'].includes(p.type || 'fold'))) return { apart: 'type' };
    // 動きごと・折り線ごとの回る向き（谷折りは手前へ、山折りはうしろへ起き上がる）
    for (const p of parts) {
      const groups = new Map();
      for (const pc of p.pieces) if (pc.ops.length) { const k = JSON.stringify([pc.sub, pc.ops]); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(pc); }
      for (const g of groups.values()) {
        const signs = g[0].ops.map((op, k) => {
          if (op.type !== 'reflect') return 1;
          const s = g.reduce((t, pc) => { const q = pc.pts.map((x) => applyOps(x, pc.ops.slice(0, k), 1)); return t + Math.abs(G.area(q)) * G.cross(G.sub(op.b, op.a), G.sub(G.centroid(q), op.a)); }, 0);
          return (Math.sign(s) || 1) * (g[0].kind === 'mountain' ? -1 : 1);
        });
        g.forEach((pc) => { pc.signs = signs; });
      }
    }
    // 最後の面が、それぞれの動きの前にどの面だったか（元の紙の場所で探す）
    const origs = parts.map((p) => p.pieces.map(origPoly));
    const trail = post.map((f) => { const c = G.centroid(origPoly(f)); return parts.map((p, k) => p.pieces[origs[k].findIndex((o) => contains(o, c))]); });
    if (trail.some((tr) => tr.some((x) => !x))) return { apart: 'tear' };
    const pieces = post.map((f, i) => {
      const a = trail[i][0], pts = origPoly(f).map((p) => aff(a.m || ID, p));
      return { id: i, pts, face: a.face, tags: f.tags.slice(), m: a.m || ID, zStart: a.zStart, zEnd: f.z, ops: [], moved: trail[i].some((x) => x.ops.length), kind: null,
        plate: JSON.stringify(trail[i].map((x) => x.ops)) };
    });
    // 実際に動かす動き moves。うら返しが2回以上あれば打ち消し、間の動きは、うら返す前の向きから見た動きに直す（fl：そこまでのうら返し）。
    // 残り（net）は、奇数回なら1回のうら返し、偶数回なら、うら返しの軸のずれの分の平行移動
    const still3 = { R: R3.IDENT, d: [0, 0, 0] }, cancel = flipCount(parts) > 1, moves = [], shown = [];
    let fl = still3, odd = false;
    parts.forEach((p, k) => {
      if (cancel && p.type === 'flip') { const x = p.pieces[0]; fl = mul3(opsMotion(x.ops, x.signs, 1), fl); odd = !odd; return; }
      const M = fl, back = inv3(fl), s = odd ? -1 : 1;
      moves.push({ at: (i, e) => { const T = opsMotion(trail[i][k].ops, trail[i][k].signs, e); return cancel ? mul3(back, mul3(T, M)) : T; }, z: (i) => s * trail[i][k].zStart });
      shown.push(p);
    });
    if (cancel && (odd || R3.V.len(fl.d) > 1e-9 || !moves.length)) {
      const d = fl.d, s = odd ? -1 : 1, axis = [{ type: 'reflect', a: [d[0] / 2, 0], b: [d[0] / 2, 1] }];
      moves.push({ net: true, at: (i, e) => (s < 0 ? opsMotion(axis, [1], e) : { R: R3.IDENT, d: R3.V.mul(d, e) }), z: (i) => s * post[i].z });
    }
    if (cancel && odd) shown.push(parts.find((p) => p.type === 'flip'));
    const n = moves.length;
    const ends = trail.map((_, i) => moves.map((m) => m.at(i, 1)));
    const memo = pieces.map((pc) => pieces.findIndex((q) => q.plate === pc.plate));
    const poseAt = (t, carry, lag) => {
      const Ts = [], at = (k) => ease(Math.max(0, Math.min(1, (t - k * lag) / (1 - (n - 1) * lag))));
      // 同じ平面で重なる紙の順は、半分をすぎた動きまで終わったものとして決める
      const past = moves.filter((_, k) => at(k) > 0.5).length;
      return pieces.map((pc, i) => {
        if (memo[i] === i) {
          let X = null, E = null;
          for (let k = 0; k < n; k++) {
            const M = moves[k].at(i, at(k));
            X = !k ? M : carry[k] ? mul3(X, mul3(inv3(E), mul3(M, E))) : mul3(M, X);
            E = !k ? ends[i][k] : mul3(ends[i][k], E);
          }
          Ts[i] = X;
        }
        const T = Ts[memo[i]];
        return { id: i, pc, R: T.R, p3: pc.pts.map((p) => mv3(T, p)), T, at: past < n ? moves[past].z(i) : pc.zEnd };
      });
    };
    const links = joints(post).map((q) => ({ i: q.i, j: q.j, at: [q.i, q.j].map((k) => q.seg.map((p) => aff(pieces[k].m, affInv(post[k].m || ID, p)))) }));
    const whole = (carry, lag) => [0.2, 0.4, 0.5, 0.65, 0.85].every((t) => {
      const pose = poseAt(t, carry, lag);
      return links.every((q) => q.at[0].every((p, e) => R3.V.len(R3.V.sub(mv3(pose[q.i].T, p), mv3(pose[q.j].T, q.at[1][e]))) < 1e-5));
    });
    const ways = [];
    for (let b = 0; b < 1 << Math.min(6, n - 1); b++) ways.push(moves.map((_, k) => k > 0 && !!((b >> (k - 1)) & 1)));
    const good = ways.filter((c) => !moves.some((m, k) => m.net && c[k]) && whole(c, 0));
    if (!good.length) return { apart: 'tear' };
    const cstep = { type: 'together', pieces, post, endRanked: true, guides: cancel ? unflipGuides(parts) : seq.guides, dur: 1, acts: shown, adjSet: new Set(links.map((q) => q.i + '|' + q.j)) };
    const steps = pieces.length > 80 ? 12 : 24;
    let best = null;
    search: for (const lag of [0, 0.5 / n, 0.8 / n]) for (const carry of good) {
      if (lag && !whole(carry, lag)) continue;
      cstep.poseAt = (t) => poseAt(t, carry, lag);
      let bad = 0, prev = null;
      for (let k = 1; k < steps; k++) {
        const fr = frameFromPose(cstep, cstep.poseAt(k / steps), null, k * 2 > steps, { check: true, prevRels: prev });
        prev = fr.rels;
        bad += fr.issues.filter((x) => x.type !== 'zfight').length;
      }
      if (!best || bad < best.bad) best = { bad, carry, lag };
      if (!bad) break search;
    }
    cstep.poseAt = (t) => poseAt(t, best.carry, best.lag);
    cstep.lag = best.lag;
    cstep.dur = 1 / (1 - (n - 1) * best.lag);
    cstep.clash = best.bad;
    return cstep;
  }

  const flipCount = (parts) => (parts || []).filter((p) => p.type === 'flip').length;
  // うら返しを打ち消した動きの印：間の折りの線と矢印を、うら返す前の向きに直す（谷折りと山折りは入れかわる）
  function unflipGuides(parts) {
    const out = [], ops = [];
    for (const p of parts) {
      if (p.type === 'flip') { ops.unshift(p.pieces[0].ops[0]); continue; }
      const odd = ops.length % 2, at = (q) => applyOps(q, ops, 1);
      for (const g of p.noGuide ? [] : p.guides) {
        out.push(g.type !== 'line' ? g : Object.assign({}, g, { seg: g.seg.map(at), arrow: g.arrow && g.arrow.map(at),
          kind: odd ? (g.kind === 'mountain' ? 'valley' : 'mountain') : g.kind, under: odd ? g.underBack : g.under, underBack: odd ? g.under : g.underBack }));
      }
    }
    if (ops.length % 2) out.push(...parts.find((p) => p.type === 'flip').guides);
    return out;
  }
  // うら返しを打ち消したあとの、手順の並び（説明文用）。うら返した先の折りは、谷と山を入れかえる
  function unflipSteps(parts) {
    let odd = false;
    const out = [], swap = (f) => Object.assign({}, f, { kind: (f.kind || 'valley') === 'mountain' ? 'valley' : 'mountain' });
    for (const p of parts) {
      if (p.type === 'flip') odd = !odd;
      else out.push(!odd || (p.type || 'fold') !== 'fold' ? p : p.folds ? Object.assign({}, p, { folds: p.folds.map(swap) }) : swap(p));
    }
    return odd ? out.concat({ type: 'flip' }) : out;
  }

  function chainParts(facets, step) {
    let cur = facets;
    const parts = step.parts.map((p) => {
      const c = compileStep(cur, p);
      cur = c.post;
      return Object.assign({}, p, c);
    });
    const guides = [].concat(...parts.filter((p) => !p.noGuide).map((p) => p.guides));
    // デバッグの段階停止：部分ごとの段階を、手順全体の時刻に直す
    const n = parts.length;
    const stageGroups = [];
    parts.forEach((p, i) => {
      if (!p.stageT) return;
      const st = {};
      for (const [k, t] of Object.entries(p.stageT)) st[k] = (i + t) / n;
      stageGroups.push({ label: p.label || String(i + 1), stages: st, part: i });
    });
    return { parts, pieces: parts[0].pieces, post: cur, guides, stageGroups: stageGroups.length ? stageGroups : null };
  }

  // strict: 候補をさがすとき用。紙が動かない・ちぎれる形なら、時間のかかる重なり順の計算をせずに、エラーにする
  // limit（ミリ秒）：重なり順を探すのを、この時間でやめる（編集画面の小さな絵など。見つからなければ、元の決め方のまま）
  function compileStep(facets, step, strict, limit) {
    const c = compileRaw(facets, step, strict);
    if (strict && (!c.pieces.some((p) => p.moved) || torn(c.pieces, c.post))) throw new Error('この形には折れません');
    settle(c, step, limit);
    if (step.inside) c.inside = true;
    if (step.wrap && c.type !== 'reverse') wrapMotion(c, step);
    if (step.open && !c.layerIssue) {
      // 開く動きが、この形に合わないとき（線を書きかえたあとなど）は、ふつうの動きのままにする
      const keep = Object.assign({}, c);
      let ok = false;
      try { ok = (step.open.nose ? noseMotion : step.open.neck ? neckMotion : step.open.slim ? slimMotion : step.open.sink ? sinkMotion : step.open.turn ? turnMotion : openMotion)(c, step.open); } catch (e) { ok = false; }
      if (!ok) { for (const k of Object.keys(c)) delete c[k]; Object.assign(c, keep); }
    }
    if (!strict && c.type !== 'sequence' && !c.parts) (c.guides || []).forEach((g) => { if (g.type === 'line' && g.seg) markHidden(c, g); });
    return c;
  }
  // 折り線のうち、一番手前の紙は折れず、その奥の紙だけが折れる区間を調べる（図では薄く描く）
  // g.under: 表から見て奥の区間 [[t0, t1], ...]（t は線の上の位置 0〜1）、g.underBack: 裏から見たとき
  function markHidden(c, g) {
    const P = c.pieces, [a, b] = g.seg, d = G.sub(b, a), L = G.len(d);
    if (L < 1e-6 || !c.post || c.post.length !== P.length) return;
    const n = G.mul([-d[1], d[0]], 2e-3 / L), near = (p, q) => G.len(G.sub(p, q)) < 1e-4;
    const go = (i, p) => aff(c.post[i].m || ID, affInv(P[i].m || ID, p));
    // 2つの面が、この線を境に、別々に動くか
    const parts = (i, j) => {
      if (P[i].segOps || P[j].segOps) {
        const ops = (k) => (P[k].segOps || []).map((o) => !!o && Math.abs(G.side(a, o.a, o.b)) < 1e-4 && Math.abs(G.side(b, o.a, o.b)) < 1e-4);
        const x = ops(i), y = ops(j);
        return x.some((v, k) => v !== y[k]);
      }
      return ![a, b, G.add(a, [d[1], -d[0]])].every((p) => near(go(i, p), go(j, p)));
    };
    const still = (i) => (P[i].segOps ? !P[i].segOps.some(Boolean) : [a, b, G.add(a, [d[1], -d[0]])].every((p) => near(go(i, p), p)));
    const boxes = P.map((pc) => G.bbox([pc.pts]));
    const topAt = (p, s) => {
      let t = -1;
      P.forEach((pc, i) => {
        const x = boxes[i];
        if (p[0] < x.x0 || p[0] > x.x1 || p[1] < x.y0 || p[1] > x.y1 || (t >= 0 && (pc.zStart - P[t].zStart) * s <= 0)) return;
        if (contains(pc.pts, p)) t = i;
      });
      return t;
    };
    // この点で、紙が線を境に折れるか（つながっている2つの面が、別々に動く）
    const creased = (m) => {
      const p = G.add(m, n), q = G.sub(m, n), at = [];
      P.forEach((pc, i) => { if (contains(pc.pts, p) || contains(pc.pts, q)) at.push([i, affInv(pc.m || ID, m)]); });
      return at.some(([i, x], k) => at.some(([j, y], l) => l > k && near(x, y) && parts(i, j)));
    };
    // true: 奥、false: 手前、null: 紙がないか、折れない所（線の先が、少しはみ出した所など）
    const hidden = (t, s) => {
      const m = G.lerp(a, b, t), i = topAt(G.add(m, n), s), j = topAt(G.sub(m, n), s);
      if (i < 0 && j < 0) return null;
      if (i >= 0 && j >= 0 && parts(i, j)) return false;
      if (!creased(m)) return null;
      return i < 0 || j < 0 ? still(Math.max(i, j)) : !parts(i, j);
    };
    const find = (s) => {
      const N = 48, v = Array.from({ length: N }, (_, k) => hidden((k + 0.5) / N, s));
      // 折れない所は、となりに合わせる
      for (let k = 1; k < N; k++) if (v[k] == null) v[k] = v[k - 1];
      for (let k = N - 2; k >= 0; k--) if (v[k] == null) v[k] = v[k + 1];
      const out = [], cut = (k) => {
        let lo = (k - 0.5) / N, hi = (k + 0.5) / N;
        for (let r = 0; r < 8; r++) { const m = (lo + hi) / 2, h = hidden(m, s); if (h == null || h === v[k - 1]) lo = m; else hi = m; }
        return (lo + hi) / 2;
      };
      for (let k = 0; k < N;) {
        let e = k;
        while (e < N && v[e] === v[k]) e++;
        if (v[k]) out.push([k ? cut(k) : 0, e < N ? cut(e) : 1]);
        k = e;
      }
      return out.filter(([x, y]) => (y - x) * L > 0.01);
    };
    const f = find(1), r = find(-1);
    if (f.length) g.under = f;
    if (r.length) g.underBack = r;
  }
  function compileRaw(facets, step, strict) {
    switch (step.type) {
      case 'sequence': return compileSequence(facets, step);
      case 'petal': return compilePetal(facets, step);
      case 'collapse': return compileCollapse(facets, step);
      case 'pull': return compilePull(facets, step);
      case 'squash': return compileSquash(facets, step);
      case 'reverse': {
        // open：先だけでなく、まわりの紙もいっしょに開く（首の間に入っている先を、もう一度折りこむときなど）
        if (step.open) { const c = compileReverseBent(facets, step); if (c) return c; }
        try {
          const r = compileReverse(facets, step, strict);
          // 折り上がりが突き抜けたり、紙がちぎれたりするのは、背の曲がった先にあてはめたとき。曲がり用の折り方でできるなら、そちらにする
          if (!step.plain && O.Layers && ((!strict && torn(r.pieces, r.post)) || O.Layers.check(r.post).length)) {
            try { const c = compileReverseBent(facets, step); if (c) return c; } catch (_) { /* できなければ、もとの折り方のまま */ }
          }
          return r;
        } catch (e) {
          // 背が途中で曲がって、ほかの部分とつながっている形（首の先の頭など）は、つながった部分もいっしょに開いて折りこむ
          const c = step.plain ? null : compileReverseBent(facets, step);
          if (!c) throw e;
          return c;
        }
      }
      case 'decorate': return compileDecorate(facets, step);
      case 'crease': return compileCrease(facets, step);
      case 'refold': return Object.assign(compileRefold(facets, step), { pivot: step.pivot });
      case 'flip': return compileFlip(facets, step);
      case 'rotate': return compileRotate(facets, step);
      default: return compileFold(facets, step);
    }
  }

  // ---- 重なり順の確かめと直し（js/layers.js）--------------------------------
  // 折り上がりの重なり順が、実物の紙でありうるかを確かめる。ありえなければ、ありうる順のうち、元の決め方にいちばん近いものに直す。
  // step.front: [{ at:[x,y], paper:[x,y] }] … 折り上がりの点 at で、元の紙の点 paper を含む面がいちばん上に見える（ありうる順が複数あるときに選ぶ）。back:true をつけると、裏から見ていちばん手前（いちばん下）。over:[x,y] をつけると、いちばん上ではなく「paper の面が over の面より上」だけを決める
  // 直せないときは c.layerIssue に入れる（紙が突き抜けている。折り線か、動かす層の指定が実物と違う）
  const sameMotion = (P) => { const k = P.map((p) => JSON.stringify([p.ops, p.kind, p.sub, p.plate])), odd = P.map((p) => (reflectCount(p.ops || []) % 2 ? -1 : 1)); return (i, j) => (k[i] === k[j] ? odd[i] * Math.sign(P[i].zStart - P[j].zStart) : 0); };
  const bothStill = (P) => (i, j) => (P[i].moved || P[j].moved ? 0 : Math.sign(P[i].zStart - P[j].zStart));
  // front の指定を「どの面がどの面より上か」にする。合う面がなければエラー
  function frontRule(post, front) {
    const over = new Set();
    for (const h of front || []) {
      const here = post.map((_, i) => i).filter((i) => contains(post[i].pts, h.at));
      const find = (q) => here.filter((i) => contains(origPoly(post[i]), q) || G.len(G.sub(aff(post[i].m || ID, q), h.at)) < 1e-4 && contains(origPoly(post[i]), affInv(post[i].m || ID, h.at)) && G.len(G.sub(affInv(post[i].m || ID, h.at), q)) < 1e-3);
      const top = find(h.paper), low = h.over ? find(h.over) : null;
      if (!top.length || (low && !low.length)) throw new Error('重なり順の指定（front）：その点に、指定した紙がありません');
      if (low) { over.add(top[0] + '|' + low[0]); continue; }
      for (const j of here) if (!top.includes(j)) over.add(h.back ? j + '|' + top[0] : top[0] + '|' + j);
    }
    return (i, j) => (over.has(i + '|' + j) ? 1 : over.has(j + '|' + i) ? -1 : 0);
  }
  // ありうる重なり順の一覧（元の決め方に近い順）。いっしょに動く紙の順を保つものを先に考えるが、
  // 元の決め方から大きく離れるときは、動く紙の中の順も変えてよいことにする（内側へ入る紙は、2枚の間で裏返しになる）
  function layerOrders(c, front, max, known, had) {
    const post = c.post, P = c.pieces, rule = frontRule(post, front), js = known ? known.js : had ? had.js : O.Layers.joints(post), conditions = known ? known.conditions : had ? had.conditions : O.Layers.conditions(post, js), area = known ? known.area : O.Layers.overlapPairs(post);
    const prefer = (i, j) => Math.sign(post[i].z - post[j].z);
    // 長い角を細くする畳む（kin.two）では、左右の紙（SX）が、動かない紙（SF）の手前をかすめて入る。折り上がりで重ならない組は、その前後に合わせる
    const top = c.kin && c.kin.two ? Math.max(...P.map((p, i) => (p.plate === 'SF' ? post[i].z : -Infinity))) : 0;
    const order = c.kin && c.kin.two ? post.map((f, i) => (String(P[i].plate).startsWith('SX') ? Math.max(f.z, top + 0.5) : f.z)) : null;
    const sets = [];
    for (const keep of [sameMotion(P), bothStill(P)]) {
      let clash = false;
      const fixed = (i, j) => { const a = keep(i, j), b = rule(i, j); if (a && b && a !== b) clash = true; return b || a; };
      const r = O.Layers.solve(post, prefer, fixed, { max: max || 1, joints: js, conditions, area, order, nodes: known ? 400 : 8000, until: had && had.until });
      sets.push(clash ? [] : r);
      if (r.length && !clash && r[0].cost < 0.01 && !(max > 1)) break;
    }
    const [a, b] = sets;
    // front があるのに合う順がなければ、動かない紙の順も変えてよいことにする（折ったあとで形を整える手順。下にもぐった紙を表へ出すなど）
    if (front && !a.length && !(b && b.length)) return O.Layers.solve(post, prefer, rule, { max: max || 1, joints: js, conditions, area, order, nodes: known ? 400 : 8000, until: had && had.until });
    if (max > 1) return a.concat(b || []).sort((x, y) => x.cost - y.cost);
    return !b || !b.length || (a.length && a[0].cost < 2 * b[0].cost) ? a : b;
  }
  // 折り方は同じで、重なり方（表からの見え方）だけがちがう候補。それぞれ、選ぶための front の指定つき。
  // 今の見え方（step.front。なければ自動）から、「この点で、下にある別の紙を表に出す」を1か所ずつ試す。
  // 2か所以上を変えたいときは、選んだものを step.front に入れて、もう一度呼ぶ。
  // 返り値：[{ front, post, cost }]（はじめが今の見え方。あとは元の決め方に近い順）
  function layerChoices(facets, step, most) {
    const g = layerSearch(facets, step, most);
    for (;;) { const r = g.next(); if (r.done) return r.value; }
  }
  // 同じことを少しずつ行う（ジェネレーター）。1つ調べるごとに、進み具合 0〜1 を返す
  function* layerSearch(facets, step, most) {
    const s = Object.assign({}, step), had = step.front || []; delete s.front;
    const c = compileRaw(facets, s), post = c.post, P = c.pieces;
    if (!O.Layers || !post || !P || P.length !== post.length) return [];
    const js = O.Layers.joints(post), known = { js, conditions: O.Layers.conditions(post, js), area: O.Layers.overlapPairs(post) };
    const auto = layerOrders(c, had.length ? had : null, 1, known)[0];
    if (!auto) return [];
    const r6 = (p) => p.map((v) => +v.toFixed(6)), pts = [], seen = new Set();
    // 見え方をくらべる点：面と、面どうしの重なりの、まん中。重なっている紙の組が同じ点は1つにまとめる
    const put = (p) => { const h = post.map((_, i) => i).filter((i) => contains(post[i].pts, p)), k = h.join(); if (h.length > 1 && !seen.has(k)) { seen.add(k); pts.push({ p, h }); } };
    post.forEach((f) => { if (Math.abs(G.area(f.pts)) > 1e-3) put(G.centroid(f.pts)); });
    for (const [k, area] of Array.from(known.area).sort((x, y) => y[1] - x[1])) if (area > 1e-3) { const [i, j] = k.split('|').map(Number); put(G.centroid(O.Rigid.overlap2(post[i].pts, post[j].pts))); }
    const topOf = (z) => pts.map(({ h }) => h.reduce((b, i) => (b < 0 || z[i] > z[b] ? i : b), -1));
    const out = [{ front: had.length ? had : null, z: auto.z, cost: 0, top: topOf(auto.z) }], keys = new Set([out[0].top.join()]);
    const tryIt = (front) => {
      let r = null;
      try { r = layerOrders(c, front, 1, known)[0]; } catch (e) { return null; }
      if (!r) return null;
      const top = topOf(r.z), key = top.join();
      if (keys.has(key)) return null;
      keys.add(key);
      return { front, z: r.z, cost: r.cost, top };
    };
    const t0 = Date.now(), one = [], slow = () => Date.now() - t0 > 1500;   // 面が多いときも、待たせすぎない
    const all = pts.reduce((n, { h }) => n + h.length, 0);
    let done = 0;
    for (const [k, { p, h }] of pts.entries()) for (const i of h) {
      yield Math.min(1, Math.max(done++ / all, (Date.now() - t0) / 1500));
      if (slow() || i === out[0].top[k]) continue;
      const x = tryIt(had.concat({ at: r6(p), paper: r6(affInv(post[i].m || ID, p)) }));
      if (x) one.push(x);
    }
    one.sort((x, y) => x.cost - y.cost);
    return out.concat(one).slice(0, most || 12)
      .map((x) => ({ front: x.front, cost: x.cost, post: post.map((f, i) => Object.assign({}, f, { z: x.z[i] })) }));
  }
  // 折りすじがついただけで、平らにつながっている動かない紙（1枚の面）が、別々の高さに分かれていると、
  // そのすき間から、奥で動く紙が見えてしまう。後半は、間にほかの紙がはさまらないかぎり、高いほうの高さで描く（pc.zMid）
  function levelStill(c, js) {
    const P = c.pieces, flat = (i, j) => !P[i].moved && !P[j].moved && c.post[i].face === c.post[j].face && P[i].zEnd !== P[j].zEnd;
    const links = js.map((q) => [q.i, q.j]).filter(([i, j]) => flat(i, j));
    const z = P.map((pc) => pc.zEnd);
    for (let n = 0, go = true; go && n < 20; n++) {
      go = false;
      for (const [a, b] of links) {
        if (z[a] === z[b]) continue;
        const lo = z[a] < z[b] ? a : b, top = Math.max(z[a], z[b]);
        if (P.some((q, k) => k !== lo && P[k].zEnd > P[lo].zEnd && P[k].zEnd <= top && overlaps(c.post[k].pts, c.post[lo].pts))) continue;
        z[lo] = top; P[lo].zMid = top; go = true;
      }
    }
  }
  function settle(c, step, limit) {
    if (!O.Layers || !c.post || !c.pieces || c.pieces.length !== c.post.length) return;
    if (!['fold', 'collapse', 'petal', 'reverse', 'squash', 'pull', 'refold', 'together'].includes(c.type || step.type || 'fold')) return;
    const js = O.Layers.joints(c.post), had = { js, conditions: O.Layers.conditions(c.post, js) };
    const bad = O.Layers.check(c.post, js, had.conditions);
    if (!bad.length && !step.front) return;
    if (limit) had.until = performance.now() + limit;
    const r = layerOrders(c, step.front, 1, null, had);
    if (!r.length) {
      if (step.front) throw new Error('重なり順の指定（front）：この見え方は、紙が突き抜けるので、ありえません');
      c.layerIssue = { count: bad.length, at: (bad.find((b) => b.at) || {}).at || null };
      return;
    }
    // 始めも終わりも、動かない紙の下に隠れている紙は、途中も手前へ出さない（内側で折りこむ手順）
    const still = c.pieces.map((q, k) => k).filter((k) => !c.pieces[k].moved);
    const over = (pts, z, zk) => still.some((k) => zk(k) > z && Math.abs(G.area(O.Rigid.overlap2(pts, c.pieces[k].pts))) > 1e-6);
    const inside = (pc, i) => over(pc.pts, pc.zStart, (k) => c.pieces[k].zStart) && over(c.post[i].pts, r[0].z[i], (k) => r[0].z[k]);
    // 内側へ折りこむ手順（inside）では、始めに上に紙がある紙（いっしょに動く紙も数える）を、途中だけ手前へ出さない
    const under = (pc) => step.inside && c.pieces.some((q) => q !== pc && q.zStart > pc.zStart && Math.abs(G.area(O.Rigid.overlap2(pc.pts, q.pts))) > 1e-6);
    c.pieces.forEach((pc, i) => {
      if (pc.zHold == null) pc.zHold = pc.moved && pc.kind === 'valley' && pc.zLift != null && !inside(pc, i) && !under(pc) ? pc.zLift : pc.zStart;
      pc.zEnd = r[0].z[i];
      c.post[i].z = r[0].z[i];
    });
    // 動く紙がぜんぶ隠れたままなら、途中で横切るほかの紙よりも手前に出ないように、前半は始めの重なり順のまま動かす
    const mv = c.pieces.filter((pc) => pc.moved);
    if (mv.length && c.pieces.every((pc, i) => !pc.moved || inside(pc, i))) c.tucked = true;
    levelStill(c, js);
    c.layerFixed = bad.length;
  }

  // 作品データ全体をコンパイル：各手順の前後の状態を求めておく
  // 前に組み立てた手順は、はじめから続けて同じところまで、その結果を使い回す（読み込み・1か所の変更・プレビューを速くする）
  let chain = { key: '', steps: [] };
  function compileModel(model) {
    const paper = model.paper || [[0, 0], [1, 0], [1, 1], [0, 1]];
    const states = [[{ pts: paper, face: model.startFace || 'front', z: 0, tags: [], m: ID }]];
    // shown[i]: 手順 i+1 を待っている間に表示する状態。
    // flipBefore の手順は、前の手順が終わったあと（手順と手順の間）に裏返してから表示する
    const shown = [];
    const key = JSON.stringify([paper, model.startFace || 'front']), old = chain.key === key ? chain.steps : [], now = { key, steps: [] };
    let same = true;
    chain = now;
    const steps = model.steps.map((step, i) => {
      const id = JSON.stringify(Object.assign({}, step, { text: undefined }));   // 説明文を直しただけなら、組み立て直さない
      same = same && !!old[i] && old[i].id === id;
      if (same) {
        now.steps.push(old[i]);
        shown.push(old[i].start);
        states.push(old[i].post);
        return Object.assign({}, step, old[i].c);
      }
      try {
        let start = states[i];
        let pre = null;
        if (step.flipBefore) {
          pre = Object.assign({ type: 'flip' }, compileFlip(start, { axis: step.flipAxis }));
          start = pre.post;
        }
        shown.push(start);
        const c = compileStep(start, step);
        if (pre) c.pre = pre;
        c.guides = addAlign(c.guides || [], step);
        // retag: 折った後の状態で、条件に合う部分にタグを追加（動かさない層に名前を付ける用）
        for (const rt of step.retag || []) {
          for (const f of c.post) if (selects(f, rt) && !f.tags.includes(rt.add)) f.tags.push(rt.add);
        }
        // 折りすじのなかった継ぎ目が折られたら、そこは折りすじになる
        if (c.post.some((f) => f.tags.some((t) => t[0] === '~'))) {
          unghost(c.post, joints(c.post).filter((q) => !q.flat).map((q) => q.seg.map((p) => affInv(c.post[q.i].m || ID, p))));
        }
        states.push(c.post);
        now.steps.push({ id, start, post: c.post, c });
        return Object.assign({}, step, c);
      } catch (e) {
        throw new Error(`${model.id} 手順${i + 1}: ${e.message}`);
      }
    });
    shown.push(states[states.length - 1]);
    if (same) now.steps.push(...old.slice(model.steps.length));   // 途中の手順までを組み立てたときも、その先の結果は残しておく
    return Object.assign({}, model, { states, shown, compiled: steps });
  }

  // ---- アニメーションの1フレーム -----------------------------------------
  const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

  // 返り値: [{ pts, face, z, shade }]（shade: 0〜1 の陰り）
  const kinTilt = 30 * Math.PI / 180;   // 畳む途中で、見る向きを傾ける大きさ
  // 畳むときの視点の近さ：起き上がる高さの約5倍（小さいほど遠近が強い。近すぎると表示の枠からはみ出す）
  const kinView = (cstep) => Object.assign(viewOf(cstep), { f: 5.2 * cstep.kin.reach });
  // 手前へ起き上がった面が、動かない面に落とす影（見る向きを傾けたあとの図の上の多角形。なければ null）
  function castShadow(cstep, pose, cam) {
    const kin = cstep.kin;
    if (kin.up < 0) return null;
    const on = (k) => pose.filter((it) => it.pc.plate === 'S' + k);
    const hull = (pts) => {
      const P = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
      const half = (list) => {
        const h = [];
        for (const p of list) {
          while (h.length > 1 && G.cross(G.sub(h[h.length - 1], h[h.length - 2]), G.sub(p, h[h.length - 1])) <= 1e-9) h.pop();
          h.push(p);
        }
        h.pop();
        return h;
      };
      return half(P).concat(half(P.slice().reverse()));
    };
    // 光は、起き上がる面のもとの側の斜め上から当てる
    let sh = hull([].concat(...on(kin.top).map((it) => it.p3.map((p) => G.sub([p[0], p[1]], G.mul(kin.away, 0.9 * p[2]))))));
    const ground = hull([].concat(...on(kin.base).map((it) => it.pc.pts)));
    const c = G.centroid(ground);
    for (let i = 0; i < ground.length && sh.length >= 3; i++) {
      const a = ground[i], b = ground[(i + 1) % ground.length];
      sh = G.clip(sh, a, b, Math.sign(G.side(c, a, b)));
    }
    if (!G.isValid(sh)) return null;
    const view = kinView(cstep);
    return sh.map((p) => { const q = O.Rigid.applyT(cam, [p[0], p[1], 0]); return project([q[0], q[1]], q[2], view); });
  }
  function frame(cstep, t, opts) {
    const items = rawFrame(cstep, t, opts);
    if (cstep.type === 'sequence') return items;   // 中の動きの frame で付けてある
    const ended = t >= 1 && (cstep.type === 'petal' || cstep.type === 'reverse' || cstep.type === 'refold' || cstep.type === 'together' || (cstep.type === 'collapse' && cstep.kin) || cstep.swing || cstep.ears);
    const from = ended ? cstep.post : cstep.pieces;
    items.forEach((it, i) => { if (!it.cast && from[i] && from[i].pts.length === it.pts.length) it.src = paperPts(from[i]); });
    if (opts && opts.loose) {
      const e = ease(Math.max(0, Math.min(1, t)));
      // 折りすじをつける手順は、動いている間と終わったあとで、紙の分かれ方がちがうことがある（rejoin）。形は変わらないので、動いている間の分かれ方にそろえる
      loosen(items, cstep.pieces, cstep.type === 'crease' ? cstep.pieces : cstep.post || cstep.pieces, e, opts.loose, motionOf(cstep, t, e));
    }
    return items;
  }
  // 時刻 t に、どの面がいっしょに動いているか（weld 用）。紙ぜんぶが動く手順では null
  function motionOf(cstep, t, e) {
    if (cstep.type === 'flip' || cstep.type === 'rotate' || t <= 0 || t >= 1) return null;
    if (cstep.type !== 'crease') return { key: cstep.pieces.map((pc) => pc.plate || JSON.stringify(pc.ops)), e };
    const u = t * cstep.segments, seg = Math.min(cstep.segments - 1, Math.floor(u)), v = (u - seg) * 2;
    return { key: cstep.pieces.map((pc) => (pc.segOps[seg] ? 'm' : '')), e: ease(v < 1 ? v : 2 - v) };
  }
  function rawFrame(cstep, t, opts) {
    if (cstep.opens) {
      if (t <= 0) return cstep.pieces.map((pc, i) => ({ id: i, pts: pc.pts, face: pc.face, z: pc.zStart, shade: 0 }));
      if (t >= 1) return cstep.post.map((f, i) => ({ id: i, pts: f.pts, face: f.face, z: f.z, shade: 0 }));
      return frameFromPose(cstep, cstep.poseAt(t), cstep.camAt ? cstep.camAt(t) : null, t > 0.5, opts);
    }
    if (cstep.wrap && cstep.poseAt) {
      if (t <= 0) return cstep.pieces.map((pc, i) => ({ id: i, pts: pc.pts, face: pc.face, z: pc.zStart, shade: 0 }));
      if (t >= 1) return cstep.post.map((f, i) => ({ id: i, pts: f.pts, face: f.face, z: f.z, shade: 0 }));
      return frameFromPose(cstep, cstep.poseAt(t), cstep.camAt(t), t > 0.5, opts);
    }
    if (cstep.type === 'refold') {
      if (t <= 0) return cstep.pieces.map((pc, i) => ({ id: i, pts: pc.pts, face: pc.face, z: pc.zStart, shade: 0 }));
      if (t >= 1) return cstep.post.map((f, i) => ({ id: i, pts: f.pts, face: f.face, z: f.z, shade: 0 }));
      return refoldFrame(cstep, t);
    }
    if (cstep.type === 'petal') {
      // 折る前・折った後は、平らな状態をそのまま返す（逆再生でも同じ状態に戻る）
      if (t <= 0) return cstep.pieces.map((pc) => ({ id: pc.id, pts: pc.pts, face: pc.face, z: pc.zStart, shade: 0 }));
      if (t >= 1) return cstep.post.map((f, i) => ({ id: cstep.pieces[i].id, pts: f.pts, face: f.face, z: f.z, shade: 0 }));
      return petalFrame(cstep, Math.PI * ease(t), opts);
    }
    if (cstep.type === 'reverse') {
      if (t <= 0) return cstep.pieces.map((pc) => ({ id: pc.id, pts: pc.pts, face: pc.face, z: pc.zStart, shade: 0 }));
      if (t >= 1) return cstep.post.map((f, i) => ({ id: cstep.pieces[i].id, pts: f.pts, face: f.face, z: f.z, shade: 0 }));
      return frameFromPose(cstep, cstep.poseAt(t), cstep.camAt(t), t > 0.5, opts);
    }
    if (cstep.type === 'together') {
      if (t <= 0) return cstep.pieces.map((pc) => ({ id: pc.id, pts: pc.pts, face: pc.face, z: pc.zStart, shade: 0 }));
      if (t >= 1) return cstep.post.map((f, i) => ({ id: i, pts: f.pts, face: f.face, z: f.z, shade: 0 }));
      return frameFromPose(cstep, cstep.poseAt(t), null, t > 0.5, opts);
    }
    if (cstep.type === 'squash' && t > 0 && t < 1) {
      // 開く袋の中が見えるように、少し傾けて見る
      const R3 = O.Rigid, kin = cstep.kin, phi = Math.PI * (0.35 * t + 0.65 * ease(t));
      const dir = Math.sign(R3.matVec(R3.axisRot(kin.m, 0.1), kin.side)[2]) || 1;
      const cam = { R: R3.axisRot(kin.m, -dir * 24 * Math.PI / 180 * Math.sin(Math.PI * t)), c: kin.P };
      return frameFromPose(cstep, squashPose(cstep, phi), cam, phi > Math.PI / 2, opts);
    }
    if (cstep.swing || cstep.ears) {
      if (t <= 0) return cstep.pieces.map((pc) => ({ id: pc.id, pts: pc.pts, face: pc.face, z: pc.zStart, shade: 0 }));
      if (t >= 1) return cstep.post.map((f, i) => ({ id: cstep.pieces[i].id, pts: f.pts, face: f.face, z: f.z, shade: 0 }));
      if (cstep.ears) { const w = Math.PI * ease(t); return frameFromPose(cstep, earPose(cstep, w), null, w > Math.PI / 2, opts); }
      // 動き始めと終わりの、座標の丸めと区別がつかないほど小さい角度は、小さな面の前後が乱れるので、わずかに開いた角度（約0.06°）にそろえる
      const w = swingTurns(cstep, t).map((v) => (v > 0 && v < SWING_MIN ? SWING_MIN : v < Math.PI && v > Math.PI - SWING_MIN ? Math.PI - SWING_MIN : v)), pose = swingPose(cstep, w), hid = cstep.swings ? swingHidden(cstep).map : new Map();
      const pair = cstep.inside ? insideOrder(cstep) : null;
      if (hid.size || pair) pose.tie = (A, B) => {
        // 始めに重なっていない組は、動き始めのふちの重なり（ごく細い）では決めない
        const set = pair && pair.get(A.id + '|' + B.id);
        if (set) return set[1] || t > 0.1 ? set[0] : null;
        const s = A.pc.moved ? 1 : -1, [m, o] = s > 0 ? [A, B] : [B, A], q = hid.get(m.id + '|' + o.id), v = w[m.pc.group || 0];
        return !q ? 0 : q.to && v <= q.to ? s * q.first : q.last && v >= q.from ? s * q.last : 0;
      };
      return frameFromPose(cstep, pose, null, w.reduce((x, y) => x + y, 0) / w.length > Math.PI / 2, opts);
    }
    if (cstep.type === 'pull' && cstep.kin && t > 0 && t < 1) {
      // 起きた帯と、その間から出てくる角が見えるように、帯の開く向きへ少し傾けて見る
      const w = Math.PI * ease(t), kin = cstep.kin, ax = kin.axis;
      const dir = Math.sign(O.Rigid.matVec(O.Rigid.axisRot(ax, 0.1), kin.pulls[0].V)[2]) || 1;
      const cam = { R: O.Rigid.axisRot(ax, dir * 28 * Math.PI / 180 * Math.sin(Math.PI * t)), c: kin.P };
      return frameFromPose(cstep, pullPose(cstep, w), cam, w > Math.PI / 2, opts);
    }
    if (cstep.type === 'collapse' && cstep.kin) {
      if (t <= 0) return cstep.pieces.map((pc) => ({ id: pc.id, pts: pc.pts, face: pc.face, z: pc.zStart, shade: 0 }));
      if (t >= 1) return cstep.post.map((f, i) => ({ id: cstep.pieces[i].id, pts: f.pts, face: f.face, z: f.z, shade: 0 }));
      if (cstep.tipFold) {
        // 半分が手前へ起きて、左右の先が外へ回るのが見えるように、少し傾けて見る
        const c = { R: O.Rigid.axisRot(cstep.kin.dir, cstep.kin.spin * 22 * Math.PI / 180 * Math.sin(Math.PI * t)), c: cstep.kin.a };
        return frameFromPose(cstep, tipPose(cstep, Math.PI * ease(t)), c, t > 0.5, opts);
      }
      const theta = Math.PI * ease(t), tilt = kinTilt * Math.sin(Math.PI * t);
      const cam = { R: O.Rigid.axisRot(cstep.kin.axis, cstep.kin.cam * tilt), c: cstep.kin.P };
      const pose = collapsePose(cstep, theta);
      const cast = castShadow(cstep, pose, cam);
      kinView(cstep);
      const items = frameFromPose(cstep, pose, cam, theta > Math.PI / 2, opts);
      if (cast) {
        const z = Math.max(...items.filter((it, i) => cstep.pieces[i].plate === 'S' + cstep.kin.base).map((it) => it.z)) + 0.5;
        items.push({ id: -1, pts: cast, z, shade: 0, cast: true });
      }
      return items;
    }
    if (cstep.type === 'sequence') {
      const n = cstep.parts.length;
      const seg = Math.min(n - 1, Math.floor(t * n));
      return frame(cstep.parts[seg], t * n - seg, opts);
    }
    if (cstep.type === 'crease') {
      const n = cstep.segments;
      const seg = Math.min(n - 1, Math.floor(t * n));
      const u = t * n - seg;
      const e = ease(u < 0.5 ? u * 2 : 2 - u * 2);
      return cstep.pieces.map((pc) => {
        const op = t > 0 && t < 1 ? pc.segOps[seg] : null;
        if (!op) return { pts: pc.pts, face: pc.face, z: pc.zStart, shade: 0 };
        const view = viewOf(cstep);
        const sign = op.kind === 'mountain' ? -1 : 1;
        return {
          pts: pc.pts.map((p) => { const r = opsWithLift(p, [op], e, sign); return project(r.q, r.h, view); }),
          face: e > 0.5 ? flipFace(pc.face) : pc.face,
          z: sign * 1000 + (e > 0.5 ? -pc.zStart : pc.zStart),   // 山折りは、動かない紙の奥
          shade: 1 - Math.abs(Math.cos(Math.PI * e)),
        };
      });
    }
    const e = ease(t);
    return cstep.pieces.map((pc) => {
      // zHold: 折る部分が、動かない層の下をくぐるとき（tuckUnder）の、折っている前半の重なり順
      const hold = cstep.tucked && e <= 0.5 ? pc.zStart : pc.zHold != null ? (e <= 0.5 ? pc.zHold : e < 1 && pc.zMid != null ? pc.zMid : pc.zEnd) : null;
      if (!pc.moved) return { pts: pc.pts, face: pc.face, z: hold != null ? hold : pc.zStart, shade: 0 };
      const flips = reflectCount(pc.ops) % 2 === 1 && e > 0.5;
      let pts;
      if (cstep.via) {
        // via（つぶし折り）：前半は via の線を軸に起こして垂直に立て、
        // 後半はそこから開いて、それぞれの終わりの位置へおさえつける
        const [a, b] = cstep.via;
        if (e <= 0.5) pts = pc.pts.map((p) => G.partialReflect(p, a, b, e));
        else {
          const s = -Math.cos(Math.PI * e);
          pts = pc.pts.map((p) => G.lerp(G.partialReflect(p, a, b, 0.5), applyOps(p, pc.ops, 1), s));
        }
      } else if (cstep.morph) {
        // morph: 各点を始めの位置から終わりの位置へまっすぐ動かす。
        // つながっている点は同じ動きをするので、紙の間にすき間ができない
        pts = pc.pts.map((p) => G.lerp(p, applyOps(p, pc.ops, 1), e));
      } else {
        const view = viewOf(cstep);
        const sign = pc.lift || (pc.kind === 'mountain' ? -1 : pc.kind === 'rotate' ? 0 : 1);
        pts = pc.pts.map((p, i) => { const r = opsWithLift(p, (pc.vtx && pc.vtx[i]) || pc.ops, e, sign); return project(r.q, r.h, view); });
      }
      // 谷折りは前半から手前（zLift）、山折り・裏返しは前半は元の高さ
      let z = pc.zEnd;
      if (e <= 0.5) z = cstep.via ? 1000 + pc.zStart : pc.kind === 'valley' && pc.zLift != null ? pc.zLift : pc.zStart;
      if (hold != null) z = hold;
      // 向きをそろえて持ち上げた紙は、動いている間、手前（奥）へ出ている。動かない紙より上（下）に描く
      if (pc.over && e > 0 && e < 1) z = e > 0.5 ? pc.lift * 1000 + pc.zEnd : pc.hid ? pc.zStart : pc.lift * 1000 + pc.zStart;
      return {
        pts,
        face: flips ? flipFace(pc.face) : pc.face,
        z,
        shade: pc.kind === 'rotate' ? 0 : 1 - Math.abs(Math.cos(Math.PI * e)),
      };
    });
  }

  // θ（0〜π）になる時刻 t（ease の逆関数）
  function petalTimeOf(theta) {
    const u = theta / Math.PI;
    if (u <= 0) return 0;
    if (u >= 1) return 1;
    let lo = 0, hi = 1;
    for (let i = 0; i < 50; i++) { const m = (lo + hi) / 2; if (ease(m) < u) lo = m; else hi = m; }
    return (lo + hi) / 2;
  }

  // ---- 合わせる所の目印（align）----------------------------------------------
  // 「どの辺・角を、どの線・角に合わせて折るか」。図では、その辺と線を少し太くする（角なら小さな丸）
  //   折りの align … { from, to }（どちらも、点 [x,y] か線 [[x,y],[x,y]]）。その折り線で from が to に重なるときだけ使う
  //              … { through: [点, 点] }。2つの点を通る線で折る、という印。折り線が両方の点を通るときだけ使う
  //   手順の align … [{ from, to }] か [{ at }]（印だけつける所）の並び。決まった計算がない所（畳むときの先など）に使う
  const MARKS = 10;      // 1つの図につける印の数の上限
  const isNum2 = (p) => Array.isArray(p) && p.length === 2 && p.every((v) => typeof v === 'number' && isFinite(v));
  const isMark = (v) => isNum2(v) || (Array.isArray(v) && v.length === 2 && v.every(isNum2) && G.len(G.sub(v[0], v[1])) > 1e-6);
  const ends = (v) => (isNum2(v) ? [v] : v);
  const markMid = (v) => (isNum2(v) ? v : G.lerp(v[0], v[1], 0.5));
  function meets(line, from, to) {
    if (!line || !isMark(from) || !isMark(to) || isNum2(from) !== isNum2(to)) return false;
    const r = ends(from).map((p) => G.reflect(p, line[0], line[1]));
    if (isNum2(to)) return G.len(G.sub(r[0], to)) < 2e-3;
    const d = G.norm(G.sub(to[1], to[0]));
    return r.every((p) => Math.abs(G.cross(d, G.sub(p, to[0]))) < 2e-3);
  }
  // 折り線が、through の2つの点を通るか
  const passes = (line, th) => !!line && isMark(th) && !isNum2(th) && th.every((p) => Math.abs(G.side(p, line[0], line[1])) < 2e-3 * G.len(G.sub(line[1], line[0])));
  function alignOf(step) {
    const spots = [], pairs = [];
    let via = false;
    const name = (v, role) => {
      const near = (a, b) => G.len(G.sub(a, b)) < 1e-4;
      let s = spots.find((q) => isNum2(q.shape) === isNum2(v) && (isNum2(v) ? near(q.shape, v) : (near(q.shape[0], v[0]) && near(q.shape[1], v[1])) || (near(q.shape[0], v[1]) && near(q.shape[1], v[0]))));
      if (!s && spots.length < MARKS) spots.push(s = { shape: v, role, name: String(spots.length + 1) });
      return s && s.name;
    };
    const put = (a, line) => {
      const from = name(a.from, 'from'), to = name(a.to, 'to');
      if (from && to && !pairs.some((p) => p.from === from && p.to === to)) pairs.push({ from, to, point: isNum2(a.from), a, line });
    };
    for (const f of step.type === 'fold' || step.type === 'crease' ? step.folds || [] : []) {
      if (!f || !f.align) continue;
      if (meets(f.line, f.align.from, f.align.to)) put(f.align, f.line);
      else if (passes(f.line, f.align.through)) { f.align.through.forEach((p) => name(p, 'via')); via = true; }
    }
    for (const a of Array.isArray(step.align) ? step.align : []) {
      if (a && isMark(a.at)) name(a.at, 'at');
      else if (a && isMark(a.from) && isMark(a.to)) put(a, null);
    }
    return { spots, pairs, via };
  }
  // 図に出す印と矢印を、手順の線に加える
  function addAlign(guides, step) {
    const { spots, pairs } = alignOf(step);
    if (!spots.length) return guides;
    const on = (g, l) => g.seg && g.seg.every((p) => Math.abs(G.side(p, l[0], l[1])) < 1e-4 * G.len(G.sub(l[1], l[0])) + 1e-9);
    const left = pairs.filter((p) => p.line);
    const out = guides.map((g) => {
      const k = g.type === 'line' && g.arrow ? left.findIndex((p) => on(g, p.line)) : -1;
      if (k < 0) return g;
      const [p] = left.splice(k, 1), m = markMid(p.a.from);
      return Object.assign({}, g, { arrow: [m, G.reflect(m, p.line[0], p.line[1])], dots: p.point });     // 矢印も、合わせるもと → 合わせる先に
    });
    for (const p of pairs) if (!p.line) out.push({ type: 'line', seg: null, kind: 'valley', mode: 'fold', arrow: [markMid(p.a.from), markMid(p.a.to)], dots: p.point });
    return spots.map((s) => ({ type: 'align', shape: s.shape, role: s.role, name: s.name })).concat(out);
  }
  // 「太い線どうしを合わせて」「2つの丸印を通る線で」。印がなければ空
  function alignText(step) {
    const { pairs, via, spots } = alignOf(step), t = [];
    if (pairs.some((p) => !p.point)) t.push('太い線どうし');
    if (pairs.some((p) => p.point)) t.push('丸印どうし');
    const dots = spots.filter((s) => s.role === 'via').length === 2 ? '2つの丸印' : '丸印';
    return t.length ? t.join('、') + (via ? 'を合わせ、丸印を通る線で' : 'を合わせて') : via ? `${dots}を通る線で` : '';
  }

  // 説明文が書かれていない手順に出す、決まった説明文（投稿作品など）
  function autoText(step) {
    const pre = step.flipBefore ? '紙をうら返しました。' : '';
    switch (step.type) {
      case 'fold': {
        const fs2 = step.folds || [step];
        if (step.wrap) return pre + 'かぶせ折りにします。紙を少し開き、先を外側へ返して、両側からかぶせます。';
        if (fs2.length === 2 && fs2.every((f) => f.span) &&
          fs2[0].line.some((p) => fs2[1].line.some((q) => G.len(G.sub(p, q)) < 1e-6)) &&
          Math.abs(G.cross(G.norm(G.sub(fs2[0].line[1], fs2[0].line[0])), G.norm(G.sub(fs2[1].line[1], fs2[1].line[0])))) > 1e-6) return pre + '図の山折り線と谷折り線で、同時にたたみます。';
        const kinds = new Set((step.folds || [step]).map((f) => f.kind || 'valley')), al = alignText(step);
        if (al) return pre + `${al}${/て$/.test(al) ? '、' : ''}${kinds.size > 1 ? '谷折りと山折りをします' : kinds.has('mountain') ? '山折りにします' : '谷折りにします'}。`;
        return pre + (kinds.size > 1 ? '図の線で、谷折りと山折りをします。' : kinds.has('mountain') ? '図の線で山折りにします。' : '図の線で谷折りにします。');
      }
      case 'crease': {
        const span = (step.folds || [step]).some((f) => f.span), al = alignText(step);
        if (al) return pre + `${al}${span ? '軽く折り、線のところだけ押さえて' : '折って戻し、'}折りすじをつけ${span ? '、戻し' : ''}ます。`;
        return pre + (span ? '図の線で軽く折り、線のところだけ押さえて折りすじをつけ、戻します。' : '図の線で折って戻し、折りすじをつけます。');
      }
      case 'flip': return 'うら返します。';
      case 'rotate': return '向きを変えます。';
      case 'reverse': return pre + '中割り折りにします。';
      case 'petal': return pre + '花弁折りにします。';
      case 'collapse': {
        const cs = (step.creases || []).filter((c) => c.line).map((c) => ({ a: c.line[0], b: c.line[1], d: G.norm(G.sub(c.line[1], c.line[0])), kind: c.kind }));
        const w = tipFold(cs, step.fixed);
        return pre + (w && w.wings.length > 1 ? '左右の先を外へかぶせて曲げながら、まん中の線で半分に折ります。' : '折りすじに沿って、平らに畳みます。');
      }
      case 'squash': return pre + '袋を開いて、平らにつぶします。';
      case 'refold': return pre + '中にかくれている紙を引き出して広げます。';
      case 'pull': return pre + '角をつまんで外へ引き出し、平らにします。';
      case 'together': if (step.squashPull) return pre + '角をつまんで外へ引き出し、平らにつぶします。';
      // fallthrough
      case 'sequence': return pre + (step.together && !step.apart && flipCount(step.parts) > 1 ? unflipSteps(step.parts) : step.parts || []).map(plainPart).map(autoText).join('') + (step.together && !step.apart ? 'この動きを同時に行います。' : '');
      case 'decorate': return '顔などを描きます。';
      default: return pre;
    }
  }

  // 続けて行う動きの中では、図に印を出さないので、文にも書かない
  const plainPart = (p) => (p.folds ? Object.assign({}, p, { folds: p.folds.map((f) => Object.assign({}, f, { align: undefined })) }) : p);

  // 2点の間の線（3本以上・層は選んである）で、同時にたためるか。重なり順は見ない（足りない線を探すときの、軽い確かめ）
  const spanOk = (facets, subs) => !!(trySwing(facets, subs, false, false) || trySwing(facets, subs, false, true, true));

  // この手順で折る（動く）紙の範囲。元の紙での形の並び（図で、色を少し濃くして見せる）。うら返す・回す・紙ぜんぶが動く手順では空
  const FULL = 0.98;
  function foldArea(cstep) {
    if (cstep.area) return cstep.area;
    let out = [];
    const size = (l) => l.reduce((t, p) => t + Math.abs(G.area(p)), 0);
    const total = size(cstep.pieces.map(paperPts));
    if (cstep.type === 'sequence') {
      for (const p of cstep.parts) {
        if (p.type === 'flip' || p.type === 'rotate') break;
        out.push(...foldArea(p));
      }
    } else if (cstep.type === 'crease') {
      const segs = Array.from({ length: cstep.segments }, (_, k) => cstep.pieces.filter((pc) => pc.segOps[k]));
      // 交わる折りすじを続けてつけるときは、範囲が重なってどこを折るのか分からなくなるので、出さない
      if (!cstep.pieces.some((pc) => segs.filter((s) => s.includes(pc)).length > 1)) out = [].concat(...segs).map(paperPts);
    } else if (cstep.type !== 'flip' && cstep.type !== 'rotate' && cstep.post && cstep.post.length === cstep.pieces.length) {
      out = cstep.pieces.filter((pc, i) => {
        const a = pc.m || ID, b = cstep.post[i].m || ID;
        return a.some((p, k) => G.len(G.sub(p, b[k])) > 1e-4);
      }).map(paperPts);
    }
    if (size(out) > total * FULL && cstep.type !== 'sequence') out = [];
    return (cstep.area = out);
  }

  O.Engine = { foldArea, spanOk, autoText, alignOf, layerOrders, layerChoices, layerSearch, pickGroups, joints, realEdges, realSegs, compileModel, compileStep, frame, still, paperPts, applyOps, petalPose, petalTransforms, petalTimeOf, petalFrame, collapsePose, tipPose, pullSpots, swingSpots, earSpots, squashPullSpots, pockets, pullPose, swingPose, earPose, squashPose, reversePoseA, reverseParams, frameFromPose, ID };
  O.models = O.models || [];
})(window.Origami = window.Origami || {});

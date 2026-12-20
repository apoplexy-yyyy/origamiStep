// 画面制御：作品一覧、ビューア、ステップ送り、自動再生
(function (O) {
  'use strict';
  const G = O.G;
  const $ = (sel) => document.querySelector(sel);

  const SPEEDS = { slowest: 4000, slow: 2400, normal: 1500, fast: 800, fastest: 400 };
  const SPEED_KEY = 'origami-step.speed';
  // 前に選んだ速さ（ブラウザに保存）
  function loadSpeed() {
    try { const v = localStorage.getItem(SPEED_KEY); return SPEEDS[v] ? v : 'normal'; } catch (e) { return 'normal'; }
  }
  function saveSpeed(v) {
    try { localStorage.setItem(SPEED_KEY, v); } catch (e) { /* 保存できない環境では覚えない */ }
  }
  const KIND_LABEL = { valley: '谷折り', mountain: '山折り' };
  // URL に ?debug を付けると、花弁折りの交差判定（赤く表示・コンソールに記録）と段階ごとの停止ボタンが出る
  const DEBUG = /[?&]debug\b/.test(location.search);

  // 作品データを組み立てる（折った後の状態・アニメーション用データ・立体表示）
  function compile(model) {
    const m = O.Engine.compileModel(model);
    m.view3d = m.finish3d && O.View3D ? O.View3D.build(m) : null;
    return m;
  }
  const compiled = (O.models || []).map(compile);

  const app = {
    model: null,
    index: 0,          // 何手目まで折り終えたか（0 = 折る前）
    anim: null,        // { from, to, start, dur }
    auto: false,
    speed: 'normal',
    renderer: null,
    lastTs: 0,
    dirty: true,
    doneAt: 0,         // 完成して立体表示を始めた時刻
  };

  // ---- 作品一覧 -----------------------------------------------------------
  const TIGHTEN = 0.4;   // 立体になる前に、重なりのゆるみをなくす秒数
  const THUMB_T = 2.6;   // 立体のサムネイルに使う時刻（完成してからの秒数）
  // トップの作品カード（HTML に書いてある）に、できあがりの図を描く
  function buildList() {
    for (const m of compiled) {
      const card = document.querySelector(`#model-list [data-model="${m.id}"]`);
      if (!card) continue;
      const r = new O.Renderer(card.querySelector('svg'), { pad: 0.12, guides: false });
      r.setColor(m.color);
      if (m.view3d) {
        // 立体表示がある作品は、完成後に回っている立体の1コマ（thumbT 秒目）を静止画にする
        const items = O.View3D.frame(m.view3d, m.finish3d.thumbT || THUMB_T);
        r.setTarget(G.bbox(items.map((it) => it.pts)), true);
        r.render(items, [], 0, []);
        continue;
      }
      const last = m.states[m.states.length - 1];
      r.setTarget(G.bbox(last.map((f) => f.pts)), true);
      r.render(O.Engine.still(last, 1), [], 0, [{ marks: marksUntil(m, m.steps.length), alpha: 1 }]);
    }
  }

  function marksUntil(m, idx) {
    const marks = [];
    for (let i = 0; i < idx; i++) if (m.compiled[i].marks) marks.push(...m.compiled[i].marks);
    return marks;
  }

  // ---- ビューア -----------------------------------------------------------
  function openModel(id) {
    const m = compiled.find((x) => x.id === id);
    if (m) openCompiled(m);
  }
  function openCompiled(m) {
    app.model = m;
    app.index = 0;
    app.anim = null;
    setAuto(false);
    app.renderer.setColor(m.color);
    buildProgress();
    app.renderer.setTarget(targetBox(0), true);
    updatePanel();
    app.dirty = true;
  }


  function buildProgress() {
    const bar = $('#progress');
    bar.innerHTML = '';
    app.model.steps.forEach((s, i) => {
      const b = document.createElement('button');
      b.className = 'pdot';
      b.title = `手順 ${i + 1}`;
      b.setAttribute('aria-label', `手順 ${i + 1} へ`);
      b.addEventListener('click', () => jumpTo(i));
      bar.appendChild(b);
    });
  }

  const boxOf = (st) => G.bbox(st.map((f) => f.pts));
  function stateBox(i) { return boxOf(app.model.states[i]); }
  function shownBox(i) { return boxOf(app.model.shown[i]); }

  // 状態 i を表示するときの表示範囲（次の手順の動きと矢印も入るように）
  function targetBox(i) {
    const m = app.model;
    let bb = shownBox(i);
    if (i < m.steps.length) {
      bb = G.bboxUnion(bb, stateBox(i + 1));
      for (const g of m.compiled[i].guides) {
        if (g.type === 'line') {
          if (g.seg) bb = G.bboxUnion(bb, G.bbox([g.seg]));
          if (g.arrow) bb = G.bboxUnion(bb, G.bbox([g.arrow]));
        } else if (g.type === 'flip') {
          // 下に描く「うら返す」の矢印と文字が入るように
          const size = Math.max(bb.x1 - bb.x0, bb.y1 - bb.y0);
          bb = G.bboxUnion(bb, { x0: bb.x0, y0: bb.y0, x1: bb.x1, y1: bb.y1 + size * 0.3 });
        }
      }
    }
    return bb;
  }

  function updatePanel() {
    const m = app.model;
    const n = m.steps.length;
    const i = app.index;
    const done = i >= n;
    const cur = done ? null : m.compiled[i];
    $('#step-count').textContent = done ? '完成！' : `手順 ${i + 1} / ${n}`;
    $('#step-text').textContent = done ? (m.finishText || `${m.name}のできあがり！`) : (cur.text || O.Engine.autoText(cur));
    const badge = $('#step-kind');
    const kind = done ? 'done' : stepKind(cur);
    badge.dataset.kind = kind;
    badge.textContent = {
      valley: '谷折り', mountain: '山折り', crease: '折りすじ', flip: 'うら返す', rotate: '向きを変える',
      mix: '谷折り・山折り', flipfold: 'うら返して谷折り', decorate: '仕上げ', collapse: '畳む', pull: '引き出す', squash: '開いてつぶす', done: 'できあがり',
    }[kind];
    $('#btn-prev').disabled = i === 0;
    $('#btn-next').disabled = done;
    $('#btn-next').textContent = done ? '完成' : '折る ▶';
    $('#btn-replay').disabled = i === 0;
    document.querySelectorAll('.pdot').forEach((d, k) => {
      d.classList.toggle('done', k < i);
      d.classList.toggle('current', k === i);
    });
    $('#complete').hidden = !done;
    updateDebug();
  }

  function stepKind(cs) {
    if (cs.type === 'crease' || cs.type === 'flip' || cs.type === 'rotate' || cs.type === 'decorate' || cs.type === 'collapse' || cs.type === 'pull' || cs.type === 'squash') return cs.type;
    if (cs.type === 'sequence') return cs.parts.some((p) => p.type === 'flip') ? 'flipfold' : stepKind(cs.parts[cs.parts.length - 1]);
    const kinds = new Set((cs.folds || [cs]).map((f) => f.kind || 'valley'));
    return kinds.size > 1 ? 'mix' : [...kinds][0];
  }

  // ---- アニメーション ----------------------------------------------------
  // 手順の長さ（ふつうの折りを 1 とした倍率）
  function durFactor(cs) {
    if (cs.type === 'sequence') return cs.parts.reduce((s, p) => s + Math.max(0.8, durFactor(p) * 0.8), 0);
    return cs.type === 'crease' ? 1.4 : cs.type === 'flip' ? 0.8 : cs.type === 'petal' ? 1.6 : cs.type === 'reverse' ? 2.2 : cs.type === 'collapse' ? 1.8 : cs.type === 'pull' || cs.type === 'squash' ? 2.2 : 1;
  }
  function segDur(cs) {
    return SPEEDS[app.speed] * durFactor(cs);
  }

  // from → to（となり合う手順）へ動かす。手順の間に裏返し（pre）があればそれも続けて再生する
  function play(from, to) {
    const m = app.model;
    if (to < 0 || to > m.steps.length) return;
    const segs = [];
    if (to > from) {
      segs.push({ cs: m.compiled[from], dir: 1, step: from });
      if (to < m.steps.length && m.compiled[to].pre) segs.push({ cs: m.compiled[to].pre, dir: 1 });
    } else {
      if (from < m.steps.length && m.compiled[from].pre) segs.push({ cs: m.compiled[from].pre, dir: -1 });
      segs.push({ cs: m.compiled[to], dir: -1, step: to });
    }
    app.doneAt = 0;
    app.freeze = null;
    // 再生中は、どちらのボタンでも中断できるように押せる状態にする
    $('#btn-prev').disabled = false;
    $('#btn-next').disabled = false;
    app.anim = { from, to, segs, k: 0, start: performance.now(), dur: segDur(segs[0].cs), prevRels: null, logged: new Set() };
    let bb = G.bboxUnion(shownBox(from), shownBox(to));
    bb = G.bboxUnion(bb, G.bboxUnion(stateBox(Math.max(from, to)), stateBox(Math.min(from, to) + 1)));
    app.renderer.setTarget(bb);
  }

  // 折りアニメーションの途中で「折る」「戻る」を押したら、アニメーションを中断する
  //   折る … その手順を折り終えた状態へ、戻る … その手順を折る前の状態へ
  function next() {
    if (!app.model) return;
    if (app.anim) { jumpTo(Math.max(app.anim.from, app.anim.to)); return; }
    if (app.index < app.model.steps.length) play(app.index, app.index + 1);
  }
  function prev() {
    if (!app.model) return;
    if (app.anim) { jumpTo(Math.min(app.anim.from, app.anim.to)); return; }
    if (app.index > 0) play(app.index, app.index - 1);
  }
  function replay() {
    if (!app.model || app.anim || app.index === 0) return;
    app.index -= 1;
    play(app.index, app.index + 1);
  }
  function jumpTo(i) {
    if (!app.model) return;
    app.anim = null;
    app.doneAt = 0;
    app.freeze = null;
    setAuto(false);
    app.index = i;
    app.renderer.setTarget(targetBox(i));
    updatePanel();
    app.dirty = true;
  }
  function restart() { jumpTo(0); }

  function setAuto(on) {
    if (on && app.model && app.index >= app.model.steps.length) {
      app.anim = null;
      app.index = 0;
      app.renderer.setTarget(targetBox(0));
      updatePanel();
      app.dirty = true;
    }
    app.auto = on;
    const b = $('#btn-auto');
    if (b) { b.textContent = on ? '❚❚ 止める' : '▶▶ 自動再生'; b.classList.toggle('active', on); }
    if (on && app.model && !app.anim) setTimeout(() => { if (app.auto && !app.anim) next(); }, 500);
  }

  function onAnimEnd(to) {
    app.index = to;
    app.anim = null;
    app.renderer.setTarget(targetBox(to));
    updatePanel();
    if (app.auto) {
      if (to >= app.model.steps.length) setAuto(false);
      else setTimeout(() => { if (app.auto && !app.anim) next(); }, 900);
    }
  }

  function loop(ts) {
    const dt = app.lastTs ? ts - app.lastTs : 16;
    app.lastTs = ts;
    if (app.model) {
      const vbMoving = app.renderer.stepViewBox(dt);
      const m = app.model;
      if (app.anim) {
        const a = app.anim;
        const seg = a.segs[a.k];
        const t = Math.min(1, (ts - a.start) / a.dur);
        const tt = seg.dir > 0 ? t : 1 - t;
        const items = O.Engine.frame(seg.cs, tt, DEBUG ? { check: true, prevRels: a.prevRels } : { loose: 1 });
        if (DEBUG) debugLog(items, seg, tt, a);
        // それまでの描き込み + この手順の描き込み（フェードイン）
        const base = Math.min(a.from, a.to);
        const stepDone = seg.step == null ? (a.to > a.from ? 1 : 0) : tt;
        const markGroups = [
          { marks: marksUntil(m, base), alpha: 1 },
          { marks: m.compiled[base].marks || [], alpha: stepDone },
        ];
        app.renderer.render(items, [], 0, markGroups);
        if (t >= 1) {
          if (a.k + 1 < a.segs.length) {
            a.k += 1;
            a.prevRels = null;
            a.start = ts;
            a.dur = segDur(a.segs[a.k].cs);
          } else onAnimEnd(a.to);
        }
      } else if (app.freeze) {
        // デバッグ：段階で止めて表示
        if (app.dirty || vbMoving) {
          app.renderer.render(O.Engine.frame(app.freeze.cs, app.freeze.t, { check: true }), [], 0, [{ marks: marksUntil(m, app.index), alpha: 1 }]);
          app.dirty = false;
        }
      } else if (m.view3d && app.index >= m.steps.length) {
        // 完成：平らな図から立体に変わり、ゆっくり回る
        if (!app.doneAt) { app.doneAt = ts; app.renderer.setTarget(G.bboxUnion(shownBox(app.index), m.view3d.box)); }
        // 立体はすき間のない形で計算しているので、先に重なりのゆるみをなくしてから動かしはじめる
        const t = (ts - app.doneAt) / 1000 - TIGHTEN;
        app.renderer.render(t < 0 ? O.Engine.still(m.shown[app.index], -t / TIGHTEN) : O.View3D.frame(m.view3d, t), [], 0, []);
      } else if (app.dirty || vbMoving) {
        const i = app.index;
        const st = m.shown[i];
        const guides = i < m.steps.length ? m.compiled[i].guides : [];
        app.renderer.render(O.Engine.still(st, DEBUG ? 0 : 1), guides, 1, [{ marks: marksUntil(m, i), alpha: 1 }]);
        app.dirty = false;
      }
    }
    requestAnimationFrame(loop);
  }

  // ---- デバッグ -----------------------------------------------------------
  // 交差が起きた時点と面の ID をコンソールに記録（同じ組は1回の再生で1度だけ）
  function debugLog(items, seg, t, a) {
    if (items.rels) a.prevRels = items.rels;
    for (const is of items.issues || []) {
      const key = is.type + is.a + '|' + is.b;
      if (a.logged.has(key)) continue;
      a.logged.add(key);
      const theta = '';
      console.warn(`[交差] 手順${(seg.step != null ? seg.step : app.index) + 1} t=${t.toFixed(3)}${theta} ${is.type} 面${is.a}${is.b != null ? '・面' + is.b : ''}`);
    }
  }

  // 見えている面の色：図を格子で調べ、一番手前の面が色か白かを数える
  function visibleColors(items, n) {
    const bb = G.bbox(items.map((f) => f.pts));
    const inside = (poly, p) => {
      let s = 0;
      for (let i = 0; i < poly.length; i++) {
        const q = poly[i], r = poly[(i + 1) % poly.length];
        const c = (r[0] - q[0]) * (p[1] - q[1]) - (r[1] - q[1]) * (p[0] - q[0]);
        if (Math.abs(c) < 1e-12) continue;
        const sg = c > 0 ? 1 : -1;
        if (!s) s = sg; else if (sg !== s) return false;
      }
      return true;
    };
    let front = 0, back = 0;
    for (let x = 0; x <= n; x++) for (let y = 0; y <= n; y++) {
      const p = [bb.x0 + (bb.x1 - bb.x0) * x / n, bb.y0 + (bb.y1 - bb.y0) * y / n];
      let best = null;
      for (const it of items) if (inside(it.pts, p) && (!best || it.z > best.z)) best = it;
      if (best) { if (best.face === 'front') front++; else back++; }
    }
    return { front, back };
  }

  // 段階で止めるボタン（今から折る手順が花弁折り・中割り折りのとき）
  const STAGE_NAMES = {
    petal: { A: '初期状態', B: '中央を持ち上げる', C: '左右を内側に畳む', D: '先端を倒す', E: '完成状態' },
    reverse: { A: '折る前', B: '対象部分を開く', C: '紙を立ち上げる', D: '折り線を反転して内側へ押し込む', E: '平らに畳んだ完成状態' },
  };
  function updateDebug() {
    const box = $('#debug');
    if (!DEBUG || !box) return;
    const m = app.model;
    const cs = m && app.index < m.steps.length ? m.compiled[app.index] : null;
    box.hidden = false;
    const groups = !cs ? null : cs.stageGroups ? cs.stageGroups : cs.stageT ? [{ label: '', stages: cs.stageT }] : null;
    if (!groups) { box.innerHTML = '<div class="msg">デバッグ表示中（この手順は段階停止なし）</div>'; return; }
    const kindOf = (g) => (cs.parts ? cs.parts[g.part].type : cs.type);
    box.innerHTML = groups.map((g, gi) => '<div class="row">' + (g.label ? g.label + '：' : '段階：') +
      Object.keys(g.stages).map((k) => `<button data-g="${gi}" data-stage="${k}" title="${(STAGE_NAMES[kindOf(g)] || {})[k] || ''}">${k}</button>`).join('') +
      '</div>').join('') + '<div class="msg"></div>';
    box.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => {
      const g = groups[+b.dataset.g], k = b.dataset.stage;
      const t = g.stages[k];
      setAuto(false);
      app.anim = null;
      app.freeze = { cs, t };
      app.dirty = true;
      box.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
      // その段階まで細かく進めて、すり抜けも含めて調べる
      let prev = null;
      const issues = [];
      const t0 = cs.parts ? g.part / cs.parts.length : 0;
      for (let u = t0; u <= t + 1e-9; u += 0.002) {
        const fr = O.Engine.frame(cs, u, { check: true, prevRels: prev });
        if (fr.rels) prev = fr.rels;
        for (const is of fr.issues || []) issues.push(Object.assign({ t: +u.toFixed(3) }, is));
      }
      const name = (STAGE_NAMES[kindOf(g)] || {})[k] || '';
      const vc = visibleColors(O.Engine.frame(cs, t, { check: true }), 40);
      box.querySelector('.msg').textContent = `${g.label ? g.label + ' ' : ''}段階${k}（${name}）t=${t.toFixed(3)}：` +
        (issues.length ? `交差 ${issues.length} 件（コンソール参照）` : '交差・すり抜けなし') +
        ` ／ 見える面 色 ${vc.front}・白 ${vc.back}（格子 41×41 の点）`;
      if (issues.length) console.table(issues.map((x) => ({ t: x.t, 種類: x.type, 面: x.a, 相手: x.b })));
      else console.info(`[段階] ${g.label || ''} ${k} ${name} t=${t.toFixed(3)}: 交差・すり抜けなし`);
    }));
  }

  // ---- 初期化 -------------------------------------------------------------
  // 作品ごとのページ（<body data-model="crane"> など）。トップに古い URL（index.html#/crane）で来たら作品ページへ
  // トップの見本：紙飛行機が1手ずつ折られていくのを、くり返し再生する
  function startHeroAnim(svg) {
    const m = compiled.find((x) => x.id === 'plane');
    if (!m) return;
    const r = new O.Renderer(svg, { pad: 0.14, guides: false });
    r.setColor(m.color);
    const box = (st) => G.bbox(st.map((f) => f.pts));
    // 再生する区切り：うら返し（pre）→ 手順、の順。最後はできあがりで少し止まる
    const segs = [];
    m.compiled.forEach((cs, i) => {
      const bb = G.bboxUnion(box(m.shown[i]), box(m.states[i + 1]));
      if (cs.pre) segs.push({ cs: cs.pre, bb, dur: 700, hold: 150, step: i });
      segs.push({ cs, bb, dur: 1100, hold: 450, step: i });
    });
    const cap = $('#hero-cap');
    const reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
    let k = 0, start = null, last = 0;
    r.setTarget(segs[0].bb, true);
    function tick(ts) {
      const dt = last ? ts - last : 16;
      last = ts;
      if (start == null) { start = ts; r.setTarget(segs[k].bb); }
      const s = segs[k];
      const t = reduce ? 1 : Math.min(1, (ts - start) / s.dur);
      r.stepViewBox(dt);
      const items = O.Engine.frame(s.cs, t, { loose: 1 });
      r.render(items, [], 0, [{ marks: marksUntil(m, s.step + (t >= 1 ? 1 : 0)), alpha: 1 }]);
      if (cap) cap.textContent = `紙飛行機　手順 ${s.step + 1} / ${m.steps.length}`;
      const end = k === segs.length - 1;
      if (ts - start > s.dur + (end ? 2200 : s.hold)) {
        k = end ? 0 : k + 1;
        start = null;
        if (k === 0) r.setTarget(segs[0].bb, true);
      }
      requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  }

  let started = false;
  function init() {
    if (started) return;
    started = true;
    if ($('#model-list')) buildList();
    if ($('#hero-anim')) startHeroAnim($('#hero-anim'));
    const fixed = document.body.dataset.model;
    if (!fixed) {
      const old = location.hash.replace(/^#\/?/, '');
      if (old && compiled.some((m) => m.id === old)) { location.replace(old + '.html' + location.search); return; }
    }
    if ($('#stage')) setupViewer();
    if (fixed) openModel(fixed);
  }

  // 手順ビューア（#stage とボタン類）を使えるようにする。作品ページのほか、投稿エディタのプレビューや管理ページでも使う
  let viewerReady = false;
  function setupViewer() {
    if (viewerReady) return;
    viewerReady = true;
    app.renderer = new O.Renderer($('#stage'), { pad: 0.22 });
    $('#btn-next').addEventListener('click', () => { setAuto(false); next(); });
    $('#btn-prev').addEventListener('click', () => { setAuto(false); prev(); });
    $('#btn-replay').addEventListener('click', () => { setAuto(false); replay(); });
    $('#btn-restart').addEventListener('click', restart);
    $('#btn-auto').addEventListener('click', () => setAuto(!app.auto));
    $('#btn-again').addEventListener('click', () => { restart(); setAuto(true); });
    app.speed = loadSpeed();
    document.querySelectorAll('[name=speed]').forEach((r) => {
      r.checked = r.value === app.speed;
      r.addEventListener('change', (e) => { app.speed = e.target.value; saveSpeed(app.speed); });
    });
    document.addEventListener('keydown', (e) => {
      if (!app.model || e.target.matches('input, select, textarea')) return;
      if (e.key === 'ArrowRight') { e.preventDefault(); setAuto(false); next(); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); setAuto(false); prev(); }
      else if (e.key === ' ') { e.preventDefault(); setAuto(!app.auto); }
      else if (e.key === 'r' || e.key === 'R') { setAuto(false); replay(); }
    });
    requestAnimationFrame(loop);
  }

  O.app = app;
  // 外から作品データを渡して表示する（組み立てに失敗したら例外を投げる）
  O.Viewer = {
    compile,
    show(model) {
      const m = compile(model);
      setupViewer();
      openCompiled(m);
      return m;
    },
  };
  // 広告の読み込みが遅くても待たずに動かせるよう、広告のあるページではビューアのすぐあとで呼ぶ
  O.start = init;
  document.addEventListener('DOMContentLoaded', init);
})(window.Origami = window.Origami || {});

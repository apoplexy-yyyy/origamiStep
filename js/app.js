// 画面制御：作品一覧、ビューア、ステップ送り、自動再生
(function (O) {
  'use strict';
  const G = O.G;
  const $ = (sel) => document.querySelector(sel);
  // 英語のページでは js/i18n.js が訳す。日本語のページでは、そのまま
  const T = (s) => (O.tr ? O.tr(s) : s);

  const SPEEDS = { slowest: 4000, slow: 2400, normal: 1500, fast: 800, fastest: 400 };
  const SPEED_KEY = 'origami-step.speed';
  // 前に選んだ速さ（ブラウザに保存）
  function loadSpeed() {
    try { const v = localStorage.getItem(SPEED_KEY); return SPEEDS[v] ? v : 'normal'; } catch (e) { return 'normal'; }
  }
  function saveSpeed(v) {
    try { localStorage.setItem(SPEED_KEY, v); } catch (e) { /* 保存できない環境では覚えない */ }
  }
  // 矢印・折り線を表示するか（ブラウザに保存。はじめは表示する）
  const SHOW = { arrows: '矢印', lines: '折り線' };
  function loadShow(k) {
    try { return localStorage.getItem('origami-step.' + k) !== 'off'; } catch (e) { return true; }
  }
  function setShow(k, on) {
    const b = $('#btn-' + k);
    app.renderer.opts[k] = on;
    app.dirty = true;
    b.textContent = T(`${SHOW[k]}：${on ? '表示' : '非表示'}`);
    b.classList.toggle('active', on);
    b.setAttribute('aria-pressed', on);
    try { localStorage.setItem('origami-step.' + k, on ? 'on' : 'off'); } catch (e) { /* 保存できない環境では覚えない */ }
  }
  const AREA_FADE = 0.15;   // 折る範囲の濃い色が消えるまでの、動きの進み
  const KIND_LABEL = { valley: '谷折り', mountain: '山折り' };
  // URL に ?debug を付けると、花弁折りの交差判定（赤く表示・コンソールに記録）と段階ごとの停止ボタンが出る
  const DEBUG = /[?&]debug\b/.test(location.search);

  // ---- 時間のかかる処理 -----------------------------------------------------
  // gen（進み具合 0〜1 を返すジェネレーター）を少しずつ進めて、その間、進み具合を % で出す。すぐ終わるなら、何も出さずにその場で終える
  //   opts: { label: 何をしているか, host: 表示を重ねる所（なければ画面ぜんぶ）, lock: 終わるまで操作できなくする所, done(結果), fail(エラー), wait(): 待つことになったとき }
  const QUICK = 120, SLICE = 40;   // その場で続ける長さ・画面を止めずに一度に進める長さ（ミリ秒）
  let busyNow = null;
  function runBusy(gen, opts) {
    if (busyNow) busyNow();   // 前の処理が残っていれば、やめる
    const t0 = performance.now();
    let at = 0, value, box = null, was = null, stopped = false;
    const step = (go) => {
      do { const r = gen.next(); if (r.done) { value = r.value; return true; } at = Math.max(at, r.value || 0); } while (go(performance.now()));
      return false;
    };
    const close = () => {
      stopped = true;
      busyNow = null;
      if (box) box.remove();
      if (opts.lock) opts.lock.inert = false;
      if (was && was.isConnected) was.focus({ preventScroll: true });
    };
    const finish = () => {
      try { if (opts.done) opts.done(value); } catch (e) { if (!opts.fail) throw e; opts.fail(e); }
    };
    // あと少しで終わりそうなら、一瞬だけ表示が出るのをさけて、そのまま続ける
    if (step((t) => t - t0 < (at > 0.6 ? 2 : 1) * QUICK)) return finish();
    busyNow = close;
    if (opts.wait) opts.wait();
    was = document.activeElement;
    if (opts.lock) opts.lock.inert = true;
    box = document.createElement('div');
    box.className = 'busy' + (opts.host ? '' : ' busy-page');
    box.innerHTML = '<div class="busy-box"><p class="busy-label"></p><p class="busy-pct"></p><div class="busy-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100"><i></i></div></div>';
    box.querySelector('.busy-label').textContent = T(opts.label);
    box.querySelector('.busy-bar').setAttribute('aria-label', T(opts.label));
    const draw = () => {
      const p = Math.floor(at * 100);
      box.querySelector('.busy-pct').textContent = p + '%';
      box.querySelector('.busy-bar').setAttribute('aria-valuenow', p);
      box.querySelector('i').style.transform = `scaleX(${at})`;
    };
    draw();
    (opts.host || document.body).appendChild(box);
    const run = () => {
      if (stopped) return;
      const t = performance.now();
      // ほかのタブを見ている間は、呼ばれる回数がへるので、一度に長く進める
      let end = false;
      try { end = step((n) => n - t < (document.hidden ? 800 : SLICE)); } catch (e) { close(); if (!opts.fail) throw e; opts.fail(e); return; }
      if (!end) { draw(); setTimeout(run, 0); return; }
      at = 1;
      draw();
      setTimeout(() => { if (stopped) return; close(); finish(); }, 30);   // 100% を見せてから、画面を作る
    };
    setTimeout(run, 20);
  }
  // 作品を1手ずつ組み立てておく（エンジンが結果を覚えているので、このあとの compileModel はすぐ終わる）。折れない手順があれば、その前でやめる
  function* warm(model) {
    const n = model.steps.length, w = (k) => k * (k + 9);   // 手順が進むほど紙が細かくなり、時間がかかる
    for (let k = 1; k <= n; k++) {
      try { O.Engine.compileModel(Object.assign({}, model, { steps: model.steps.slice(0, k) })); } catch (e) { return; }
      yield w(k) / w(n);
    }
  }
  O.Busy = { run: runBusy, warm };

  // 作品データを組み立てる（折った後の状態・アニメーション用データ・立体表示）
  function compile(model) {
    const m = O.Engine.compileModel(model);
    m.view3d = m.finish3d && O.View3D ? O.View3D.build(m) : null;
    return m;
  }
  // 使う作品だけを、使うときに組み立てる（手順の多い作品は時間がかかるので、ほかのページまで待たせない）
  const built = new Map();
  function compiledOf(id) {
    if (!built.has(id)) { const m = (O.models || []).find((x) => x.id === id); built.set(id, m ? compile(m) : null); }
    return built.get(id);
  }

  const app = {
    model: null,
    index: 0,          // 何手目まで折り終えたか（0 = 折る前）
    // 動いている手順 { from, to, segs, k: 何番目の区切りか, t: その区切りの進み 0〜1, … }
    //   くり返し中は { loop: true, sign: 進む向き 1・-1, hold: 次に動きだすまでの残り ms }
    anim: null,
    paused: false,     // 一時停止・コマ送り中
    repeat: '',        // 1手順のくり返し：'' しない／'jump' 一瞬で戻る／'rewind' 巻き戻す
    auto: false,
    speed: 'normal',
    renderer: null,
    lastTs: 0,
    dirty: true,
    doneAt: 0,         // 完成して立体表示を始めた時刻
  };

  const TIGHTEN = 0.4;   // 立体になる前に、重なりのゆるみをなくす秒数

  function marksUntil(m, idx) {
    const marks = [];
    for (let i = 0; i < idx; i++) if (m.compiled[i].marks) marks.push(...m.compiled[i].marks);
    return marks;
  }

  // ---- ビューア -----------------------------------------------------------
  function openModel(id) {
    const m = compiledOf(id);
    if (m) openCompiled(m);
  }
  function openCompiled(m) {
    app.model = m;
    app.index = 0;
    app.anim = null;
    app.repeat = '';
    setAuto(false);
    app.renderer.setColor(m.color);
    buildProgress();
    app.renderer.setTarget(targetBox(0), true);
    updatePanel();
    fitText();
    app.dirty = true;
  }

  function buildProgress() {
    const bar = $('#progress');
    bar.innerHTML = '';
    let group = null;
    app.model.steps.forEach((s, i) => {
      // 5手ずつの組にして並べる（幅が変わっても、横に並ぶ数は5の倍数になる）
      if (i % 5 === 0) { group = document.createElement('span'); group.className = 'pgroup'; bar.appendChild(group); }
      const b = document.createElement('button');
      b.className = 'pdot';
      if ((i + 1) % 5 === 0) b.textContent = i + 1;
      b.title = T(`手順 ${i + 1}`);
      b.setAttribute('aria-label', T(`手順 ${i + 1} へ`));
      b.addEventListener('click', () => jumpTo(i));
      group.appendChild(b);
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

  // 手順 i の説明文（最後の次は、できあがりの文）
  function stepText(m, i) {
    const cur = m.compiled[i];
    return T(i >= m.steps.length ? (m.finishText || `${m.name}のできあがり！`) : (cur.text || O.Engine.autoText(cur)));
  }
  // 説明文の欄を、いちばん長い手順の高さにそろえる（文の長さで、下の「折る」ボタンの位置がずれないように）
  function fitText() {
    const el = $('#step-text'), m = app.model;
    if (!el || !m || !el.clientWidth) return;
    const probe = el.cloneNode(false);
    probe.removeAttribute('id');
    probe.setAttribute('aria-hidden', 'true');
    probe.style.cssText = `position:absolute;visibility:hidden;left:0;top:0;margin:0;width:${el.getBoundingClientRect().width}px`;
    el.parentNode.appendChild(probe);
    let h = 0;
    for (let i = 0; i <= m.steps.length; i++) { probe.textContent = stepText(m, i); h = Math.max(h, probe.getBoundingClientRect().height); }
    probe.remove();
    el.style.minHeight = Math.ceil(h) + 'px';
  }

  function updatePanel() {
    const m = app.model;
    const n = m.steps.length;
    const i = app.index;
    const done = i >= n;
    const cur = done ? null : m.compiled[i];
    $('#step-count').textContent = T(done ? '完成！' : `手順 ${i + 1} / ${n}`);
    $('#step-text').textContent = stepText(m, i);
    const badge = $('#step-kind');
    const kind = done ? 'done' : stepKind(cur);
    badge.dataset.kind = kind;
    badge.textContent = T({
      valley: '谷折り', mountain: '山折り', crease: '折りすじ', flip: 'うら返す', rotate: '向きを変える',
      mix: '谷折り・山折り', flipfold: 'うら返して谷折り', decorate: '仕上げ', collapse: '畳む', pull: '引き出す', squash: '開いてつぶす', reverse: '中割り折り', done: 'できあがり',
    }[kind]);
    // 再生中は、どちらのボタンでも中断できるように押せる状態にする
    $('#btn-prev').disabled = i === 0 && !app.anim;
    $('#btn-next').disabled = done && !app.anim;
    $('#btn-next').textContent = T(done ? '完成' : '折る ▶');
    $('#btn-replay').disabled = i === 0;
    document.querySelectorAll('.pdot').forEach((d, k) => {
      d.classList.toggle('done', k < i);
      d.classList.toggle('current', k === i);
    });
    $('#complete').hidden = !done;
    updateFrameButtons();
    updateDebug();
  }
  function updateFrameButtons() {
    const n = app.model.steps.length, a = app.anim;
    $('#btn-frame-prev').disabled = !a && app.index === 0;
    $('#btn-frame-next').disabled = !a && app.index >= n;
    const b = $('#btn-pause');
    b.disabled = !a;
    b.textContent = T(a && app.paused ? '▶ 再開' : '❚❚ 一時停止');
    b.classList.toggle('active', !!a && app.paused);
    document.querySelectorAll('[name=repeat]').forEach((r) => { r.checked = r.value === app.repeat; });
  }

  function stepKind(cs) {
    if (cs.squashPull || cs.type === 'refold') return 'pull';
    if (cs.type === 'crease' || cs.type === 'flip' || cs.type === 'rotate' || cs.type === 'decorate' || cs.type === 'collapse' || cs.type === 'pull' || cs.type === 'squash' || cs.type === 'reverse') return cs.type;
    if (cs.type === 'sequence' || cs.type === 'together') {
      const acts = cs.acts || cs.parts;
      return !acts.length || acts.some((p) => p.type === 'flip') ? 'flipfold' : stepKind(acts[acts.length - 1]);
    }
    const kinds = new Set((cs.folds || [cs]).map((f) => f.kind || 'valley'));
    return kinds.size > 1 ? 'mix' : [...kinds][0];
  }

  // ---- アニメーション ----------------------------------------------------
  // 手順の長さ（ふつうの折りを 1 とした倍率）
  function durFactor(cs) {
    if (cs.type === 'together') return Math.max(0.8, ...cs.acts.map(durFactor)) * cs.dur;
    if (cs.type === 'sequence') return cs.parts.reduce((s, p) => s + Math.max(0.8, durFactor(p) * 0.8), 0);
    return cs.opens ? 2.6 : cs.type === 'crease' ? 1.4 : cs.type === 'flip' ? 0.8 : cs.type === 'petal' ? 1.6 : cs.type === 'reverse' ? 2.2 : cs.type === 'collapse' ? (cs.tipFold ? 2.2 : 1.8) : cs.type === 'pull' || cs.type === 'squash' || cs.type === 'refold' ? 2.2 : 1;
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
    app.paused = false;
    app.anim = { from, to, segs, k: 0, t: 0, prevRels: null, logged: new Set() };
    $('#btn-prev').disabled = false;
    $('#btn-next').disabled = false;
    updateFrameButtons();
    aimAt(from, to);
  }
  // 手順 from → to の動きが、ぜんぶ入る表示範囲にする
  function aimAt(from, to) {
    let bb = G.bboxUnion(shownBox(from), shownBox(to));
    bb = G.bboxUnion(bb, G.bboxUnion(stateBox(Math.max(from, to)), stateBox(Math.min(from, to) + 1)));
    app.renderer.setTarget(bb);
  }

  // ---- コマ送りと一時停止 --------------------------------------------------
  const FRAME = 50;      // 1コマ：「ふつう」の速さでの ms
  function setPaused(on) {
    if (!app.anim) return;
    app.paused = on;
    app.dirty = true;
    updateFrameButtons();
  }
  // 戻している途中なら、同じ形のまま「折っている途中」に読みかえる（コマ送りはいつも折る向きが「進む」）
  function faceForward() {
    const a = app.anim;
    if (a.to > a.from) return;
    a.segs = a.segs.reverse().map((g) => Object.assign({}, g, { dir: 1 }));
    a.k = a.segs.length - 1 - a.k;
    a.t = 1 - a.t;
    [a.from, a.to] = [a.to, a.from];
    app.index = a.from;
    updatePanel();
  }
  // d: 1 = 1コマ進める、-1 = 1コマ戻す。止まっているときは、次の（前の）手順の動きに入る
  function stepFrame(d) {
    const m = app.model;
    if (!m) return;
    setAuto(false);
    if (!app.anim) {
      if (d > 0 ? app.index >= m.steps.length : app.index === 0) return;
      const from = d > 0 ? app.index : app.index - 1;
      app.index = from;
      play(from, from + 1);
      if (d < 0) { app.anim.k = app.anim.segs.length - 1; app.anim.t = 1; }
      updatePanel();
    }
    faceForward();
    const a = app.anim;
    app.paused = true;
    app.dirty = true;
    a.sign = 1;
    a.hold = 0;
    a.prevRels = null;
    const len = () => FRAME / (SPEEDS.normal * durFactor(a.segs[a.k].cs));
    a.t += d * len();
    // くり返し中は、はしまで行ったら反対のはしへ
    if (a.loop) { if (a.t > 1 + 1e-9) a.t = 0; else if (a.t < -1e-9) a.t = 1; }
    else if (a.t >= 1 - 1e-9 && d > 0) {
      if (a.k + 1 < a.segs.length) { a.k += 1; a.t = 0; } else return onAnimEnd(a.to);
    } else if (a.t <= 1e-9 && d < 0) {
      if (a.k > 0) { a.k -= 1; a.t = 1; } else return onAnimEnd(a.from);
    }
    a.t = Math.max(0, Math.min(1, a.t));
    updateFrameButtons();
  }

  // ---- 1つの手順のくり返し --------------------------------------------------
  const HOLD_END = 600, HOLD_START = 400;   // 折り終わり・折る前で止まる ms
  // いま見ている手順（動いていればその手順、止まっていれば次に折る手順）
  const currentStep = () => (app.anim ? Math.min(app.anim.from, app.anim.to) : Math.min(app.index, app.model.steps.length - 1));
  function setRepeat(mode) {
    if (!app.model) return;
    const i = currentStep(), was = app.repeat;
    app.repeat = mode;
    if (!mode) { if (was) jumpTo(i); return; }
    // くり返し中に種類だけ変えたときは、いまの動きを続ける
    if (app.anim && app.anim.loop) { if (mode === 'jump') app.anim.sign = 1; return updateFrameButtons(); }
    startLoop(i);
  }
  function startLoop(i) {
    const m = app.model;
    setAuto(false);
    app.index = i;
    app.doneAt = 0;
    app.freeze = null;
    app.paused = false;
    app.anim = { from: i, to: i + 1, segs: [{ cs: m.compiled[i], dir: 1, step: i }], k: 0, t: 0, loop: true, sign: 1, hold: HOLD_START, prevRels: null, logged: new Set() };
    updatePanel();
    aimAt(i, i + 1);
  }

  // 折りアニメーションの途中で「折る」「戻る」を押したら、アニメーションを中断する
  //   折る … その手順を折り終えた状態へ、戻る … その手順を折る前の状態へ
  // くり返し中は、次の手順・前の手順のくり返しに移る
  function next() {
    if (!app.model) return;
    if (app.anim) { jumpTo(Math.max(app.anim.from, app.anim.to)); return; }
    if (app.index < app.model.steps.length) play(app.index, app.index + 1);
  }
  function prev() {
    if (!app.model) return;
    if (app.anim && app.anim.loop) { jumpTo(Math.max(0, app.anim.from - 1)); return; }
    if (app.anim) { jumpTo(Math.min(app.anim.from, app.anim.to)); return; }
    if (app.index > 0) play(app.index, app.index - 1);
  }
  function replay() {
    if (app.anim && app.anim.loop) { startLoop(app.anim.from); return; }
    if (!app.model || app.anim || app.index === 0) return;
    app.index -= 1;
    play(app.index, app.index + 1);
  }
  function jumpTo(i) {
    if (!app.model) return;
    if (app.repeat && i < app.model.steps.length) return startLoop(i);
    app.repeat = '';
    app.paused = false;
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
    if (on) {
      if (app.repeat) { app.repeat = ''; if (app.anim) jumpTo(app.anim.from); }
      if (app.paused) setPaused(false);
    }
    if (on && app.model && app.index >= app.model.steps.length) {
      app.anim = null;
      app.index = 0;
      app.renderer.setTarget(targetBox(0));
      updatePanel();
      app.dirty = true;
    }
    app.auto = on;
    const b = $('#btn-auto');
    if (b) { b.textContent = T(on ? '❚❚ 止める' : '▶▶ 自動再生'); b.classList.toggle('active', on); }
    if (on && app.model && !app.anim) setTimeout(() => { if (app.auto && !app.anim) next(); }, 500);
  }

  function onAnimEnd(to) {
    app.index = to;
    app.anim = null;
    app.paused = false;
    app.dirty = true;
    app.renderer.setTarget(targetBox(to));
    updatePanel();
    if (app.auto) {
      if (to >= app.model.steps.length) setAuto(false);
      else setTimeout(() => { if (app.auto && !app.anim) next(); }, 900);
    }
  }

  // 時間 dt だけ進める
  function advance(a, seg, dt) {
    const step = dt / segDur(seg.cs);
    if (!a.loop) { a.t = Math.min(1, a.t + step); return; }
    if (a.hold > 0) {
      a.hold -= dt;
      // 一瞬で戻る：折り終わりで少し止まってから、折る前の形へ
      if (a.hold <= 0 && a.t >= 1) { if (app.repeat === 'rewind') a.sign = -1; else { a.t = 0; a.hold = HOLD_START; a.sign = 1; a.prevRels = null; } }
      return;
    }
    a.t = Math.max(0, Math.min(1, a.t + a.sign * step));
    if (a.t >= 1 && a.sign > 0) a.hold = HOLD_END;
    else if (a.t <= 0 && a.sign < 0) { a.sign = 1; a.hold = HOLD_START; }
  }

  function loop(ts) {
    const dt = app.lastTs ? ts - app.lastTs : 16;
    app.lastTs = ts;
    if (app.model) {
      const vbMoving = app.renderer.stepViewBox(dt);
      const m = app.model;
      if (app.anim && app.paused && !app.dirty && !vbMoving) {
        // 一時停止中：描き直すものがない
      } else if (app.anim) {
        const a = app.anim;
        const seg = a.segs[a.k];
        // 別のタブを見ていたときなどに、一気に進まないようにする
        if (!app.paused) advance(a, seg, Math.min(dt, 100));
        app.dirty = false;
        const t = a.t;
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
        // 折る範囲の濃い色は、動き始めるとすぐに薄れて消える
        const fade = seg.step == null ? 0 : 1 - tt / AREA_FADE;
        app.renderer.render(items, [], 0, markGroups, fade > 0 ? { polys: O.Engine.foldArea(seg.cs), alpha: fade } : null);
        if (t >= 1 && !a.loop && !app.paused) {
          if (a.k + 1 < a.segs.length) {
            a.k += 1;
            a.prevRels = null;
            a.t = 0;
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
        app.renderer.render(O.Engine.still(st, DEBUG ? 0 : 1), guides, 1, [{ marks: marksUntil(m, i), alpha: 1 }], i < m.steps.length ? { polys: O.Engine.foldArea(m.compiled[i]), alpha: 1 } : null);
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
    const m = compiledOf('plane');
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
      if (cap) cap.textContent = T(`紙飛行機　手順 ${s.step + 1} / ${m.steps.length}`);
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
    if ($('#hero-anim')) startHeroAnim($('#hero-anim'));
    const fixed = document.body.dataset.model;
    if (!fixed) {
      const old = location.hash.replace(/^#\/?/, '');
      if (old && (O.models || []).some((m) => m.id === old)) { location.replace(old + '.html' + location.search); return; }
    }
    if ($('#stage')) setupViewer();
    if (fixed) {
      // 先に画面を出してから組み立てる
      $('#step-text').textContent = T('折り方を準備しています…');
      const src = (O.models || []).find((m) => m.id === fixed);
      requestAnimationFrame(() => setTimeout(() => runBusy(src ? warm(src) : [][Symbol.iterator](), {
        label: '折り方を準備しています…', host: document.querySelector('.stage-wrap'), lock: $('#viewer'), done: () => openModel(fixed),
      }), 0));
    }
  }

  // 押しているあいだ、続けて動くボタン（最初の1回はふつうのクリック）
  function holdable(b, fn) {
    let timer = 0, held = false;
    const stop = () => { clearTimeout(timer); timer = 0; };
    const again = () => { if (b.disabled) return stop(); held = true; fn(); timer = setTimeout(again, 70); };
    b.addEventListener('pointerdown', (e) => { if (e.button) return; held = false; stop(); timer = setTimeout(again, 350); });
    for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) b.addEventListener(ev, stop);
    b.addEventListener('contextmenu', (e) => e.preventDefault());
    b.addEventListener('click', () => { if (!held) fn(); held = false; });
  }

  // 押しているあいだだけ、紙を裏から見る（ボタン、または B キー）
  function setBack(on) {
    const b = $('#btn-back');
    if (!!app.renderer.opts.back === on) return;
    app.renderer.opts.back = on;
    app.dirty = true;
    if (b) { b.classList.toggle('active', on); b.setAttribute('aria-pressed', on); }
  }
  function setupBack(b) {
    const off = () => setBack(false);
    if (b) {
      b.addEventListener('pointerdown', (e) => {
        if (e.button) return;
        // 押したまま指やマウスがボタンの外へずれても、離すまでは続ける
        try { b.setPointerCapture(e.pointerId); } catch (err) { /* 使えない環境では、そのまま */ }
        setBack(true);
      });
      for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture', 'blur']) b.addEventListener(ev, off);
      b.addEventListener('contextmenu', (e) => e.preventDefault());
      // ボタンを選んでいるときの、スペース・Enter
      const key = (e) => e.key === ' ' || e.key === 'Enter';
      b.addEventListener('keydown', (e) => { if (key(e)) { e.preventDefault(); e.stopPropagation(); setBack(true); } });
      b.addEventListener('keyup', (e) => { if (key(e)) { e.preventDefault(); off(); } });
    }
    document.addEventListener('keyup', (e) => { if (e.key === 'b' || e.key === 'B') off(); });
    window.addEventListener('blur', off);
    document.addEventListener('visibilitychange', off);
  }

  // 今の図（#stage）を PNG にして、クリップボードへコピーする（投稿エディタのプレビュー）
  function stageBlob() {
    const svg = $('#stage'), vb = svg.viewBox.baseVal, size = 1200;
    const clone = svg.cloneNode(true);
    clone.setAttribute('width', size);
    clone.setAttribute('height', Math.round(size * (vb && vb.width ? vb.height / vb.width : 1)));
    const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(clone)], { type: 'image/svg+xml' }));
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        const cv = document.createElement('canvas');
        cv.width = +clone.getAttribute('width');
        cv.height = +clone.getAttribute('height');
        const ctx = cv.getContext('2d');
        // 背景は図の台と同じ色で塗る（透明のままだと、貼り付け先によっては黒くなる）
        const bg = getComputedStyle(svg.closest('.stage-wrap') || svg).backgroundColor;
        ctx.fillStyle = !bg || /rgba\(0, 0, 0, 0\)|transparent/.test(bg) ? '#efe7d8' : bg;
        ctx.fillRect(0, 0, cv.width, cv.height);
        ctx.drawImage(img, 0, 0, cv.width, cv.height);
        URL.revokeObjectURL(url);
        cv.toBlob((b) => (b ? resolve(b) : reject(new Error('png'))), 'image/png');
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('svg')); };
      img.src = url;
    });
  }
  async function copyStageImage(btn) {
    const label = btn.dataset.label || (btn.dataset.label = btn.textContent);
    const say = (t) => { btn.textContent = T(t); clearTimeout(btn.sayTimer); btn.sayTimer = setTimeout(() => { btn.textContent = label; }, 1800); };
    try {
      if (!navigator.clipboard || !window.ClipboardItem) throw new Error('clipboard');
      // Safari では、クリックのその場で write を呼ぶ必要があるので、画像は Promise のまま渡す
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': stageBlob() })]);
      say('✓ コピーしました');
    } catch (err) {
      // コピーが許されないブラウザでは、画像を保存する
      try {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(await stageBlob());
        a.download = 'origami-step.png';
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 4000);
        say('コピーできないため、画像を保存しました');
      } catch (e2) {
        say('コピーできませんでした');
      }
    }
  }

  // 手順ビューア（#stage とボタン類）を使えるようにする。作品ページのほか、投稿エディタのプレビューや管理ページでも使う
  let viewerReady = false;
  function setupViewer() {
    if (viewerReady) return;
    viewerReady = true;
    app.renderer = new O.Renderer($('#stage'), { pad: 0.22 });
    // 画面の幅が変わると文の行数も変わるので、測り直す
    if (window.ResizeObserver) {
      let w = 0;
      new ResizeObserver(() => { const v = $('#step-text').clientWidth; if (v !== w) { w = v; fitText(); } }).observe($('#step-text'));
    }
    $('#btn-next').addEventListener('click', () => { setAuto(false); next(); });
    $('#btn-prev').addEventListener('click', () => { setAuto(false); prev(); });
    $('#btn-replay').addEventListener('click', () => { setAuto(false); replay(); });
    $('#btn-restart').addEventListener('click', restart);
    $('#btn-auto').addEventListener('click', () => setAuto(!app.auto));
    $('#btn-pause').addEventListener('click', () => setPaused(!app.paused));
    holdable($('#btn-frame-prev'), () => stepFrame(-1));
    holdable($('#btn-frame-next'), () => stepFrame(1));
    setupBack($('#btn-back'));
    document.querySelectorAll('[name=repeat]').forEach((r) => r.addEventListener('change', (e) => setRepeat(e.target.value)));
    $('#btn-again').addEventListener('click', () => { restart(); setAuto(true); });
    if ($('#btn-copy-img')) $('#btn-copy-img').addEventListener('click', (e) => copyStageImage(e.currentTarget));
    for (const k of Object.keys(SHOW)) if ($('#btn-' + k)) {
      setShow(k, loadShow(k));
      $('#btn-' + k).addEventListener('click', () => setShow(k, !app.renderer.opts[k]));
    }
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
      else if (e.ctrlKey || e.metaKey || e.altKey) { /* ブラウザの操作はじゃましない */ }
      else if (e.key === 'r' || e.key === 'R') { setAuto(false); replay(); }
      else if (e.key === '.') stepFrame(1);
      else if (e.key === ',') stepFrame(-1);
      else if (e.key === 'p' || e.key === 'P') setPaused(!app.paused);
      else if (e.key === 'b' || e.key === 'B') setBack(true);
      else if (e.key === 'l' || e.key === 'L') setRepeat({ '': 'jump', jump: 'rewind', rewind: '' }[app.repeat]);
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
    // 進み具合を出しながら組み立てて、表示する。opts: { lock, done, fail }
    open(model, opts) {
      runBusy(warm(model), { label: '折り方を準備しています…', lock: opts.lock, fail: opts.fail, done: () => { O.Viewer.show(model); if (opts.done) opts.done(); } });
    },
  };
  // 広告の読み込みが遅くても待たずに動かせるよう、広告のあるページではビューアのすぐあとで呼ぶ
  O.start = init;
  document.addEventListener('DOMContentLoaded', init);
})(window.Origami = window.Origami || {});

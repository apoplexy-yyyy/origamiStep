// 投稿エディタ：画面上で折り方を1手ずつ作り、プレビューして投稿する
//
// 作品データは、手書きの作品（js/models/*.js）とまったく同じ形（エンジンの手順データ）で持つ。
// 画面のフォームは、その項目をそのまま編集する。点や線は、左の図をクリックして指定する。
(function (O) {
  'use strict';
  const G = O.G;
  const $ = (s, r) => (r || document).querySelector(s);
  // 英語のページでは js/i18n.js が訳す。日本語のページでは、そのまま
  const T = (s) => (O.tr ? O.tr(s) : s), TH = (h) => (O.trHtml ? O.trHtml(h) : h);
  const DRAFT_KEY = 'origami-step.draft';

  // ---- 紙の形・手順の種類 ----------------------------------------------------
  const PAPERS = {
    square: { label: '正方形（色の面を上に、辺を水平に）', pts: [[0, 0], [1, 0], [1, 1], [0, 1]] },
    diamond: { label: '正方形を、角を上にしたひし形に置く', pts: [[0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5]] },
    rect: { label: '長方形（A4 などのたて長）', pts: [[0, 0], [0.7071, 0], [0.7071, 1], [0, 1]] },
  };
  const TYPES = {
    fold: '折る', crease: '折りすじをつける', collapse: '折りすじに沿って畳む', flip: 'うら返す', rotate: '向きを変える',
    reverse: '中割り折り', petal: '花弁折り', pull: '角を引き出す', squash: '袋を開いてつぶす', sequence: '続けて行う（まとめて1手）', decorate: '顔などを描く',
  };
  // 編集ページでは追加できず、下書きのデータにだけ書ける種類
  const typeName = (t) => TYPES[t] || (t === 'refold' ? 'かくれた紙を引き出す' : t);
  const KIND_OPTS = [['valley', '谷折り（手前に折る）'], ['mountain', '山折り（うしろに折る）']];

  // 各手順の項目。t: 種類、k: データの名前、req: 必須
  const FOLD_ITEM = [
    { k: 'line', t: 'line', span: true, label: '折り線', req: true },
    { k: 'move', t: 'point', label: '動かす側の点', req: true, hint: '折り線のどちら側を動かすか。動かしたい側の紙の上をクリック' },
    { k: 'kind', t: 'select', label: '折り方', opts: KIND_OPTS },
    { k: 'pick', t: 'pick', label: 'どの紙を折るか', hint: '折ったあとの絵です。折りたい形を選んでください。折る側でつながっている紙は、一緒に折れます。' },
    { k: 'tag', t: 'tagname', label: 'この部分の名前（任意）', hint: '名前を付けておくと、あとの手順で「この部分だけ」を選べます' },
    { k: 'only', t: 'tags', label: '名前で選ぶ：この部分だけ動かす', adv: true },
    { k: 'except', t: 'tags', label: '名前で選ぶ：この部分は動かさない', adv: true },
    { k: 'clip', t: 'list', label: '動かす範囲を線で区切る（任意）', itemLabel: '区切り線', adv: true,
      item: [
        { k: 'line', t: 'line', label: '区切り線', req: true, hint: 'この線の向こう側の紙は、折り線の動く側にあっても動かしません' },
        { k: 'keep', t: 'point', label: '動かす側の点', req: true, hint: '区切り線のどちら側を動かすか。動かす紙の上をクリック' },
      ] },
    { k: 'zAbove', t: 'tag1', label: '折ったあと、この部分のすぐ上に重ねる', hint: '中割りのように、2枚のあいだへ差しこむときに使います', adv: true },
    { k: 'zBelow', t: 'tag1', label: '折ったあと、この部分のすぐ下に重ねる', adv: true },
  ];
  const CREASE_ITEM = [
    { k: 'line', t: 'line', span: true, label: '折りすじの線', req: true },
    { k: 'move', t: 'point', label: '折る側の点（任意）', hint: '指定しなければ、折り線で分けた短い側を折って戻します' },
    { k: 'kind', t: 'select', label: '折り方', opts: KIND_OPTS },
    { k: 'pick', t: 'pick', label: 'どの紙にすじをつけるか', hint: '折りすじをつけるために折ったところの絵です。このあと開いて戻します。' },
    { k: 'only', t: 'tags', label: '名前で選ぶ：この部分だけ', adv: true },
    { k: 'except', t: 'tags', label: '名前で選ぶ：この部分は除く', adv: true },
  ];
  const FLIP_BEFORE = { k: 'flipBefore', t: 'bool', label: 'この手順の前に、紙をうら返す' };
  const SCHEMA = {
    fold: [FLIP_BEFORE, { k: 'folds', t: 'list', label: '折り（同時に折るものを並べる）', item: FOLD_ITEM, itemLabel: '折り', min: 1 },
      { k: 'wrap', t: 'bool', label: 'かぶせ折りとして動かす（同じ線で、手前の紙を谷折り・奥の紙を山折りにする手順）', adv: true }],
    crease: [FLIP_BEFORE, { k: 'folds', t: 'list', label: '折りすじ（順に付ける）', item: CREASE_ITEM, itemLabel: '折りすじ', min: 1 }],
    collapse: [FLIP_BEFORE,
      { k: 'creases', t: 'list', label: '畳むときに使う折りすじ（線分）', itemLabel: '折りすじ', min: 1,
        item: [
          { k: 'line', t: 'line', segment: true, label: '折りすじ', req: true, hint: '折りすじの両はしの点をクリック。線分の外の紙は切りません' },
          { k: 'kind', t: 'select', label: '折り方', opts: KIND_OPTS },
        ] },
      { k: 'fixed', t: 'point', label: '動かさない部分の点', req: true, hint: '畳んでも動かない紙の上をクリック' },
      { k: 'full', t: 'bool', label: '左右の先を折るとき、手前に重なった小さな紙は、折らずに残す', adv: true },
      { k: 'tag', t: 'tagname', label: '畳んだ部分の名前（任意）' },
    ],
    flip: [],
    rotate: [{ k: 'angle', t: 'select', label: '回す角度（時計回り）', num: true, opts: [[45, '45°'], [90, '90°'], [180, '180°'], [-45, '-45°（反時計回り）'], [-90, '-90°（反時計回り）']] }],
    reverse: [FLIP_BEFORE,
      { k: 'line', t: 'line', label: '中割りの折り線', req: true, hint: '2枚をつなぐ折り目（背）から、紙のふちまで引きます。どこを折りこむかは、線から自動で決まります' },
      { k: 'hinge', t: 'line', label: '背の線（2枚がつながっている折り目）', req: true, adv: true },
      { k: 'tip', t: 'point', label: '折りこむ先の点', req: true, adv: true },
      { k: 'side', t: 'point', label: '足（折りこむ部分）の側の点', req: true, hint: '背の線から見て、折りこむ部分がある側をクリック', adv: true },
      { k: 'only', t: 'tags', label: '中割りする部分（名前で選ぶ・任意）', hint: '選ばなければ、いちばん手前の層と、背でつながる層を折りこみます', adv: true },
      { k: 'splitHinge', t: 'bool', label: '背の線で紙を切り分ける（頭など、背の線が紙の途中を通るとき）', adv: true },
      { k: 'tag', t: 'tagname', label: '折りこんだ部分の名前（任意）' },
    ],
    petal: [FLIP_BEFORE,
      { k: 'hinge', t: 'line', label: '持ち上げる付け根の線', req: true },
      { k: 'lift', t: 'point', label: '持ち上げる側の点', req: true },
      { k: 'kites', t: 'list', label: '左右の折りすじ（先に付けておいた線）', itemLabel: '折りすじ', min: 2, max: 2,
        item: [{ k: 'line', t: 'line', label: '折りすじ', req: true }, { k: 'out', t: 'point', label: 'ふち側の点', req: true }] },
      { k: 'top', t: 'tags', label: '持ち上げる層（名前で選ぶ・任意）', hint: '選ばなければ、手前の1枚を持ち上げます', adv: true },
      { k: 'flaps', t: 'tags', label: 'その下で、ふちがつながっている層（名前で選ぶ・任意）', hint: '「持ち上げる層」を選んだときだけ指定します', adv: true },
      { k: 'tag', t: 'tagname', label: '持ち上げた部分の名前（任意）' },
    ],
    pull: [FLIP_BEFORE,
      { k: 'pulls', t: 'list', label: '引き出す角（同時に引き出すものを並べる）', itemLabel: '角', min: 1,
        item: [{ k: 'at', t: 'point', label: '引き出す角（外側の点）', req: true, hint: '引き出したい角をクリック。両わきを折ってから二つ折りにした形では、わきの折り目と二つ折りの折り目が交わる角をクリックすると、間にはさまれた角が外へ出ます。重なった小さな三角の袋を開いてつぶすときは、その三角の中をクリックします' }] },
      { k: 'tag', t: 'tagname', label: '引き出した部分の名前（任意）' },
    ],
    squash: [FLIP_BEFORE,
      { k: 'to', t: 'point', label: '袋の外側の角', req: true, hint: '切れ目のある四角い袋の、外側の角をクリック。切れ目が開いて、その角の側へ長方形につぶれます' },
      { k: 'tag', t: 'tagname', label: 'つぶした部分の名前（任意）' },
    ],
    sequence: [FLIP_BEFORE, { k: 'together', t: 'together' }, { k: 'parts', t: 'parts', label: '続けて行う動き' }],
    decorate: [{ k: 'marks', t: 'marks', label: '描き込み' }],
    refold: [],
  };
  const NEW_STEP = {
    fold: () => ({ type: 'fold', folds: [{ kind: 'valley' }] }),
    crease: () => ({ type: 'crease', folds: [{ kind: 'valley' }] }),
    collapse: () => ({ type: 'collapse', creases: [{ kind: 'valley' }] }),
    flip: () => ({ type: 'flip' }),
    rotate: () => ({ type: 'rotate', angle: 90 }),
    reverse: () => ({ type: 'reverse' }),
    petal: () => ({ type: 'petal', kites: [{}, {}] }),
    pull: () => ({ type: 'pull', pulls: [{}] }),
    squash: () => ({ type: 'squash' }),
    sequence: () => ({ type: 'sequence', parts: [{ type: 'flip' }, { type: 'fold', folds: [{ kind: 'valley' }] }] }),
    decorate: () => ({ type: 'decorate', marks: [] }),
  };

  // ---- 初期値（今の紙の形から、自然に折れる指定を入れる）----------------------
  const AUTO = { collapse: true, reverse: true, petal: true, pull: true, squash: true };
  const AUTO_NOTE = {
    collapse: '1か所で交わる折りすじが見つかりませんでした。先に「折りすじをつける」で線を付けるか、下の項目を図で指定してください。',
    reverse: '先のとがった、2つ折りの部分が見つかりませんでした。折り線を図で指定してください。',
    squash: '開ける袋が見つかりませんでした。やっこさんのそでのように、切れ目のある四角い袋が上に出ている形で使います。うら側の袋を開くときは「この手順の前に、紙をうら返す」を選ぶと、探し直します。',
    pull: '引き出せる角が見つかりませんでした。両わきを内側へ折ってからさらに二つ折りにした形や、てっぺんの角を中心に重なった形、両わきを折ってからさらにその角を折りこんだ形（魚の基本形の途中）で使います。重なった小さな三角の袋を、となりの三角まで開いてつぶす形にも使えます。うら側の角を引き出すときは「この手順の前に、紙をうら返す」を選ぶと、探し直します。',
    petal: '花弁折りにできる部分が見つかりませんでした。正方基本形のように、左右のふちの下に紙がつながった形で使います。うら側を折るときは「この手順の前に、紙をうら返す」を選ぶと、探し直します。',
  };
  // path の手順（または「続けて行う」の中の動き）を折る直前の紙
  function facetsBefore(path) {
    const i = path[2], step = doc.model.steps[i];
    let st = res.m.states[i];
    if (!st) return null;   // 前の手順がまだ折れていない
    if (step.flipBefore) st = foldOnce(st, { type: 'flip', axis: step.flipAxis });
    if (path[3] === 'parts') for (let j = 0; j < path[4]; j++) st = foldOnce(st, clean(step.parts[j]));
    return st;
  }
  // 1つの動きを折ったあとの紙。同じ紙を同じように折った結果は、使い回す
  const onceOf = new WeakMap();
  function foldOnce(st, part) {
    if (!onceOf.has(st)) onceOf.set(st, new Map());
    const memo = onceOf.get(st), key = JSON.stringify(part);
    if (!memo.has(key)) { try { memo.set(key, O.Engine.compileStep(st, part).post); } catch (e) { memo.set(key, e); } }
    const post = memo.get(key);
    if (post instanceof Error) throw post;
    return post;
  }
  function suggestions(path) {
    const step = getAt(doc, path);
    if (!step || !AUTO[step.type]) return [];
    try { const st = facetsBefore(path); return st ? O.Suggest.find(st, step.type) : []; } catch (e) { return []; }
  }
  const CORE = { collapse: ['creases', 'fixed', 'full'], reverse: ['hinge', 'line', 'tip', 'side', 'splitHinge'], petal: ['hinge', 'lift', 'kites'], pull: ['pulls'], squash: ['to'] };
  const core = (s) => JSON.stringify(CORE[s.type].map((k) => (s[k] === undefined ? null : s[k])));
  // 候補 n を入れる（名前などほかの項目は残す）。入れられたら true
  function applySuggestion(path, n) {
    const list = suggestions(path);
    if (!list.length) return false;
    const step = getAt(doc, path), src = list[n % list.length];
    for (const k of CORE[step.type]) { if (src[k] === undefined) delete step[k]; else step[k] = src[k]; }
    return true;
  }
  // 中割り折り：折り線だけから残りを決める。n 番目の決め方を入れる。決められなければ、残りを空にして false
  function reverseChoices(path, hint) {
    const s = getAt(doc, path);
    if (!s || s.type !== 'reverse' || !s.line) return [];
    try { const st = facetsBefore(path); return st ? O.Suggest.reverseAt(st, s.line, hint) : []; } catch (e) { return []; }
  }
  const REV_REST = ['hinge', 'tip', 'side', 'splitHinge'];
  const revKey = (s) => JSON.stringify(REV_REST.map((k) => s[k] || null));
  function applyReverse(path, n, hint) {
    const list = reverseChoices(path, hint), s = getAt(doc, path), src = list.length ? list[n % list.length] : {};
    for (const k of REV_REST) { if (src[k] === undefined) delete s[k]; else s[k] = src[k]; }
    return !!list.length;
  }
  function reverseHtml(path) {
    const s = getAt(doc, path);
    const list = reverseChoices(path);
    if (list.length < 2) return '';
    const at = list.findIndex((x) => revKey(x) === revKey(s));
    return `<div class="ef"><span class="ef-btns"><button data-act="revnext" data-path="${esc(JSON.stringify(path))}" data-n="${at + 1}">折りこむ部分を変える${at < 0 ? '' : `（${at + 1} / ${list.length}）`}</button></span>
      <small>この折り線で折りこめるところが、いくつかあります。</small></div>`;
  }
  function suggestHtml(path) {
    const step = getAt(doc, path);
    if (!AUTO[step.type]) return '';
    const list = suggestions(path);
    if (!list.length) return `<div class="ef"><small>${AUTO_NOTE[step.type]}</small></div>`;
    const at = list.findIndex((s) => core(s) === core(step));
    const label = at < 0 ? '自動で入れる' : list.length > 1 ? `別の折り方にする（${at + 1} / ${list.length}）` : '';
    return `<div class="ef">${label ? `<span class="ef-btns"><button data-act="suggest" data-path="${esc(JSON.stringify(path))}" data-n="${at + 1}">${label}</button></span>` : ''}
      <small>${at < 0 ? '今の紙の形から、自然に折れる指定を入れます（今の指定は置きかわります）。' : '今の紙の形から、自然に折れる指定を入れてあります。下の項目で変えられます。'}</small></div>`;
  }

  // ---- 作品データ（下書き）---------------------------------------------------
  function newDoc() {
    return {
      model: { name: '', paper: 'square', startFace: 'front', steps: [] },
    };
  }
  function loadDraft() {
    try { const d = JSON.parse(localStorage.getItem(DRAFT_KEY)); return d && d.model && Array.isArray(d.model.steps) ? d : null; } catch (e) { return null; }
  }
  let saveTimer = 0;
  function saveDraft() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => { try { localStorage.setItem(DRAFT_KEY, JSON.stringify(doc)); } catch (e) { /* 保存できない環境 */ } }, 300);
  }

  let doc = loadDraft() || newDoc();
  let sel = doc.model.steps.length - 1;   // 選んでいる手順（-1 = なし）。開き直したら、最後の手順から続ける
  let active = null;   // 図で指定中の項目 { path, mode, pending: [] }
  let showAfter = false;
  let res = null;      // 組み立て結果 { m, err, errStep }

  const r6 = (v) => Math.round(v * 1e6) / 1e6;
  // 選んだ点は12桁で残す（6桁に丸めると、折りすじの交点に目に見えない細い紙ができて、重なり順がくるう）
  const rp = (p) => p.slice(0, 2).map((v) => Math.round(v * 1e12) / 1e12 || 0);
  const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const getAt = (obj, path) => path.reduce((o, k) => (o == null ? o : o[k]), obj);
  function setAt(obj, path, v) {
    let o = obj;
    for (let i = 0; i < path.length - 1; i++) {
      if (o[path[i]] == null) o[path[i]] = typeof path[i + 1] === 'number' ? [] : {};
      o = o[path[i]];
    }
    if (v === undefined) delete o[path[path.length - 1]];
    else o[path[path.length - 1]] = v;
  }
  const samePath = (a, b) => !!a && !!b && JSON.stringify(a) === JSON.stringify(b);
  // a が b そのものか、b の下の項目（区切り線の点など）か
  const underPath = (a, b) => !!a && !!b && a.length >= b.length && samePath(a.slice(0, b.length), b);

  // 空の項目を取り除いて、エンジンに渡せる形にする
  function clean(v) {
    if (Array.isArray(v)) return v.map(clean);
    if (v && typeof v === 'object') {
      const o = {};
      for (const [k, x] of Object.entries(v)) {
        if (x === '' || x == null || x === false) continue;
        if (Array.isArray(x) && !x.length && k !== 'marks') continue;
        o[k] = clean(x);
      }
      return o;
    }
    return v;
  }
  function paperPts() { return doc.model.paper === 'custom' ? doc.model.paperPts : PAPERS[doc.model.paper].pts; }
  // エンジンに渡す作品データ（steps は n 手目まで）
  function toModel(n) {
    const md = doc.model;
    const steps = md.steps.slice(0, n == null ? md.steps.length : n).map(clean);
    // 色・難しさ・説明文などは、掲載するときに管理者が決める（ここではサイトの色で表示）
    const m = { id: 'draft', name: md.name || '（無題）', color: '#e05a47', level: 1, startFace: md.startFace, paper: paperPts(), steps };
    if (md.finish3d && md.finish3d.type === 'bend' && steps.length === md.steps.length) m.finish3d = md.finish3d;   // 完成形を立体で見せる指定（読み込んだデータにあるとき）
    return m;
  }

  // 必須の項目が埋まっているか。足りなければ理由を返す
  function missing(obj, fields) {
    if (obj.type === 'reverse' && obj.line && !(obj.hinge && obj.tip && obj.side)) return 'この線で中へ折りこめるところが見つかりません。2枚をつなぐ折り目（背）と交わるように、先のほうへななめに引いてください。線が背と直角より反対側へ傾いていると、先は中へ入りません';
    for (const f of fields) {
      const v = obj[f.k];
      if (f.t === 'list') {
        const items = v || [];
        if (items.length < (f.min || 0)) return `${f.label}が足りません`;
        for (const it of items) { const m = missing(it, f.item); if (m) return m; }
      } else if (f.t === 'parts') {
        if (!v || !v.length) return '動きを1つ以上入れてください';
        for (const p of v) { const m = missing(p, partFields(p.type)); if (m) return m; }
      } else if (f.req && f.k !== 'text' && !(f.k === 'move' && obj.whole) && (v == null || v === '' || (Array.isArray(v) && !v.length))) {
        return f.t === 'line' ? `「${f.label}」を図で指定してください` : f.t === 'point' ? `「${f.label}」を図でクリックしてください` : `「${f.label}」を入れてください`;
      }
    }
    return null;
  }
  const partFields = (type) => (SCHEMA[type] || []).filter((f) => f.k !== 'flipBefore');

  // ---- 組み立て（エンジンで折る）---------------------------------------------
  // 項目が足りない、はじめの手順 [番号, 理由]。なければ [-1, null]
  function firstMissing() {
    const steps = doc.model.steps;
    for (let i = 0; i < steps.length; i++) {
      const m = SCHEMA[steps[i].type] ? missing(steps[i], SCHEMA[steps[i].type]) : '種類がわかりません';
      if (m) return [i, m];
    }
    return [-1, null];
  }
  function compileDoc() {
    const [errStep, err] = firstMissing();
    const n = errStep >= 0 ? errStep : doc.model.steps.length;
    try {
      res = { m: O.Engine.compileModel(toModel(n)), err, errStep };
    } catch (e) {
      const mm = /手順(\d+): (.*)/.exec(e.message);
      const k = mm ? +mm[1] - 1 : 0;
      let m = null;
      try { m = O.Engine.compileModel(toModel(k)); } catch (e2) { m = O.Engine.compileModel(toModel(0)); }
      res = { m, err: mm ? `折れませんでした：${mm[2]}` : e.message, errStep: k };
    }
  }

  // 図に出す状態：選んでいる手順の前（続けて行う動きの途中なら、その前までの動きを足した状態）
  function canvasState() {
    const m = res.m;
    const n = m.compiled.length;
    if (sel < 0 || sel >= doc.model.steps.length) return { facets: m.shown[n], guides: [], label: '今の形（最後の手順のあと）' };
    if (sel >= n) return { facets: m.shown[n], guides: [], label: `手順 ${sel + 1} を折る前（前の手順までは折れています）` };
    if (showAfter) return { facets: m.states[sel + 1], guides: [], label: `手順 ${sel + 1} を折ったあと` };
    let facets = m.shown[sel];
    let guides = m.compiled[sel].guides, area = O.Engine.foldArea(m.compiled[sel]);
    const part = active && active.path[3] === 'parts' ? active.path[4] : -1;
    const step = doc.model.steps[sel];
    if (step.type === 'sequence' && part > 0) {
      try {
        for (let j = 0; j < part; j++) facets = O.Engine.compileStep(facets, clean(step.parts[j])).post;
        guides = [];
        area = [];
      } catch (e) { /* 前の動きが未完成 */ }
    }
    return { facets, guides, area, label: `手順 ${sel + 1} を折る前` + (part > 0 ? `（${part} 番目の動きのあと）` : '') };
  }
  function marksBefore() {
    const m = res.m, marks = [];
    const upto = showAfter ? sel + 1 : sel < 0 ? m.compiled.length : Math.min(sel, m.compiled.length);
    for (let i = 0; i < upto && i < m.compiled.length; i++) if (m.compiled[i].marks) marks.push(...m.compiled[i].marks);
    return marks;
  }

  // ---- 図（クリックで点・線を指定）-------------------------------------------
  let renderer = null;
  let snaps = [], segs = [], hover = null, hl = null;   // hl：マウスを乗せている項目のパス（その点・線を目立たせる）
  let gridDiv = 4, grid = { lines: [], pts: [] };   // グリッド：紙の辺を gridDiv 等分した点を、たてよこに延長したもの（0 = なし）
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
  // 折りすじで分かれた辺を、元の1本の辺にまとめる。同じ平らな紙（m が同じ）の、一直線につながるものだけ
  function wholeEdges(facets) {
    const lines = new Map();
    for (const f of facets) {
      const sheet = [].concat(...f.m).map((v) => Math.round(v * 1e3)).join();
      O.Engine.realEdges(f).forEach(([p, q]) => {
        if (G.len(G.sub(q, p)) < 1e-6) return;
        if (!lines.has(sheet)) lines.set(sheet, []);
        const L = lines.get(sheet);
        let l = L.find((x) => Math.abs(G.side(p, x.a, x.b)) < 1e-5 && Math.abs(G.side(q, x.a, x.b)) < 1e-5);
        if (!l) L.push(l = { a: p, b: q, d: G.norm(G.sub(q, p)), spans: [] });
        const t = [p, q].map((v) => G.dot(G.sub(v, l.a), l.d));
        l.spans.push([Math.min(...t), Math.max(...t)]);
      });
    }
    const out = [];
    for (const L of lines.values()) for (const l of L) {
      const runs = [];
      for (const [lo, hi] of l.spans.sort((x, y) => x[0] - y[0])) {
        const last = runs[runs.length - 1];
        if (last && lo < last[1] + 1e-5) last[1] = Math.max(last[1], hi); else runs.push([lo, hi]);
      }
      for (const r of runs) out.push(r.map((t) => G.add(l.a, G.mul(l.d, t))));
    }
    return out;
  }
  // くっつく点：紙の頂点、辺の中点と4等分の点、辺どうしの交点
  function buildSnaps(facets) {
    const pts = [];
    const add = (p) => { if (!pts.some((q) => Math.abs(q[0] - p[0]) < 1e-5 && Math.abs(q[1] - p[1]) < 1e-5)) pts.push(rp(p)); };
    segs = [];
    for (const f of facets) {
      O.Engine.realEdges(f).forEach(([p, q]) => {
        add(p);
        add(q);
        add(G.lerp(p, q, 0.5));
        if (!segs.some(([a, b]) => (G.len(G.sub(a, p)) < 1e-6 && G.len(G.sub(b, q)) < 1e-6) || (G.len(G.sub(a, q)) < 1e-6 && G.len(G.sub(b, p)) < 1e-6))) segs.push([p, q]);
      });
    }
    for (let i = 0; i < segs.length; i++) for (let j = i + 1; j < segs.length; j++) {
      const x = segX(segs[i], segs[j]);
      if (x) add(x);
    }
    // 短い辺は、目印がこみ合うので分けない
    for (const [p, q] of wholeEdges(facets)) if (G.len(G.sub(q, p)) > 0.2) for (const t of [0.5, 0.25, 0.75]) add(G.lerp(p, q, t));
    snaps = pts;
  }
  // グリッドの向きと間かく。紙の外側の辺を基準にする
  function gridFrame(facets) {
    const bb = G.bbox(facets.map((f) => f.pts));
    const axis = (d, p, len) => ({ d, p, len });
    const all = [].concat(...facets.map((f) => f.pts));
    // 外側の辺：すべての頂点が片側にある辺
    const outer = wholeEdges(facets).filter(([a, b]) => {
      const n = G.norm(G.sub(b, a)), v = all.map((p) => G.cross(n, G.sub(p, a)));
      return Math.min(...v) > -1e-5 || Math.max(...v) < 1e-5;
    }).map(([a, b]) => axis(G.norm(G.sub(b, a)), a, G.len(G.sub(b, a)))).sort((x, y) => y.len - x.len);
    const along = (d) => outer.find((e) => Math.abs(G.cross(e.d, d)) < 1e-4);
    const hx = along([1, 0]), hy = along([0, 1]);
    // たてよこの辺がなく、直角に交わる辺があるとき（角を上にした四角など）は、その辺の向きに合わせる
    if (!hx && !hy && outer.length) {
      const e = outer[0], q = outer.find((x) => Math.abs(G.dot(x.d, e.d)) < 1e-4);
      if (q && q.len > e.len * 0.9) return [e, q];
    }
    return [hx || axis([1, 0], [bb.x0, bb.y0], bb.x1 - bb.x0), hy || axis([0, 1], [bb.x0, bb.y0], bb.y1 - bb.y0)];
  }
  // 見えている範囲 vb いっぱいに広げた、グリッドの線と交点
  function buildGrid(facets, vb) {
    grid = { lines: [], pts: [] };
    if (!gridDiv) return;
    const [A, B] = gridFrame(facets);
    const corners = [[vb.x, vb.y], [vb.x + vb.w, vb.y], [vb.x, vb.y + vb.h], [vb.x + vb.w, vb.y + vb.h]];
    // 間かく：細かすぎるときは倍にする。たてと横で大きくちがうときは、広いほうを半分にして、マスを正方形に近づける
    const steps = [A, B].map((e) => { let x = e.len / gridDiv; while (x < vb.w * 0.028) x *= 2; return x; });
    for (const [i, j] of [[0, 1], [1, 0]]) while (steps[i] > steps[j] * 1.5 && steps[i] / 2 > vb.w * 0.06) steps[i] /= 2;
    const ticks = (e, step) => {
      const t = corners.map((c) => G.dot(G.sub(c, e.p), e.d));
      const out = [];
      for (let k = Math.ceil(Math.min(...t) / step); k <= Math.max(...t) / step; k++) out.push(k * step);
      return out;
    };
    const ta = ticks(A, steps[0]), tb = ticks(B, steps[1]);
    // 点 p：A の向きに s、B の向きに t（A と B は直角）
    const at = (s, t) => G.add(G.mul(A.d, s + G.dot(A.p, A.d)), G.mul(B.d, t + G.dot(B.p, B.d)));
    const far = vb.w * 3;
    const mid = (e) => G.dot(G.sub([vb.x + vb.w / 2, vb.y + vb.h / 2], e.p), e.d);
    for (const s of ta) grid.lines.push([at(s, mid(B) - far), at(s, mid(B) + far)]);
    for (const t of tb) grid.lines.push([at(mid(A) - far, t), at(mid(A) + far, t)]);
    for (const s of ta) for (const t of tb) {
      const p = rp(at(s, t));
      if (p[0] < vb.x || p[0] > vb.x + vb.w || p[1] < vb.y || p[1] > vb.y + vb.h) continue;
      // 紙の点のすぐそばには置かない（どちらを選んだのか、見分けがつかないため）
      if (!snaps.some((q) => G.len(G.sub(p, q)) < vb.w * 0.012)) grid.pts.push(p);
    }
  }
  function segX([a, b], [c, d]) {
    const r = G.sub(b, a), s = G.sub(d, c);
    const den = r[0] * s[1] - r[1] * s[0];
    if (Math.abs(den) < 1e-9) return null;
    const w = G.sub(c, a);
    const t = (w[0] * s[1] - w[1] * s[0]) / den, u = (w[0] * r[1] - w[1] * r[0]) / den;
    return t > 1e-6 && t < 1 - 1e-6 && u > 1e-6 && u < 1 - 1e-6 ? G.add(a, G.mul(r, t)) : null;
  }
  function distSeg(p, [a, b]) {
    const d = G.sub(b, a), L2 = G.dot(d, d) || 1;
    const t = Math.max(0, Math.min(1, G.dot(G.sub(p, a), d) / L2));
    return G.len(G.sub(p, G.add(a, G.mul(d, t))));
  }
  const reflectPt = (p, a, b) => {
    const d = G.norm(G.sub(b, a));
    const q = G.add(a, G.mul(d, G.dot(G.sub(p, a), d)));
    return G.sub(G.mul(q, 2), p);
  };

  function svgPoint(e) {
    const svg = $('#ed-over');
    const pt = svg.createSVGPoint();
    pt.x = e.clientX; pt.y = e.clientY;
    const q = pt.matrixTransform(svg.getScreenCTM().inverse());
    return [q.x, q.y];
  }
  const tolUnits = (px) => renderer.vb.w * px / ($('#ed-over').getBoundingClientRect().width || 400);
  function snapPoint(p) {
    let best = null, bd = tolUnits(14);
    for (const q of snaps) { const d = G.len(G.sub(p, q)); if (d < bd) { bd = d; best = q; } }
    // グリッドの点は、紙の点より少しくっつきにくくする
    for (const q of grid.pts) { const d = G.len(G.sub(p, q)) * 1.4; if (d < bd) { bd = d; best = q; } }
    return best || rp(p);
  }
  // 折りの「動かす側の点」は、紙の上ならクリックしたその場所にする。折りすじの上に吸いつくと、両どなりの紙まで数えてしまう
  function spotAt(p) {
    const path = active.path, side = active.mode === 'point' && path[path.length - 1] === 'move' && path[path.length - 3] === 'folds';
    return side && canvasState().facets.some((f) => contains(f.pts, p)) ? rp(p) : snapPoint(p);
  }
  function nearestSeg(p) {
    let best = null, bd = tolUnits(14);
    for (const s of segs) { const d = distSeg(p, s); if (d < bd) { bd = d; best = s; } }
    return best;
  }

  function renderCanvas() {
    const st = canvasState();
    $('#ed-canvas-label').textContent = T(st.label);
    renderer.setColor('#e05a47');
    let bb = G.bbox(st.facets.map((f) => f.pts));
    for (const g of st.guides) if (g.type === 'line') { if (g.seg) bb = G.bboxUnion(bb, G.bbox([g.seg])); if (g.arrow) bb = G.bboxUnion(bb, G.bbox([g.arrow])); }
    renderer.setTarget(bb, true);
    renderer.render(O.Engine.still(st.facets), st.guides, 1, [{ marks: marksBefore(), alpha: 1 }], st.area && { polys: st.area, alpha: 1 });
    buildSnaps(st.facets);
    buildGrid(st.facets, renderer.vb);
    drawOverlay();
  }

  // 重ねて描くもの：くっつく点、指定中の手順の点・線、ポインターの位置
  function drawOverlay() {
    const vb = renderer.vb;
    const svg = $('#ed-over');
    svg.setAttribute('viewBox', `${vb.x} ${vb.y} ${vb.w} ${vb.h}`);
    const u = vb.w / 100;
    const out = [];
    const picking = !!active;
    for (const [p, q] of grid.lines) out.push(`<line x1="${p[0]}" y1="${p[1]}" x2="${q[0]}" y2="${q[1]}" stroke="${picking ? '#7c3aed' : '#6b5a48'}" stroke-width="1" opacity="${picking ? 0.3 : 0.16}" vector-effect="non-scaling-stroke"/>`);
    if (picking) for (const q of grid.pts) out.push(`<circle cx="${q[0]}" cy="${q[1]}" r="${u * 0.5}" fill="#7c3aed" opacity="0.4"/>`);
    for (const q of snaps) out.push(`<circle cx="${q[0]}" cy="${q[1]}" r="${u * (picking ? 0.75 : 0.45)}" fill="${picking ? '#7c3aed' : '#9a8f80'}" opacity="${picking ? 0.55 : 0.35}"/>`);
    // 選んでいる手順の点と線
    const step = sel >= 0 ? doc.model.steps[sel] : null;
    if (step && !showAfter) {
      walkGeom(step, ['model', 'steps', sel], (kind, v, path, label, seg) => {
        if (path[path.length - 1] === 'side' && !(active && samePath(active.path, path))) return;   // 中割りの足の側は、線から決まるので出さない
        const on = active && samePath(active.path, path);
        const lit = !on && hl && underPath(path, hl);          // マウスを乗せている項目の点・線
        const dim = !on && hl && !lit;
        const col = on ? '#7c3aed' : lit ? '#1d4ed8' : '#0f766e';
        const op = dim ? 0.18 : lit ? 0.95 : 0.5;
        if (kind === 'line') {
          const [a, b] = v, d = G.norm(G.sub(b, a)), L = seg ? 0 : vb.w * 2;
          if (lit) out.push(`<line x1="${a[0] - d[0] * L}" y1="${a[1] - d[1] * L}" x2="${b[0] + d[0] * L}" y2="${b[1] + d[1] * L}" stroke="#fff" stroke-width="7" opacity="0.8" vector-effect="non-scaling-stroke"/>`);
          out.push(`<line x1="${a[0] - d[0] * L}" y1="${a[1] - d[1] * L}" x2="${b[0] + d[0] * L}" y2="${b[1] + d[1] * L}" stroke="${col}" stroke-width="${on ? 3 : lit ? 3.5 : 1.6}" opacity="${op}" vector-effect="non-scaling-stroke"/>`);
          if (lit) for (const q of [a, b]) out.push(`<circle cx="${q[0]}" cy="${q[1]}" r="${u * 1.1}" fill="${col}" vector-effect="non-scaling-stroke"/>`);
        } else {
          out.push(`<circle cx="${v[0]}" cy="${v[1]}" r="${u * (lit ? 2 : 1.4)}" fill="${lit ? col : '#fff'}" stroke="${col}" stroke-width="${lit ? 3 : 2}" opacity="${dim ? 0.3 : 1}" vector-effect="non-scaling-stroke"/>`);
          out.push(`<text x="${v[0] + u * 2}" y="${v[1] - u * 1.6}" font-size="${u * 3.2}" fill="${col}" font-weight="700" opacity="${dim ? 0.3 : 1}">${esc(T(label))}</text>`);
        }
      });
    }
    if (lack && lack.list && res.errStep === sel) for (const f of lack.list.slice(0, 4)) out.push(`<line x1="${f.line[0][0]}" y1="${f.line[0][1]}" x2="${f.line[1][0]}" y2="${f.line[1][1]}" stroke="#f59e0b" stroke-width="6" opacity="0.9" vector-effect="non-scaling-stroke"/>`);
    if (active) {
      for (const p of active.pending) {
        if (Array.isArray(p[0])) out.push(`<line x1="${p[0][0]}" y1="${p[0][1]}" x2="${p[1][0]}" y2="${p[1][1]}" stroke="#7c3aed" stroke-width="5" opacity="0.6" vector-effect="non-scaling-stroke"/>`);
        else out.push(`<circle cx="${p[0]}" cy="${p[1]}" r="${u * 1.6}" fill="#7c3aed"/>`);
      }
      if (hover) {
        if (active.mode === 'e2e' && !active.same) out.push(`<line x1="${hover[0][0]}" y1="${hover[0][1]}" x2="${hover[1][0]}" y2="${hover[1][1]}" stroke="#7c3aed" stroke-width="4" opacity="0.4" vector-effect="non-scaling-stroke"/>`);
        else {
          out.push(`<circle cx="${hover[0]}" cy="${hover[1]}" r="${u * 1.8}" fill="none" stroke="#7c3aed" stroke-width="2" vector-effect="non-scaling-stroke"/>`);
          // いまの点の座標
          const t = fmtPt(hover), right = hover[0] < vb.x + vb.w * 0.7;
          const tx = hover[0] + (right ? u * 2.6 : -u * 2.6), ty = hover[1] + u * 4.6;
          out.push(`<text x="${tx}" y="${ty}" font-size="${u * 3.2}" font-weight="700" text-anchor="${right ? 'start' : 'end'}" fill="#4c1d95" stroke="#fff" stroke-width="${u * 0.9}" paint-order="stroke">${t}</text>`);
        }
      }
    }
    svg.innerHTML = out.join('');
    svg.classList.toggle('picking', picking);
    $('#ed-tool-msg').textContent = T(active ? toolMessage() : '右の手順の「図で指定」を押すと、ここをクリックして点や線を決められます。');
  }

  // 手順の中の点・線の項目をすべてたどる
  function walkGeom(obj, path, cb) {
    const fields = path.length === 3 ? SCHEMA[obj.type] : partFields(obj.type);
    walkFields(obj, fields || [], path, cb);
  }
  function walkFields(obj, fields, path, cb) {
    for (const f of fields) {
      const v = obj[f.k];
      if (v == null) continue;
      if ((f.t === 'line' || f.t === 'point') && Array.isArray(v)) cb(f.t, v, path.concat(f.k), f.label.replace(/（.*/, ''), !!f.segment || !!obj.span);
      else if (f.t === 'list') v.forEach((it, i) => walkFields(it, f.item, path.concat(f.k, i), cb));
      else if (f.t === 'parts') v.forEach((p, i) => walkFields(p, partFields(p.type), path.concat(f.k, i), cb));
      else if (f.t === 'marks') v.forEach((mk, i) => { for (const k of ['at', 'from', 'to']) if (mk[k]) cb('point', mk[k], path.concat(f.k, i, k), ''); });
    }
  }

  function toolMessage() {
    const n = active.pending.length;
    switch (active.mode) {
      case 'point': return '点をクリックしてください（紫の点にくっつきます）。';
      case 'two': return n === 0 ? '折り線が通る1つ目の点をクリック' : '2つ目の点をクリック';
      case 'span': return n === 0 ? '折り線の片方のはしをクリック' : 'もう片方のはしをクリック。線は2点の間だけになり、その先へはのびません';
      case 'p2p': return n === 0 ? '動かす点（重ねるもと）をクリック' : '重ねる先の点をクリック。2点のまん中を通る折り線になります';
      case 'e2e': return active.same ? '同じ辺の上で折ります。折り線が通る点をクリックしてください（辺に直角な線になり、1つ目にクリックした側が動きます）'
        : n === 0 ? '動かす辺（折りすじ）をクリック' : '重ねる先の辺をクリック。2本の辺が重なる折り線になります。同じ辺をもう一度クリックすると、その辺を自分に重ねて折ります';
      default: return '';
    }
  }

  function onCanvasMove(e) {
    if (!active) return;
    const p = svgPoint(e);
    hover = active.mode === 'e2e' && !active.same ? nearestSeg(p) : spotAt(p);
    drawOverlay();
  }
  function onCanvasClick(e) {
    if (!active) return;
    const raw = svgPoint(e);
    if (active.mode === 'e2e' && active.same) {
      // 同じ辺を自分に重ねる：辺に直角で、選んだ点を通る折り線
      const [a, b, c1] = active.pending[0], X = snapPoint(raw);
      const d = G.norm(G.sub(b, a)), n = [-d[1], d[0]];
      if (Math.abs(G.dot(G.sub(c1, X), d)) < 1e-6) return;   // 1つ目にクリックした所の真上では、動かす側が決まらない
      const own = getAt(doc, active.path.slice(0, -1));
      if (own) delete own.span;
      // 動かす側の点は、1つ目にクリックした所と折り線の点のあいだ（辺のふちより紙の内側）
      return finishPick(active.path, [G.sub(X, G.mul(n, 0.5)), G.add(X, G.mul(n, 0.5))].map(rp), G.lerp(c1, X, 0.5));
    }
    if (active.mode === 'e2e') {
      const s = nearestSeg(raw);
      if (!s) return;
      active.pending.push([s[0], s[1], raw]);
    } else active.pending.push(spotAt(raw));
    const pend = active.pending;
    const path = active.path;
    if (active.mode === 'point') return finishPick(path, pend[0]);
    if (pend.length < 2) return drawOverlay();
    let line = null, moveAt = null, align = null;
    const span = active.mode === 'span';
    if (active.mode === 'two' || span) {
      if (G.len(G.sub(pend[0], pend[1])) < 1e-6) { pend.pop(); return drawOverlay(); }
      line = [pend[0], pend[1]];
    } else if (active.mode === 'p2p') {
      const [P, Q] = pend;
      if (G.len(G.sub(P, Q)) < 1e-6) { pend.pop(); return drawOverlay(); }
      const M = G.lerp(P, Q, 0.5), d = G.norm(G.sub(Q, P)), n = [-d[1], d[0]];
      line = [G.sub(M, G.mul(n, 0.5)), G.add(M, G.mul(n, 0.5))];
      moveAt = P;
      align = { from: rp(P), to: rp(Q) };
    } else if (active.mode === 'e2e') {
      line = bisector(pend[0], pend[1]);
      if (!line) {
        // 同じ直線の上の辺：続けて、折り線が通る点を選んでもらう
        pend.pop();
        active.same = true;
        hover = null;
        return drawOverlay();
      }
      moveAt = pend[0][2];
      align = { from: pend[0].slice(0, 2).map(rp), to: pend[1].slice(0, 2).map(rp) };
    }
    const own = getAt(doc, path.slice(0, -1));
    if (span) own.span = true; else if (own) delete own.span;
    finishPick(path, line.map(rp), moveAt, align);
  }
  // 2本の辺を重ねる折り線（角の二等分線。平行ならまん中の線）
  function bisector(s1, s2) {
    const [a, b, c1] = s1, [c, d, c2] = s2;
    const d1 = G.norm(G.sub(b, a)), d2 = G.norm(G.sub(d, c));
    const cross = d1[0] * d2[1] - d1[1] * d2[0];
    if (Math.abs(cross) < 1e-6) {
      const n = [-d1[1], d1[0]];
      const off = G.dot(G.sub(c, a), n);
      if (Math.abs(off) < 1e-6) return null;
      const M = G.add(a, G.mul(n, off / 2));
      return [M, G.add(M, G.mul(d1, 0.5))];
    }
    const w = G.sub(c, a);
    const t = (w[0] * d2[1] - w[1] * d2[0]) / cross;
    const X = G.add(a, G.mul(d1, t));
    let best = null, bd = Infinity;
    for (const u of [G.norm(G.add(d1, d2)), G.norm(G.sub(d1, d2))]) {
      const line = [G.sub(X, G.mul(u, 0.5)), G.add(X, G.mul(u, 0.5))];
      const dd = G.len(G.sub(reflectPt(c1, line[0], line[1]), c2));
      if (dd < bd) { bd = dd; best = line; }
    }
    return best;
  }
  function finishPick(path, value, moveAt, align) {
    setAt(doc, path, value);
    // 点を点に・辺を辺に合わせて決めた線には、合わせる所の目印（図の太い線と説明文）をつける。ほかの決め方なら、前の目印は消す
    if (path[path.length - 1] === 'line' && path[path.length - 3] === 'folds') {
      const own = getAt(doc, path.slice(0, -1));
      if (align) own.align = align; else delete own.align;
    }
    active = null;
    hover = null;
    // 折り線を決めたら、動かす側の点もそのまま決める（点を点に・辺を辺に）か、続けて指定してもらう
    const parent = getAt(doc, path.slice(0, -1));
    if (path[path.length - 1] === 'line' && parent && 'kind' in parent && !parent.move) {
      const owner = getAt(doc, path.slice(0, -3));
      if (moveAt) parent.move = rp(moveAt);
      else if (owner && owner.type === 'fold') active = { path: path.slice(0, -1).concat('move'), mode: 'point', pending: [] };
    }
    // 動かす側が合わせる先のほうにあるときは、目印の向きを入れかえる
    if (parent && parent.align && parent.align.from && parent.move && parent.line) {
      const mid = (v) => (Array.isArray(v[0]) ? G.lerp(v[0], v[1], 0.5) : v), sd = (p) => G.side(p, parent.line[0], parent.line[1]);
      if (sd(parent.move) * sd(mid(parent.align.from)) < 0) parent.align = { from: parent.align.to, to: parent.align.from };
    }
    if (path[path.length - 1] === 'line' && parent && parent.type === 'reverse') applyReverse(path.slice(0, -1), 0, moveAt);
    // 点を選び直して重なりの枚数がへったら、もう無い枚数の指定は外す
    if (path[path.length - 1] === 'move' && path[path.length - 3] === 'folds' && parent.pick) {
      let n = 0;
      try { n = layerCount(facetsBefore(path.slice(0, -1)), parent.at || parent.move); } catch (e) { /* 前の手順が未完成 */ }
      if (n) { parent.pick = parent.pick.filter((i) => i < n); if (!parent.pick.length) delete parent.pick; }
    }
    matchPick(path.slice(0, -1));
    refresh();
  }

  // ---- 手順の一覧とフォーム ---------------------------------------------------
  function knownTags(beforeStep) {
    const tags = new Set();
    const visit = (o) => {
      if (Array.isArray(o)) return o.forEach(visit);
      if (!o || typeof o !== 'object') return;
      if (typeof o.tag === 'string' && o.tag) tags.add(o.tag);
      if (o.tagSides) Object.keys(o.tagSides).forEach((t) => tags.add(t));
      if (o.retag) o.retag.forEach((r) => r.add && tags.add(r.add));
      for (const v of Object.values(o)) if (v && typeof v === 'object') visit(v);
    };
    doc.model.steps.slice(0, beforeStep).forEach(visit);
    return [...tags];
  }

  // 選んでいる手順が変わったら、一覧の中で見える位置までスクロールする（ページは動かさない）
  let shownSel = -1;
  function revealStep(ol) {
    if (sel === shownSel) return;
    shownSel = sel;
    const li = ol.children[sel];
    if (!li || sel < 0) return;
    const o = ol.getBoundingClientRect(), r = li.getBoundingClientRect();
    if (r.top < o.top) ol.scrollTop -= o.top - r.top;
    else if (r.bottom > o.bottom) ol.scrollTop += r.bottom - o.bottom;
  }
  function renderSteps() {
    const ol = $('#ed-steps');
    const steps = doc.model.steps;
    ol.innerHTML = TH(steps.map((s, i) => {
      const bad = res.errStep >= 0 && i >= res.errStep;
      const thru = !bad && res.m.compiled[i] && res.m.compiled[i].layerIssue;
      const flat = !bad && res.m.compiled[i] && res.m.compiled[i].wrapIssue;
      const msg = i === res.errStep ? `<span class="ed-err">${esc(res.err)}</span>` : bad ? '<span class="ed-err soft">前の手順を直すと確認できます</span>' : thru ? '<span class="ed-err soft">紙が突き抜ける重なりになっています。折り線や、動かす紙の選び方を見直してください</span>' : flat ? `<span class="ed-err soft">かぶせ折りの動きにできないので、ふつうの折りとして動かします（${esc(flat)}）</span>` : '';
      return `<li class="${i === sel ? 'on' : ''}${bad ? ' bad' : ''}" data-i="${i}">
        <button class="ed-step-pick" data-act="select" data-i="${i}"><b>${i + 1}</b> ${esc(typeName(s.type))}${s.flipBefore ? '（先にうら返す）' : ''}<span class="ed-step-text">${esc(O.Engine.autoText(s))}</span>${msg}</button>
        <span class="ed-step-tools">
          <button data-act="up" data-i="${i}" title="上へ" ${i === 0 ? 'disabled' : ''}>↑</button>
          <button data-act="down" data-i="${i}" title="下へ" ${i === steps.length - 1 ? 'disabled' : ''}>↓</button>
          <button data-act="dup" data-i="${i}" title="複製">⧉</button>
          <button data-act="del" data-i="${i}" title="削除">✕</button>
        </span>
      </li>`;
    }).join('') || '<li class="ed-empty">まだ手順がありません。下の「手順を追加」から始めましょう。</li>');
    revealStep(ol);
    $('#ed-status').textContent = T(res.errStep >= 0
      ? `手順 ${res.errStep + 1} を直してください：${res.err}`
      : steps.length ? `${steps.length} 手順、すべて折れます。` : '');
    $('#ed-status').classList.toggle('bad', res.errStep >= 0);
  }

  const P = (path) => esc(JSON.stringify(path));
  const fmtPt = (p) => `(${r6(p[0]).toFixed(3)}, ${r6(p[1]).toFixed(3)})`;

  // 折り線の決め方。選ぶと、その決め方で図での指定が始まる
  const LINE_MODES = [['two', '2点を通る線'], ['span', '2点の間の線'], ['p2p', '点を点に合わせる'], ['e2e', '辺を辺に合わせる']];
  // 今の線を決めたときの決め方（プルダウンに出しておく）
  function lineMode(f, obj) {
    if (f.k !== 'line' || !obj.line) return 'two';
    if (f.span && obj.span) return 'span';
    const from = obj.align && obj.align.from;
    return !from ? 'two' : Array.isArray(from[0]) ? 'e2e' : 'p2p';
  }
  function startPick(path, mode) {
    active = { path, mode, pending: [] };
    showAfter = false;
    $('#ed-after').checked = false;
  }
  function fieldHtml(f, obj, path, stepIndex) {
    const p = path.concat(f.k);
    const v = obj[f.k];
    const on = active && samePath(active.path, p);
    const lab = `<span class="ef-label">${esc(f.label)}${f.req ? '<i>必須</i>' : ''}</span>`;
    const hint = f.hint ? `<small>${esc(f.hint)}</small>` : '';
    switch (f.t) {
      case 'text':
        return `<label class="ef${v ? '' : ' empty'}">${lab}<textarea data-path="${P(p)}" rows="2" maxlength="300">${esc(v)}</textarea>${hint}</label>`;
      case 'tagname':
        return `<label class="ef${v ? '' : ' empty'}">${lab}<input type="text" data-path="${P(p)}" data-commit="1" value="${esc(v)}" maxlength="20">${hint}</label>`;
      case 'bool':
        return `<label class="ef check"><input type="checkbox" data-path="${P(p)}" data-kind="bool" ${v ? 'checked' : ''}> ${esc(f.label)}</label>`;
      case 'select':
        return `<label class="ef">${lab}<select data-path="${P(p)}" data-kind="${f.num ? 'num' : 'str'}">${f.opts.map(([val, t]) => `<option value="${val}" ${String(v) === String(val) ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label>`;
      case 'point':
        return `<div class="ef geom${on ? ' on' : ''}${v ? '' : ' empty'}" data-hl="${P(p)}">${lab}<span class="val">${v ? fmtPt(v) : '未指定'}</span>
          <span class="ef-btns"><button data-act="pick" data-mode="point" data-path="${P(p)}">${on ? '指定中…' : '図で指定'}</button>${v && !f.req ? `<button data-act="clear" data-path="${P(p)}">消す</button>` : ''}</span>${hint}</div>`;
      case 'line': {
        const mode = f.segment ? 'two' : on ? active.mode : lineMode(f, obj);
        return `<div class="ef geom${on ? ' on' : ''}${v ? '' : ' empty'}" data-hl="${P(p)}">${lab}<span class="val">${v ? fmtPt(v[0]) + ' – ' + fmtPt(v[1]) + (f.span && obj.span ? ' の間' : '') : '未指定'}</span>
          ${f.segment ? '' : `<select data-act="linemode" data-path="${P(p)}" aria-label="線の決め方">${LINE_MODES.filter(([m]) => m !== 'span' || f.span).map(([m, t]) => `<option value="${m}" ${m === mode ? 'selected' : ''}>${t}</option>`).join('')}</select>`}
          <span class="ef-btns"><button data-act="pick" data-mode="${mode}" data-path="${P(p)}" class="${on ? 'cur' : ''}">${on ? '指定中…' : f.segment ? '両はしの点を指定' : '図で指定'}</button></span>${hint}</div>`;
      }
      case 'tags': {
        const tags = knownTags(stepIndex);
        const cur = v || [];
        const all = Array.from(new Set(tags.concat(cur)));
        const body = all.length
          ? all.map((t) => `<label class="tag"><input type="checkbox" data-path="${P(p)}" data-kind="tag" data-tag="${esc(t)}" ${cur.includes(t) ? 'checked' : ''}> ${esc(t)}</label>`).join('')
          : '<small>前の手順で「部分の名前」を付けると、ここで選べます。</small>';
        return `<div class="ef">${lab}<div class="tags">${body}</div>${f.hint ? `<small>${esc(f.hint)}</small>` : ''}</div>`;
      }
      case 'tag1': {
        // 名前を1つ選ぶ（重ねる位置の基準など）
        const all = Array.from(new Set(knownTags(stepIndex).concat(v ? [v] : [])));
        return `<label class="ef${v ? '' : ' empty'}">${lab}<select data-path="${P(p)}" data-kind="str"><option value="">（指定なし）</option>${all.map((t) => `<option value="${esc(t)}" ${v === t ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>${all.length ? hint : '<small>前の手順で「部分の名前」を付けると、ここで選べます。</small>'}</label>`;
      }
      case 'pick': return pickHtml(f, obj, p, lab);
      case 'together': return togetherHtml(obj, p);
      case 'list': {
        const items = v || [];
        // 折り・折りすじが2つ以上あるときは、横に並べる（入りきらない分は横にスクロール）
        const row = f.k === 'folds' && items.length > 1;
        return `<fieldset class="ef-list"><legend>${esc(f.label)}</legend>${row ? `<div class="ef-row" data-row="${P(p)}">` : ''}${items.map((it, i) => `<div class="ef-item" data-hl="${P(p.concat(i))}">
          <div class="ef-item-head">${esc(f.itemLabel)} ${i + 1}${items.length > (f.min || 0) ? `<button data-act="rm" data-path="${P(p.concat(i))}">削除</button>` : ''}</div>
          ${fieldsHtml(f.item, it, p.concat(i), stepIndex)}${f.k === 'folds' ? mirrorHtml(p.concat(i)) : ''}</div>`).join('')}${row ? '</div>' + mirrorAllHtml(p) : ''}
          ${!f.max || items.length < f.max ? `<button class="ef-add" data-act="add" data-path="${P(p)}" data-new="${f.k === 'folds' || f.k === 'creases' ? 'fold' : 'obj'}">＋ ${esc(f.itemLabel)}を追加</button>` : ''}</fieldset>`;
      }
      case 'parts': {
        const parts = v || [];
        return `<fieldset class="ef-list"><legend>${esc(f.label)}</legend>${parts.map((pt, i) => `<div class="ef-item" data-hl="${P(p.concat(i))}">
          <div class="ef-item-head">動き ${i + 1}
            <select data-act="parttype" data-path="${P(p.concat(i))}">${Object.keys(TYPES).filter((t) => t !== 'sequence' && t !== 'decorate').map((t) => `<option value="${t}" ${pt.type === t ? 'selected' : ''}>${TYPES[t]}</option>`).join('')}</select>
            ${parts.length > 1 ? `<button data-act="rm" data-path="${P(p.concat(i))}">削除</button>` : ''}</div>
          ${suggestHtml(p.concat(i))}${fieldsHtml(partFields(pt.type), pt, p.concat(i), stepIndex)}${reverseHtml(p.concat(i))}${mirrorPartHtml(p.concat(i))}</div>`).join('')}
          <button class="ef-add" data-act="add" data-path="${P(p)}" data-new="part">＋ 動きを追加</button></fieldset>`;
      }
      case 'marks': {
        const marks = v || [];
        return `<fieldset class="ef-list"><legend>${esc(f.label)}</legend>${marks.map((mk, i) => {
          const mp = p.concat(i);
          const ptF = (k, label) => fieldHtml({ k, t: 'point', label, req: true }, mk, mp, stepIndex);
          const body = mk.type === 'dot'
            ? ptF('at', '位置') + fieldHtml({ k: 'r', t: 'select', label: '大きさ', num: true, opts: [[0.012, '小'], [0.02, '中'], [0.03, '大']] }, mk, mp, stepIndex)
            : ptF('from', 'はじめ') + ptF('to', 'おわり') + fieldHtml({ k: 'width', t: 'select', label: '太さ', num: true, opts: [[1.5, '細い'], [2.5, 'ふつう'], [4, '太い']] }, mk, mp, stepIndex);
          return `<div class="ef-item" data-hl="${P(mp)}"><div class="ef-item-head">${mk.type === 'dot' ? '点（目・鼻など）' : '線（口・ひげなど）'} ${i + 1}<button data-act="rm" data-path="${P(mp)}">削除</button></div>
            ${body}${fieldHtml({ k: 'color', t: 'select', label: '色', opts: [['#2b2b2b', '黒'], ['#c2410c', '赤茶'], ['#ffffff', '白']] }, mk, mp, stepIndex)}</div>`;
        }).join('')}
          <button class="ef-add" data-act="add" data-path="${P(p)}" data-new="dot">＋ 点を追加</button>
          <button class="ef-add" data-act="add" data-path="${P(p)}" data-new="stroke">＋ 線を追加</button></fieldset>`;
      }
      default: return '';
    }
  }
  function fieldsHtml(fields, obj, path, stepIndex) {
    const basic = fields.filter((f) => !f.adv), adv = fields.filter((f) => f.adv);
    return basic.map((f) => fieldHtml(f, obj, path, stepIndex)).join('') +
      (adv.length ? `<details class="ef-adv"${adv.some((f) => ((f.t === 'tags' || f.t === 'list') && obj[f.k] && obj[f.k].length) || ((f.t === 'tag1' || f.t === 'bool') && obj[f.k]) || (active && underPath(active.path, path.concat(f.k)))) ? ' open' : ''}><summary>くわしい指定</summary>${adv.map((f) => fieldHtml(f, obj, path, stepIndex)).join('')}</details>` : '');
  }

  // 重なった層を、折る側でくっついているまとまりに分ける（折り線がまだなら1枚ずつ）
  function layerGroups(facets, line, at, n) {
    let g = null;
    if (line) { try { g = O.Engine.pickGroups(facets, line, at); } catch (e) { g = null; } }
    return g && g.length ? g : Array.from({ length: n }, (_, i) => [i]);
  }
  // ---- 折る紙のえらび方：折ったあとの絵を並べて、選んでもらう ------------------
  let pickDraws = [];   // renderForm のあとで描く絵 { facets, box }
  // 折り path の紙の選び方 pick（null = その側ぜんぶ）で折ったあとの紙。折れなければ null
  function foldedWith(facets, path, pick) {
    const own = getAt(doc, path), step = getAt(doc, path.slice(0, -2));
    const me = clean(Object.assign({}, own, { pick: pick || undefined }));
    if (step.type !== 'fold') delete me.span;   // 折りすじは、折るときは線の先まで折る
    let folds = [me];
    if (step.type === 'fold') {
      // 同時に折るほかの折りも、決まっているものは折った絵にする
      folds = step.folds.map((x) => (x === own ? me : clean(x))).filter((x) => x === me || (x.line && (x.move || x.whole)));
    }
    // 同じ紙を同じように折った結果は、使い回す（ほかの欄を直すたびに、同じ計算をくり返さない）
    if (!foldedOf.has(facets)) foldedOf.set(facets, new Map());
    const memo = foldedOf.get(facets), key = JSON.stringify(folds);
    // まだなら、仕事に足しておく（renderForm が少しずつ進めて、そろったら作り直す）
    if (!memo.has(key)) {
      formJobs.push(function* () {
        if (memo.has(key)) return;
        let post = null;
        try { post = O.Engine.compileStep(facets, { type: 'fold', folds }, false, 250).post; } catch (e) { /* 折れない */ }
        memo.set(key, post);
      });
    }
    return memo.get(key);
  }
  const foldedOf = new WeakMap();
  const stateKey = (st) => st.map((q) => q.pts.map((p) => p.map((v) => (Math.round(v * 1e4) / 1e4 + 0).toFixed(4)).join()).join(' ') + q.face + q.z).sort().join('|');
  // 表から見える絵が同じか（格子の点ごとに、一番上の紙とその向きをくらべる）
  function looksSame(A, B, box) {
    const N = 30, near = (a, b) => [].concat(...a.m).every((v, i) => Math.abs(v - [].concat(...b.m)[i]) < 1e-4);
    const top = (st, p) => st.reduce((t, q) => (contains(q.pts, p) && (!t || q.z > t.z) ? q : t), null);
    for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
      const p = [box.x0 + (box.x1 - box.x0) * (i + 0.47) / N, box.y0 + (box.y1 - box.y0) * (j + 0.53) / N];
      const a = top(A, p), b = top(B, p);
      if (!a !== !b || (a && (a.face !== b.face || !near(a, b)))) return false;
    }
    return true;
  }
  // 選べるまとまりの組み合わせ（上から・下からまとめて、1組ずつ。3組までは全部の組み合わせ）
  function pickChoices(groups, n) {
    const out = [];
    const add = (gs) => {
      const v = [].concat(...gs).sort((a, b) => a - b);
      if (v.length && !out.some((x) => String(x) === String(v))) out.push(v);
    };
    add(groups);
    const k = groups.length;
    if (k <= 3) for (let m = 1; m < 1 << k; m++) add(groups.filter((_, i) => m & (1 << i)));
    else {
      for (let i = 1; i < k; i++) { add(groups.slice(0, i)); add(groups.slice(i)); }
      for (const g of groups) add([g]);
    }
    const [all, ...rest] = out;
    return [all].concat(rest.sort((a, b) => a[0] - b[0] || b.length - a.length)).slice(0, 12).map((v) => ({
      pick: v, name: v.length === n ? (n === 1 ? 'この点の紙だけ' : `この点の ${n} 枚だけ`) : '上から' + groupName(v),
    }));
  }
  // 点 at に重なっている紙を、上から1枚ずつ。それぞれ、平らにつながっている面の番号のあつまり
  const flatOf = new WeakMap();
  function sheetsAt(facets, at) {
    if (!flatOf.has(facets)) flatOf.set(facets, O.Engine.joints(facets).filter((q) => q.flat));
    const js = flatOf.get(facets), zs = Array.from(new Set(facets.filter((q) => contains(q.pts, at)).map((q) => q.z))).sort((a, b) => b - a);
    return zs.map((z) => {
      const set = new Set(facets.map((_, i) => i).filter((i) => facets[i].z === z && contains(facets[i].pts, at)));
      for (let more = true; more;) {
        more = false;
        for (const q of js) if (set.has(q.i) !== set.has(q.j)) { set.add(q.i); set.add(q.j); more = true; }
      }
      return set;
    });
  }
  // 2点の間の線：ほかの線と組み合わせて折るので、この線だけでは、どの紙がいっしょに動くか決まらない。
  // まだ折れない組み合わせでも指定できるように、重なっている紙を1枚ずつ、絵で選んでもらう（いくつでも）
  function sheetPickHtml(obj, p, lab, facets, at) {
    // 点が折りすじの上にあると、つながった1枚が何度も数えられるので、同じ紙は1つにまとめる
    const sheets = [], cur = obj.pick || [];
    sheetsAt(facets, at).forEach((set, i) => {
      const same = sheets.find((s) => s.set.size === set.size && [...set].every((x) => s.set.has(x)));
      if (same) same.at.push(i); else sheets.push({ set, at: [i] });
    });
    const n = sheets.length;
    const b = G.bbox(facets.map((q) => q.pts)), pad = 0.04 * Math.max(b.x1 - b.x0, b.y1 - b.y0), w = b.x1 - b.x0 + 2 * pad;
    const poly = (i, fill) => `<polygon points="${facets[i].pts.map((q) => q.map((v) => v.toFixed(4)).join()).join(' ')}" fill="${fill}" stroke="${fill}" stroke-width="1" vector-effect="non-scaling-stroke"/>`;
    const [s, e] = obj.line;
    const pic = (set) => `<svg viewBox="${b.x0 - pad} ${b.y0 - pad} ${w} ${b.y1 - b.y0 + 2 * pad}" aria-hidden="true">${facets.map((_, i) => poly(i, '#d9cdb8')).join('')}${[...set].map((i) => poly(i, '#f59e0b')).join('')}
      <line x1="${s[0]}" y1="${s[1]}" x2="${e[0]}" y2="${e[1]}" stroke="#1d4ed8" stroke-width="2" vector-effect="non-scaling-stroke"/><circle cx="${at[0]}" cy="${at[1]}" r="${w * 0.028}" fill="#fff" stroke="#0f766e" stroke-width="1.5" vector-effect="non-scaling-stroke"/></svg>`;
    const btn = (on, pick, inner) => `<button type="button" class="pick-card${on ? ' on' : ''}" data-act="pickset" data-path="${P(p)}" data-pick="${pick.join(',')}" aria-pressed="${on}">${inner}</button>`;
    return `<div class="ef">${lab}<div class="pick-cards sheets">${sheets.map(({ set, at: own }, i) => {
      const on = own.some((x) => cur.includes(x)), rest = cur.filter((x) => !own.includes(x));
      return btn(on, on ? rest : rest.concat(own).sort((x, y) => x - y), `${pic(set)}<span>上から${i + 1}枚目</span>`);
    }).join('')}${btn(!cur.length, [], '<span>指定しない</span>')}</div>
      <small>白い丸の場所に重なっている ${n} 枚です。この線で曲げる紙を選んでください（オレンジがその紙。いくつでも選べます）。</small></div>`;
  }
  let pickOpen = '';      // 同時に折るものが多い手順で、絵を開いている折り
  const MANY_FOLDS = 5;   // これ以上を同時に折る手順は、絵をぜんぶ作ると重いので、押したものだけ作る
  function pickHtml(f, obj, p, lab) {
    const note = (t) => `<div class="ef">${lab}<small>${t}</small></div>`;
    const at = obj.at || obj.move, path = p.slice(0, -1);
    if (!obj.line || !at) return note('折り線と「動かす側の点」を決めると、折ったあとの絵が並び、どの紙を折るかを選べます。');
    let facets = null;
    try { facets = facetsBefore(path); } catch (e) { facets = null; }
    if (!facets) return note('前の手順を直すと選べます。');
    const n = layerCount(facets, at);
    if (!n) return note('「動かす側の点」が紙の上にありません。');
    const own = getAt(doc, path.slice(0, -2));
    if (n > 1 && obj.span && own.type === 'fold') return sheetPickHtml(obj, p, lab, facets, at);
    if (own.type === 'fold' && own.folds.length >= MANY_FOLDS && n > 1 && pickOpen !== JSON.stringify(p)) {
      return `<div class="ef">${lab}<span class="ef-btns"><button data-act="pickopen" data-path="${P(p)}">折ったあとの絵を見て選ぶ</button></span><small>${obj.pick && obj.pick.length ? `今の指定：上から${groupName(obj.pick)}` : '今は、この側をぜんぶ折ります。'}</small></div>`;
    }
    const jobs = formJobs.length;
    const seen = new Set(), cards = [];
    const put = (c) => {
      const st = foldedWith(facets, path, c.pick);
      if (!st) return;
      const key = stateKey(st);
      if (seen.has(key)) return;
      seen.add(key);
      cards.push(Object.assign({ st, key }, c));
    };
    put({ pick: null, name: 'この側をぜんぶ' });
    for (const c of pickChoices(layerGroups(facets, obj.line, at, n), n)) put(c);
    // 同時に折るほかの折りがあると、つながった紙でも別々に折れることがあるので、1枚ずつも試す
    if (own.type === 'fold' && own.folds.length > 1 && n > 1) for (let i = 0; i < n; i++) put({ pick: [i], name: '上から' + groupName([i]) });
    const now = foldedWith(facets, path, obj.pick && obj.pick.length ? obj.pick : null);
    const nowKey = now && stateKey(now);
    if (now && !seen.has(nowKey)) put({ pick: obj.pick, name: '今の指定' });
    if (formJobs.length > jobs) return waitHtml(lab, '折ったあとの絵を作っています…');
    if (cards.length < 2 && n > 1 && !cards.length) {
      // 手順がまだ折れないので絵は出せない：点の場所の層を、上から数えて選べるようにする
      const cur = obj.pick && obj.pick.length ? obj.pick.join(',') : '';
      const opts = [['', 'ぜんぶの層']].concat(Array.from({ length: n }, (_, i) => [String(i), `上から${i + 1}枚目だけ`]))
        .concat(n > 2 ? Array.from({ length: n - 2 }, (_, i) => [Array.from({ length: i + 2 }, (_, k) => k).join(','), `上から1〜${i + 2}枚目`]) : []);
      return `<div class="ef">${lab}<div class="pick-plain">${opts.map(([v, t]) => `<button type="button" class="${v === cur ? 'on' : ''}" data-act="pickset" data-path="${P(p)}" data-pick="${v}" aria-pressed="${v === cur}">${t}</button>`).join('')}</div>
        <small>この手順はまだ折れないので、折ったあとの絵は出せません。「動かす側の点」の場所に重なっている ${n} 枚を上から数えて、曲げたい層を選んでください（選ばないと、ぜんぶの層を曲げます）。</small></div>`;
    }
    if (n === 1) return note('この場所の紙は1枚だけなので、選ばなくてかまいません。');
    if (cards.length < 2) return note('折る側の紙はぜんぶつながっているので、まとめて折ります。');
    // 絵の大きさと位置をそろえて、くらべやすくする
    const box = G.bbox([].concat(facets, ...cards.map((c) => c.st)).map((q) => q.pts));
    return `<div class="ef">${lab}<div class="pick-cards">${cards.map((c) => {
      const on = c.key === nowKey;
      pickDraws.push({ facets: c.st, box });
      return `<button type="button" class="pick-card${on ? ' on' : ''}" data-act="pickset" data-path="${P(p)}" data-pick="${c.pick ? c.pick.join(',') : ''}" aria-pressed="${on}"><svg data-draw="${pickDraws.length - 1}" aria-hidden="true"></svg><span>${c.name}</span>${looksSame(facets, c.st, box) ? '<small>中や裏で折れるので、表の見た目は同じ</small>' : ''}</button>`;
    }).join('')}</div><small>${f.hint}</small></div>`;
  }
  // 重なり方の候補：同じ折り線でも、紙の前後がちがう折り上がりがいくつかありうる。絵から選ぶと front に入る
  let layersAt = -1;      // 候補を開いている手順
  const LAYER_TYPES = ['fold', 'collapse', 'petal', 'reverse', 'squash', 'pull'];
  function layersHtml(step) {
    if (!LAYER_TYPES.includes(step.type) || (res.errStep >= 0 && res.errStep < sel)) return '';
    const lab = '<span class="ef-label">重なり方（任意）</span>', auto = step.front ? '<button data-act="layerset" data-n="-1">自動にもどす</button>' : '';
    if (layersAt !== sel) return `<div class="ef">${lab}<span class="ef-btns"><button data-act="layers">ほかの重なり方を見る</button>${auto}</span><small>${step.front ? '選んだ重なり方で折っています。' : '紙が突き抜けない順を、自動で選んでいます。'}図や実物と前後がちがうときは、ここで選べます。</small></div>`;
    const facets = res.m.shown[sel], key = JSON.stringify(Object.assign({}, step, { text: undefined }));
    if (!layerMemo || layerMemo.facets !== facets || layerMemo.key !== key) {
      formJobs.push(function* () {
        let list = [];
        try { list = yield* O.Engine.layerSearch(facets, step); } catch (e) { list = []; }
        layerMemo = { facets, key, list };
      });
      return waitHtml(lab, 'ほかの重なり方をさがしています…');
    }
    const list = layerMemo.list;
    if (list.length < 2) return `<div class="ef">${lab}<small>${list.length ? 'ほかに、ありうる重なり方はありません。' : 'この折り線では、紙が突き抜けない重なり方が見つかりません。折り線や、動かす紙の選び方を見直してください。'}</small>${auto}</div>`;
    const box = G.bbox([].concat(...list.map((c) => c.post)).map((q) => q.pts));
    layerList = list;
    return `<div class="ef">${lab}<div class="pick-cards">${list.map((c, i) => {
      const on = i === 0;
      pickDraws.push({ facets: c.post, box });
      return `<button type="button" class="pick-card${on ? ' on' : ''}" data-act="layerset" data-n="${i}" aria-pressed="${on}"><svg data-draw="${pickDraws.length - 1}" aria-hidden="true"></svg><span>${i ? '候補' + i : step.front ? '今の形' : '自動'}</span></button>`;
    }).join('')}</div>${auto}<small>どれも紙が突き抜けない重なり方です。図や実物に近いものを選ぶと、その形をもとに、次の候補が出ます。</small></div>`;
  }
  let layerList = [], layerMemo = null;   // layerMemo: 前にさがした候補 { facets, key, list }
  function drawPicks(box) {
    box.querySelectorAll('svg[data-draw]').forEach((svg) => {
      const d = pickDraws[+svg.dataset.draw];
      const r = new O.Renderer(svg, { pad: 0.06, guides: false });
      r.setTarget(d.box, true);
      r.render(O.Engine.still(d.facets), [], 0, []);
    });
  }

  // [0,1,2] → 「1〜3枚目」、[0,2] → 「1・3枚目」
  function groupName(g) {
    const k = g.map((i) => i + 1);
    const seq = k.every((x, i) => i === 0 || x === k[i - 1] + 1);
    return (k.length === 1 ? k[0] : seq ? `${k[0]}〜${k[k.length - 1]}` : k.join('・')) + '枚目';
  }
  const layerCount = (facets, at) => new Set(facets.filter((f) => contains(f.pts, at)).map((f) => f.z)).size;
  // 折り path を、反対側にうつしたもの。つくれなければ null（線が未指定・線が対称・もう追加ずみ など）
  //   how … 'lr' 左右反対（まん中の縦線でうつす）／ 'ud' 上下反対（まん中の横線でうつす）
  //         'pt' 点対称（まん中の点を中心に、180°回した位置へうつす）
  //         'd1' 斜め＼（左上と右下を結ぶ線）・'d2' 斜め／（右上と左下を結ぶ線）で反対の位置へうつす
  //         'fb' 裏表反対（同じ場所の、うら側から同じ枚数の紙を、反対の向きへ折る）
  const MIRRORS = [['lr', '左右', 'まん中の縦線で、左右反対の位置'], ['ud', '上下', 'まん中の横線で、上下反対の位置'],
    ['pt', '点対称', 'まん中の点を中心に、180°回した位置'], ['d1', '斜め＼', '左上と右下を結ぶ斜めの線で、反対の位置'],
    ['d2', '斜め／', '右上と左下を結ぶ斜めの線で、反対の位置'], ['fb', '裏表', '同じ場所の、うら側の紙']];
  const sameLine = (a, b) => [0, 1].every((k) => Math.abs(G.side(a[k], b[0], b[1])) < 1e-3);
  function mirrorFold(path, how) {
    const it = getAt(doc, path), list = getAt(doc, path.slice(0, -1));
    if (!it || !it.line || it.chain || it.clip || it.whole) return null;
    let facets = null;
    try { facets = facetsBefore(path); } catch (e) { return null; }
    if (!facets) return null;
    const out = how === 'fb' ? backFold(facets, it) : mirroredFold(facets, it, how);
    if (!out) return null;
    // もうある折りと重なるなら出さない。同じ線でも、表と裏で別々の紙を折るものは重ならない
    const apart = (x) => (x.kind || 'valley') !== (out.kind || 'valley') && x.pick && out.pick && !x.pick.some((i) => out.pick.includes(i));
    // 2点の間だけの線は、同じ直線の上でも、はなれていれば別の折り
    const d = G.norm(G.sub(out.line[1], out.line[0])), along = (l) => l.map((p) => G.dot(G.sub(p, out.line[0]), d)).sort((x, y) => x - y);
    const off = (x) => { if (!out.span || !x.span) return false; const p = along(out.line), q = along(x.line); return Math.min(p[1], q[1]) - Math.max(p[0], q[0]) < 1e-3; };
    return list.some((x) => x.line && sameLine(out.line, x.line) && !apart(x) && !off(x)) ? null : out;
  }
  // 外わく bb の中で、how の反対側へ点をうつす。うつせなければ null
  function mirrorMap(bb, how) {
    const r12 = (v) => Math.round(v * 1e12) / 1e12;
    const cx = (bb.x0 + bb.x1) / 2, cy = (bb.y0 + bb.y1) / 2;
    // 斜めは、今の形の外わくが正方形のときだけ（長方形では斜めにうつすと形からはみ出る）
    if ((how === 'd1' || how === 'd2') && Math.abs((bb.x1 - bb.x0) - (bb.y1 - bb.y0)) > 1e-6) return null;
    const mir = (p) => how === 'd1' ? [r12(cx + p[1] - cy), r12(cy + p[0] - cx)]
      : how === 'd2' ? [r12(cx - (p[1] - cy)), r12(cy - (p[0] - cx))]
        : [how === 'ud' ? p[0] : r12(bb.x0 + bb.x1 - p[0]), how === 'lr' ? p[1] : r12(bb.y0 + bb.y1 - p[1])];
    return mir;
  }
  function mirroredFold(facets, it, how, bb) {
    const mir = mirrorMap(bb || boxOfState(facets), how);
    if (!mir) return null;
    const line = it.line.map(mir);
    const out = Object.assign(JSON.parse(JSON.stringify(it)), { line });
    if (it.at) out.at = mir(it.at);
    if (it.move) out.move = mir(it.move);
    if (it.align) for (const k of ['from', 'to', 'through']) if (it.align[k]) out.align[k] = Array.isArray(it.align[k][0]) ? it.align[k].map(mir) : mir(it.align[k]);
    const at = out.at || out.move;
    if (it.pick && at) {
      const n = layerCount(facets, at), all = Array.from({ length: n }, (_, i) => i);
      if (!n) delete out.pick;
      else if (n !== layerCount(facets, it.at || it.move)) {
        if (!wholePick(facets, it)) return null;
        out.pick = all;
      } else if (wholePick(facets, it)) {
        // くっついている紙の分かれ方は反対側で違うことがあるので、まとまりごとに選び直す
        const g = O.Engine.pickGroups(facets, line, at) || [all];
        out.pick = [].concat(...g.filter((x) => x.some((i) => it.pick.includes(i)))).sort((a, b) => a - b);
      }
    }
    return out;
  }
  // くっついている紙のまとまりごと選んでいるか。ほかの折りと組み合わせて、まとまりの一部だけを曲げる指定なら false
  // （そのときは、反対側でも同じ番号の層を選ぶ）
  function wholePick(facets, it) {
    const g = O.Engine.pickGroups(facets, it.line, it.at || it.move);
    return !g || g.every((x) => x.every((i) => it.pick.includes(i)) || !x.some((i) => it.pick.includes(i)));
  }
  // 上から何枚かを折る指定のとき、下から同じ枚数を反対の向きへ折るもの。同じ紙にかかってしまうなら null
  function backFold(facets, it) {
    const at = it.at || it.move;
    if (!at || !it.pick || !it.pick.length) return null;
    const n = layerCount(facets, at), back = it.pick.map((i) => n - 1 - i);
    const g = O.Engine.pickGroups(facets, it.line, at);
    if (!g) return null;
    const pick = (wholePick(facets, it) ? [].concat(...g.filter((x) => x.some((i) => back.includes(i)))) : back).sort((a, b) => a - b);
    if (!pick.length || pick.some((i) => it.pick.includes(i))) return null;
    return Object.assign(JSON.parse(JSON.stringify(it)), { pick, kind: it.kind === 'mountain' ? 'valley' : 'mountain' });
  }
  const boxOfState = (st) => G.bbox(st.map((f) => f.pts));
  // ---- 「続けて行う」の中の動きを、まるごと反対側へ ----
  // 紙の形が how でうつしても同じか（角がぜんぶ、うつした先にもある）
  function symmetric(st, how) {
    const mir = mirrorMap(boxOfState(st), how), pts = st.flatMap((f) => f.pts);
    return !!mir && pts.every((p) => { const q = mir(p); return pts.some((r) => G.len(G.sub(q, r)) < 1e-4); });
  }
  // うつすときの外わく。前の動きで形がかたよっていたら、この手順の前の形のまん中を使う
  function boxForPart(path, how) {
    const own = facetsBefore(path);
    if (!own || symmetric(own, how)) return own && boxOfState(own);
    const start = facetsBefore(path.slice(0, 4).concat(0)), turned = getAt(doc, path.slice(0, 4)).slice(0, path[4]).some((x) => x.type === 'flip' || x.type === 'rotate' || x.flipBefore);
    return boxOfState(!turned && symmetric(start, how) ? start : own);
  }
  // 項目の表（SCHEMA）にある点と線を、ぜんぶうつす
  function mapGeom(fields, obj, mir) {
    for (const f of fields) {
      const v = obj[f.k];
      if (!v) continue;
      if (f.t === 'point') obj[f.k] = mir(v);
      else if (f.t === 'line') obj[f.k] = v.map(mir);
      else if (f.t === 'list') v.forEach((x) => mapGeom(f.item, x, mir));
    }
  }
  const nearPt = (a, b) => G.len(G.sub(a, b)) < 1e-3;
  function samePart(a, b) {
    if (a.type !== b.type) return false;
    if (a.folds) {
      const side = (x) => Math.sign(G.side(x.move, a0[0], a0[1]));
      let a0 = null;
      return a.folds.length === b.folds.length && a.folds.every((x) => b.folds.some((y) => {
        if (!x.line || !y.line || !sameLine(x.line, y.line)) return false;
        if ((x.span || y.span) && !x.line.every((p) => y.line.some((q) => nearPt(p, q)))) return false;
        if (a.type === 'crease') return true;
        a0 = x.line;
        return (x.kind || 'valley') === (y.kind || 'valley') && !!x.move && !!y.move && side(x) === side(y);
      }));
    }
    const pts = (x) => { const out = []; mapGeom(partFields(x.type), JSON.parse(JSON.stringify(x)), (p) => { out.push(p); return p; }); return out; };
    const p = pts(a), q = pts(b);
    return p.length === q.length && p.every((u) => q.some((v) => nearPt(u, v)));
  }
  // 動き path を反対側へうつしたもの。つくれなければ null（うら返す・回す、左右対称の動き、もう追加ずみ など）
  function mirrorPart(path, how) {
    const it = getAt(doc, path), list = getAt(doc, path.slice(0, -1));
    if (!it || it.type === 'flip' || it.type === 'rotate' || it.flipBefore || missing(it, partFields(it.type))) return null;
    let out = null;
    try {
      const facets = facetsBefore(path);
      if (!facets) return null;
      out = JSON.parse(JSON.stringify(it));
      delete out.front; delete out.open;
      if (it.folds) {
        if (it.folds.some((x) => x.chain || x.clip || x.whole)) return null;
        const bb = how === 'fb' ? null : boxForPart(path, how);
        out.folds = it.folds.map((x) => (how === 'fb' ? (it.type === 'fold' ? backFold(facets, x) : null) : mirroredFold(facets, x, how, bb)));
        if (out.folds.some((x) => !x)) return null;
      } else {
        const mir = how === 'fb' ? null : mirrorMap(boxForPart(path, how), how);
        if (!mir) return null;
        mapGeom(partFields(it.type), out, mir);
      }
    } catch (e) { return null; }
    if (samePart(out, it)) return null;
    return list.filter((x) => samePart(out, x)).length < list.filter((x) => samePart(it, x)).length ? out : null;
  }
  // 点 at に重なっている紙を上から（折る紙の番号と同じ数え方）。値は、その点が元の紙のどこか
  function layersAtPoint(st, at) {
    const by = new Map();
    for (const f of st) if (contains(f.pts, at)) by.set(f.z, f);
    return [...by.keys()].sort((a, b) => b - a).map((z) => [].concat(...by.get(z).m));
  }
  // うつした動き made を足した、動きの並び。折れなければ null
  // 間の動きで重なりが変わっていれば、同じ紙を選ぶように番号を直す
  // まず最後に足し、折れなければ、もとの動きのすぐあとに足す
  function withMirrorPart(path, made) {
    const list = getAt(doc, path.slice(0, -1)), i = path[path.length - 1];
    const start = facetsBefore(path.slice(0, 4).concat(0)), from = facetsBefore(path);
    const tryAt = (k) => {
      try {
        const part = JSON.parse(JSON.stringify(made)), st = list.slice(0, k).reduce((s, x) => foldOnce(s, clean(x)), start);
        for (const x of part.type === 'fold' || part.type === 'crease' ? part.folds : []) {
          const at = x.at || x.move;
          if (!x.pick || !at) continue;
          const old = layersAtPoint(from, at), now = layersAtPoint(st, at);
          const pick = x.pick.map((n) => now.findIndex((m) => old[n] && m.every((v, j) => Math.abs(v - old[n][j]) < 1e-4)));
          if (pick.includes(-1)) return null;
          x.pick = pick.sort((a, b) => a - b);
        }
        const all = list.slice(0, k).concat(part, list.slice(k));
        all.slice(k).reduce((s, x) => foldOnce(s, clean(x)), st);
        return all;
      } catch (e) { return null; }
    };
    return tryAt(list.length) || (i + 1 < list.length ? tryAt(i + 1) : null);
  }
  function addMirrorPart(path, how) {
    const list = getAt(doc, path.slice(0, -1)), made = mirrorPart(path, how);
    if (made) list.splice(0, list.length, ...(withMirrorPart(path, made) || list.concat(made)));
  }
  function mirrorPartHtml(path) {
    const made = [];
    for (const [how, label, hint] of MIRRORS) {
      const m = mirrorPart(path, how);
      // 袋をつぶす・角を引き出す・2点の間の線を組み合わせた折りなどは、反対側に同じ形がないと折れないので、折れるものだけを出す
      if (m && !made.some((x) => samePart(x.m, m)) && ((m.folds && !m.folds.some((x) => x.span)) || withMirrorPart(path, m))) made.push({ m, how, label, hint });
    }
    return made.length ? `<div class="ef-mirror part">この動きを反対側にも追加：${made.map((x) => `<button title="${x.hint}" data-act="mirrorpart" data-how="${x.how}" data-path="${P(path)}">${x.label}</button>`).join('')}</div>` : '';
  }
  // ---- 同時に折る折りを、ぜんぶまとめて反対側へ（同じ動きの中に足す）。path は folds の場所 ----
  function sameFold(x, y) {
    if (!sameLine(x.line, y.line) || (x.kind || 'valley') !== (y.kind || 'valley') || !!x.span !== !!y.span) return false;
    if (x.span && !x.line.every((p) => y.line.some((q) => nearPt(p, q)))) return false;
    if (x.move && y.move && G.side(x.move, x.line[0], x.line[1]) * G.side(y.move, x.line[0], x.line[1]) < 0) return false;
    return JSON.stringify(x.pick || null) === JSON.stringify(y.pick || null);
  }
  // 足す折りのならび。つくれない・折れない・もうぜんぶある なら null
  function mirrorAll(path, how) {
    const list = getAt(doc, path), own = path.slice(0, -1), owner = getAt(doc, own);
    if (!list || missing(owner, partFields(owner.type)) || list.some((x) => x.chain || x.clip || x.whole)) return null;
    try {
      const facets = facetsBefore(own);
      if (!facets) return null;
      const bb = how === 'fb' ? null : own[3] === 'parts' ? boxForPart(own, how) : boxOfState(facets);
      const made = list.map((x) => (how === 'fb' ? (owner.type === 'fold' ? backFold(facets, x) : null) : mirroredFold(facets, x, how, bb)));
      if (made.some((x) => !x)) return null;
      const add = made.filter((x) => !list.some((y) => sameFold(x, y)));
      if (!add.length) return null;
      const step = clean(Object.assign({}, owner, { folds: list.concat(add) }));
      for (const k of ['flipBefore', 'flipAxis', 'retag', 'front', 'open']) delete step[k];
      foldOnce(facets, step);
      return add;
    } catch (e) { return null; }
  }
  function mirrorAllHtml(path) {
    const made = [];
    for (const [how, label, hint] of MIRRORS) {
      const m = mirrorAll(path, how);
      if (m && !made.some((x) => x.m.length === m.length && m.every((f) => x.m.some((y) => sameFold(f, y))))) made.push({ m, how, label, hint });
    }
    return made.length ? `<div class="ef-mirror all">ぜんぶの折りを反対側にも追加：${made.map((x) => `<button title="${x.hint}" data-act="mirrorall" data-how="${x.how}" data-path="${P(path)}">${x.label}</button>`).join('')}</div>` : '';
  }
  function mirrorHtml(path) {
    const made = {};
    for (const [how] of MIRRORS) made[how] = mirrorFold(path, how);
    // 横・縦の線では、点対称が上下・左右と同じ折りになるので出さない
    if (made.pt && ['lr', 'ud'].some((k) => made[k] && sameLine(made.pt.line, made[k].line))) made.pt = null;
    // 斜めも、ほかのボタンと同じ線になるなら出さない（例：斜めの線に直角な線では、斜め＼と点対称が同じ）
    for (const d of ['d1', 'd2']) if (made[d] && ['lr', 'ud', 'pt', 'd1'].some((k) => k !== d && made[k] && sameLine(made[d].line, made[k].line))) made[d] = null;
    const able = MIRRORS.filter(([how]) => made[how]);
    return able.length ? `<div class="ef-mirror">反対側にも追加：${able.map(([how, label, hint]) => `<button title="${hint}" data-act="mirror" data-how="${how}" data-path="${esc(JSON.stringify(path))}">${label}</button>`).join('')}</div>` : '';
  }
  // 同時に折るほかの折りで紙をしぼっているのに、こちらが未指定だと、こちらだけ上の紙まで折れてしまう。
  // 折り線と点が決まったら、その点の紙ぜんぶを選んでおく
  function matchPick(path) {
    const it = getAt(doc, path), list = getAt(doc, path.slice(0, -1));
    if (!it || !Array.isArray(list) || path[path.length - 2] !== 'folds' || it.pick || it.only || it.span || !it.line || !it.move) return;   // 2点の間の線は、選ばない＝その線でぜんぶの層を曲げる、のまま
    if (!list.some((x) => x !== it && x.pick && x.pick.length)) return;
    try { const n = layerCount(facetsBefore(path), it.at || it.move); if (n) it.pick = Array.from({ length: n }, (_, i) => i); } catch (e) { /* 前の手順が未完成 */ }
  }

  // 続けて行う動きを、同時に動かすチェック。同時に動かせない組み合わせのときは、その理由を出す
  function togetherHtml(obj, p) {
    const cs = res.m && res.m.compiled[p[2]], no = obj.together && cs && cs.apart;
    const note = no === 'type' ? '今は続けて動かしています。同時に動かせるのは「折る」「うら返す」「回す」だけです。'
      : no ? '今は続けて動かしています。この組み合わせを同時に動かすと、紙がちぎれてしまいます。'
        : obj.together && cs && cs.clash ? '同時に動かすと、途中で紙どうしがぶつかって見えることがあります。'
          : '下の動きを、順にではなく同時に行います。できあがる形は変わりません。' + ((obj.parts || []).filter((x) => x.type === 'flip').length > 1 ? '「うら返す」は2回で元の向きにもどるので、うら返さずに動かします。' : '');
    return `<div class="ef"><label class="check"><input type="checkbox" data-path="${P(p)}" data-kind="bool" ${obj.together ? 'checked' : ''}> 同時に動かす</label>
      <small${no ? ' class="ed-err"' : ''}>${note}</small></div>`;
  }

  // ---- 足りない折り線を知らせる ----
  // 選んでいる手順が「2点の間の線」の組み合わせで折れないとき、あと1本足せば折れる線をさがす（画面を止めないように、少しずつ）
  let lack = null;   // { key, path, list }（list が null の間は、さがしている途中）
  function lackPath() {
    const step = doc.model.steps[sel];
    if (!step || res.errStep !== sel || (SCHEMA[step.type] && missing(step, SCHEMA[step.type]))) return null;
    const base = ['model', 'steps', sel];
    if (step.type === 'fold') return base;
    if (step.type !== 'sequence') return null;
    for (let i = 0; i < step.parts.length; i++) {
      const p = base.concat('parts', i);
      try { foldOnce(facetsBefore(p), clean(step.parts[i])); } catch (e) { return step.parts[i].type === 'fold' ? p : null; }
    }
    return null;
  }
  function findLack() {
    const path = lackPath();
    if (!path) { lack = null; return; }
    const key = JSON.stringify([path, doc.model.paper, doc.model.paperPts, doc.model.steps.slice(0, sel + 1).map((s) => Object.assign({}, s, { text: undefined }))]);
    if (lack && lack.key === key) return;
    const me = lack = { key, path, list: null };
    let it = null;
    try { it = O.Suggest.missingFold(facetsBefore(path), clean(getAt(doc, path)).folds); } catch (e) { me.list = []; me.skip = true; return; }
    const run = () => {
      if (lack !== me) return;   // 手順が変わったら、やめる
      const t = Date.now();
      try {
        for (let r = it.next(); ; r = it.next()) {
          if (r.done) { me.list = r.value || []; me.skip = !r.value; break; }
          if (Date.now() - t > 30) { setTimeout(run, 0); return; }
        }
      } catch (e) { me.list = []; me.skip = true; }
      const box = $('#ed-lack');
      if (box) box.innerHTML = TH(lackHtml());
      drawOverlay();
    };
    setTimeout(run, 0);
  }
  function lackHtml() {
    if (!lack || lack.skip) return '';
    if (!lack.list) return '<div class="ef-lack"><small>足りない折り線がないか、さがしています…</small></div>';
    if (!lack.list.length) return '<div class="ef-lack"><small>あと1本足すだけで折れる線は、見つかりませんでした。線の位置と「どの紙を折るか」を見直してください。</small></div>';
    const kind = { valley: '谷折り', mountain: '山折り' };
    return `<div class="ef-lack"><b>折り線が1本足りないようです（図のオレンジの線）</b>
      ${lack.list.slice(0, 4).map((f, i) => `<div>${lack.path[3] === 'parts' ? `<span>動き ${lack.path[4] + 1}</span> ` : ''}<span class="val">${fmtPt(f.line[0])} – ${fmtPt(f.line[1])}</span> <span>${kind[f.kind]}</span> <span>上から${f.pick[0] + 1}枚目</span> <button data-act="lackadd" data-n="${i}">この折りを足す</button></div>`).join('')}</div>`;
  }

  // ---- 手順をまとめる・分ける -------------------------------------------------
  // 2つの手順を「続けて行う」1手にする。描き込みと、前の手順のあとで名前を付け直す手順は、まとめられない
  const canJoin = (a, b) => !!a && !!b && a.type !== 'decorate' && b.type !== 'decorate' && !a.retag;
  function joinSteps(a, b) {
    // 手順を1つの動きの並びにする。先に紙をうら返す手順は、うら返す動きを前に足す（keep なら、まとめた手順のほうに残す）
    const list = (s, keep) => {
      const c = JSON.parse(JSON.stringify(s)), flip = c.flipBefore && !keep ? [{ type: 'flip' }] : [];
      if (flip.length && c.flipAxis) flip[0].axis = c.flipAxis;
      for (const k of ['flipBefore', 'flipAxis', 'text', 'retag']) delete c[k];
      return flip.concat(c.type === 'sequence' ? c.parts || [] : [c]);
    };
    const out = { type: 'sequence', parts: list(a, true).concat(list(b)) };
    if (a.flipBefore) { out.flipBefore = true; if (a.flipAxis) out.flipAxis = a.flipAxis; }
    if (a.text || b.text) out.text = [a, b].map((s) => s.text || O.Engine.autoText(s)).join('');
    if (b.retag) out.retag = b.retag;
    if (a.together || b.together) out.together = true;
    return out;
  }
  // 「続けて行う」手順を、1つずつの手順に分ける
  function splitStep(s) {
    const parts = JSON.parse(JSON.stringify(s.parts || []));
    if (parts.length && s.flipBefore) { parts[0].flipBefore = true; if (s.flipAxis) parts[0].flipAxis = s.flipAxis; }
    if (parts.length && s.retag) parts[parts.length - 1].retag = s.retag;
    return parts;
  }
  function joinHtml() {
    const steps = doc.model.steps, s = steps[sel], b = [];
    if (canJoin(steps[sel - 1], s)) b.push(`<button data-act="join" data-i="${sel - 1}">前の手順とまとめて1手にする（手順 ${sel}・${sel + 1}）</button>`);
    if (canJoin(s, steps[sel + 1])) b.push(`<button data-act="join" data-i="${sel}">次の手順とまとめて1手にする（手順 ${sel + 1}・${sel + 2}）</button>`);
    if (s.type === 'sequence' && (s.parts || []).length > 1) b.push(`<button data-act="split" data-i="${sel}">1つずつの手順に分ける（${s.parts.length} 手順）</button>`);
    return b.length ? `<div class="ef ed-join"><span class="ef-btns">${b.join('')}</span></div>` : '';
  }

  // 時間のかかる絵（紙のえらび方・重なり方）は、formJobs にためて、画面を止めずに少しずつ作る。その間は、その欄に進み具合を % で出す
  let formJobs = [], formTurn = null;
  const waitHtml = (lab, text) => `<div class="ef">${lab}<div class="form-wait"><small>${text} <b class="form-pct">0%</b></small><div class="busy-bar"><i></i></div></div></div>`;
  function renderForm() {
    const me = formTurn = {};
    formJobs = [];
    buildForm();
    const jobs = formJobs, n = jobs.length;
    if (!n) return;
    let k = 0, g = null, part = 0;
    const work = (ms) => {   // ms の間だけ進める。ぜんぶ終わったら true
      const t = performance.now();
      while (k < n) {
        if (!g) g = jobs[k]();
        const r = g.next();
        if (r.done) { k++; g = null; part = 0; } else part = r.value || 0;
        if (k < n && performance.now() - t > ms) return false;
      }
      return true;
    };
    // できあがったら作り直す。文字を入れている途中なら、続きから打てるようにする
    const again = () => {
      const on = document.activeElement, path = on && $('#ed-form').contains(on) && on.dataset.path, pos = path && [on.selectionStart, on.selectionEnd];
      renderForm();
      const el = path && [...document.querySelectorAll('#ed-form [data-path]')].find((x) => x.dataset.path === path && x.tagName === on.tagName);
      if (el) { el.focus({ preventScroll: true }); try { el.setSelectionRange(...pos); } catch (e) { /* 文字の欄ではない */ } }
    };
    if (work(100)) return again();
    const run = () => {
      if (formTurn !== me) return;   // 手順が変わったら、やめる
      if (work(document.hidden ? 800 : 40)) return again();
      const at = (k + part) / n;
      for (const x of document.querySelectorAll('#ed-form .form-wait')) {
        x.querySelector('.form-pct').textContent = Math.floor(at * 100) + '%';
        x.querySelector('i').style.transform = `scaleX(${at})`;
      }
      setTimeout(run, 0);
    };
    setTimeout(run, 20);
  }
  function buildForm() {
    const box = $('#ed-form');
    pickDraws = [];
    if (sel < 0 || sel >= doc.model.steps.length) {
      box.innerHTML = TH('<p class="ed-empty">左の一覧から手順を選ぶと、ここで中身を編集できます。</p>');
      return;
    }
    const step = doc.model.steps[sel];
    const path = ['model', 'steps', sel];
    // 作り直しても、横に並べた折りのスクロール位置はそのまま。折りが増えたら、増えた所まで動かす
    const rows = new Map([...box.querySelectorAll('.ef-row')].map((r) => [r.dataset.row, [r.scrollLeft, r.children.length]]));
    box.innerHTML = TH(`<h3>手順 ${sel + 1}：${esc(typeName(step.type))}</h3>
      <div id="ed-lack">${(findLack(), lackHtml())}</div>
      ${suggestHtml(path)}${fieldsHtml(SCHEMA[step.type] || [], step, path, sel)}${reverseHtml(path)}${layersHtml(step)}${joinHtml()}
      <details class="ef-adv ef-json"><summary>上級：この手順のデータを直接編集</summary>
        <small>エンジンの手順データ（JSON）です。フォームにない指定（chain、clip、zAbove など）もここで書けます。</small>
        <textarea id="ed-json" rows="10" spellcheck="false">${esc(JSON.stringify(step, null, 1))}</textarea>
        <button data-act="json">この内容にする</button><span id="ed-json-msg" class="ed-err"></span>
      </details>
      ${sel < doc.model.steps.length - 1 ? `<button class="ed-delfrom" data-act="delfrom" data-i="${sel}">この手順以降をすべて消す（手順 ${sel + 1}〜${doc.model.steps.length}）</button>` : ''}`);
    for (const r of box.querySelectorAll('.ef-row')) {
      const old = rows.get(r.dataset.row);
      if (old) r.scrollLeft = r.children.length > old[1] ? r.scrollWidth : old[0];
    }
    drawPicks(box);
  }

  function renderMeta() {
    const md = doc.model;
    for (const el of document.querySelectorAll('#ed-meta [data-meta]')) {
      const v = getAt(doc, el.dataset.meta.split('.'));
      if (el.type === 'checkbox') el.checked = !!v; else el.value = v == null ? '' : v;
    }
    $('#ed-paper').innerHTML = TH(Object.entries(PAPERS).map(([k, p]) => `<option value="${k}">${p.label}</option>`).join('') +
      (md.paper === 'custom' ? '<option value="custom">見本と同じ形</option>' : ''));
    $('#ed-paper').value = md.paper;
  }

  // 組み立て直して、画面を作り直す。時間がかかるときは、進み具合を出しながら進める。opts: { label, done, fail }
  function refresh(opts) {
    const o = opts || {};
    syncMarks();
    const [k] = firstMissing();
    O.Busy.run(O.Busy.warm(toModel(k < 0 ? undefined : k)), {
      label: o.label || '折った形を計算しています…', lock: $('#editor'), fail: o.fail,
      wait: () => { formTurn = null; lack = null; },   // 前の形についての、とちゅうの計算はやめる
      done: () => {
        compileDoc();
        renderSteps();
        renderForm();
        renderCanvas();
        saveDraft();
        if (o.done) o.done();
      },
    });
  }

  // ---- 操作 -------------------------------------------------------------------
  function onFormInput(e) {
    const el = e.target;
    if (!el.dataset.path || el.dataset.kind || el.tagName === 'SELECT' || el.dataset.commit) return;
    setAt(doc, JSON.parse(el.dataset.path), el.value);
    compileDoc();
    renderSteps();
    saveDraft();
  }
  function onFormChange(e) {
    const el = e.target;
    if (el.id === 'ed-json') return;
    // 説明文などの文字は入力のたびに反映済み（ここで作り直すと、次に押したボタンが消えてしまう）
    if ((el.tagName === 'TEXTAREA' || el.type === 'text') && !el.dataset.commit) return;
    if (el.dataset.act === 'parttype') {
      const path = JSON.parse(el.dataset.path);
      const fresh = NEW_STEP[el.value]();
      delete fresh.text;
      setAt(doc, path, fresh);
      applySuggestion(path, 0);
      active = null;
      return refresh();
    }
    if (!el.dataset.path) return;
    const path = JSON.parse(el.dataset.path);
    if (el.dataset.act === 'linemode') { startPick(path, el.value); return refresh(); }
    const kind = el.dataset.kind;
    if (kind === 'bool') {
      // うら返すと紙の形が変わるので、自動で入れたままの指定なら入れ直す
      const own = path.slice(0, -1), s = getAt(doc, own);
      const untouched = path[path.length - 1] === 'flipBefore' && AUTO[s.type] &&
        (core(s) === core(NEW_STEP[s.type]()) || suggestions(own).some((x) => core(x) === core(s)));
      setAt(doc, path, el.checked || undefined);
      if (untouched && !applySuggestion(own, 0)) {
        for (const k of CORE[s.type]) delete s[k];
        Object.assign(s, NEW_STEP[s.type]());
      }
      if (!untouched && path[path.length - 1] === 'flipBefore' && s.type === 'reverse' && s.line) applyReverse(own, 0);
    }
    else if (kind === 'num') setAt(doc, path, +el.value);
    else if (kind === 'tag') {
      const cur = (getAt(doc, path) || []).slice();
      const val = el.dataset.tag, i = cur.indexOf(val);
      if (el.checked && i < 0) cur.push(val);
      if (!el.checked && i >= 0) cur.splice(i, 1);
      setAt(doc, path, cur.length ? cur : undefined);
    } else setAt(doc, path, el.value.trim() || undefined);
    // 線の描き込みは、はじめ・おわりから path を作る
    syncMarks();
    refresh();
  }
  function syncMarks() {
    for (const s of doc.model.steps) {
      if (s.type !== 'decorate') continue;
      for (const mk of s.marks || []) {
        if (mk.type === 'path' && mk.from && mk.to) mk.d = `M${r6(mk.from[0])} ${r6(mk.from[1])} L${r6(mk.to[0])} ${r6(mk.to[1])}`;
      }
    }
  }
  function onClick(e) {
    const b = e.target.closest('[data-act]');
    if (!b || b.tagName === 'SELECT') return;
    const act = b.dataset.act;
    const steps = doc.model.steps;
    const i = +b.dataset.i;
    const path = b.dataset.path ? JSON.parse(b.dataset.path) : null;
    switch (act) {
      case 'select': sel = i; active = null; showAfter = false; $('#ed-after').checked = false; break;
      case 'up': [steps[i - 1], steps[i]] = [steps[i], steps[i - 1]]; sel = i - 1; break;
      case 'down': [steps[i + 1], steps[i]] = [steps[i], steps[i + 1]]; sel = i + 1; break;
      case 'dup': steps.splice(i + 1, 0, JSON.parse(JSON.stringify(steps[i]))); sel = i + 1; break;
      case 'del':
        if (!confirm(T(`手順 ${i + 1} を削除しますか？`))) return;
        steps.splice(i, 1); sel = Math.min(sel, steps.length - 1); active = null; break;
      case 'join': steps.splice(i, 2, joinSteps(steps[i], steps[i + 1])); sel = i; active = null; break;   // 手順 i と次の手順
      case 'split': steps.splice(i, 1, ...splitStep(steps[i])); sel = i; active = null; break;
      case 'delfrom':   // 手順 i から最後まで
        if (!confirm(T(`手順 ${i + 1} から手順 ${steps.length} まで（${steps.length - i} 手順）を、すべて削除しますか？\n元には戻せません。`))) return;
        steps.splice(i); sel = steps.length - 1; active = null; break;
      case 'pick':
        if (active && samePath(active.path, path) && active.mode === b.dataset.mode) active = null;
        else startPick(path, b.dataset.mode);
        break;
      case 'clear': setAt(doc, path, undefined); break;
      case 'pickset': {
        setAt(doc, path, b.dataset.pick ? b.dataset.pick.split(',').map(Number) : undefined);
        // 同時に折るほかの折りが未指定なら、そちらも「点の紙だけ」にそろえる
        const folds = path.slice(0, -2);
        if (b.dataset.pick) (getAt(doc, folds) || []).forEach((_, k) => matchPick(folds.concat(k)));
        break;
      }
      case 'pickopen': pickOpen = b.dataset.path; break;
      case 'layers': layersAt = sel; break;
      case 'layerset': { const c = layerList[+b.dataset.n]; if (c && c.front) steps[sel].front = c.front; else delete steps[sel].front; showAfter = true; $('#ed-after').checked = true; break; }
      case 'mirror': { const m = mirrorFold(path, b.dataset.how); if (m) getAt(doc, path.slice(0, -1)).push(m); active = null; break; }
      case 'lackadd': { const f = lack && lack.list && lack.list[+b.dataset.n]; if (f) getAt(doc, lack.path.concat('folds')).push(JSON.parse(JSON.stringify(f))); active = null; break; }
      case 'mirrorall': { const add = mirrorAll(path, b.dataset.how); if (add) getAt(doc, path).push(...add); active = null; break; }
      case 'mirrorpart': addMirrorPart(path, b.dataset.how); active = null; break;
      case 'revnext': applyReverse(path, +b.dataset.n); active = null; break;
      case 'suggest': applySuggestion(path, +b.dataset.n); active = null; break;
      case 'rm': { const list = getAt(doc, path.slice(0, -1)); list.splice(path[path.length - 1], 1); active = null; break; }
      case 'add': {
        const list = getAt(doc, path) || [];
        const kind = b.dataset.new;
        const item = kind === 'fold' ? { kind: 'valley' } : kind === 'part' ? NEW_STEP.fold() : kind === 'dot' ? { type: 'dot', r: 0.02 }
          : kind === 'stroke' ? { type: 'path', width: 2.5 } : {};
        if (kind === 'part') delete item.text;
        list.push(item);
        setAt(doc, path, list);
        if (path[path.length - 1] === 'creases') active = { path: path.concat(list.length - 1, 'line'), mode: 'two', pending: [] };
        break;
      }
      case 'json': {
        try {
          const v = JSON.parse($('#ed-json').value);
          if (!v || !SCHEMA[v.type]) throw new Error('type が正しくありません');
          steps[sel] = v;
          active = null;
        } catch (err) { $('#ed-json-msg').textContent = T('JSON を読めませんでした：' + err.message); return; }
        break;
      }
      default: return;
    }
    e.preventDefault();
    refresh();
  }

  function addStep() {
    const type = $('#ed-add-type').value;
    const s = NEW_STEP[type]();
    const at = sel >= 0 ? sel + 1 : doc.model.steps.length;
    doc.model.steps.splice(at, 0, s);
    sel = at;
    showAfter = false;
    $('#ed-after').checked = false;
    // 自然な初期値が見つかれば入れる。なければ、最初に指定する線をすぐ図で指定できるようにする
    const filled = applySuggestion(['model', 'steps', at], 0);
    const first = filled ? null : type === 'fold' || type === 'crease' ? ['folds', 0, 'line'] : type === 'collapse' ? ['creases', 0, 'line'] : type === 'pull' ? ['pulls', 0, 'at'] : type === 'squash' ? ['to'] : type === 'reverse' ? ['line'] : type === 'petal' ? ['hinge'] : null;
    active = first ? { path: ['model', 'steps', at].concat(first), mode: 'two', pending: [] } : null;
    refresh();
  }

  function onMeta(e) {
    const el = e.target;
    if (!el.dataset.meta) return;
    const path = el.dataset.meta.split('.').map((k) => (/^\d+$/.test(k) ? +k : k));
    let v = el.type === 'checkbox' ? el.checked : el.value;
    if (el.dataset.num) v = +v;
    setAt(doc, path, v);
    if (el.id === 'ed-paper' || el.dataset.meta === 'model.startFace') refresh();
    else saveDraft();
  }

  // ---- 見本・書き出し・読み込み ----------------------------------------------
  function loadSample(id) {
    const src = (O.models || []).find((m) => m.id === id);
    if (!src) return;
    if (doc.model.steps.length && !confirm(T('今の下書きを、見本の作品で置きかえますか？'))) return;
    const m = JSON.parse(JSON.stringify(src));
    doc = newDoc();
    const noText = (o) => { if (Array.isArray(o)) o.forEach(noText); else if (o && typeof o === 'object') { delete o.text; Object.values(o).forEach(noText); } };
    noText(m.steps);
    Object.assign(doc.model, {
      name: T(m.name + '（見本から）'), startFace: m.startFace || 'front', steps: m.steps, paper: 'custom', paperPts: m.paper || PAPERS.square.pts,
    });
    sel = 0; active = null;
    renderMeta();
    refresh();
  }
  function exportJson() {
    const blob = new Blob([JSON.stringify(doc, null, 1)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = (doc.model.name || 'origami') + '.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  // GitHub のプルリクエスト用のファイル（contrib/<作品のid>.json）。中身は投稿で送るデータと同じ形
  // 折れている手順のうち、まだ目印のないものに、合わせる所の目印をつける
  function addMarks() {
    const steps = doc.model.steps, n = res.errStep >= 0 ? res.errStep : steps.length;
    const work = function* () {
      let k = 0;
      for (let i = 0; i < n; i++) {
        yield i / n;
        if (O.Engine.alignOf(steps[i]).spots.length) continue;
        const s = O.Suggest.markStep(res.m.shown[i], clean(steps[i]));
        if (!s) continue;
        const to = steps[i].folds || [steps[i]], from = s.folds || [s];
        to.forEach((f, j) => { if (from[j] && from[j].align) f.align = from[j].align; else delete f.align; });
        k++;
      }
      return k;
    };
    O.Busy.run(work(), { label: '目印をさがしています…', lock: $('#editor'), done: (k) => refresh({
      done: () => { $('#ed-marks-msg').textContent = T(k ? `${k} 手順につけました` : 'つけられる手順はありませんでした'); },
    }) });
  }

  function saveForGitHub() {
    const msg = $('#ed-gh-msg');
    const bad = checkSubmit(true);
    if (bad) { msg.textContent = T(bad); msg.className = 'ed-err'; return; }
    msg.textContent = '';
    const blob = new Blob([JSON.stringify(payload(), null, 1) + '\n'], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'work.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    msg.textContent = T('保存しました。ファイル名を contrib/<作品のid>.json（例：penguin.json）に変えて送ってください。');
    msg.className = 'ed-ok';
  }
  // 下書きをクリップボードへ。clipboard が使えないとき（ファイルを直接開いたときなど）は、選んでコピーする
  async function copyJson() {
    const text = JSON.stringify(doc);
    let ok = false;
    try { await navigator.clipboard.writeText(text); ok = true; } catch (err) {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.readOnly = true;
      ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0;font-size:16px';
      document.body.appendChild(ta);
      ta.select();
      ta.setSelectionRange(0, text.length);
      try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
      ta.remove();
      $('#ed-copy').focus();
    }
    barMsg(ok ? '下書きをコピーしました。' : 'コピーできませんでした。「ファイルに書き出す」を使ってください。', !ok);
  }
  // ボタンの横の知らせ。うまくいったときは少しで消し、だめだったときは長めに残す
  let barTimer = 0;
  function barMsg(text, bad) {
    const msg = $('#ed-copy-msg');
    msg.textContent = T(text);
    msg.className = bad ? 'ed-err' : 'ed-ok';
    clearTimeout(barTimer);
    barTimer = setTimeout(() => { msg.textContent = ''; }, bad ? 12000 : 4000);
  }
  // 文字から下書きを読む。前後に説明文や ``` がついていても、{ から } までを読む
  function parseDraft(text) {
    let d = null;
    try { d = JSON.parse(text); } catch (err) {
      const i = text.indexOf('{'), j = text.lastIndexOf('}');
      if (i < 0 || j < i) throw new Error('作品データではありません');
      try { d = JSON.parse(text.slice(i, j + 1)); } catch (e) { throw new Error('データがこわれているか、途中で切れています。もう一度コピーしてください'); }
    }
    if (d && !d.model && Array.isArray(d.steps)) d = { model: d };
    if (d && !d.model && typeof d.type === 'string') throw new Error('1手ぶんのデータです。手順を選んで「上級：この手順のデータを直接編集」に貼ってください');
    if (!d || !d.model || !Array.isArray(d.model.steps) || !d.model.steps.every((s) => s && typeof s === 'object')) throw new Error('作品データではありません');
    // GitHub 用のファイル（紙の形が点の並び）も読める
    return Array.isArray(d.model.paper) ? Object.assign({}, d.model, { paper: 'custom', paperPts: d.model.paper }) : d.model;
  }
  // 読んだ下書きに入れかえる。表示できないデータなら、元の下書きにもどす
  function useDraft(m, done, fail) {
    const keep = [doc, sel];
    const back = (err) => {
      [doc, sel] = keep;
      renderMeta();
      refresh();
      fail(err);
    };
    try {
      doc = { model: Object.assign(newDoc().model, m) };
      sel = doc.model.steps.length - 1; active = null;
      renderMeta();
      refresh({ label: '下書きを読み込んでいます…', done, fail: back });
    } catch (err) { back(err); }
  }
  function importJson(file) {
    const fr = new FileReader();
    const bad = (err) => alert(T('読み込めませんでした：' + err.message));
    fr.onload = () => {
      let m = null;
      try { m = parseDraft(fr.result); } catch (err) { bad(err); return; }
      useDraft(m, null, bad);
    };
    fr.readAsText(file);
  }
  // クリップボードから。作りかけがあるときは、入れかえる前に確かめる
  function pasteDraft(text) {
    let m = null;
    try {
      if (!text.trim()) throw new Error('クリップボードに文字がありません');
      m = parseDraft(text);
    } catch (err) { barMsg('読み込めませんでした：' + err.message, true); return; }
    if (doc.model.steps.length && !confirm(T(`今の下書き（${doc.model.steps.length} 手順）を消して、貼り付けた下書き（${m.steps.length} 手順）に入れかえますか？`))) return;
    useDraft(m, () => {
      $('#ed-paste-box').hidden = true;
      barMsg('クリップボードの下書きを読み込みました。');
    }, (err) => barMsg('読み込めませんでした：' + err.message, true));
  }
  async function pasteJson() {
    let text = null;
    try { text = await navigator.clipboard.readText(); } catch (err) { /* 許可されない・使えないブラウザ */ }
    if (text != null) { pasteDraft(text); return; }
    // 直接は読めないので、貼り付ける欄を出す
    $('#ed-copy-msg').textContent = '';
    $('#ed-paste-box').hidden = false;
    $('#ed-paste-text').value = '';
    $('#ed-paste-text').focus();
  }

  // ---- プレビュー・投稿 ------------------------------------------------------
  function preview() {
    const msg = $('#ed-preview-msg');
    if (res.errStep >= 0) { msg.textContent = T(`手順 ${res.errStep + 1} がまだ折れません。直してからプレビューしてください。`); return; }
    if (!doc.model.steps.length) { msg.textContent = T('手順を1つ以上作ってください。'); return; }
    O.Viewer.open(toModel(), {
      lock: $('#editor'),
      done: () => {
        msg.textContent = '';
        $('#viewer').hidden = false;
        $('#viewer').scrollIntoView({ behavior: 'smooth', block: 'start' });
      },
      fail: (err) => { msg.textContent = T('プレビューできませんでした：' + err.message); },
    });
  }

  // 投稿するデータ（管理ページ・取り込みツールもこの形を読む）
  function payload() {
    const md = toModel();
    const author = (doc.model.author || '').trim();
    return { model: Object.assign({ name: doc.model.name.trim() }, author ? { author } : {}, { startFace: md.startFace, paper: md.paper, steps: md.steps }) };
  }
  function checkSubmit(noAgree) {
    if (!doc.model.name.trim()) return '作品名を入れてください。';
    if (/[<>&"'`]/.test(doc.model.name)) return '作品名に < > & " \' ` は使えません。';
    if (/[<>&"'`]/.test(doc.model.author || '')) return '投稿者の名前に < > & " \' ` は使えません。';
    if (!doc.model.steps.length) return '手順を1つ以上作ってください。';
    if (res.errStep >= 0) return `手順 ${res.errStep + 1} を直してください：${res.err}`;
    if (!noAgree && !$('#ed-agree').checked) return '投稿の決まりに同意してください。';
    return null;
  }
  let turnstileId = null;
  async function submit() {
    const msg = $('#ed-submit-msg');
    const bad = checkSubmit();
    if (bad) { msg.textContent = T(bad); msg.className = 'ed-err'; return; }
    const body = Object.assign(payload(), { agree: true });
    if (window.turnstile && turnstileId != null) {
      body.turnstileToken = window.turnstile.getResponse(turnstileId);
      if (!body.turnstileToken) { msg.textContent = T('ロボットでないことの確認が終わるまでお待ちください。'); msg.className = 'ed-err'; return; }
    }
    const btn = $('#ed-submit');
    btn.disabled = true;
    msg.textContent = T('送信しています…');
    msg.className = '';
    try {
      const r = await fetch('/api/submit', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.ok) throw new Error(j.error || `送信できませんでした（${r.status}）`);
      msg.textContent = T(`投稿を受け付けました（受付番号 ${j.id}）。管理者が確認してから掲載します。ありがとうございました！`);
      msg.className = 'ed-ok';
    } catch (err) {
      msg.textContent = T(err.message) + (location.protocol === 'file:' ? T('（ファイルを直接開いているときは送信できません）') : '');
      msg.className = 'ed-err';
      btn.disabled = false;
    }
    if (window.turnstile && turnstileId != null) window.turnstile.reset(turnstileId);
  }
  function setupTurnstile() {
    const box = $('#ed-turnstile');
    if (!box || !box.dataset.sitekey) return;
    window.onTurnstileLoad = () => { turnstileId = window.turnstile.render(box, { sitekey: box.dataset.sitekey }); };
    const s = document.createElement('script');
    s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?onload=onTurnstileLoad&render=explicit';
    s.async = true;
    document.head.appendChild(s);
  }

  // ---- 初期化 -------------------------------------------------------------------
  function init() {
    if (!$('#editor')) return;
    renderer = new O.Renderer($('#ed-canvas'), { pad: 0.12 });
    $('#ed-add-type').innerHTML = TH(Object.entries(TYPES).map(([k, v]) => `<option value="${k}">${v}</option>`).join(''));
    $('#ed-sample').innerHTML = TH('<option value="">見本の作品から始める…</option>' +
      (O.models || []).map((m) => `<option value="${m.id}">${esc(m.name)}</option>`).join(''));
    $('#ed-add').addEventListener('click', addStep);
    $('#ed-marks').addEventListener('click', addMarks);
    $('#ed-sample').addEventListener('change', (e) => { loadSample(e.target.value); e.target.value = ''; });
    $('#ed-new').addEventListener('click', () => {
      if (!confirm(T('今の下書きを消して、新しく作りはじめますか？'))) return;
      doc = newDoc(); sel = -1; active = null; renderMeta(); refresh();
    });
    $('#ed-copy').addEventListener('click', copyJson);
    $('#ed-export').addEventListener('click', exportJson);
    $('#ed-paste').addEventListener('click', pasteJson);
    $('#ed-paste-text').addEventListener('paste', (e) => {
      const text = e.clipboardData && e.clipboardData.getData('text');
      if (text) { e.preventDefault(); pasteDraft(text); }
    });
    $('#ed-paste-ok').addEventListener('click', () => pasteDraft($('#ed-paste-text').value));
    $('#ed-paste-no').addEventListener('click', () => { $('#ed-paste-box').hidden = true; $('#ed-paste').focus(); });
    $('#ed-gh-save').addEventListener('click', saveForGitHub);
    $('#ed-import').addEventListener('change', (e) => { if (e.target.files[0]) importJson(e.target.files[0]); e.target.value = ''; });
    $('#ed-grid').addEventListener('change', (e) => { gridDiv = +e.target.value; renderCanvas(); });
    $('#ed-after').addEventListener('change', (e) => { showAfter = e.target.checked; active = null; renderForm(); renderCanvas(); });
    $('#ed-preview').addEventListener('click', preview);
    $('#ed-submit').addEventListener('click', submit);
    const meta = $('#ed-meta');
    meta.addEventListener('input', onMeta);
    meta.addEventListener('change', onMeta);
    meta.addEventListener('click', onClick);
    const form = $('#ed-form');
    form.addEventListener('input', onFormInput);
    form.addEventListener('change', onFormChange);
    form.addEventListener('click', onClick);
    // 項目にマウスを乗せると、その点・線を図で目立たせる（いちばん内側の項目）
    form.addEventListener('mouseover', (e) => {
      const el = e.target.closest('[data-hl]');
      const p = el ? JSON.parse(el.dataset.hl) : null;
      if (samePath(p, hl) || (!p && !hl)) return;
      for (const x of form.querySelectorAll('.hl')) x.classList.remove('hl');
      if (el) el.classList.add('hl');
      hl = p; drawOverlay();
    });
    form.addEventListener('mouseleave', () => {
      for (const x of form.querySelectorAll('.hl')) x.classList.remove('hl');
      if (hl) { hl = null; drawOverlay(); }
    });
    $('#ed-steps').addEventListener('click', onClick);
    const over = $('#ed-over');
    over.addEventListener('pointermove', onCanvasMove);
    over.addEventListener('pointerleave', () => { hover = null; if (active) drawOverlay(); });
    over.addEventListener('click', onCanvasClick);
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && active) { active = null; hover = null; renderForm(); drawOverlay(); } });
    setupTurnstile();
    renderMeta();
    refresh();
  }

  O.Editor = { mirrorAllFrom: (d, path, how) => { const keep = [doc, res, sel]; doc = d; try { compileDoc(); const html = mirrorAllHtml(path), add = how && mirrorAll(path, how); if (add) getAt(doc, path).push(...add); compileDoc(); return { html, err: res.err }; } finally { [doc, res, sel] = keep; } }, mirrorPartFrom: (d, i, k, how) => { const keep = [doc, res, sel]; doc = d; try { compileDoc(); const p = ['model', 'steps', i, 'parts', k]; const html = mirrorPartHtml(p); if (how) addMirrorPart(p, how); compileDoc(); return { html, err: res.err }; } finally { [doc, res, sel] = keep; } }, PAPERS, SCHEMA, clean, missing, canJoin, joinSteps, splitStep, toModelFrom: (d, n) => { const keep = doc; doc = d; try { return toModel(n); } finally { doc = keep; } } };
  document.addEventListener('DOMContentLoaded', init);
})(window.Origami = window.Origami || {});

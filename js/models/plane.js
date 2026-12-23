// 紙飛行機（へそ飛行機ではない、いちばん基本のやり方）
(function (O) {
  const W = 0.7;          // 紙の横幅（縦は 1）
  const C = W / 2;        // 中心線 x
  // 2回目の折り：斜めの辺を中心線へ（22.5°）
  const t = Math.tan(Math.PI / 8);
  const y2 = C / t;       // 左右の辺と交わる高さ
  // 翼を作る折り線（L は左半分、R は右半分の、元の紙の位置での線）。機首の先端 (C, 0) を通る
  const wingL = [[C, 0], [C - 0.1, 1]];
  const wingR = [[C, 0], [C + 0.1, 1]];
  const X = [[C, 0], [C, 1]];
  // 翼を開く：左右の翼の折り線が、まん中の線にぴったり重なるように開く。
  // 上から見ると、胴体は翼の下にかくれる（完成したら立体で見せる → finish3d）。
  //   右半分：翼の線で折り返して元の向きに → 翼の線がまん中に来るよう回す
  //   左半分：まん中の線・翼の線で折り返して元の向きに → 同じように回す
  //   最後にまん中の線で左右を入れかえて、下からではなく上から見た向きにする（翼の上面は青い面）
  const tilt = (Math.atan(0.1) * 180) / Math.PI;
  const rotR = { c: wingR[0], deg: tilt };
  const rotL = { c: wingL[0], deg: -tilt };
  const open = [
    { line: wingR, whole: true, chain: [rotR, X], only: ['R&wing'], z: 50, noGuide: true },
    { line: wingR, whole: true, chain: [rotR, X], only: ['R'], except: ['wing'], z: 10, noGuide: true },
    { line: X, whole: true, chain: [wingL, rotL, X], only: ['L&wing'], z: 50, noGuide: true },
    { line: X, whole: true, chain: [wingL, rotL, X], only: ['L'], except: ['wing'], z: 10, noGuide: true },
  ];

  (O.models = O.models || []).push({
    id: 'plane',
    name: '紙飛行機',
    level: 1,
    color: '#3d8bd9',
    description: 'まずはこれ。よく飛ぶ、いちばん定番の紙飛行機。',
    finishText: '紙飛行機のできあがり！ 翼の下にぶら下がっている胴体を持って、まっすぐ前に投げてみましょう。',
    // 完成形を立体で見せる：まん中の線を背に、翼は少し上へ、胴体（翼以外）は真下へぶら下げる。
    // 胴体の左右は下のふち（最初の折り目）でつながっているので、ぴったり重ねる（90°）
    finish3d: { axis: C, hang: (f) => !f.tags.includes('wing'), hangDeg: 90, dihedral: 6 },
    startFace: 'back', // 白い面を上にして始める
    paper: [[0, 0], [W, 0], [W, 1], [0, 1]],
    steps: [
      {
        type: 'crease',
        text: '白い面を上にして置きます。紙をたてに半分に折って、折りすじをつけたら元にもどします。',
        folds: [{ line: [[C, 0], [C, 1]], move: [0, 0.5], tagSides: { L: [0, 0.5], R: [W, 0.5] } }],
      },
      {
        type: 'fold',
        text: '上の左右の角を、まん中の折りすじに合わせて三角に折ります。',
        folds: [
          { line: [[C, 0], [0, C]], move: [0, 0] },
          { line: [[C, 0], [W, C]], move: [W, 0] },
        ],
      },
      {
        type: 'fold',
        text: 'ななめのふちを、もう一度まん中の線に合わせて折ります。先がとがります。',
        folds: [
          { line: [[C, 0], [0, y2]], move: [0.02, C * 0.9] },
          { line: [[C, 0], [W, y2]], move: [W - 0.02, C * 0.9] },
        ],
      },
      {
        type: 'fold',
        flipBefore: true, flipAxis: C, // 前の手順のあと、紙をうら返してから表示する
        text: '紙をうら返しました。まん中の線で、右側を左側に重ねるように半分に折ります。',
        folds: [{ line: X, move: [W - 0.05, 0.9] }],
      },
      {
        type: 'fold',
        text: '手前の1枚を、図の線で折って翼を作ります。',
        folds: [{ line: wingL, move: [0.05, 0.9], only: ['L'], tag: 'wing' }],
      },
      {
        type: 'fold',
        flipBefore: true, flipAxis: C,
        text: 'うら返しました。反対側も同じように折って翼を作ります。',
        folds: [{ line: wingR, move: [W - 0.05, 0.9], only: ['R'], tag: 'wing' }],
      },
      {
        type: 'fold',
        text: '翼を左右に開いて、形をととのえます。',
        morph: true,
        folds: open,
      },
    ],
  });
})(window.Origami = window.Origami || {});

// 合わせる所の目印（tools/add-marks.js で自動。[手順, 折り, もと, 先]、番号は 0 から）
(function (O) {
  const m = O.models.find((x) => x.id === 'plane');
  [
    [0,0,[[0,1],[0,0]],[[0.7,0],[0.7,1]]],
    [1,0,[[0,0],[0.35,0]],[[0.35,0],[0.35,1]]],
    [1,1,[[0.35,0],[0.7,0]],[[0.35,0],[0.35,1]]],
    [2,0,[[0.35,0],[0,0.35]],[[0.35,0],[0.35,1]]],
    [2,1,[[0.7,0.35],[0.35,0]],[[0.35,0],[0.35,1]]],
    [3,0,[0.7,0.844974746831],[0,0.844974746831]],
    [5,0,[0.7,0.844974746831],[0.174252425115,0.897549504319]],
  ].forEach(([i, k, from, to]) => {
    const s = m.steps[i] = Object.assign({}, m.steps[i]);
    if (s.folds) s.folds = s.folds.map((f, j) => (j === k ? Object.assign({}, f, { align: { from, to } }) : f));
    else s.align = [{ from, to }];
  });
})(window.Origami);

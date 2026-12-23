// ねこの顔
(function (O) {
  // 紙は角を上にしたひし形で置く
  (O.models = O.models || []).push({
    id: 'cat',
    name: 'ねこの顔',
    level: 1,
    color: '#e08a2e',
    description: '耳がぴんと立った、かんたんなねこの顔。',
    finishText: 'ねこの顔のできあがり！ 目やひげを描いて、好きな表情にしましょう。',
    startFace: 'back', // 白い面を上にして始める
    paper: [[0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5]],
    steps: [
      {
        type: 'fold',
        text: '白い面を上にして、下の角を上の角に合わせて三角に折ります。',
        folds: [{ line: [[0, 0.5], [1, 0.5]], move: [0.5, 1] }],
      },
      {
        type: 'fold',
        text: '左右の角を、図の線で上に折り上げて耳を作ります。',
        folds: [
          { line: [[0.36, 0.5], [0.09, 0.344]], move: [0.02, 0.5], tag: 'ear' },
          { line: [[0.64, 0.5], [0.91, 0.344]], move: [0.98, 0.5], tag: 'ear' },
        ],
      },
      {
        type: 'fold',
        text: '上の角を、うしろへ山折りにして頭を平らにします。',
        folds: [{ line: [[0, 0.24], [1, 0.24]], move: [0.5, 0.02], except: ['ear'], kind: 'mountain' }],
      },
      {
        type: 'decorate',
        text: '目と鼻とひげを描いたら、できあがり！',
        marks: [
          { type: 'dot', at: [0.42, 0.35], r: 0.02 },
          { type: 'dot', at: [0.58, 0.35], r: 0.02 },
          { type: 'dot', at: [0.5, 0.41], r: 0.016, color: '#c2410c' },
          { type: 'path', d: 'M0.46 0.43 Q0.5 0.46 0.5 0.42 Q0.5 0.46 0.54 0.43' },
          { type: 'path', d: 'M0.4 0.4 L0.29 0.38 M0.4 0.42 L0.29 0.43 M0.6 0.4 L0.71 0.38 M0.6 0.42 L0.71 0.43', width: 1.5 },
        ],
      },
    ],
  });
})(window.Origami = window.Origami || {});

// 合わせる所の目印（tools/add-marks.js で自動。[手順, 折り, もと, 先]、番号は 0 から）
(function (O) {
  const m = O.models.find((x) => x.id === 'cat');
  [
    [0,0,[0.5,1],[0.5,0]],
  ].forEach(([i, k, from, to]) => {
    const s = m.steps[i] = Object.assign({}, m.steps[i]);
    if (s.folds) s.folds = s.folds.map((f, j) => (j === k ? Object.assign({}, f, { align: { from, to } }) : f));
    else s.align = [{ from, to }];
  });
})(window.Origami);

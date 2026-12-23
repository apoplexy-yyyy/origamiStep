// チューリップ
(function (O) {
  // 紙は角を上にしたひし形で置く
  (O.models = O.models || []).push({
    id: 'tulip',
    name: 'チューリップ',
    level: 1,
    color: '#e5484d',
    description: '3手で折れる、春らしいチューリップの花。',
    finishText: 'チューリップのできあがり！ 緑の紙で葉とくきを折って、画用紙にはってもすてきです。',
    startFace: 'back', // 白い面を上にして始める
    paper: [[0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5]],
    steps: [
      {
        type: 'fold',
        text: '白い面を上にして、上の角を下の角に合わせて三角に折ります。',
        folds: [{ line: [[0, 0.5], [1, 0.5]], move: [0.5, 0] }],
      },
      {
        type: 'fold',
        text: '左右の角を、下の角から斜め上へ折り上げて、花びらを作ります。',
        folds: [
          { line: [[0.5, 1], [0.25, 0.5]], move: [0.02, 0.5], tag: 'petalL' },
          { line: [[0.5, 1], [0.75, 0.5]], move: [0.98, 0.5], tag: 'petalR' },
        ],
      },
      {
        type: 'fold',
        text: '左右のとがった角を、うしろへ少し山折りにして形をととのえます。',
        folds: [
          { line: [[0.3, 0], [0.3, 1]], move: [0.27, 0.55], kind: 'mountain' },
          { line: [[0.7, 0], [0.7, 1]], move: [0.73, 0.55], kind: 'mountain' },
        ],
      },
    ],
  });
})(window.Origami = window.Origami || {});

// 合わせる所の目印（tools/add-marks.js で自動。[手順, 折り, もと, 先]、番号は 0 から）
(function (O) {
  const m = O.models.find((x) => x.id === 'tulip');
  [
    [0,0,[0.5,0],[0.5,1]],
  ].forEach(([i, k, from, to]) => {
    const s = m.steps[i] = Object.assign({}, m.steps[i]);
    if (s.folds) s.folds = s.folds.map((f, j) => (j === k ? Object.assign({}, f, { align: { from, to } }) : f));
    else s.align = [{ from, to }];
  });
})(window.Origami);

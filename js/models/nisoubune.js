// にそうぶね
// 左右と上下のふちをまん中へ折り、四つの角を引き出して、うしろへ半分に折る
(function (O) {
  (O.models = O.models || []).push({
    id: 'nisoubune',
    name: 'にそうぶね',
    level: 2,
    color: '#2f8f9d',
    description: '四つの角を引き出して、2そうの舟が並んだ形にする伝承折り紙。',
    finishText: 'にそうぶねのできあがり！ 下のほうを少し開くと、2そうの舟が並びます。',
    startFace: 'back', // 白い面を上にして始める
    paper: [[0, 0], [1, 0], [1, 1], [0, 1]],
    steps: [
      {
        type: 'crease',
        text: '白い面を上にして、たて半分・よこ半分に折って戻し、まん中に十字の折りすじをつけます。',
        folds: [
          { kind: 'valley', line: [[0.5, 1], [0.5, 0]], move: [1, 0.5] },
          { kind: 'valley', line: [[0, 0.5], [1, 0.5]], move: [0.5, 1] },
        ],
      },
      {
        type: 'fold',
        text: '左右のふちを、まん中のたての線に合わせて折ります。',
        folds: [
          { kind: 'valley', line: [[0.75, 1], [0.75, 0]], move: [1, 0.5] },
          { kind: 'valley', line: [[0.25, 1], [0.25, 0]], move: [0, 0.5] },
        ],
      },
      {
        type: 'fold',
        text: '上と下のふちを、まん中のよこの線に合わせて折ります。',
        folds: [
          { kind: 'valley', line: [[0.25, 0.75], [0.75, 0.75]], move: [0.625, 1] },
          { kind: 'valley', line: [[1.125, 0.25], [0.125, 0.25]], move: [0.625, 0] },
        ],
      },
      {
        type: 'pull',
        text: '下の段の中にかくれている左右の角をつまんで、外へ引き出します。舟の先になります。',
        pulls: [
          { at: [0.25, 0.75] },
          { at: [0.75, 0.75] },
        ],
      },
      {
        type: 'pull',
        text: '上の段も同じように、中の角を左右へ引き出します。',
        pulls: [
          { at: [0.25, 0.25] },
          { at: [0.75, 0.25] },
        ],
      },
      {
        type: 'fold',
        text: 'まん中のよこの線で、上半分をうしろへ折ります（山折り）。',
        folds: [
          { kind: 'mountain', line: [[0, 0.5], [1, 0.5]], move: [0.5, 0.3125] },
        ],
      },
    ],
  });
})(window.Origami = window.Origami || {});

// 合わせる所の目印（tools/add-marks.js で自動。[手順, 折り, もと, 先]、番号は 0 から）
(function (O) {
  const m = O.models.find((x) => x.id === 'nisoubune');
  [
    [0,0,[[1,0],[1,1]],[[0,1],[0,0]]],
    [0,1,[[1,1],[0,1]],[[0,0],[1,0]]],
    [1,0,[[1,0],[1,1]],[[0.5,1],[0.5,0]]],
    [1,1,[[0,1],[0,0]],[[0.5,1],[0.5,0]]],
    [2,0,[[0.25,1],[0.75,1]],[[0.75,0.5],[0.25,0.5]]],
    [2,1,[[0.75,0],[0.25,0]],[[0.75,0.5],[0.25,0.5]]],
    [5,0,[0.25,0.25],[0.25,0.75]],
  ].forEach(([i, k, from, to]) => {
    const s = m.steps[i] = Object.assign({}, m.steps[i]);
    if (s.folds) s.folds = s.folds.map((f, j) => (j === k ? Object.assign({}, f, { align: { from, to } }) : f));
    else s.align = [{ from, to }];
  });
})(window.Origami);

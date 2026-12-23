// かぶと
(function (O) {
  // 紙は角を上にしたひし形で置く
  (O.models = O.models || []).push({
    id: 'kabuto',
    name: 'かぶと',
    level: 2,
    color: '#2f7d5b',
    description: 'こどもの日の定番。大きな紙で折ればかぶれます。',
    finishText: 'かぶとのできあがり！ 新聞紙など大きな紙で折ると、頭にかぶれます。',
    startFace: 'back', // 白い面を上にして始める
    paper: [[0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5]],
    steps: [
      {
        type: 'fold',
        text: '白い面を上にして、上の角を下の角に合わせて三角に折ります。',
        folds: [{ line: [[0, 0.5], [1, 0.5]], move: [0.5, 0], tag: 'front' }],
      },
      {
        type: 'fold',
        text: '左右の角を、下の角に合わせて折ります。',
        folds: [
          { line: [[0.5, 0.5], [1, 1]], move: [1, 0.5], tag: 'flapR' },
          { line: [[0.5, 0.5], [0, 1]], move: [0, 0.5], tag: 'flapL' },
        ],
      },
      {
        type: 'fold',
        text: '今折った2つの角を、上の角に合わせて折り上げます。',
        folds: [
          { line: [[0.5, 0.75], [0.75, 0.75]], move: [0.55, 0.95], only: ['flapR'], tag: 'hornR' },
          { line: [[0.25, 0.75], [0.5, 0.75]], move: [0.45, 0.95], only: ['flapL'], tag: 'hornL' },
        ],
      },
      {
        type: 'fold',
        text: '上の角を、ななめ外側に向けて折ります。これが「くわがた」になります。',
        folds: [
          { line: [[0.5, 0.72], [0.62, 0.52]], move: [0.52, 0.52], only: ['hornR'] },
          { line: [[0.5, 0.72], [0.38, 0.52]], move: [0.48, 0.52], only: ['hornL'] },
        ],
      },
      {
        type: 'fold',
        text: '下の角の手前の1枚を、図の線で折り上げます。角の先が、上の三角のまん中あたりまで届くように、深めに折ります。',
        folds: [{ line: [[0, 0.8125], [1, 0.8125]], move: [0.5, 1], only: ['front'], except: ['flapR', 'flapL'] }],
      },
      {
        type: 'fold',
        text: '下に残った細い帯を、左右の角を結ぶ線でもう一度折り上げます。かぶとの「ふち」ができ、その上に小さな三角が飛び出します。',
        folds: [{ line: [[0, 0.75], [1, 0.75]], move: [0.5, 0.78], only: ['front'], except: ['flapR', 'flapL'] }],
      },
      {
        type: 'fold',
        text: '残ったうしろの1枚を、うしろへ山折りにして内側に入れます。',
        folds: [{ line: [[0, 0.75], [1, 0.75]], move: [0.5, 1], except: ['front', 'flapR', 'flapL'], kind: 'mountain' }],
      },
    ],
  });
})(window.Origami = window.Origami || {});

// 合わせる所の目印（tools/add-marks.js で自動。[手順, 折り, もと, 先]、番号は 0 から）
(function (O) {
  const m = O.models.find((x) => x.id === 'kabuto');
  [
    [0,0,[0.5,0],[0.5,1]],
    [1,0,[1,0.5],[0.5,1]],
    [1,1,[0,0.5],[0.5,1]],
  ].forEach(([i, k, from, to]) => {
    const s = m.steps[i] = Object.assign({}, m.steps[i]);
    if (s.folds) s.folds = s.folds.map((f, j) => (j === k ? Object.assign({}, f, { align: { from, to } }) : f));
    else s.align = [{ from, to }];
  });
})(window.Origami);

// いぬの顔
(function (O) {
  (O.models = O.models || []).push({
    id: 'dog',
    name: 'いぬの顔',
    level: 1,
    color: '#c98a4b',
    description: '小さな子どもでも折れる、かんたんでかわいい作品。',
    finishText: 'いぬの顔のできあがり！ ペンで目や口を描いて、自分だけのいぬにしましょう。',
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
        text: '左右の角を、図の線で下に折って耳を作ります。',
        folds: [
          { line: [[0.3, 0.5], [0.1, 0.6]], move: [0.02, 0.51], tag: 'ear' },
          { line: [[0.7, 0.5], [0.9, 0.6]], move: [0.98, 0.51], tag: 'ear' },
        ],
      },
      {
        type: 'fold',
        text: '下の角を、うしろへ少し山折りにして、あごを作ります。',
        folds: [{ line: [[0, 0.88], [1, 0.88]], move: [0.5, 0.99], kind: 'mountain' }],
      },
      {
        type: 'fold',
        text: '上のふちも、うしろへ少し山折りにして頭を丸くします。',
        folds: [{ line: [[0, 0.535], [1, 0.535]], move: [0.5, 0.51], kind: 'mountain' }], // 耳の上の部分も一緒に折る
      },
      {
        type: 'decorate',
        text: '目と鼻を描いたら、できあがり！',
        marks: [
          { type: 'dot', at: [0.4, 0.66], r: 0.022 },
          { type: 'dot', at: [0.6, 0.66], r: 0.022 },
          { type: 'dot', at: [0.5, 0.79], r: 0.03 },
          { type: 'path', d: 'M0.45 0.82 Q0.5 0.86 0.5 0.82 Q0.5 0.86 0.55 0.82' },
        ],
      },
    ],
  });
})(window.Origami = window.Origami || {});

// 合わせる所の目印（tools/add-marks.js で自動。[手順, 折り, もと, 先]、番号は 0 から）
(function (O) {
  const m = O.models.find((x) => x.id === 'dog');
  [
    [0,0,[0.5,0],[0.5,1]],
  ].forEach(([i, k, from, to]) => {
    const s = m.steps[i] = Object.assign({}, m.steps[i]);
    if (s.folds) s.folds = s.folds.map((f, j) => (j === k ? Object.assign({}, f, { align: { from, to } }) : f));
    else s.align = [{ from, to }];
  });
})(window.Origami);

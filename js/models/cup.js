// コップ
(function (O) {
  // 紙は角を上にしたひし形で置く。三角に折ったあと、右の角を左のふちへ、ふたの上のふちが水平になる位置に折る
  const s = 1 / (2 + Math.SQRT2);         // 折り線が右のふちと交わる点 (1-s, yTop)、下のふちと交わる点 (2s, 0.5)
  const yTop = 0.5 - s;                    // 折った角の先の高さ（コップの口の高さ）
  (O.models = O.models || []).push({
    id: 'cup',
    name: 'コップ',
    level: 2,
    color: '#3aa6a0',
    description: '本当に水が入る、昔からある折り紙のコップ。',
    finishText: 'コップのできあがり！ 口を指で広げると、ポケットのようにものを入れられます。',
    startFace: 'back', // 白い面を上にして始める
    paper: [[0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5]],
    steps: [
      {
        type: 'fold',
        text: '白い面を上にして、下の角を上の角に合わせて三角に折ります。',
        folds: [{ line: [[0, 0.5], [1, 0.5]], move: [0.5, 1], tag: 'front' }],
      },
      {
        type: 'fold',
        text: '右の角を、左のふちに合わせて折ります。折った角の上のふちが、下のふちと平行になるようにします。',
        folds: [{ line: [[1 - s, yTop], [2 * s, 0.5]], move: [0.98, 0.5], tag: 'flapR' }],
      },
      {
        type: 'fold',
        text: '左の角も同じように、右のふちに合わせて折ります。',
        folds: [{ line: [[s, yTop], [1 - 2 * s, 0.5]], move: [0.02, 0.5], tag: 'flapL' }],
      },
      {
        type: 'fold',
        text: '上の角の手前の1枚を折り下げて、手前のポケット（折った角のすき間）に差しこみます。',
        folds: [{ line: [[0, yTop], [1, yTop]], move: [0.5, 0.02], only: ['front'], except: ['flapR', 'flapL'], zBelow: 'flapR' }],
      },
      {
        type: 'fold',
        text: '残ったうしろの1枚を、うしろへ山折りにして、うしろのポケットに差しこみます。',
        folds: [{ line: [[0, yTop], [1, yTop]], move: [0.5, 0.02], except: ['front', 'flapR', 'flapL'], kind: 'mountain' }],
      },
    ],
  });
})(window.Origami = window.Origami || {});

// 合わせる所の目印（tools/add-marks.js で自動。[手順, 折り, もと, 先]、番号は 0 から）
(function (O) {
  const m = O.models.find((x) => x.id === 'cup');
  [
    [0,0,[0.5,1],[0.5,0]],
    [2,0,[[0.292893218813,0.207106781187],[0,0.5]],[[0.707106781187,0.207106781187],[0.292893218813,0.207106781187]]],
    [3,0,[[0.707092639051,0.207092639051],[0.5,0]],[[0.414213562373,0.5],[0.707106781187,0.207106781187]]],
    [4,0,[[0.5,0],[0.707092639051,0.207092639051]],[[0.414213562373,0.5],[0.707106781187,0.207106781187]]],
  ].forEach(([i, k, from, to]) => {
    const s = m.steps[i] = Object.assign({}, m.steps[i]);
    if (s.folds) s.folds = s.folds.map((f, j) => (j === k ? Object.assign({}, f, { align: { from, to } }) : f));
    else s.align = [{ from, to }];
  });
})(window.Origami);

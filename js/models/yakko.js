// やっこさん
// ざぶとん折り（四隅を中心へ）を、裏返しながら3回 → 裏返すと4つの四角い袋 → 左右と下の袋を開いて長方形につぶす
// 紙は四角のまま置く（0..1）。中心 C = (0.5, 0.5)
(function (O) {
  const C = [0.5, 0.5];
  // 3回目のざぶとん折りのあとのひし形：上 T, 右 R, 下 B, 左 L と、ふちのまん中 M
  const T = [0.5, 0.25], R = [0.75, 0.5], B = [0.5, 0.75], L = [0.25, 0.5];
  const M_TR = [0.625, 0.375], M_BR = [0.625, 0.625], M_BL = [0.375, 0.625], M_TL = [0.375, 0.375];

  // 四角（ふちが縦横）の四隅を中心へ：s は四角の半分の大きさ。ななめの線で折る
  const blintzSquare = (s, p) => [
    { line: [[0.5 - s, 0.5], [0.5, 0.5 - s]], move: [0.5 - s, 0.5 - s], tag: p + 'TL' },
    { line: [[0.5, 0.5 - s], [0.5 + s, 0.5]], move: [0.5 + s, 0.5 - s], tag: p + 'TR' },
    { line: [[0.5 + s, 0.5], [0.5, 0.5 + s]], move: [0.5 + s, 0.5 + s], tag: p + 'BR' },
    { line: [[0.5, 0.5 + s], [0.5 - s, 0.5]], move: [0.5 - s, 0.5 + s], tag: p + 'BL' },
  ];
  // ひし形（角が上下左右）の四隅を中心へ：s は中心から角までの長さ。横・縦の線で折る
  const blintzDiamond = (s, p) => [
    { line: [[0, 0.5 - s / 2], [1, 0.5 - s / 2]], move: [0.5, 0.5 - s], tag: p + 'T' },
    { line: [[0.5 + s / 2, 0], [0.5 + s / 2, 1]], move: [0.5 + s, 0.5], tag: p + 'R' },
    { line: [[0, 0.5 + s / 2], [1, 0.5 + s / 2]], move: [0.5, 0.5 + s], tag: p + 'B' },
    { line: [[0.5 - s / 2, 0], [0.5 - s / 2, 1]], move: [0.5 - s, 0.5], tag: p + 'L' },
  ];

  // 袋を開いて長方形につぶす
  //   pocket: 袋になっている2回目のざぶとん折りの角（タグ）
  //   crease: 袋の内側半分を外へ折り重ねる線（ひし形の、袋の両わきのふちのまん中を結ぶ線）
  //   inner:  内側半分にある点（折り重ねる側）
  //   corners: 裏に巻き込まれた3回目の角から、外へ引き出す部分 { flap, line（ひし形のふち）, clip }
  const squash = (pocket, crease, inner, corners, tag) => [
    { line: crease, move: inner, only: [pocket], except: ['c3TL', 'c3TR', 'c3BR', 'c3BL'], tag },
  ].concat(corners.map((c) => ({ line: c.line, move: C, only: [c.flap], clip: c.clip, tag, kind: 'valley' })));

  const X = (x, keepX) => ({ line: [[x, 0], [x, 1]], keep: [keepX, 0.5] });
  const Y = (y, keepY) => ({ line: [[0, y], [1, y]], keep: [0.5, keepY] });

  (O.models = O.models || []).push({
    id: 'yakko',
    name: 'やっこさん',
    level: 2,
    color: '#3f6fb5',
    description: 'ざぶとん折りを3回重ねて、そでとはかまを開く伝承折り紙。',
    finishText: 'やっこさんのできあがり！ 顔を描いたり、何人も並べたりして遊べます。',
    startFace: 'back', // 白い面を上にして始める
    paper: [[0, 0], [1, 0], [1, 1], [0, 1]],
    steps: [
      {
        type: 'crease',
        text: '白い面を上にして、ななめに半分に折って戻し、もう一方のななめも折って戻します。まん中に×の折りすじがつきます。',
        folds: [
          { line: [[0, 0], [1, 1]], move: [1, 0] },
          { line: [[1, 0], [0, 1]], move: [0, 0] },
        ],
      },
      {
        type: 'fold',
        text: '四つの角を、まん中の点に合わせて折ります（ざぶとん折り）。',
        folds: blintzSquare(0.5, 'c1'),
      },
      { type: 'flip', axis: 0.5, text: '紙をうら返します。' },
      {
        type: 'fold',
        text: 'もう一度、四つの角をまん中に合わせて折ります（2回目）。',
        folds: blintzDiamond(0.5, 'c2'),
      },
      { type: 'flip', axis: 0.5, text: 'もう一度、うら返します。' },
      {
        type: 'fold',
        text: 'さらに、四つの角をまん中に合わせて折ります（3回目）。紙が厚いので、しっかり折り目をつけます。',
        folds: blintzSquare(0.25, 'c3'),
      },
      {
        type: 'flip', axis: 0.5,
        text: 'うら返します。小さな四角が4つ並び、それぞれまん中から外へ切れ目があります。上の四角が頭になります。',
      },
      {
        type: 'fold',
        text: '右の四角の切れ目に指を入れて開き、たての長方形になるようにつぶします。右のそでができました。',
        folds: squash('c2R', [M_TR, M_BR], [0.55, 0.5], [
          { flap: 'c3TL', line: [T, R], clip: [X(0.625, 0.7), Y(0.5, 0.4)] },
          { flap: 'c3BL', line: [R, B], clip: [X(0.625, 0.7), Y(0.5, 0.6)] },
        ], 'sleeveR'),
      },
      {
        type: 'fold',
        text: '左の四角も同じように開いてつぶし、左のそでを作ります。',
        folds: squash('c2L', [M_TL, M_BL], [0.45, 0.5], [
          { flap: 'c3TR', line: [L, T], clip: [X(0.375, 0.3), Y(0.5, 0.4)] },
          { flap: 'c3BR', line: [B, L], clip: [X(0.375, 0.3), Y(0.5, 0.6)] },
        ], 'sleeveL'),
      },
      {
        type: 'fold',
        text: '下の四角も開いて、横長の長方形につぶします。これがはかまです。',
        folds: squash('c2B', [M_BL, M_BR], [0.5, 0.55], [
          { flap: 'c3BL', line: [R, B], clip: [X(0.5, 0.6), Y(0.625, 0.7)] },
          { flap: 'c3BR', line: [B, L], clip: [X(0.5, 0.4), Y(0.625, 0.7)] },
        ], 'hakama'),
      },
      {
        type: 'decorate',
        text: '上の四角（頭）に顔を描いたら、やっこさんのできあがり！',
        marks: [
          { type: 'dot', at: [0.468, 0.37], r: 0.009, color: '#1f2937' },
          { type: 'dot', at: [0.532, 0.37], r: 0.009, color: '#1f2937' },
          { type: 'path', d: 'M0.475 0.41 Q0.5 0.43 0.525 0.41', width: 1.2, color: '#1f2937' },
        ],
      },
    ],
  });
})(window.Origami = window.Origami || {});

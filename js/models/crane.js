// 鶴（つる）
// 三角 → 三角 → 袋をつぶす（正方基本形）→ 花弁折り（鶴の基本形）→ 足を細く → 中割り折りで首と尾 → 頭 → 羽
(function (O) {
  const G = O.G;
  const D = Math.PI / 180;

  // 正方基本形：上 Ot / 下 Cb / 左右 Lf, Rr（紙は角を上にしたひし形 0..1 で置く）
  const Ot = [0.5, 0.5], Cb = [0.5, 1];
  const X = [[0.5, -1], [0.5, 2]];                    // まん中の縦線
  const bis1 = [[0.5, 0.5], [0.25, 0.75]];             // 1回目のつぶし折りの線
  const bis2 = [[0.5, 0.5], [0.75, 0.75]];             // 2回目のつぶし折りの線

  // 下のふちを中心線へ合わせる線（下の角から 22.5°）
  const s = 0.5 / (Math.sin(22.5 * D) + Math.cos(22.5 * D));
  const PR = [0.5 + Math.sin(22.5 * D) * s, 1 - Math.cos(22.5 * D) * s];
  const PL = [1 - PR[0], PR[1]];
  const yH = PR[1];
  const kiteR = [Cb, PR];
  const kiteL = [Cb, PL];
  const H = [[0, yH], [1, yH]];
  const petalKites = [{ line: kiteL, out: [0.28, 0.75] }, { line: kiteR, out: [0.72, 0.75] }];

  // 足を細くする線（下の角から 11.25°）
  const nR = [[0.5, 1], [0.5 + Math.sin(11.25 * D), 1 - Math.cos(11.25 * D)]];
  const nL = [[0.5, 1], [0.5 - Math.sin(11.25 * D), 1 - Math.cos(11.25 * D)]];
  const below = [{ line: H, keep: [0.5, 0.95] }];

  // 首と尾：足の先を斜め上（縦から 38°）へ中割り折り
  const yR = 0.656;                                   // 足の付け根（腰の線 H のすぐ下）で折る
  const tailDir = [Math.sin(38 * D), 1 - Math.cos(38 * D)];
  const tailLine = [[0.5, yR], G.add([0.5, yR], tailDir)];
  const neckLine = [[0.5, yR], G.add([0.5, yR], [-tailDir[0], tailDir[1]])];

  // 頭：首の先を下向きに中割り折り
  const tip = G.reflect(Cb, neckLine[0], neckLine[1]);
  const nd = G.norm(G.sub(tip, [0.5, yR]));             // 首の向き
  const hp = G.sub(tip, G.mul(nd, 0.065));              // 折る位置
  const headDir = G.norm([-0.55, 0.85]);                // 頭の向き（左下）
  const hl = G.norm(G.add(nd, headDir));
  const headLine = [hp, G.add(hp, hl)];
  const neckSide = G.reflect([0.47, 0.8], neckLine[0], neckLine[1]);  // 首の背に対して、首のある側の点

  (O.models = O.models || []).push({
    id: 'crane',
    name: '鶴',
    level: 3,
    color: '#d6455d',
    description: '折り紙といえばこれ。つぶし折り・花弁折り・中割り折りが出てきます。',
    finishText: '鶴のできあがり！ 羽を左右に広げると、立体の鶴になります。',
    // 完成したら、腰の線 H を蝶番に羽を左右に広げて、立体で回して見せる
    finish3d: { type: 'wings', hinge: yH, wingTags: ['wing', 'wing2'], spread: 80 },
    startFace: 'back', // 色の面を下にして始める（三角に折ると色が外側になり、できあがりまで外側は色）
    paper: [[0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5]],
    steps: [
      {
        type: 'fold',
        text: '色の面を下にして、上の角を下の角に合わせて三角に折ります。',
        folds: [{ line: [[0, 0.5], [1, 0.5]], move: [0.5, 0.05], tag: 'A' }],
      },
      {
        type: 'fold',
        text: '右の角を左の角に合わせて、さらに三角に折ります。',
        folds: [{ line: X, move: [0.95, 0.5], tag: 'B' }],
      },
      {
        type: 'fold',
        text: '上の1枚のふくろを開き、右下の角まで広げて四角につぶします（つぶし折り）。',
        // つぶし折り：ふくろの2枚が、背（上のふちの折り目）をまん中の線に合わせて左右に開く。
        //   表に見えるのは、背の側の部分（K）で、どちらも外側の面（色の面）が上になる。
        //   その下に、まん中の線側の部分（PR2：左、Q2：右）が外側の面を下にして入る。
        // via：ふくろをまん中の線で垂直に立ててから、開いておさえる。
        //   まん中の線側の部分も、いったん立ち上がってから元の位置（PR2）や右側（Q2）へ戻る
        via: X,
        folds: [
          { line: bis1, move: [0.1, 0.52], only: ['B'], except: ['A'], chain: [X], tag: 'K', layer: 2 },
          { line: X, move: [0.4, 0.8], only: ['B'], except: ['A'], tag: 'Q2', layer: 1 },
          { line: bis1, move: [0.1, 0.52], only: ['B&A'], tag: 'K', layer: 2 },
          { line: X, move: [0.4, 0.8], only: ['B&A'], chain: [X], tag: 'PR2', layer: 1 },
        ],
      },
      {
        type: 'fold',
        flipBefore: true, flipAxis: 0.5, // 前の手順のあと、うら返してから表示する
        text: 'うら返しました。こちらも同じように、ふくろを開いて四角につぶします。「正方基本形」ができました。',
        via: X,
        folds: [
          { line: bis2, move: [0.9, 0.52], except: ['A', 'B'], chain: [X], tag: 'F', layer: 2 },
          { line: X, move: [0.6, 0.8], except: ['A', 'B'], tag: 'Q', layer: 1 },
          { line: bis2, move: [0.9, 0.52], only: ['A'], except: ['B'], tag: 'F', layer: 2 },
          { line: X, move: [0.6, 0.8], only: ['A'], except: ['B'], chain: [X], tag: 'PR', layer: 1 },
        ],
      },
      {
        type: 'crease',
        text: '手前の1枚の左右のふちを、まん中の線に合わせて折り、折りすじをつけて戻します。',
        folds: [
          { line: kiteR, move: [0.72, 0.75], only: ['F', 'PR'] },
          { line: kiteL, move: [0.28, 0.75], only: ['F', 'Q'] },
        ],
      },
      {
        type: 'crease',
        text: '上の三角を折り下げて、折りすじをつけて戻します。',
        folds: [{ line: H, move: [0.5, 0.55], only: ['F'] }],
      },
      {
        // 花弁折り：中央を H で持ち上げると、左右のふちが折りすじで内側へたたまれる（立体のリンク機構で動かす）
        type: 'petal',
        text: '手前の1枚の下の角を持ち上げ、折りすじに沿って左右を内側へたたみながら上へ開きます（花弁折り）。',
        hinge: H, lift: [0.5, 0.95], kites: petalKites,
        top: ['F'], flaps: ['Q', 'PR'], tag: 'wing',
      },
      {
        type: 'crease',
        flipBefore: true, flipAxis: 0.5,
        text: 'うら返しました。こちらも同じように、手前の1枚の左右のふちをまん中に合わせて折りすじをつけます。',
        folds: [
          { line: kiteR, move: [0.72, 0.75], only: ['K', 'PR2', 'Q2'] },
          { line: kiteL, move: [0.28, 0.75], only: ['K', 'PR2', 'Q2'] },
        ],
      },
      {
        type: 'crease',
        text: '手前の1枚の小さな三角だけを、左右の折りすじの上のはしを結ぶ線で下へ折り、折りすじをつけて戻します。うしろの大きな三角は折りません。',
        folds: [{ line: H, move: [0.5, 0.55], only: ['K'] }],
      },
      {
        type: 'petal',
        text: '同じように花弁折りをします。「鶴の基本形」ができました。',
        hinge: H, lift: [0.5, 0.95], kites: petalKites,
        top: ['K'], flaps: ['PR2', 'Q2'], tag: 'wing2',
      },
      {
        type: 'fold',
        text: '下の部分の手前の1枚を、左右からまん中の線に合わせて細く折ります。',
        folds: [
          { line: nR, move: [0.6, 0.72], only: ['PR2', 'Q2'], layer: 1 },
          { line: nL, move: [0.4, 0.72], only: ['PR2', 'Q2'], layer: 1 },
        ],
      },
      {
        type: 'fold',
        flipBefore: true, flipAxis: 0.5,
        text: 'うら返しました。こちらも同じように細く折ります。',
        folds: [
          { line: nR, move: [0.6, 0.72], only: ['PR', 'Q'], layer: 1 },
          { line: nL, move: [0.4, 0.72], only: ['PR', 'Q'], layer: 1 },
        ],
      },
      {
        // 中割り折り：足を背（まん中の線）で開き、先の山谷を反転して内側へ押し込み、平らに畳む（尾 → 首の順）
        // visible: 'front' … 動いている間に見える面はすべて色の面（開いたときの内側も色）。検証で確かめる
        type: 'sequence',
        text: '細くした左右の足を、間を開いて中に折りこむように斜め上へ折り上げます（中割り折り）。首と尾になります。',
        parts: [
          { type: 'reverse', label: '尾', visible: 'front', line: tailLine, tip: [0.5, 0.97], side: [0.53, 0.8], hinge: X, only: ['PR', 'PR2'] },
          { type: 'reverse', label: '首', visible: 'front', line: neckLine, tip: [0.5, 0.97], side: [0.47, 0.8], hinge: X, only: ['Q', 'Q2'], tag: 'neck', yaw: -40 },
        ],
      },
      {
        // 頭の中割り折り：首の背（首の先からまん中の点を通って腹へ向かう直線）で首を開き、先を反転して押し込む
        type: 'reverse',
        text: '首の先を中割り折りにして、頭を作ります。',
        visible: 'front',
        line: headLine, tip, side: neckSide, hinge: [[0.5, yR], tip], splitHinge: true, only: ['neck'],
      },
    ],
  });
})(window.Origami = window.Origami || {});

// 合わせる所の目印（tools/add-marks.js で自動。[手順, 折り, もと, 先]、番号は 0 から）
(function (O) {
  const m = O.models.find((x) => x.id === 'crane');
  [
    [0,0,[0.5,0],[0.5,1]],
    [1,0,[[0.5,1],[1,0.5]],[[0,0.5],[0.5,1]]],
    [4,0,[[0.5,1],[0.75,0.75]],[[0.5,1],[0.5,0.5]]],
    [4,1,[[0.25,0.75],[0.5,1]],[[0.5,1],[0.5,0.5]]],
    [7,0,[[0.5,1],[0.75,0.75]],[[0.5,0.292893218813],[0.5,1]]],
    [7,1,[[0.25,0.75],[0.499985857864,0.999985857864]],[[0.5,0.292893218813],[0.5,1]]],
    [10,0,[[0.5,1],[0.646443439153,0.646454263075]],[[0.5,0.292893218813],[0.5,1]]],
    [10,1,[[0.353556560847,0.646454263075],[0.499981522409,0.99995539115]],[[0.5,0.292893218813],[0.5,1]]],
    [11,0,[[0.5,1],[0.646443439153,0.646454263075]],[[0.5,1],[0.5,0.292893218813]]],
    [11,1,[[0.353556560847,0.646454263075],[0.499981522409,0.99995539115]],[[0.5,1],[0.5,0.292893218813]]],
  ].forEach(([i, k, from, to]) => {
    const s = m.steps[i] = Object.assign({}, m.steps[i]);
    if (s.folds) s.folds = s.folds.map((f, j) => (j === k ? Object.assign({}, f, { align: { from, to } }) : f));
    else s.align = [{ from, to }];
  });
})(window.Origami);

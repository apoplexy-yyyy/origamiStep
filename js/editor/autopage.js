// 投稿作品の作品ページの文章（説明文・紹介文・ポイント・よくある質問など）を、折り方のデータから自動で作る。
// 管理ページの「作品ページ案」と、手元の取り込みツール（tools/import-submission.js）の両方で使う。
(function (O) {
  'use strict';

  // 手順の種類ごとの名前と、ポイント・よくある質問の文
  const TECH = {
    reverse: {
      name: '中割り折り',
      point: '2枚重なった部分の間を少し開き、折りすじに沿って内側へ押しこみます。先に一度ふつうに折って、しっかり折りすじをつけておくと、きれいに入ります。',
      faq: ['中割り折りがうまく入りません', '先に同じ線でふつうに折り、折りすじをしっかりつけてから開いてみましょう。紙を少し広げて、すじに沿って内側へ押しこむと入りやすくなります。'],
    },
    petal: {
      name: '花弁折り',
      point: 'まん中の角を持ち上げながら、左右のふちを折りすじに沿って内側へたたみます。左右の折りすじを先にしっかりつけておくのが、きれいに折るこつです。',
      faq: ['花弁折りで紙がしわになります', '左右の折りすじと、上の横の折りすじを先にしっかりつけておきましょう。持ち上げる角を引きながら、すじのとおりにたたむと、しわになりにくくなります。'],
    },
    squash: {
      name: 'つぶし折り',
      point: 'ふくろになった部分に指を入れて開き、まん中の線をそろえながら平らにつぶします。左右の形が同じになっているか確かめてから、しっかり押さえましょう。',
      faq: ['つぶすと形がゆがみます', 'ふくろを開くときに、まん中の折りすじを下の紙の線にぴったり重ねてから押さえると、左右がそろいます。'],
    },
    open: {
      name: '袋を開いて角を出す折り方',
      point: '袋の口に指を入れて両わきを少し広げ、うしろに折られている角を外へ引き出します。出したら両わきをもとの折りすじで押さえ直して、平らにします。',
      faq: ['袋から角が出てきません', '両わきの折りをいったん軽く開いてから、角を引き出してみましょう。角を出したあとで、両わきを折り直すときれいに整います。'],
    },
    collapse: {
      name: '折りすじに沿って畳む折り方',
      point: '先につけた折りすじが山と谷になるように、何か所かを同時に動かして平らに畳みます。一度に押さえようとせず、すじを一本ずつ指でつまみながら寄せていくと畳みやすくなります。',
      faq: ['折りすじどおりに畳めません', '畳む前に、使う折りすじを山と谷の向きに一度ずつ折り直しておくと、紙が自然にその形へ動きます。'],
    },
    pull: {
      name: '角を引き出す折り方',
      point: '中にかくれた角を指でつまんで外へ引き出し、まわりを平らに整えます。無理に引っぱらず、まわりの紙を少しゆるめながら引き出しましょう。',
      faq: ['角が引き出せません', 'まわりの折り目を少しゆるめてから引き出してみましょう。引き出したあとで、もう一度折り目を押さえて平らにします。'],
    },
    mountain: {
      name: '山折り',
      point: '山折りは、折り線がうしろへ出っぱるように折ります。折りにくいときは、紙を裏返して谷折りにしてから、もう一度裏返しても同じ形になります。',
    },
    crease: {
      name: '折りすじ',
      point: 'あとの手順で折る位置の目印になります。一度しっかり折って指で押さえてから、元にもどしましょう。すじがはっきりしているほど、あとの手順がきれいにそろいます。',
    },
  };
  const ADVANCED = ['reverse', 'petal', 'squash', 'open', 'collapse', 'pull'];

  // 手順を、上の種類の名前に分ける（まとめて1手の手順は、中身を見る）
  function kindsOf(step) {
    if (!step) return [];
    if (step.type === 'sequence') return [].concat(...(step.parts || []).map(kindsOf));
    if (step.flipBefore) return ['flip'].concat(kindsOf(Object.assign({}, step, { flipBefore: false })));
    if (step.type === 'fold') return (step.folds || [step]).some((f) => f.kind === 'mountain') ? ['mountain'] : ['valley'];
    return [step.type];
  }

  function paperShape(pts) {
    if (!Array.isArray(pts) || pts.length !== 4) return 'other';
    const d = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);
    const s = [0, 1, 2, 3].map((i) => d(pts[i], pts[(i + 1) % 4]));
    const diag = [d(pts[0], pts[2]), d(pts[1], pts[3])];
    if (Math.abs(diag[0] - diag[1]) > 1e-3 * diag[0]) return 'other';
    const axis = pts.every((p, i) => { const q = pts[(i + 1) % 4]; return Math.abs(p[0] - q[0]) < 1e-6 || Math.abs(p[1] - q[1]) < 1e-6; });
    const square = s.every((x) => Math.abs(x - s[0]) < 1e-3 * s[0]);
    if (square) return axis ? 'square' : 'diamond';
    return axis ? 'rect' : 'other';
  }

  const nums = (list) => list.length > 1 ? '手順' + list.slice(0, -1).join('・') + '・' + list[list.length - 1] : '手順' + list[0];
  const joinJa = (a) => a.length <= 1 ? (a[0] || '') : a.slice(0, -1).join('、') + 'と' + a[a.length - 1];

  // model: { name, author?, startFace, paper(点の並び), steps }
  function build(model) {
    const name = model.name || '作品';
    const steps = model.steps || [];
    const n = steps.length;
    const where = {};   // 種類 → 手順番号の並び
    steps.forEach((st, i) => { for (const k of new Set(kindsOf(st))) (where[k] = where[k] || []).push(i + 1); });
    const adv = ADVANCED.filter((k) => where[k]);
    const used = adv.concat(where.mountain ? ['mountain'] : []);

    // 難しさ・時間
    const hard = adv.reduce((s, k) => s + where[k].length * (k === 'petal' || k === 'pull' ? 2 : 1), 0);
    const level = n >= 13 || hard >= 4 || where.petal || where.pull ? 3 : n >= 9 || hard >= 1 || (where.mountain && n >= 7) ? 2 : 1;
    const minutes = Math.max(2, Math.round(n * 0.5 + hard * 1.2));

    const shape = paperShape(model.paper);
    const paperText = shape === 'rect' ? '長方形の紙1枚' : shape === 'other' ? '紙1枚（図の形に切ったもの）' : '折り紙1枚（15cm×15cm がおすすめ）';
    const shapeText = { square: '正方形の折り紙1枚', diamond: '正方形の折り紙1枚', rect: '長方形の紙1枚', other: '紙1枚' }[shape];
    const techNames = used.map((k) => TECH[k].name);

    const desc = `${name}の折り方。${shapeText}を使い、全${n}手順で折ります。` +
      (techNames.length ? `${joinJa(techNames.slice(0, 3))}が出てきます。` : (where.crease ? '谷折りと折りすじだけで折れます。' : '谷折りだけで折れます。')) +
      '紙が動くアニメーションで、1手ずつ確認できます。';

    const intro = [
      `${name}は、${model.author ? model.author + 'さんが' : '利用者の方が'}投稿してくださった作品です。${shapeText}を使い、全${n}手順で折り上げます。` +
        (model.startFace === 'back' ? 'はじめは、白い面を上にして置きます。' : 'はじめは、色の面を上にして置きます。'),
      level === 1 ? '谷折りが中心のやさしい作品なので、折り紙をはじめたばかりの方や、小さなお子さんといっしょに折るのにもおすすめです。'
        : level === 2 ? `${techNames.length ? joinJa(techNames.slice(0, 2)) + 'が出てくるので、' : '手順が少し多めなので、'}基本の折り方に慣れてきた方におすすめです。`
          : `${techNames.length ? joinJa(techNames.slice(0, 2)) + 'など、' : ''}少しむずかしい折り方が出てくる作品です。図とアニメーションを見比べながら、1手ずつゆっくり進めましょう。`,
    ];

    const points = [];
    const first = steps[0] && kindsOf(steps[0])[0];
    points.push(first === 'crease'
      ? ['最初の折りすじを正確に', `手順1でつける折りすじが、このあとの折り方の基準になります。${TECH.crease.point}`]
      : ['最初の一手をていねいに', '手順1の折り目が、このあとの折り方の基準になります。角と角、ふちとふちをぴったり合わせてから、指でしっかり押さえて折りましょう。']);
    for (const k of used) points.push([`${nums(where[k])}の${TECH[k].name}`, TECH[k].point]);
    if (where.crease && first !== 'crease') points.push([`${nums(where.crease)}の折りすじ`, TECH.crease.point]);
    if (where.flip || where.rotate) points.push([`${nums([].concat(where.flip || [], where.rotate || []).sort((a, b) => a - b))}で向きを変える`, '紙を裏返したり回したりする手順では、アニメーションの最後の向きと同じになっているか確かめてから、次の手順に進みましょう。向きがちがうと、折る位置が左右や上下で反対になってしまいます。']);
    points.push(['仕上げに形を整える', 'できあがったら、全体の折り目を指でなぞってもう一度押さえ、形を整えましょう。']);

    const faq = [];
    for (const k of adv) if (TECH[k].faq) faq.push(TECH[k].faq);
    faq.push(['途中で形が合わなくなりました', 'ひとつ前の手順にもどり、アニメーションの最後の形と見比べてみましょう。「この手順をくり返す」で、同じ手順だけを何度も見られます。']);

    return {
      level, time: `約${minutes}分`, paperText, desc, intro, points, faq,
      finishText: `${name}のできあがり！`,
    };
  }

  O.AutoPage = { build };
})(typeof window !== 'undefined' ? (window.Origami = window.Origami || {}) : (global.Origami = global.Origami || {}));

// サイトの HTML ページを作るスクリプト：node tools/build-pages.js
// 共通のヘッダー・フッター（連絡先）・作品ページの説明文をここにまとめ、各 HTML を書き出す。
// 文章を直したら、このファイルを編集してから実行してください（出力した HTML を直接編集しても、次の実行で上書きされます）。
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');

// ---- サイトの設定 --------------------------------------------------------
const SITE = 'おりがみステップ';
const YEAR = 2026;
// 公開先（GitHub Pages）。X の投稿・canonical・og:url に使う
const BASE_URL = 'https://origamistep.pages.dev/';
// バージョン（x.x.x）：メジャー.マイナーは VERSION_BASE を手で上げる。パッチはコミットの数 + 1（このあとコミットする版）で自動
// ヘッダーのタイトルの横に、作った日付と一緒に出す
const VERSION_BASE = '1.1';
const VERSION = (() => {
  let n = 0;
  try { n = +require('child_process').execSync('git rev-list --count HEAD', { cwd: root }).toString().trim(); } catch (e) { /* git なし */ }
  const d = new Date();
  const ymd = `${d.getFullYear()}.${d.getMonth() + 1}.${d.getDate()}`;
  return { label: `v${VERSION_BASE}.${n + 1}`, date: ymd };
})();
// Cloudflare Pages は .html なしのURLが正式（cat.html → /cat に転送される）
const pageUrl = (file) => BASE_URL + (file === 'index.html' ? '' : file.replace(/\.html$/, ''));
const CONTACT = {
  mail: 'apoplexy.yyyy@gmail.com',
  x: 'apoplexy_yyyy',
  // 匿名フォーム（Google フォーム）。formEntry の欄に、送った人が見ていたページの URL を入れて開く
  form: 'https://docs.google.com/forms/d/e/1FAIpQLSc7MyyJaD1YJLHzS2oYbVgQaono_sFIBUAHIID68HomW41pHQ/viewform',
  formEntry: 'entry.1060293604',
};

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// ---- 作品 -----------------------------------------------------------------
const MODELS = [
  {
    id: 'plane', name: '紙飛行機', level: 1, steps: 7, time: '約3分',
    paper: '長方形の紙（A4 のコピー用紙など）1枚',
    desc: '先のとがった、いちばん定番でよく飛ぶ紙飛行機の折り方。7手順で、折り方を1手ずつアニメーションで確認できます。',
    intro: [
      '紙飛行機は、長方形の紙1枚ですぐに折れて、折ったその場で飛ばして遊べる作品です。ここで紹介するのは、先をとがらせてから半分に折り、左右に翼を作るいちばん基本的な形。折り目をしっかりつけるだけで、まっすぐよく飛ぶようになります。',
      'コピー用紙やチラシなど、少し張りのある紙がおすすめです。うすすぎる紙は翼がたれやすく、厚すぎる紙は先がきれいにとがりません。',
    ],
    points: [
      ['最初の折りすじがすべての基準', '手順1でつける、たての折りすじがまん中の基準線になります。角と角をぴったり合わせてから、指でしっかり押さえて折りましょう。ここがずれると、左右の翼の大きさがそろわず、飛ぶときに曲がります。'],
      ['ななめのふちは「線に合わせる」', '手順2・3では、角ではなく「ふち」をまん中の線に合わせます。ふちが線から少しはみ出すくらいより、線にそっと合わせるくらいのほうが、先がきれいにとがります。'],
      ['裏返してから半分に折る', '手順4は紙を裏返してから谷折りにします。山折りでうしろに折るより、手前に折るほうがずっと折りやすく、きれいに重なります。'],
      ['翼は左右同じ線で', '手順5・6で翼を作るときは、反対側の翼と重ねて同じ位置で折れているか確かめましょう。左右の差は、そのまま飛ぶ向きのずれになります。'],
      ['仕上げは翼を水平に', '最後に翼を開いたら、正面から見て翼がまっすぐ横に広がるように整えます。胴体（下にぶら下がる部分）を持って、前へまっすぐ押し出すように投げると、よく飛びます。'],
    ],
    faq: [
      ['すぐに下に落ちてしまいます', '先が重すぎるか、翼が下を向いていることが多いです。翼のうしろのふちを、ほんの少しだけ上に反らせてみましょう。'],
      ['右（左）に曲がって飛びます', '左右の翼の形や角度がそろっていません。曲がる側と反対の翼のうしろを少し上げると、まっすぐに近づきます。'],
    ],
  },
  {
    id: 'kabuto', name: 'かぶと', level: 2, steps: 7, time: '約5分',
    paper: '正方形の折り紙1枚（かぶるなら新聞紙を正方形に切ったもの）',
    desc: 'こどもの日の定番、かぶとの折り方。7手順を1手ずつアニメーションで解説。新聞紙で大きく折れば、頭にかぶって遊べます。',
    intro: [
      'かぶとは、5月5日のこどもの日（端午の節句）に折られる伝統的な作品です。武将のかぶとの形を、正方形の紙1枚で作ります。左右の「くわがた（角のような飾り）」と、下の「ふち」が特徴です。',
      '15cm の折り紙なら飾りに、新聞紙を正方形に切って折れば、子どもが頭にかぶれる大きさになります。折る手順は同じです。',
    ],
    points: [
      ['三角に折ったら向きを確認', '手順1で三角に折ったら、折り目（長いふち）が上、角が下になるように置きます。以後の手順は、この向きを基準に説明しています。'],
      ['左右の角は下の角にぴったり', '手順2では左右の角を下の角に合わせます。ここがそろうと、できあがりのかぶとが左右対称になります。'],
      ['くわがたは「ななめ外側」へ', '手順4で、上の角をななめ外側へ折り返すと、くわがたが外に張り出します。折る角度を少し変えると、くわがたの開き具合を好みに調整できます。'],
      ['ふちは2回に分けて折り上げる', '手順5・6で、手前の1枚だけを2回折り上げて、かぶとのふちを作ります。うしろの1枚まで一緒に折らないよう注意しましょう。'],
      ['最後はうしろへ入れこむ', '手順7で残ったうしろの1枚を山折りにして、内側に入れこみます。ここをきちんと入れると、かぶったときにも形がくずれにくくなります。'],
    ],
    faq: [
      ['頭にかぶれる大きさにするには？', '新聞紙の見開き1枚を正方形に切ると、子どもがかぶれるくらいの大きさになります。'],
      ['くわがたが立ちません', '手順4の折り目を指でしっかりつけ、少し外へ開くように整えると立ちやすくなります。'],
    ],
  },
  {
    id: 'dog', name: 'いぬの顔', level: 1, steps: 5, time: '約2分',
    paper: '正方形の折り紙1枚、目や鼻を描くペン',
    desc: '小さな子どもでも折れる、かんたんでかわいい「いぬの顔」の折り方。5手順を1手ずつアニメーションで紹介します。',
    intro: [
      'いぬの顔は、三角に折って耳を折り下げるだけでできる、はじめての折り紙にぴったりの作品です。折る回数が少ないので、幼児とおうちの人がいっしょに折るのにも向いています。',
      '耳を折る位置や角度を変えるだけで、たれ耳のいぬ、大きな耳のいぬなど、いろいろな表情になります。最後に目と鼻を描いて、自分だけのいぬに仕上げましょう。',
    ],
    points: [
      ['最初の三角をていねいに', '手順1で角と角をぴったり合わせて三角に折ります。かんたんな作品ほど、この最初の1回のていねいさが仕上がりに出ます。'],
      ['耳は左右同じ角度で', '手順2の耳は、左右の折り線の角度をそろえると顔が整って見えます。わざと角度を変えると、首をかしげたような表情にもなります。'],
      ['あごと頭は「少しだけ」うしろへ', '手順3・4は、角やふちをほんの少しだけうしろへ山折りにします。折りすぎると顔が小さくなるので、指の先くらいの幅が目安です。'],
      ['顔は最後に描く', '目と鼻は、全部折り終わってから描きます。耳の位置を見ながら描くと、バランスがとりやすくなります。'],
    ],
    faq: [
      ['山折りがむずかしいです', '紙を裏返して、手前に谷折りしてから表に戻しても同じ形になります。'],
      ['何歳くらいから折れますか？', '三角に折れるようになったら挑戦できます。3〜4歳ごろから、おうちの人といっしょに折るのがおすすめです。'],
    ],
  },
  {
    id: 'cat', name: 'ねこの顔', level: 1, steps: 4, time: '約2分',
    paper: '正方形の折り紙1枚、顔を描くペン',
    desc: '耳がぴんと立った「ねこの顔」の折り方。三角に折って耳を折り上げるだけの4手順を、1手ずつアニメーションで紹介します。',
    intro: [
      'ねこの顔は、三角に折った紙の左右の角を折り上げて耳にする、かんたんな作品です。いぬの顔とは反対に、耳を「上」へ折るのがポイント。耳の角度で、すまし顔のねこにも、元気なねこにもなります。',
      '折り終わったら、目・鼻・ひげを描いて仕上げます。黒やグレー、茶色の紙で折ると、いろいろな毛色のねこができます。',
    ],
    points: [
      ['三角は「下の角を上へ」', '手順1は、下の角を上の角に合わせて折ります。折り目が下にくるので、これがねこのあごのラインになります。'],
      ['耳の折り線は外側へ傾ける', '手順2では、下のふちのまん中寄りから、左右のふちに向かってななめ上へ折り線を引くように折ります。折り線を立てるほど、耳が高くとがります。'],
      ['左右の耳をそろえる', '左右の折り線が、まん中の線をはさんで同じ位置になるようにしましょう。耳の高さがそろうと、顔がきりっと見えます。'],
      ['頭は耳より低く', '手順3で上の角をうしろへ折るとき、耳の先より下の位置で折ると、耳がぴんと立って見えます。'],
    ],
    faq: [
      ['耳が小さくなってしまいます', '手順2の折り線を、まん中に近い位置から始めると、折り上げる部分が大きくなり、耳も大きくなります。'],
      ['いぬの顔とのちがいは？', 'いぬの顔は三角の向きが逆で、耳を下へ折ります。ねこの顔は耳を上へ折り上げます。'],
    ],
  },
  {
    id: 'tulip', name: 'チューリップ', level: 1, steps: 3, time: '約2分',
    paper: '正方形の折り紙1枚（赤・黄・ピンクなど）',
    desc: 'たった3手で折れるチューリップの花の折り方。左右の角を斜めに折り上げて花びらにする動きを、アニメーションで確認できます。',
    intro: [
      'チューリップは、春の壁面かざりやカードにぴったりの、手順の少ない作品です。三角に折った紙の左右の角を、下の角からななめ上へ折り上げると、2枚の花びらが開いたような形になります。',
      '緑の紙で葉とくきを作って組み合わせたり、色ちがいの花をいくつも並べたりすると、花畑のようなかざりになります。',
    ],
    points: [
      ['折り線は下の角から', '手順2の折り線は、どちらも下の角（花の根もと）から始まります。ここがずれると、花の根もとがふくらんでしまいます。'],
      ['花びらの開き方は折り線の角度で', '折り線を外側へ寝かせるほど花びらが大きく開き、立てるほど細いつぼみのような形になります。'],
      ['左右の角は少しだけ', '手順3でうしろへ折る左右の角は、ほんの少しで十分です。花の輪郭が丸くなり、チューリップらしくなります。'],
    ],
    faq: [
      ['くきや葉はどうしますか？', '別の緑の紙を細長く折ってくきにし、花のうしろにはると、チューリップらしくなります。'],
      ['花びらが重なりすぎます', '手順2の折り線を、上のふちの外側寄りの点に向けると、重なりが少なくなります。'],
    ],
  },
  {
    id: 'cup', name: 'コップ', level: 2, steps: 5, time: '約3分',
    paper: '正方形の折り紙1枚（水を入れるなら、水に強い紙）',
    desc: '水も入れられる、昔からある折り紙のコップの折り方。角をふちに合わせる位置や、ポケットに差しこむ動きを5手順で解説します。',
    intro: [
      'コップは、三角に折った紙の左右の角を反対側のふちへ折り、上の三角をポケットに差しこんで作る、昔からある作品です。口を指で広げると、本当にものを入れられるつくりになっています。',
      '小さな紙で折ればあめやクリップ入れに、大きな紙で折ればごみ入れにもなります。ろう引きの紙やクッキングシートで折ると、少しのあいだなら水も入ります。',
    ],
    points: [
      ['三角の「わ」を下に', '手順1で下の角を上へ折ると、折り目（わ）が下になります。ここがコップの底になるので、向きをまちがえないようにしましょう。'],
      ['角の上のふちを水平に', '手順2では、右の角を左のふちに合わせます。このとき、折った角の上のふちが下のふちと平行になる位置で折るのがいちばんのポイントです。'],
      ['左も同じ高さに', '手順3の左の角も、右と同じ高さになるように折ります。2つの角の先がそろうと、コップの口がまっすぐになります。'],
      ['三角はポケットへ', '手順4・5で、上の三角を手前とうしろに1枚ずつ折り下げ、角を折ったときにできたすき間（ポケット）に差しこみます。差しこむとコップがほどけにくくなります。'],
    ],
    faq: [
      ['口が開きません', '上の三角を手前とうしろに分けて折れているか確かめましょう。2枚いっしょに折ると、口がふさがってしまいます。'],
      ['水を入れると漏れます', '折り紙は水を吸うので、長くは持ちません。ろう引きの紙など、水に強い紙で折ってみてください。'],
    ],
  },
  {
    id: 'crane', name: '鶴', level: 3, steps: 14, time: '約10分',
    paper: '正方形の折り紙1枚（はじめは 15cm がおすすめ）',
    desc: '折り鶴（鶴）の折り方を14手順で解説。つぶし折り・花弁折り・中割り折りの動きを、紙が立体的に動くアニメーションで確認できます。',
    intro: [
      '折り鶴は、日本の折り紙を代表する作品です。正方形の紙1枚を、切らずにのりも使わずに、首と尾と大きな羽をもつ鶴の形に折り上げます。千羽鶴のように、願いをこめて折られることでも知られています。',
      '鶴には、「つぶし折り」「花弁折り」「中割り折り」という、ほかの作品でも使う大切な折り方がすべて出てきます。このページのアニメーションでは、ふくろを開いてつぶすところや、紙をいったん立体的に開いて内側へ押しこむところを、紙が実際に動くように見られます。',
    ],
    points: [
      ['色の面を下にして始める', '手順1は色の面を下にして三角に折ります。こうすると、できあがりの鶴の外側がすべて色の面になります。'],
      ['つぶし折りはふくろの中心をそろえる', '手順3・4のつぶし折りでは、ふくろに指を入れて開き、上の角が下の角にくるように四角くつぶします。開いたふくろの折りすじがまん中の線と重なるようにすると、きれいな「正方基本形」になります。'],
      ['花弁折りの前に折りすじをしっかり', '手順5・6でつける折りすじが、花弁折り（手順7）のガイドになります。すじが弱いと、左右を内側にたたむときに紙が思った位置で折れません。'],
      ['花弁折りは「持ち上げながら、たたむ」', '手順7では、手前の1枚の下の角を上へ持ち上げながら、左右のふちを折りすじに沿って内側へたたみます。アニメーションのように、中央を起こす動きと左右をたたむ動きを同時に進めるのがコツです。'],
      ['足は細く、左右同じ幅に', '手順11・12で足を細くするときは、まん中の線にふちをぴったり合わせます。ここで細くしておくと、首と尾がすっきりした形になります。'],
      ['中割り折りは「開いて、反転して、押しこむ」', '手順13・14の中割り折りは、足（首）をいったん開き、先の部分の山と谷を反対にして、内側へ押しこんでから平らにたたみます。先に折りすじをつけておくと、押しこむ位置が決まり、折りやすくなります。'],
      ['仕上げに羽を広げる', '最後に左右の羽を広げ、胴体を少しふくらませると立体的な鶴になります。'],
    ],
    faq: [
      ['花弁折りで紙が破れそうになります', '先に手順5・6の折りすじを強くつけ、たたむ位置を決めてから持ち上げると、無理な力がかかりません。'],
      ['中割り折りがうまく入りません', '折りたい位置で一度ふつうに折って折りすじをつけてから、開いて内側へ押しこむと、すじに沿ってスムーズに入ります。'],
      ['小さな紙で折るには？', '7.5cm 程度の小さな紙でも折れますが、最初は 15cm の紙で手順になれるのがおすすめです。'],
    ],
  },
];

const BASIC = [
  ['谷折り', '折り線が谷のようにへこむように、手前に折る折り方です。折り図では青い破線で表します。'],
  ['山折り', '折り線が山のように出っぱるように、うしろへ折る折り方です。折り図ではオレンジの一点鎖線で表します。裏返して谷折りにしても同じ形になります。'],
  ['折りすじをつける', 'いったん折って、また元に戻します。あとの手順で折る位置の目印になります。'],
  ['つぶし折り', 'ふくろ状になった部分に指を入れて開き、平らにつぶして四角や三角にする折り方です。鶴の「正方基本形」で使います。'],
  ['花弁折り', '先につけた折りすじに沿って、中央を持ち上げながら左右を内側にたたむ折り方です。花びらのような細長いひし形ができます。'],
  ['中割り折り', '2枚重なった部分の間を開き、先の部分の山と谷を反対にして、内側へ押しこむ折り方です。鶴の首や尾、頭で使います。'],
];

// ---- 共通の部品 -----------------------------------------------------------
function header(active) {
  const nav = [
    ['index.html', 'トップ', 'top'],
    ...MODELS.map((m) => [`${m.id}.html`, m.name, m.id]),
    ['about.html', 'このサイトについて', 'about'],
  ];
  return `  <header class="site-header">
    <a class="logo" href="index.html">
      <svg viewBox="0 0 40 40" aria-hidden="true"><path d="M4 30 L20 6 L36 30 Z" fill="#e05a47"/><path d="M20 6 L20 30 L36 30 Z" fill="#b8402f"/></svg>
      ${SITE}
    </a>
    <span class="version" title="更新日 ${VERSION.date}">${VERSION.label}（${VERSION.date}）</span>
    <span class="tagline">紙が動いて、1手ずつわかる折り方ガイド</span>
    <nav class="site-nav" aria-label="サイト内">
${nav.map(([href, label, key]) => `      <a href="${href}"${key === active ? ' aria-current="page"' : ''}>${label}</a>`).join('\n')}
    </nav>
  </header>`;
}

function contactList(file) {
  const formUrl = CONTACT.form + '?' + new URLSearchParams({ usp: 'pp_url', [CONTACT.formEntry]: pageUrl(file) }).toString();
  const form = CONTACT.form
    ? `<a href="${esc(formUrl)}" target="_blank" rel="noopener"><span class="ci" aria-hidden="true">？</span>匿名フォーム</a>`
    : `<span class="off"><span class="ci" aria-hidden="true">？</span>匿名フォーム（準備中）</span>`;
  return `<ul class="contact-list">
        <li><a href="mailto:${CONTACT.mail}"><span class="ci" aria-hidden="true">✉</span>${CONTACT.mail}</a></li>
        <li><a href="https://x.com/${CONTACT.x}" target="_blank" rel="noopener"><span class="ci" aria-hidden="true">𝕏</span>@${CONTACT.x}</a></li>
        <li>${form}</li>
      </ul>`;
}

function footer(file) {
  return `  <footer class="site-footer">
    <div class="footer-inner">
      <div class="footer-contact">
        <h2>ご感想・お問い合わせ</h2>
        ${contactList(file)}
      </div>
      <nav class="footer-nav" aria-label="フッター">
        <a href="index.html">トップ</a>
${MODELS.map((m) => `        <a href="${m.id}.html">${m.name}の折り方</a>`).join('\n')}
        <a href="about.html">このサイトについて</a>
        <a href="contact.html">お問い合わせ</a>
        <a href="privacy.html">プライバシーポリシー・免責事項</a>
      </nav>
    </div>
    <p class="copy">© ${YEAR} ${SITE}</p>
  </footer>`;
}

// X の共有ボタン：投稿文に、GitHub Pages で公開しているページの URL を付ける
function shareButton(text, file) {
  const q = new URLSearchParams({ text, url: pageUrl(file) }).toString();
  return `<a class="share-x" href="https://x.com/intent/post?${esc(q)}" target="_blank" rel="noopener"><span aria-hidden="true">𝕏</span> でシェア</a>`;
}

function page({ file, title, desc, active, body, model, scripts }) {
  const html = `<!DOCTYPE html>
<html lang="ja">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="google-adsense-account" content="ca-pub-7792739837807158">
  <title>${esc(title)}</title>
  <meta name="description" content="${esc(desc)}">
  <meta property="og:title" content="${esc(title)}">
  <meta property="og:description" content="${esc(desc)}">
  <meta property="og:type" content="${file === 'index.html' ? 'website' : 'article'}">
  <meta property="og:site_name" content="${SITE}">
  <meta property="og:url" content="${pageUrl(file)}">
  <link rel="canonical" href="${pageUrl(file)}">
  <meta name="twitter:card" content="summary">
  <link rel="stylesheet" href="css/style.css">
</head>
<body${model ? ` data-model="${model}"` : ''}>
${header(active)}

  <main>
${body}
  </main>

${footer(file)}

${(scripts || []).map((s) => `  <script src="js/${s}.js"></script>`).join('\n')}
</body>
</html>
`;
  fs.writeFileSync(path.join(root, file), html);
  console.log('wrote', file);
}

const APP_SCRIPTS = ['geometry', 'rigid', 'fold-engine', 'renderer', 'view3d',
  'models/plane', 'models/kabuto', 'models/dog', 'models/cat', 'models/tulip', 'models/cup', 'models/crane', 'app'];

const LEGEND = `      <div class="legend">
        <h2>折り図の記号</h2>
        <ul>
          <li><svg viewBox="0 0 60 10"><line x1="2" y1="5" x2="58" y2="5" stroke="#1f6feb" stroke-width="2.4" stroke-dasharray="7 5"/></svg>谷折り（手前に折る）</li>
          <li><svg viewBox="0 0 60 10"><line x1="2" y1="5" x2="58" y2="5" stroke="#d9480f" stroke-width="2.4" stroke-dasharray="10 4 2 4 2 4"/></svg>山折り（うしろに折る）</li>
          <li><span class="chip crease">折りすじ</span>折って、もどして、すじをつける</li>
        </ul>
      </div>`;

const VIEWER = `    <section id="viewer" class="viewer">
      <div class="viewer-body">
        <div class="stage-wrap">
          <svg id="stage" role="img" aria-label="折り紙の図"></svg>
          <div id="complete" class="complete" hidden>
            <div class="complete-text">できあがり！</div>
            <button id="btn-again" class="btn">もう一度はじめから再生</button>
          </div>
        </div>
        <aside class="panel">
          <div class="step-head">
            <span id="step-count" class="step-count"></span>
            <span id="step-kind" class="chip"></span>
          </div>
          <p id="step-text" class="step-text"></p>
          <div class="controls">
            <button id="btn-prev" class="btn" title="前の手順（←）">◀ 戻る</button>
            <button id="btn-next" class="btn primary" title="次の手順を折る（→）">折る ▶</button>
          </div>
          <div class="controls sub">
            <button id="btn-replay" class="btn ghost" title="今の手順をもう一度（R）">↺ もう一度</button>
            <button id="btn-auto" class="btn ghost" title="自動再生（スペース）">▶▶ 自動再生</button>
            <button id="btn-restart" class="btn ghost" title="最初の状態へ">⏮ 最初から</button>
          </div>
          <div class="speed">
            <span>速さ</span>
            <label><input type="radio" name="speed" value="slowest"> とてもゆっくり</label>
            <label><input type="radio" name="speed" value="slow"> ゆっくり</label>
            <label><input type="radio" name="speed" value="normal" checked> ふつう</label>
            <label><input type="radio" name="speed" value="fast"> はやい</label>
            <label><input type="radio" name="speed" value="fastest"> とてもはやい</label>
          </div>
          <div id="progress" class="progress" aria-label="手順の進み具合"></div>
          <div id="debug" class="debug" hidden></div>
          <p class="hint">キーボード：← → で手順を移動、スペースで自動再生、R でもう一度</p>
        </aside>
      </div>
    </section>`;

const stars = (n) => `<span class="stars" aria-label="難しさ ${n}/3">${'★'.repeat(n)}${'☆'.repeat(3 - n)}</span>`;

// ---- トップ ---------------------------------------------------------------
page({
  file: 'index.html',
  title: `${SITE} | 紙が動いて1手ずつわかる折り紙の折り方`,
  desc: '紙飛行機・かぶと・いぬの顔・ねこの顔・チューリップ・コップ・鶴の折り方を、紙が実際に折れていくアニメーションで1手ずつ解説する折り紙サイトです。つぶし折り・花弁折り・中割り折りも立体的な動きで確認できます。',
  active: 'top',
  body: `    <section class="hero">
      <div class="hero-text">
        <h1>紙が動いて、1手ずつわかる折り紙</h1>
        <p class="lead">${SITE}は、折り紙の折り方を「紙が実際に折れていく動き」で見せる折り方ガイドです。折り図だけではわかりにくい、紙をどちらへ、どこまで折るのかを、1手ずつアニメーションで確かめながら折り進められます。</p>
        ${shareButton(`${SITE}｜紙が動いて1手ずつわかる折り紙の折り方`, 'index.html')}
      </div>
      <a class="hero-anim" href="plane.html" title="紙飛行機の折り方を見る">
        <svg id="hero-anim" role="img" aria-label="紙飛行機が折られていくアニメーション"></svg>
        <span id="hero-cap" class="hero-cap">紙飛行機</span>
      </a>
    </section>

    <section id="list-view">
      <h2 class="sec-title">何を折りますか？</h2>
      <p class="lead">作品を選ぶと、その作品の折り方のページが開きます。</p>
      <div id="model-list" class="cards">
${MODELS.map((m) => `        <a class="card" href="${m.id}.html" data-model="${m.id}">
          <svg class="thumb" aria-hidden="true"></svg>
          <div class="card-body">
            <div class="card-title">${m.name}</div>
            <div class="card-meta">${stars(m.level)}${m.steps} 手順・${m.time}</div>
            <p class="card-desc">${esc(m.desc)}</p>
          </div>
        </a>`).join('\n')}
      </div>
${LEGEND}
    </section>

    <section class="article">
      <h2>このサイトの使い方</h2>
      <ol class="howto">
        <li><strong>作品を選ぶ</strong> … 上の一覧から折りたい作品を選びます。★の数が多いほどむずかしい作品です。</li>
        <li><strong>「折る ▶」で1手ずつ進む</strong> … ボタンを押すたびに、次の手順の紙が動いて折れます。キーボードの → でも進めます。</li>
        <li><strong>わからなければ「もう一度」</strong> … 同じ手順を何度でも再生できます。速さは「とてもゆっくり」から「とてもはやい」まで5段階で選べ、次に来たときも覚えています。</li>
        <li><strong>自動再生で全体を確認</strong> … 最初から最後まで通して見ると、作品の流れがつかめます。</li>
      </ol>

      <h2>ほかの折り方ガイドとのちがい</h2>
      <ul class="features">
        <li><strong>紙そのものが動く</strong>：折り線と矢印だけの図ではなく、紙が持ち上がって倒れる様子をそのまま見られます。</li>
        <li><strong>むずかしい折り方も立体で</strong>：鶴の花弁折りや中割り折りは、紙をいったん立体的に開いてから畳む動きを、紙の面の形を変えずに再現しています。</li>
        <li><strong>表と裏の色がわかる</strong>：色のついた面と白い面を塗り分けているので、どちらの面が外に出るかがひと目でわかります。</li>
        <li><strong>うら返すタイミングがはっきり</strong>：紙をうら返す動きは手順と手順の間に入れ、どの手順の前にうら返すのかがわかるようにしています。</li>
      </ul>

      <h2>基本の折り方と用語</h2>
      <dl class="glossary">
${BASIC.map(([k, v]) => `        <dt>${k}</dt><dd>${v}</dd>`).join('\n')}
      </dl>

      <h2>はじめての方へのおすすめ</h2>
      <p>折り紙がはじめての方は、手順の少ない<a href="tulip.html">チューリップ</a>や<a href="dog.html">いぬの顔</a>、<a href="cat.html">ねこの顔</a>、<a href="plane.html">紙飛行機</a>から始めてみましょう。三角に折る・ふちを線に合わせる、という基本になれたら<a href="cup.html">コップ</a>や<a href="kabuto.html">かぶと</a>へ。つぶし折りや花弁折りなどの折り方に挑戦したくなったら、<a href="crane.html">鶴</a>がおすすめです。</p>
    </section>`,
  scripts: APP_SCRIPTS,
});

// ---- 作品ページ -----------------------------------------------------------
MODELS.forEach((m, i) => {
  const others = MODELS.filter((x) => x.id !== m.id);
  page({
    file: `${m.id}.html`,
    title: `${m.name}の折り方｜1手ずつ動くアニメーションで解説 | ${SITE}`,
    desc: m.desc,
    active: m.id,
    model: m.id,
    body: `    <nav class="crumbs" aria-label="現在地"><a href="index.html">トップ</a> › ${m.name}の折り方</nav>
    <div class="viewer-head">
      <h1 id="model-name">${m.name}の折り方</h1>
      ${shareButton(`${m.name}の折り方を、紙が動くアニメーションで1手ずつ｜${SITE}`, `${m.id}.html`)}
    </div>
    <p class="lead">${esc(m.desc)}</p>

${VIEWER}

    <section class="article">
      <table class="spec">
        <tr><th>難しさ</th><td>${stars(m.level)}</td></tr>
        <tr><th>手順の数</th><td>${m.steps} 手順</td></tr>
        <tr><th>目安の時間</th><td>${m.time}</td></tr>
        <tr><th>用意するもの</th><td>${esc(m.paper)}</td></tr>
      </table>

      <h2>${m.name}について</h2>
${m.intro.map((p) => `      <p>${esc(p)}</p>`).join('\n')}

      <h2>折り方のポイント</h2>
      <ol class="points">
${m.points.map(([h, t]) => `        <li><strong>${esc(h)}</strong><p>${esc(t)}</p></li>`).join('\n')}
      </ol>

      <h2>うまくいかないときは</h2>
      <dl class="faq">
${m.faq.map(([q, a]) => `        <dt>${esc(q)}</dt><dd>${esc(a)}</dd>`).join('\n')}
      </dl>

${LEGEND}

      <h2>ほかの作品も折ってみよう</h2>
      <ul class="related">
${others.map((o) => `        <li><a href="${o.id}.html">${o.name}の折り方</a> ${stars(o.level)}<span>${esc(o.desc)}</span></li>`).join('\n')}
      </ul>
      <p class="share-row">${shareButton(`${m.name}の折り方を、紙が動くアニメーションで1手ずつ｜${SITE}`, `${m.id}.html`)}</p>
    </section>`,
    scripts: APP_SCRIPTS,
  });
});

// ---- このサイトについて ---------------------------------------------------
page({
  file: 'about.html',
  title: `このサイトについて | ${SITE}`,
  desc: `${SITE}の紹介と運営者情報です。折り紙の折り方を、紙が動くアニメーションで1手ずつ解説しています。`,
  active: 'about',
  body: `    <nav class="crumbs" aria-label="現在地"><a href="index.html">トップ</a> › このサイトについて</nav>
    <section class="article">
      <h1>このサイトについて</h1>
      <p>${SITE}は、折り紙の折り方を、紙が実際に折れていくアニメーションで1手ずつ紹介するサイトです。本や折り図では「どこを持って、どちらへ折るのか」がわかりにくいことがあります。そこで、紙の面がそのままの形で動いていく様子を画面で再現し、手もとの紙と見比べながら折れるようにしました。</p>
      <h2>アニメーションのつくり</h2>
      <p>紙の各部分は、形や面積を変えずに折り線のまわりで回転するように計算しています。花弁折りや中割り折りのように紙をいったん立体的に開く折り方も、紙どうしが突き抜けたり、つながっている部分が離れたりしないことを確かめたうえで表示しています。</p>
      <h2>運営者</h2>
      <table class="spec">
        <tr><th>サイト名</th><td>${SITE}</td></tr>
        <tr><th>運営者</th><td>${SITE} 運営者（X：<a href="https://x.com/${CONTACT.x}" target="_blank" rel="noopener">@${CONTACT.x}</a>）</td></tr>
        <tr><th>連絡先</th><td><a href="contact.html">お問い合わせページ</a>をご覧ください。</td></tr>
      </table>
      <p>関連ページ：<a href="privacy.html">プライバシーポリシー・免責事項</a></p>
    </section>`,
});

// ---- お問い合わせ ---------------------------------------------------------
page({
  file: 'contact.html',
  title: `お問い合わせ | ${SITE}`,
  desc: `${SITE}へのご感想・ご質問・不具合のご連絡はこちらから。`,
  active: 'contact',
  body: `    <nav class="crumbs" aria-label="現在地"><a href="index.html">トップ</a> › お問い合わせ</nav>
    <section class="article">
      <h1>お問い合わせ</h1>
      <p>ご感想、折り方についてのご質問、アニメーションの不具合（紙の動きがおかしい、表示がくずれるなど）は、次のいずれかの方法でお気軽にお知らせください。</p>
      ${contactList('contact.html')}
      <p class="note">名前を出さずに送りたい場合は、匿名フォームをご利用ください。不具合のご連絡の際は、作品名と手順の番号、お使いの端末・ブラウザを添えていただけると助かります。お返事にはお時間をいただく場合や、内容によってはお返事できない場合があります。</p>
    </section>`,
});

// ---- プライバシーポリシー -------------------------------------------------
page({
  file: 'privacy.html',
  title: `プライバシーポリシー・免責事項 | ${SITE}`,
  desc: `${SITE}のプライバシーポリシー（広告配信・Cookie の利用について）と免責事項です。`,
  active: 'privacy',
  body: `    <nav class="crumbs" aria-label="現在地"><a href="index.html">トップ</a> › プライバシーポリシー・免責事項</nav>
    <section class="article">
      <h1>プライバシーポリシー・免責事項</h1>

      <h2>広告の配信について</h2>
      <p>当サイトでは、第三者配信の広告サービス「Google アドセンス」を利用しています（利用を予定している場合を含みます）。広告配信事業者は、ユーザーの興味に応じた広告を表示するために Cookie（クッキー）を使用することがあります。Cookie を使用することで、当サイトや他のサイトへの過去のアクセス情報に基づいて広告を配信できます。</p>
      <p>Google が Cookie を使用することにより、当サイトや他のサイトへのアクセス情報に基づいて、ユーザーに広告を配信することがあります。パーソナライズ広告は、<a href="https://adssettings.google.com/" target="_blank" rel="noopener">Google の広告設定</a>で無効にできます。また、<a href="https://www.aboutads.info/" target="_blank" rel="noopener">www.aboutads.info</a> にアクセスすれば、第三者配信事業者による Cookie の使用を無効にできます。</p>
      <p>Google による広告での Cookie の使用については、<a href="https://policies.google.com/technologies/ads?hl=ja" target="_blank" rel="noopener">Google のポリシーと規約（広告）</a>をご覧ください。</p>

      <h2>アクセス解析について</h2>
      <p>当サイトでは、現在アクセス解析ツールは使用していません。導入する場合は、このページでお知らせします。</p>

      <h2>ブラウザに保存する情報</h2>
      <p>アニメーションの「速さ」の設定を、次回も同じ速さで表示するために、お使いのブラウザ（localStorage）に保存しています。この情報は当サイトのサーバーには送信されません。</p>

      <h2>お問い合わせでいただいた個人情報</h2>
      <p>メールや X でお問い合わせいただいた際のお名前・メールアドレスなどは、お問い合わせへの回答のためにのみ使用し、ご本人の同意なく第三者に提供することはありません（法令に基づく場合を除きます）。</p>

      <h2>免責事項</h2>
      <p>当サイトの折り方やアニメーションは、できるかぎり正確になるよう作成していますが、その正確性や完全性を保証するものではありません。当サイトの情報を利用したことによって生じたいかなる損害についても、責任を負いかねます。紙の端で手を切ったり、小さなお子さまが紙を口に入れたりしないよう、ご注意ください。</p>
      <p>当サイトからリンクしている外部サイトの内容については、責任を負いかねます。</p>

      <h2>著作権について</h2>
      <p>当サイトの文章・図・アニメーションの著作権は運営者に帰属します。紙飛行機・かぶと・いぬの顔・ねこの顔・チューリップ・コップ・鶴は、昔から伝わる伝承作品です。</p>

      <h2>改定</h2>
      <p>このポリシーは、必要に応じて予告なく改定することがあります。</p>
      <p class="note">制定：${YEAR}年12月</p>
    </section>`,
});

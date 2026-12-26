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
// ヘッダーのタイトルの横に出す
const VERSION_BASE = '1.1';
const VERSION = (() => {
  let n = 0;
  try { n = +require('child_process').execSync('git rev-list --count HEAD', { cwd: root }).toString().trim(); } catch (e) { /* git なし */ }
  // GitHub Actions では、マージしたあとのコミットでビルドするので + 1 しない
  return { label: `v${VERSION_BASE}.${n + (process.env.GITHUB_ACTIONS ? 0 : 1)}` };
})();
// Cloudflare Pages は .html なしのURLが正式（cat.html → /cat に転送される）
const pageUrl = (file) => BASE_URL + file.replace(/(^|\/)index\.html$/, '$1').replace(/\.html$/, '');
const CONTACT = {
  mail: 'apoplexy.yyyy@gmail.com',
  x: 'apoplexy_yyyy',
  // 匿名フォーム（Google フォーム）。formEntry の欄に、送った人が見ていたページの URL を入れて開く
  form: 'https://docs.google.com/forms/d/e/1FAIpQLSc7MyyJaD1YJLHzS2oYbVgQaono_sFIBUAHIID68HomW41pHQ/viewform',
  formEntry: 'entry.1060293604',
};

// Cloudflare Turnstile（投稿フォームのロボット対策）のサイトキー。空のあいだは確認の欄を出さない
const TURNSTILE_SITEKEY = '0x4AAAAAAG52CiP6OxbS5PTL';

const WRITTEN = [];  // 作ったページ（公開用フォルダ dist/ に入れる）
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// ---- 作品 -----------------------------------------------------------------
// 下書き：まだ確認していない作品。ページもリンクも作らず、公開しない
const DRAFT = ['heart', 'rabbit', 'envelope', 'butterfly', 'lily', 'fish'];
const ALL_MODELS = [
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
      ['ふちは2回に分けて折り上げる', '手順5・6で、手前の1枚だけを2回折り上げて、かぶとのふちを作ります。1回目は角の先が上の三角のまん中あたりに届くまで深めに折ると、2回目のあと、ふちの上に小さな三角が飛び出します。うしろの1枚まで一緒に折らないよう注意しましょう。'],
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
    id: 'pakupaku', name: 'パクパク', level: 1, steps: 6, time: '約3分',
    paper: '正方形の折り紙1枚（15cm角がおすすめ）',
    desc: '指を入れて口をぱくぱく動かせる、遊べる伝承折り紙「パクパク」の折り方。ざぶとん折り2回と折りすじだけでできる6手順を、完成後の立体の動きまでアニメーションで解説します。',
    intro: [
      'パクパクは、4つのふくろに指を入れて、口を開けたり閉じたりして遊ぶ伝承折り紙です。内側に色や数字を書けば、占い遊びにも使えます。',
      '折り方は、四つの角をまん中に合わせる「ざぶとん折り」を、うら返して2回くり返し、たてと横に折りすじをつけるだけ。最後に、うら側の4つの袋へ下から指を入れて動かすと、前後の口と左右の口が交互に開いたり閉じたりします。完成すると、その立体の動きを見られます。',
    ],
    points: [
      ['最初の×の折りすじで中心を決める', 'ななめの折りすじをつけておくと、ざぶとん折りで四つの角をまん中にぴったり合わせられます。角がずれると、内側の4つの三角や裏の4つの袋の大きさがそろいません。'],
      ['2回目のざぶとん折りはうら返してから', '1回目のざぶとん折りのあと、紙をうら返してから、もう一度角をまん中へ折ります。1回目の角が、あとで指を入れる4つのふくろになります。'],
      ['たて・横の折りすじはしっかり', '手順5の折りすじが、口の開く線になります。山・谷どちらにも折れるように、折って戻すときにしっかり折り目をつけておくと、ぱくぱくよく動きます。'],
      ['指は4つのふくろに1本ずつ', '裏の4つの四角が、それぞれ独立した袋になっています。両手の親指と人さし指を1本ずつ入れ、左右の手を寄せたり離したり、指を開いたり閉じたりすると、前後の口と左右の口が交互に開きます。'],
    ],
    faq: [
      ['口が開きません', '手順5のたてと横の折りすじが弱いと、口が開きにくくなります。一度平らに戻して、折りすじを両方向にしっかり折り直してみてください。'],
      ['指が入りません', '指を入れるのは、うら側に並んだ4つの四角い袋です。四角の、まん中に向いた角のあたりから、そっと指を差しこむと入りやすくなります。'],
      ['占い遊びはどうやるの？', '内側の4つの三角に色や数字、裏の四角に絵などを書きます。相手が選んだ数だけ口を開け閉めして、開いたところに書いた答えを読み上げて遊びます。'],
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
  {
    id: 'heart', name: 'ハート', level: 1, steps: 6, time: '約3分',
    paper: '正方形の折り紙1枚（赤・ピンクなど）',
    desc: '6手順で折れる定番のハートの折り方。角を中心に合わせて折り上げていく動きを、1手ずつアニメーションで確認できます。',
    intro: [
      'ハートは、折り紙の定番として人気が高く、カードやプレゼントの飾りにぴったりの作品です。最初に十字の折りすじをつけてから、上下の角を折り、左右をななめ上に折り上げるだけで、きれいなハートの形ができあがります。',
      'ピンクや赤の折り紙はもちろん、もようの入った折り紙や小さめの紙で折ってもかわいく仕上がります。うしろの面にメッセージを書いて渡すのもおすすめです。',
    ],
    points: [
      ['十字の折りすじを正確に', '手順1でつける十字の折りすじの交点が、次の手順2で角を合わせる目印になります。角と角をぴったり合わせて、しっかりすじをつけましょう。'],
      ['手順3は上のふちのまん中へ', '手順3で下の角を折り上げるときは、手順2で折ってできた「上のまっすぐなふち」のまん中に角の先を合わせます。'],
      ['左右のふちを縦線に合わせる', '手順4では、下のまっすぐなふちがまん中の縦線に重なるように折り上げます。左右の角度がそろうと、バランスのよいハートになります。'],
      ['仕上げの角は少しずつうしろへ', '手順5・6でとがった角をうしろへ山折りにすると、ハートの丸みが出ます。表から形を見ながら、少しだけ折るのがコツです。'],
    ],
    faq: [
      ['左右の大きさがずれてしまいます', '手順4で下のふちをまん中の縦線に合わせるとき、下の角（ハートの先）がずれないように押さえながら折ると左右がそろいます。'],
      ['角の丸みはどれくらい折ればいいですか？', '少し折るだけでもきれいな丸みが出ます。折りすぎるとハートが小さくなるので、数ミリから1cm ほどを目安にしてください。'],
    ],
  },
  {
    id: 'rabbit', name: 'うさぎの顔', level: 1, steps: 4, time: '約2分',
    paper: '正方形の折り紙1枚、目や鼻を描くペン',
    desc: '耳が長いうさぎの顔の折り方。三角に折った紙から、左右の耳を折り上げて作る4手順をアニメーションで紹介します。',
    intro: [
      'うさぎの顔は、三角に折った紙の左右の角を細長く折り上げて、長い耳を作る作品です。折り線の角度を変えると、耳の長さや開き方を調整できます。',
      '白やピンクの折り紙で折り、最後に目と鼻を描けばできあがり。耳の先を少し外側へ開くと、うさぎらしい表情になります。',
    ],
    points: [
      ['最初の三角をそろえる', '角と角をぴったり合わせて折ると、左右の耳の大きさがそろいやすくなります。'],
      ['耳は細長く折り上げる', '左右の角を、下のふちから斜め上へ折ります。折り線の始まりを中央寄りにすると、耳が長くなります。'],
      ['頭の角をうしろへ折る', '上の角を山折りにしてうしろへ折り、耳のあいだの頭を平らに整えます。'],
    ],
    faq: [
      ['耳の長さを変えられますか？', '耳を折り上げる角度を立てると短く、横に寝かせると長く見えます。'],
      ['顔の形が細くなります', '耳を折る線の始まりを、下のふちの中央から少し外側へずらすと顔が広めに残ります。'],
    ],
  },
  {
    id: 'envelope', name: '手紙入れ', level: 1, steps: 4, time: '約3分',
    paper: '正方形の折り紙1枚',
    desc: '正方形の折り紙で作る小さな手紙入れ。左右をたたみ、上下の角を重ねて閉じる4手順をアニメーションで紹介します。',
    intro: [
      '正方形の紙1枚で作れる、簡単な手紙入れです。折ったあとに小さなメモやメッセージカードを入れられます。',
      '両面に色や模様のある紙を使うと、ふたを開けたときも華やかです。最後にシールを貼ったり、ふたに絵を描いたりして仕上げましょう。',
    ],
    points: [
      ['左右の角を中心に合わせる', '左右の角を紙の中心にそろえて折ると、手紙入れの幅が整います。'],
      ['下の角を折り上げる', '左右の折った部分に重ねるように、下の角を中心まで折り上げます。'],
      ['上の角をふたにする', '上の角を下へ折り、手紙入れのふたにします。折り目をしっかりつけると閉じやすくなります。'],
    ],
    faq: [
      ['ふたが開いてしまいます', 'ふたの先を下の折り目の内側に差し込むか、小さなシールで留めてください。'],
      ['どんな紙が向いていますか？', '一般的な折り紙で作れます。厚い紙はふたを重ねにくいので、薄めの紙がおすすめです。'],
    ],
  },
  {
    id: 'butterfly', name: 'ちょうちょ', level: 1, steps: 4, time: '約2分',
    paper: '正方形の折り紙1枚（両面に色がある紙もおすすめ）',
    desc: '三角に折った紙から羽を作る、かんたんなちょうちょの折り方。4手順をアニメーションで確認できます。',
    intro: [
      'ちょうちょは、三角に折った紙の左右を羽の形に折り上げて作ります。手順が少なく、色とりどりの紙でたくさん作って壁やカードを飾るのにもぴったりです。',
      '左右の羽の角度を変えると、羽ばたいているような形にもなります。最後に胴体や模様を描いて、自分だけのちょうちょに仕上げましょう。',
    ],
    points: [
      ['最初の三角をきれいに折る', '角と角をぴったり合わせ、折り目をまっすぐつけます。三角の形が、左右の羽の土台になります。'],
      ['左右の羽を同じ角度に', '左右の角を斜め上へ折り上げます。折る角度をそろえると、羽が左右対称に見えます。'],
      ['羽を少し開いて整える', '折った羽を指でやさしく開き、左右の高さと広がりを整えます。'],
    ],
    faq: [
      ['羽の大きさが違います', '折る前に紙の中心を確認し、左右の折り線が同じ角度になるように合わせてください。'],
      ['飾り方のおすすめは？', '羽に模様を描いたり、何色か作って糸でつないだりすると、壁飾りやモビールにできます。'],
    ],
  },
  {
    id: 'lily', name: 'ゆりの花', level: 2, steps: 11, time: '約6分',
    paper: '正方形の折り紙1枚（花の色が外側に出るように始めます）',
    desc: 'つぶし折りと花弁折りに挑戦する、ゆりの花の折り方。花の基本形までを11手順でアニメーション解説します。',
    intro: [
      'ゆりの花は、折りすじをつけてから紙を開いてつぶす「つぶし折り」と、中央を持ち上げながら花びらの形にたたむ「花弁折り」を使う作品です。基本の折り方を順に練習しながら、4枚の細長い花びらを作ります。',
      '手順が進むと紙が何枚も重なります。小さな紙では折りにくくなるので、最初は15cmほどの折り紙で、折り目をていねいにつけながら進めましょう。',
    ],
    points: [
      ['最初のつぶし折りで四角を作る', 'ふくろを開くときは、角をつぶさず、左右の折りすじが中心に集まるように平らに整えます。'],
      ['花弁折りの前に折りすじをつける', '左右のふちと上の角を先に折って戻すと、花弁折りで紙がその線に沿って動きます。'],
      ['中央を持ち上げながらたたむ', '花弁折りでは、下の角を持ち上げる動きと、左右を内側へ寄せる動きを一緒に進めます。紙を無理に引っぱらず、折りすじに沿ってたたみましょう。'],
      ['裏側も同じように折る', '裏返した面にも同じ折りすじをつけ、花弁折りをすると4枚の花びらの基本形になります。'],
    ],
    faq: [
      ['花弁折りの途中で紙が浮きます', '持ち上げる前に、左右の折りすじを指でしっかりなぞっておくと、紙がたたみやすくなります。'],
      ['紙が厚くて折りにくいです', '薄手の折り紙を使い、最初は大きめの15cm角で折るのがおすすめです。'],
    ],
  },
  {
    id: 'yakko', name: 'やっこさん', level: 2, steps: 11, time: '約5分',
    paper: '正方形の折り紙1枚（15cm角がおすすめ）',
    desc: '四隅をまん中に合わせる「ざぶとん折り」を3回重ねて作る、伝承折り紙のやっこさん。左右のそでとはかまを開くまでの全11手順をアニメーションで解説します。',
    intro: [
      'やっこさんは、江戸時代の武家の奉公人「奴（やっこ）」の姿を表した、昔から親しまれている伝承折り紙です。四角い頭、左右に張り出したそで、下のはかまで、着物姿の人の形になります。',
      '折り方は、四つの角をまん中に合わせる「ざぶとん折り」を、紙をうら返しながら3回くり返すだけ。最後にうら返すと小さな四角が4つ並ぶので、そのうち3つを開いてつぶし、残りの1つを頭にします。はさみも、のりも使いません。',
    ],
    points: [
      ['最初に×の折りすじをつける', 'ななめの折りすじでまん中の点がはっきりするので、3回のざぶとん折りで角をぴったり合わせられます。角がずれると、最後の4つの四角の大きさがそろいません。'],
      ['3回目はしっかり押さえる', '3回目のざぶとん折りは紙が8枚以上重なって厚くなります。指のつめで折り目をしごいておくと、袋を開くときに形が崩れにくくなります。'],
      ['開くのは3つだけ', 'うら返したあとの4つの四角のうち、上の1つは頭なので開きません。右と左はたての長方形（そで）、下は横長の長方形（はかま）になるように、まん中の切れ目から開いてつぶします。'],
    ],
    faq: [
      ['どの四角を頭にすればいいですか？', 'どれでもかまいません。4つは同じ形なので、いちばんきれいに折れた四角を頭にして、残りの3つを開きます。'],
      ['四角を開くと破れそうです', '紙が厚い部分なので、開く前に四角のまわりの折り目を軽くゆるめておきます。小さい紙は開きにくいので、15cm角以上の紙がおすすめです。'],
      ['顔は描いたほうがいいですか？', '描かなくてもかまいませんが、頭に目と口を描くと、ぐっとやっこさんらしくなります。何人か折って並べるのも楽しいです。'],
    ],
  },
  {
    id: 'frog', name: 'ぴょんぴょんガエル', level: 3, steps: 16, time: '約10分',
    paper: '正方形の折り紙1枚（15cm角がおすすめ）、顔を描くペン',
    desc: 'おしりを指で押さえてはなすと、ぴょんと跳ねるカエルの折り方。三角にたたむところや、後ろ足の角を引き出すところまで、全16手順をアニメーションで解説します。',
    intro: [
      'ぴょんぴょんガエルは、折ったあとに跳ばして遊べる伝承折り紙です。おしりのところを紙のばねにしてあり、指で押さえてはなすと、前へ跳ねます。',
      '前足と後ろ足のある形なので手順は少し多めですが、はさみものりも使いません。つまずきやすいのは、上を三角にたたむ手順5と、間の角を引き出す手順10の2か所。どちらも紙の動きをくり返し見ながら折ってみてください。',
    ],
    points: [
      ['三角にたたむ前に折りすじを強めに', '手順3と手順4の折りすじがしっかりついていると、手順5で左右を内側へ押しこむだけで、自然に三角にたためます。うまくいかないときは、折りすじをもう一度なぞってください。'],
      ['三角の下をくぐらせて折る', '手順7で折るのは、三角の下にある紙だけです。三角の左右を少し持ち上げ、その下で左右のふちをまん中に合わせます。'],
      ['角は、つまんで横へ引き出す', '手順10では、折り上げた帯を少し開くと、内側に左右の角が見えます。角をつまんで真横へ引き出し、帯を閉じるように平らにつぶすと、左右のとがった舟の形になります。'],
      ['最後のじゃばらが、ばねになる', '手順13と手順14の折り目が、跳ねる力のもとです。紙が厚いところなので指のつめで押さえますが、つぶしきらずに少し浮かせておくと、よく跳ねます。'],
    ],
    faq: [
      ['どうやって跳ばしますか？', '机に置いて、おしりのふちを指で軽く押さえ、指をうしろへすべらせるようにしてはなします。強く押すより、ふちの近くを押すほうがよく跳ねます。'],
      ['あまり跳ねません', 'おしりのじゃばらが開ききっているか、つぶれています。手順13と手順14の折り目をつけ直し、横から見てZの形に少し浮くくらいに整えてください。'],
      ['紙が厚くて折りにくいです', '後半は紙が何枚も重なります。薄めの折り紙を使うか、15cm角より大きい紙で折ると楽になります。'],
    ],
  },
  {
    id: 'nisoubune', name: 'にそうぶね', level: 2, steps: 6, time: '約4分',
    paper: '正方形の折り紙1枚（15cm角がおすすめ）',
    desc: '同じ形の舟が2そう並ぶ、伝承折り紙のにそうぶね。かくれた角を引き出すところまで、全6手順をアニメーションで解説します。',
    intro: [
      'にそうぶねは、名前のとおり2そうの舟が横に並んだ形の伝承折り紙です。ふちをまん中に合わせて折ったあと、中にかくれている四つの角を外へ引き出すと、とがった舟の先が現れます。',
      '手順は6つと短めですが、角を引き出すところは、だましぶねなどほかの作品にも出てくる大切な折り方です。ここで慣れておくと、次の作品が楽になります。',
    ],
    points: [
      ['まん中の線にぴったり合わせる', '手順2と手順3では、ふちをまん中の折りすじに合わせます。すきまや重なりがあると、2そうの舟の大きさがそろいません。'],
      ['角は、つまんで真横へ引き出す', '手順4では、下の段の内側にある角を左右の指でつまみ、横へ引き出します。先がとがったら、下の段を平らに押さえます。手順5の上の段も同じです。'],
      ['最後はうしろへ半分に', '手順6は山折りです。折りにくいときは、紙をうら返して谷折りにしても同じ形になります。'],
    ],
    faq: [
      ['角がうまく引き出せません', '折った段を少し起こして、内側にある紙の角を見つけてください。その角だけをつまむと、すっと出てきます。'],
      ['舟が2そうに見えません', '折り上がりは平らに重なっています。下のほうを指で少し開くと、手前とうしろの舟が並んで見えます。'],
    ],
  },
  {
    id: 'damashibune', name: 'だましぶね', level: 2, steps: 8, time: '約5分',
    paper: '正方形の折り紙1枚（15cm角がおすすめ）',
    desc: '帆をつまんでいたはずなのに、目を開けると舟の先を持っている。手品のように遊べる伝承折り紙、だましぶねの折り方を全8手順のアニメーションで解説します。',
    intro: [
      'だましぶねは、折ったあとに友だちや家族をびっくりさせて遊ぶ伝承折り紙です。帆のついた舟の形をしていて、折り方をひとつ変えるだけで、帆だったところが舟の先に入れかわります。',
      '手順5まではにそうぶねと同じです。そこから上の段の先を立てて、片方を折り下げると、帆の1つある舟になります。',
    ],
    points: [
      ['十字の折りすじを正確に', '手順1の折りすじが、左右・上下のふちを合わせる目印になります。ここがずれると、帆と舟の先の大きさがそろわず、しかけがわかりやすくなってしまいます。'],
      ['帆の先はまん中でそろえる', '手順6では、左右の先をななめに折り上げて、まん中で並べます。2つの先の高さが同じになっているか確かめましょう。'],
      ['遊び方', '友だちに帆の先をつまんで、目をつぶってもらいます。そのあいだに、舟の左右の先を、手前とうしろへそれぞれななめに折り下げます。目を開けると、つまんでいた帆が舟の先に変わっています。'],
    ],
    faq: [
      ['しかけがうまくいきません', '折り下げるのは、つまんでもらっていない左右の先だけです。帆の部分は動かさないで、ななめの折りすじのところで折ります。'],
      ['折り目がゆるんで形がくずれます', '何度も遊ぶとゆるみやすいので、ななめの折り目を前とうしろの両方へ折って、くせをつけておくと動かしやすくなります。'],
    ],
  },
  {
    id: 'hakama', name: 'はかま', level: 3, steps: 14, time: '約8分',
    paper: '正方形の折り紙1枚（15cm角以上がおすすめ）',
    desc: 'やっこさんと同じ「ざぶとん折り」を3回重ね、うらの紙を開いて作る伝承折り紙のはかま。全14手順をアニメーションで解説します。',
    intro: [
      'はかまは、着物の下にはく「袴」の形をした伝承折り紙です。やっこさんといっしょに折って、上下に並べて遊ばれてきました。',
      '四つの角をまん中に合わせるざぶとん折りを3回くり返すところまでは、やっこさんと同じです。そのあと上下の四角をつぶし、うらに集まった紙を外へ開き、最後に上下に半分に折ると、2本の足に分かれたはかまになります。',
    ],
    points: [
      ['3回のざぶとん折りをていねいに', '角がまん中からはみ出さないように折ります。3回目は紙が厚いので、指のつめで折り目をしごいておきましょう。'],
      ['つぶすのは上下の2つだけ', '手順8と手順9で開いてつぶすのは、向かい合った2つの四角です。残りの2つは、そのままにしておきます。'],
      ['うらの角は、4つとも外へ開く', '手順11では、まん中に集まった角を外へ開きます。紙が重なっているので、いっしょに動く紙をまとめてつまみ、破らないようにゆっくり開きます。'],
      ['左右の紙を開く', '手順13では、まん中で向かい合っている紙を左右へ開きます。上下の四角が押さえになっているところなので、無理に引っぱらず、少しずつ広げてください。'],
      ['最後は、足を開きながら半分に', '手順14では、まん中のよこの線で上下に折りながら、左右の足を下へ向けます。先にななめの折りすじを軽くつけておくと、自然にたためます。'],
    ],
    faq: [
      ['やっこさんとつなげられますか？', '同じ大きさの紙で折って、やっこさんの下に並べると着物姿になります。離れやすいときは、うらからテープで軽くとめてください。'],
      ['紙が破れそうになります', '小さい紙や厚い紙では、開くところに力がかかります。15cm角より大きい、薄めの紙で折ると楽になります。'],
    ],
  },
  {
    id: 'habatakutori', name: 'はばたくとり', level: 3, steps: 15, time: '約10分',
    paper: '正方形の折り紙1枚（15cm角がおすすめ）',
    desc: '尾を引くと羽がぱたぱたと動く、伝承折り紙のはばたくとり。鶴の基本形から首・尾・頭を作るまで、全15手順をアニメーションで解説します。',
    intro: [
      'はばたくとりは、尾をそっと引くと羽が上下に動く、遊べる伝承折り紙です。手順10までは鶴と同じ「鶴の基本形」を折ります。',
      '鶴とのちがいは、首になるほうだけを細くして、尾は太いまま残すところです。首と尾は中割り折りで左右に出します。',
    ],
    points: [
      ['細くするのは首だけ', '手順11と手順12では、うら返して同じほうの足を、表とうらの両方から細く折ります。もう一方の足は折らずに、太いまま尾にします。'],
      ['中割り折りは、先に折りすじを', '手順13から手順15は、先に同じ線でふつうに折って折りすじをつけておくと、間を開いて中へ折りこみやすくなります。'],
      ['羽の動かし方', '片方の手で首の付け根の下を持ち、もう片方の手で尾の先をつまんで、ななめうしろへそっと引いたり戻したりします。強く引くと破れるので、少しずつ動かしてください。'],
    ],
    faq: [
      ['羽が動きません', '羽の付け根が固く折れていると動きにくくなります。羽を軽く外へ広げて、まるみをつけておくと、動きが伝わりやすくなります。'],
      ['どちらが首で、どちらが尾ですか？', '手順11と手順12で細く折ったほうが首、太いままのほうが尾です。'],
      ['正方基本形でつまずきます', '手順3と手順4は、鶴とまったく同じ折り方です。「この手順をくり返す」を使って、ふくろを開いてつぶす動きを何度か見てみてください。'],
    ],
  },
  {
    id: 'orihazuru', name: 'おりはつる', level: 3, steps: 29, time: '約20分',
    paper: '正方形の折り紙1枚（15cm角以上がおすすめ）',
    desc: '羽をじゃばらにたたんだ、休んでいるような姿の鶴。鶴の基本形から羽・首・頭を作り、羽を扇のように開くまで、全29手順をアニメーションで1手ずつ解説します。',
    intro: [
      'おりはつるは、羽を広げた鶴とはちがって、羽を細くたたんで休んでいるような姿の鶴です。手順10までは鶴と同じ「鶴の基本形」で、そこから表とうらに1枚ずつ、じゃばらの羽を折ります。',
      '全29手順と長めですが、後半は表とうらで同じ折り方をくり返します。まず片方の羽をしっかり覚えれば、うらは左右が反対になるだけです。',
    ],
    points: [
      ['鶴の基本形をていねいに', '手順10までの形がずれていると、あとの羽や首もずれます。角とふちをまん中の線にきちんと合わせておきましょう。'],
      ['羽は、下の角を中心に折る', '手順14から手順18は、どれも右下の角を中心にして、上・下と向きを変えながら折ります。折るたびに細くなり、じゃばらが重なって羽の形になります。'],
      ['うらは左右が反対', '手順21から手順25は、手順14から手順18と同じ折り方です。うら返しているので、こんどは左下の角が中心になります。'],
      ['首は少しずつ細く', '手順26と手順28は、首の片側の手前の紙だけを、2枚の間へ折りこみます。首の2枚が離れたままなので、最後の中割り折りで頭を作れます。紙が厚くなっているので、羽の付け根を押さえながら折ると形がくずれません。'],
      ['できあがったら羽を開く', '首の下のほうを左右に少し開いて、上から見るとV字になるようにします。その両わきから、じゃばらの羽を階段のように少しずつ外へ広げ、下のふちを机につけると、安定して立ちます。'],
    ],
    faq: [
      ['羽の折る角度がわかりません', 'ぴったり同じでなくても大丈夫です。動いている図の線と見比べて、とがった先の向きをそろえると、近い形になります。'],
      ['途中でどこを折っているかわからなくなりました', '「この手順をくり返す」で今の手順だけを何度も見るか、「戻る」で羽を折り始める手順14まで戻って見直してみてください。'],
      ['紙が厚くて折りにくいです', '後半は紙が何枚も重なります。薄めの紙か、15cm角より大きい紙で折ると楽になります。'],
    ],
  },
  {
    id: 'fish', name: 'さかな', level: 1, steps: 4, time: '約2分',
    paper: '正方形の折り紙1枚、目やウロコを描くペン',
    desc: '尾のふちを折ってくぼみを作る、横向きのさかなの折り方。4手順をアニメーションで確認できます。',
    intro: [
      'さかなは、半分に折った三角の紙の、尾のふちを折ってくぼみを作る作品です。手順が少なく、色とりどりの紙で何匹も作って水槽や壁を飾るのにもぴったりです。',
      '尾のくぼみの深さや、頭のとがり具合を変えると、いろいろな種類のさかなになります。最後に目やウロコを描いて、自分だけのさかなに仕上げましょう。',
    ],
    points: [
      ['半分に折る向きを確認', '手順1で左の角を右の角に合わせると、右を向いた三角になります。頭が右、尾が左の向きで折り進めます。'],
      ['尾の角は「少しだけ」内側へ', '手順2で尾の上下の角を折るときは、折りすじの位置を左右でそろえると、尾が左右対称に整います。'],
      ['くぼみは尾のふちのまん中', '手順3では、尾のふちのまん中の部分だけを内側へ折ります。上下の2枚が尾びれになり、間にくぼみができます。'],
    ],
    faq: [
      ['尾のくぼみが浅いです', '手順3で内側へ折る部分を、もう少し右がわまで大きく折ると、くぼみが深くなります。'],
      ['泳ぐ向きを変えたいです', '折り終わったあとで紙をうら返すか、左右に反対に折ると、反対向きのさかなにもできます。'],
    ],
  },
];
// 投稿から採用した作品（tools/import-submission.js が tools/submitted.json に追加する）
const SUBMITTED_FILE = path.join(__dirname, 'submitted.json');
const SUBMITTED = fs.existsSync(SUBMITTED_FILE) ? JSON.parse(fs.readFileSync(SUBMITTED_FILE, 'utf8')) : [];
for (const sm of SUBMITTED) {
  ALL_MODELS.push({
    id: sm.id, name: sm.name, level: sm.level, steps: sm.steps, time: sm.time || '—',
    paper: sm.paperText || '折り紙1枚',
    desc: sm.desc || `${sm.name}の折り方を、紙が動くアニメーションで1手ずつ紹介します。`,
    intro: sm.intro && sm.intro.length ? sm.intro : [sm.desc || `${sm.name}は、利用者から投稿していただいた作品です。`],
    points: sm.points || [], faq: sm.faq || [], submitted: !sm.creator, author: sm.author || '', creator: sm.creator || '', creatorUrl: /^https?:\/\//.test(sm.creatorUrl || '') ? sm.creatorUrl : '',
  });
}
// GitHub のプルリクエストで送られた作品（contrib/<id>.json）。js/contrib/<id>.js を作って読みこむ
const CONTRIB = (() => {
  const { loadAll, modelScript } = require('../lib/contrib.js');
  const { works, errors } = loadAll(ALL_MODELS.map((m) => m.id));
  if (errors.length) throw new Error('contrib の作品に問題があります（node tools/check-contrib.js で確認）：\n' + errors.join('\n'));
  fs.rmSync(path.join(root, 'js', 'contrib'), { recursive: true, force: true });
  if (works.length) fs.mkdirSync(path.join(root, 'js', 'contrib'), { recursive: true });
  for (const w of works) {
    fs.writeFileSync(path.join(root, 'js', 'contrib', w.id + '.js'), modelScript(w));
    const p = w.page;
    ALL_MODELS.push({
      id: p.id, name: p.name, level: p.level, steps: p.steps, time: p.time, paper: p.paperText,
      desc: p.desc, intro: p.intro, points: p.points, faq: p.faq, submitted: true, author: p.author, authorUrl: p.authorUrl,
    });
  }
  return works;
})();
const MODELS = ALL_MODELS.filter((m) => !DRAFT.includes(m.id));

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
    ['submit.html', '作品を投稿', 'submit'],
    ['about.html', 'このサイトについて', 'about'],
  ];
  return `  <header class="site-header">
    <a class="logo" href="index.html">
      <svg viewBox="0 0 40 40" aria-hidden="true"><path d="M4 30 L20 6 L36 30 Z" fill="#e05a47"/><path d="M20 6 L20 30 L36 30 Z" fill="#b8402f"/></svg>
      ${SITE}
    </a>
    <span class="version">${VERSION.label}</span>
    <span class="tagline">紙が動いて、1手ずつわかる折り方ガイド</span>
@@LANG@@    <a class="works-link" href="https://apoplexy-yyyy.github.io/works/" target="_blank" rel="noopener">other works <span aria-hidden="true">↗</span></a>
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
        <a href="submit.html">作品を投稿する</a>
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

// ---- 広告（忍者AdMax）-----------------------------------------------------
// タグは document.write で書かれるので、ページの読み込み中にその場で出す。スマホ用のタグは、
// 忍者AdMax側がスマホのブラウザにだけ返すので、こちらも同じ見分け方（UA）でどちらを出すか決める
const AD_TAGS = {
  pcTop: '865b76d52f78063127dd8d155e38385e',      // PC インライン 728x90
  pcBottom: 'bd3b7e25e98db542474f3c696ab81ca7',   // PC インライン 300x250
  pcSide: '98d61afc8f918a65aadbe6a1ebc15eef',     // PC 固定 右サイド 160x600
  spTop: '206712531a09879f26ad5c4ca3b0cd42',      // スマホ インライン 320x50
  spBottom: 'd2a808da2367a996cd8bb7e404be35c6',   // スマホ インライン 300x250
  spOverlay: 'c3dc803bf1bb041bd649a179b5acfaa0',  // スマホ 固定 オーバーレイ 320x50
};
// 728px の枠が入らない幅の PC では、上の枠を出さない（css の .ad-top も同じ幅で切りかえる）
const AD_HEAD = `
  <script>
    var adPhone = /iPhone|iPod|Android.*Mobile/.test(navigator.userAgent);
    if (adPhone) document.documentElement.className = 'ad-phone';
    var adSide = !adPhone && innerWidth >= 1200 && innerHeight >= 640;
    function adTag(pc, sp, minWidth) {
      var id = adPhone ? sp : innerWidth >= (minWidth || 0) ? pc : '';
      if (id) document.write('<script src="https://adm.shinobi.jp/s/' + id + '"><\\/script>');
    }
  </script>`;
const adSlot = (name, args) => `    <div class="ad ${name}"><span class="ad-label">広告</span><script>adTag(${args})</script></div>`;
const AD_TOP = adSlot('ad-top', `'${AD_TAGS.pcTop}', '${AD_TAGS.spTop}', 800`);
const AD_BOTTOM = adSlot('ad-bottom', `'${AD_TAGS.pcBottom}', '${AD_TAGS.spBottom}'`);
// 画面に固定する広告：PC は右サイド（幅と高さが足りるときだけ）、スマホは下
const AD_FIXED = `<script>adTag(adSide ? '${AD_TAGS.pcSide}' : '', '${AD_TAGS.spOverlay}')</script>`;
// 右サイドのタグは、ページ全体を data-admax-sticky-wrapper の箱に入れ直し、右に 160px あけて広告を出す。
// あとから入れ直すと、出ている広告が消え、ページも横に動くので、同じ箱と余白を先に作っておく
const AD_WRAP = [`<div data-admax-sticky-wrapper><div>
<script>if (adSide) document.currentScript.parentNode.style.marginRight = '160px';</script>\n`, '\n</div></div>\n'];
const scriptTags = (list) => list.map((s) => `  <script src="js/${s}.js"></script>`).join('\n');
// 上の枠：先に折り図のスクリプトを動かしてから広告を読む（広告が遅くても折り図は使える）
const adTopAfterApp = (list) => `${scriptTags(list)}
  <script>Origami.start();</script>

${AD_TOP}`;

// Google アナリティクス。管理ページ（noindex）には入れない
const GA_HEAD = `
  <!-- Google tag (gtag.js) -->
  <script async src="https://www.googletagmanager.com/gtag/js?id=G-MVDMVGFL79"></script>
  <script>
    window.dataLayer = window.dataLayer || [];
    function gtag(){dataLayer.push(arguments);}
    gtag('js', new Date());

    gtag('config', 'G-MVDMVGFL79');
  </script>`;

// サイトマップ（sitemap.xml）に載せる URL。管理ページ（noindex）は載せない
const SITEMAP = [];

// ---- 英語のページ（en/<ファイル名>）----------------------------------------
// 日本語のページの HTML を、英訳の表で置きかえて作る。表は js/en.js（画面と折り方の文）、js/editor/en.js（投稿エディタ）、
// tools/en-pages.js（ページの文章）。表にない文は日本語のまま出し、最後に知らせる
const NO_EN = new Map();
const EN = (() => {
  const vm = require('vm');
  const ctx = vm.createContext({});
  vm.runInContext('var window = this;', ctx);
  for (const f of ['i18n', 'en', 'editor/en']) vm.runInContext(fs.readFileSync(path.join(root, 'js', f + '.js'), 'utf8'), ctx, { filename: f });
  ctx.Origami.addEN(require('./en-pages.js'));
  return ctx.Origami;
})();
// 右上の ja / en の切りかえ。同じページの、もう一方の言語へのリンク
const langSwitch = (file, en) => {
  const item = (code, name, href, on) => (on
    ? `<span class="on" lang="${code}" aria-current="true" title="${name}">${code.toUpperCase()}</span>`
    : `<a href="${href}" lang="${code}" hreflang="${code}" title="${name}">${code.toUpperCase()}</a>`);
  return `    <span class="lang-switch" role="group" aria-label="Language">${item('ja', '日本語', '../' + file, !en)}${item('en', 'English', 'en/' + file, en)}</span>\n`;
};
// ?lang=en / ?lang=ja が付いていたら、その言語のページへ移る（ほかの指定と # は残す）
const langJump = (file, en) => `
  <script>
    (function () {
      var q = new URLSearchParams(location.search);
      if (q.get('lang') !== '${en ? 'ja' : 'en'}') return;
      q.delete('lang');
      location.replace('${en ? '../' : 'en/'}${file}' + (String(q) ? '?' + q : '') + location.hash);
    })();
  </script>`;
const alternates = (file) => [['ja', file], ['en', 'en/' + file], ['x-default', file]]
  .map(([l, f]) => `\n  <link rel="alternate" hreflang="${l}" href="${pageUrl(f)}">`).join('');
function toEnglish(html, file) {
  EN.onMissing = (s) => { if (!NO_EN.has(s)) NO_EN.set(s, file); };
  const q = (url, k, fn) => { const [a, b] = url.replace(/&amp;/g, '&').split('?'), p = new URLSearchParams(b); p.set(k, fn(p.get(k))); return esc(a + '?' + p); };
  const url = (u) => u.replace(BASE_URL, BASE_URL + 'en/');
  return EN.trHtml(html)
    .replace('<html lang="ja">', '<html lang="en">')
    .replace(/https:\/\/x\.com\/intent\/post\?[^"]*/g, (u) => q(q(u, 'text', EN.tr), 'url', url))
    .replace(new RegExp(CONTACT.form.replace(/[.?]/g, '\\$&') + '\\?[^"]*', 'g'), (u) => q(u, CONTACT.formEntry, url))
    .replace(/(property="og:url" content="|rel="canonical" href=")([^"]*)/g, (_, a, u) => a + url(u))
    .replace(/\?hl=ja"/g, '?hl=en"').replace('cloudflare.com/ja-jp/', 'cloudflare.com/')
    .replace('  <script src="js/geometry.js"></script>', `${scriptTags(['i18n', 'en'].concat(file === 'submit.html' ? ['editor/en'] : []))}\n$&`)
    .replace(/(src|href)="(js\/|css\/|icon\.svg)/g, '$1="../$2');
}

function page({ file, title, desc, active, body, model, scripts, noindex, ads }) {
  const html = `<!DOCTYPE html>
<html lang="ja">
<head>
  <meta charset="UTF-8">${noindex ? '' : '@@JUMP@@' + GA_HEAD}
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="google-adsense-account" content="ca-pub-7792739837807158">
  <title>${esc(title)}</title>
  <meta name="description" content="${esc(desc)}">
  <meta property="og:title" content="${esc(title)}">
  <meta property="og:description" content="${esc(desc)}">
  <meta property="og:type" content="${file === 'index.html' ? 'website' : 'article'}">
  <meta property="og:site_name" content="${SITE}">
  <meta property="og:url" content="${pageUrl(file)}">
  <link rel="canonical" href="${pageUrl(file)}">${noindex ? '' : '@@ALT@@'}${noindex ? '\n  <meta name="robots" content="noindex, nofollow">' : ''}
  <meta name="twitter:card" content="summary">
  <link rel="icon" href="icon.svg" type="image/svg+xml">
  <link rel="stylesheet" href="css/style.css">${ads ? AD_HEAD : ''}
</head>
<body${model ? ` data-model="${model}"` : ''}>
${ads ? AD_WRAP[0] : ''}${header(active)}

  <main>
${body}${ads ? '\n\n' + AD_BOTTOM : ''}
  </main>

${footer(file)}
${ads ? AD_WRAP[1] : ''}
${ads ? AD_FIXED : scriptTags(scripts || [])}
</body>
</html>
`;
  const save = (f, en) => {
    // 切りかえの部分は、訳したあとに入れる
    const text = (en ? toEnglish(html, file) : html)
      .replace('@@LANG@@', () => (noindex ? '' : langSwitch(file, en)))
      .replace('@@JUMP@@', () => langJump(file, en)).replace('@@ALT@@', () => alternates(file));
    fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true });
    fs.writeFileSync(path.join(root, f), text);
    WRITTEN.push(f);
    if (!noindex) SITEMAP.push(pageUrl(f));
    console.log('wrote', f);
  };
  save(file, false);
  if (!noindex) save('en/' + file, true);
}

const APP_SCRIPTS = ['geometry', 'rigid', 'layers', 'fold-engine', 'renderer', 'view3d',
  'models/plane', 'models/kabuto', 'models/dog', 'models/cat', 'models/tulip', 'models/cup', 'models/pakupaku', 'models/crane', 'models/heart', 'models/rabbit', 'models/envelope', 'models/butterfly', 'models/lily', 'models/yakko', 'models/frog', 'models/nisoubune', 'models/damashibune', 'models/hakama', 'models/habatakutori', 'models/orihazuru', 'models/fish',
  ...SUBMITTED.map((sm) => 'models/' + sm.id), ...CONTRIB.map((w) => 'contrib/' + w.id), 'app']
  .filter((s) => !DRAFT.some((d) => s === 'models/' + d));

// トップの作品カードに出す、できあがりの図（SVG）。ブラウザで全作品を組み立てると時間がかかるので、ここで描いておく
const THUMBS = (() => {
  const vm = require('vm');
  const ctx = vm.createContext({ console });
  vm.runInContext('var window = this;', ctx);
  for (const f of APP_SCRIPTS) if (f !== 'app') vm.runInContext(fs.readFileSync(path.join(root, 'js', f + '.js'), 'utf8'), ctx, { filename: f });
  const O = ctx.Origami, G = O.G, out = {};
  for (const src of O.models) {
    const m = O.Engine.compileModel(src), at = {};
    const svg = { innerHTML: '', setAttribute(k, v) { at[k] = v; } };
    const r = new O.Renderer(svg, { pad: 0.12, guides: false });
    r.setColor(m.color);
    // 立体表示がある作品は、完成後に回っている立体の1コマ（thumbT 秒目）にする
    const last = m.states[m.states.length - 1];
    const v = m.finish3d ? O.View3D.build(m) : null;
    const items = v ? O.View3D.frame(v, m.finish3d.thumbT || 2.6) : O.Engine.still(last, 1);
    r.setTarget(G.bbox((v ? items : last).map((f) => f.pts)), true);
    r.render(items, [], 0, v ? [] : [{ marks: m.compiled.flatMap((c) => c.marks || []), alpha: 1 }]);
    out[m.id] = `<svg class="thumb" aria-hidden="true" viewBox="${at.viewBox}" preserveAspectRatio="xMidYMid meet">${svg.innerHTML}</svg>`;
  }
  return out;
})();

const LEGEND = `      <div class="legend">
        <h2>折り図の記号</h2>
        <ul>
          <li><svg viewBox="0 0 60 10"><line x1="2" y1="5" x2="58" y2="5" stroke="#6b5a48" stroke-width="1.6"/></svg>紙の端</li>
          <li><svg viewBox="0 0 60 10"><line x1="2" y1="5" x2="58" y2="5" stroke="#6b5a48" stroke-width="1.6" stroke-dasharray="2 3"/></svg>前につけた折りすじ</li>
          <li><svg viewBox="0 0 60 10"><line x1="2" y1="5" x2="58" y2="5" stroke="#1f6feb" stroke-width="2.4" stroke-dasharray="7 5"/></svg>谷折り（手前に折る）</li>
          <li><svg viewBox="0 0 60 10"><line x1="2" y1="5" x2="58" y2="5" stroke="#d9480f" stroke-width="2.4" stroke-dasharray="10 4 2 4 2 4"/></svg>山折り（うしろに折る）</li>
          <li><svg viewBox="0 0 60 10"><rect width="60" height="10" fill="#e05a47"/><line x1="2" y1="5" x2="58" y2="5" stroke="#9cc3ff" stroke-width="2.2" stroke-dasharray="4 4"/></svg>うすい線：手前の紙にかくれた、奥の紙を折る</li>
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
          <div class="controls sub frames">
            <button id="btn-frame-prev" class="btn ghost" title="1コマ戻す（,）。押し続けると続けて戻ります">◁ コマ戻し</button>
            <button id="btn-pause" class="btn ghost" title="動きを止める・再開する（P）" disabled>❚❚ 一時停止</button>
            <button id="btn-frame-next" class="btn ghost" title="1コマ進める（.）。押し続けると続けて進みます">コマ送り ▷</button>
          </div>
          <div class="controls sub hold">
            <button id="btn-back" class="btn ghost" aria-pressed="false" title="押している間だけ、紙を裏から見た図になります（B）">押している間、裏を見る</button>
          </div>
          <div class="controls sub show">
            <button id="btn-arrows" class="btn ghost active" aria-pressed="true" title="折る向きの矢印を、表示する・しないを切り替えます">矢印：表示</button>
            <button id="btn-lines" class="btn ghost active" aria-pressed="true" title="谷折り・山折りの線を、表示する・しないを切り替えます">折り線：表示</button>
          </div>
          <div class="speed repeat" role="radiogroup" aria-label="この手順のくり返し">
            <span>この手順をくり返す</span>
            <label><input type="radio" name="repeat" value="" checked> しない</label>
            <label title="折り終わったら、折る前へ一瞬で戻って、また折ります"><input type="radio" name="repeat" value="jump"> 一瞬で戻る</label>
            <label title="折り終わったら、逆の動きで開いて戻り、また折ります"><input type="radio" name="repeat" value="rewind"> 巻き戻す</label>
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
          <p class="hint">キーボード：← → で手順を移動、スペースで自動再生、R でもう一度、「,」「.」でコマ送り、P で一時停止、L でくり返しの切り替え、B を押している間は裏を表示</p>
        </aside>
      </div>
    </section>`;

const stars = (n) => `<span class="stars" aria-label="難しさ ${n}/3">${'★'.repeat(n)}${'☆'.repeat(3 - n)}</span>`;

// ---- トップ ---------------------------------------------------------------
page({
  file: 'index.html',
  title: `${SITE} | 紙が動いて1手ずつわかる折り紙の折り方`,
  desc: '紙飛行機・かぶと・いぬの顔・ねこの顔・チューリップ・コップ・パクパク・鶴・やっこさん・ぴょんぴょんガエル・にそうぶね・だましぶね・はかま・はばたくとり・おりはつるの折り方を、紙が実際に折れていくアニメーションで1手ずつ解説する折り紙サイトです。つぶし折り・花弁折り・中割り折りも立体的な動きで確認できます。',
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

    <!-- 広告は一覧の上に見せるが、読み込みが遅くても一覧が先に出るよう、一覧のあとに書く（位置は css の .ad-lead） -->
    <div class="ad-lead">
    <section id="list-view">
      <h2 class="sec-title">何を折りますか？</h2>
      <p class="lead">作品を選ぶと、その作品の折り方のページが開きます。</p>
      <div id="model-list" class="cards">
${MODELS.map((m) => `        <a class="card" href="${m.id}.html" data-model="${m.id}">
          ${THUMBS[m.id]}
          <div class="card-body">
            <div class="card-title">${m.name}</div>
            <div class="card-meta">${stars(m.level)}${m.steps} 手順・${m.time}</div>
            <p class="card-desc">${esc(m.desc)}</p>
          </div>
        </a>`).join('\n')}
      </div>
${LEGEND}
    </section>

${adTopAfterApp(APP_SCRIPTS)}
    </div>

    <section class="article">
      <h2>このサイトの使い方</h2>
      <ol class="howto">
        <li><strong>作品を選ぶ</strong> … 上の一覧から折りたい作品を選びます。★の数が多いほどむずかしい作品です。</li>
        <li><strong>「折る ▶」で1手ずつ進む</strong> … ボタンを押すたびに、次の手順の紙が動いて折れます。キーボードの → でも進めます。</li>
        <li><strong>わからなければ「もう一度」</strong> … 同じ手順を何度でも再生できます。速さは「とてもゆっくり」から「とてもはやい」まで5段階で選べ、次に来たときも覚えています。</li>
        <li><strong>むずかしい動きは「コマ送り」と「くり返し」で</strong> … 動きを1コマずつ進めたり戻したりできます（押し続けると続けて動きます）。「この手順をくり返す」を選ぶと、見ている1手だけが何度も再生されます。</li>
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

      <h2>あなたの作品も投稿できます</h2>
      <p>オリジナルの作品や、ここにない伝承作品の折り方を知っていたら、<a href="submit.html">作品の投稿ページ</a>から送ってください。図の上をクリックして折り線を決めるだけで、紙が動くアニメーションの折り方を作れます。管理者が確認してから掲載します。</p>

      <h2>はじめての方へのおすすめ</h2>
      <p>折り紙がはじめての方は、手順の少ない<a href="tulip.html">チューリップ</a>や<a href="dog.html">いぬの顔</a>、<a href="cat.html">ねこの顔</a>、<a href="plane.html">紙飛行機</a>から始めてみましょう。三角に折る・ふちを線に合わせる、という基本になれたら<a href="cup.html">コップ</a>や<a href="kabuto.html">かぶと</a>へ。つぶし折りや花弁折りなどの折り方に挑戦したくなったら、<a href="crane.html">鶴</a>や、跳ばして遊べる<a href="frog.html">ぴょんぴょんガエル</a>がおすすめです。</p>
    </section>`,
  ads: true,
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

${adTopAfterApp(APP_SCRIPTS)}

    <section class="article">
      <table class="spec">
        <tr><th>難しさ</th><td>${stars(m.level)}</td></tr>
        <tr><th>手順の数</th><td>${m.steps} 手順</td></tr>
        <tr><th>目安の時間</th><td>${m.time}</td></tr>
        <tr><th>用意するもの</th><td>${esc(m.paper)}</td></tr>${m.submitted ? `
        <tr><th>作品</th><td>利用者からの投稿作品${m.author ? `（投稿：${m.authorUrl ? `<a href="${esc(m.authorUrl)}" target="_blank" rel="noopener">${esc(m.author)}</a>` : esc(m.author)}さん）` : ''}</td></tr>` : ''}${m.creator ? `
        <tr><th>創作</th><td>${esc(m.creator)}さん</td></tr>${m.creatorUrl ? `
        <tr><th>もとの折り図</th><td><a href="${esc(m.creatorUrl)}" target="_blank" rel="noopener" style="overflow-wrap:anywhere">${esc(m.creatorUrl)}</a></td></tr>` : ''}` : ''}
      </table>

      <h2>${m.name}について</h2>
${m.intro.map((p) => `      <p>${esc(p)}</p>`).join('\n')}

${m.points.length ? `      <h2>折り方のポイント</h2>
      <ol class="points">
${m.points.map(([h, t]) => `        <li><strong>${esc(h)}</strong><p>${esc(t)}</p></li>`).join('\n')}
      </ol>
` : ''}${m.faq.length ? `
      <h2>うまくいかないときは</h2>
      <dl class="faq">
${m.faq.map(([q, a]) => `        <dt>${esc(q)}</dt><dd>${esc(a)}</dd>`).join('\n')}
      </dl>
` : ''}
${LEGEND}

      <h2>ほかの作品も折ってみよう</h2>
      <ul class="related">
${others.map((o) => `        <li><a href="${o.id}.html">${o.name}の折り方</a> ${stars(o.level)}<span>${esc(o.desc)}</span></li>`).join('\n')}
      </ul>
      <p class="share-row">${shareButton(`${m.name}の折り方を、紙が動くアニメーションで1手ずつ｜${SITE}`, `${m.id}.html`)}</p>
    </section>`,
    ads: true,
  });
});

// ---- 作品の投稿 -----------------------------------------------------------
const EDITOR_SCRIPTS = APP_SCRIPTS.concat(['editor/suggest', 'editor/editor']);
page({
  file: 'submit.html',
  title: `作品を投稿する | ${SITE}`,
  desc: `あなたの折り紙作品の折り方を、画面で1手ずつ作って${SITE}に投稿できます。紙が動くアニメーションで確かめてから送れます。`,
  active: 'submit',
  body: `    <nav class="crumbs" aria-label="現在地"><a href="index.html">トップ</a> › 作品を投稿する</nav>
    <h1>作品を投稿する</h1>
    <p class="lead">折り方を画面で1手ずつ作って投稿できます。入れるのは、作品名と、紙の形、それぞれの手順の折り線だけ。図の上をクリックして折り線を決めると、紙が実際に折れるかをその場で確かめられます。説明文や紹介文は、掲載するときに管理者が書きます。</p>

    <section id="editor" class="editor">
      <div class="ed-bar">
        <select id="ed-sample" aria-label="見本の作品"></select>
        <button id="ed-new" class="btn ghost">新しく作る</button>
        <button id="ed-copy" class="btn ghost">クリップボードへコピー</button>
        <button id="ed-paste" class="btn ghost">クリップボードから読み込む</button>
        <button id="ed-export" class="btn ghost">ファイルに書き出す</button>
        <label class="btn ghost">ファイルから読み込む<input type="file" id="ed-import" accept=".json,application/json" hidden></label>
        <span class="ed-note">下書きは、このブラウザに自動で保存されます。</span>
        <span id="ed-copy-msg" role="status"></span>
        <div id="ed-paste-box" class="ed-paste" hidden>
          <label for="ed-paste-text">ここに下書きを貼り付けてください</label>
          <textarea id="ed-paste-text" rows="3" spellcheck="false"></textarea>
          <button id="ed-paste-ok" class="btn">読み込む</button>
          <button id="ed-paste-no" class="btn ghost">やめる</button>
        </div>
      </div>

      <h2>1. 作品名と紙</h2>
      <div id="ed-meta" class="ed-meta">
        <label class="ef">作品名<i>必須</i><input type="text" data-meta="model.name" maxlength="30" placeholder="例：ふうせん"></label>
        <label class="ef">投稿者の名前<i>任意</i><input type="text" data-meta="model.author" maxlength="20" placeholder="例：おりがみ太郎（ニックネーム可）"></label>
        <label class="ef">紙の形<select id="ed-paper" data-meta="model.paper"></select></label>
        <label class="ef">はじめに上にする面<select data-meta="model.startFace"><option value="front">色の面</option><option value="back">白い面</option></select></label>
      </div>

      <h2>2. 折り方</h2>
      <div class="ed-main">
        <div class="ed-canvas-col">
          <div id="ed-canvas-label" class="ed-canvas-label"></div>
          <div class="ed-canvas-wrap">
            <svg id="ed-canvas" aria-hidden="true"></svg>
            <svg id="ed-over" role="img" aria-label="折り線を指定する図"></svg>
          </div>
          <p id="ed-tool-msg" class="ed-tool-msg"></p>
          <label class="ed-grid">グリッド <select id="ed-grid"><option value="4" selected>辺の4等分</option><option value="8">辺の8等分</option><option value="0">なし</option></select></label>
          <label class="ed-after"><input type="checkbox" id="ed-after"> 選んだ手順を折ったあとの形を見る</label>
        </div>
        <div class="ed-side">
          <ol id="ed-steps" class="ed-steps"></ol>
          <div class="ed-addbar"><select id="ed-add-type" aria-label="追加する手順の種類"></select><button id="ed-add" class="btn">手順を追加</button></div>
          <div class="ed-addbar"><button id="ed-marks" class="btn ghost" title="折ると重なる辺や角を、図で少し太くします。もう目印のある手順は変えません">合わせる所の目印を自動でつける</button><span id="ed-marks-msg" class="ed-hint" role="status"></span></div>
          <p id="ed-status" class="ed-status"></p>
          <div id="ed-form" class="ed-form"></div>
        </div>
      </div>

      <h2>3. アニメーションで確かめる</h2>
      <p><button id="ed-preview" class="btn primary">プレビューを再生する</button> <span id="ed-preview-msg" class="ed-err"></span></p>
${VIEWER.replace('<section id="viewer" class="viewer">', '<section id="viewer" class="viewer" hidden>')
  .replace('          <div class="controls sub show">\n', '          <div class="controls sub">\n            <button id="btn-copy-img" class="btn ghost" title="今の図を画像（PNG）にして、クリップボードにコピーします">⧉ 画像をコピー</button>\n')}

      <h2>4. 投稿する</h2>
      <div class="article ed-rules">
        <h3>投稿の決まり</h3>
        <ul>
          <li>投稿できるのは、ご自身が考えた作品か、昔から伝わる伝承作品の折り方です。ほかの人が考えた作品を、作者の許可なく投稿しないでください。</li>
          <li>投稿された折り方は、管理者が確認・修正し、説明文などを書き加えたうえで、このサイトに掲載することがあります。掲載するかどうかは管理者が判断し、掲載しない理由はお知らせしません。</li>
          <li>掲載した作品の図・アニメーション・文章は、このサイトの一部として公開します。投稿者の名前を入れた場合は、作品ページに「投稿：〇〇さん」と表示します。入れなければ表示しません。</li>
          <li>作品名と投稿者の名前に、本名などの個人情報や、人を傷つける言葉を入れないでください。</li>
        </ul>
        <p class="note">投稿で受け取る情報については、<a href="privacy.html">プライバシーポリシー</a>をご覧ください。</p>
      </div>
      <label class="ed-agree"><input type="checkbox" id="ed-agree"> 投稿の決まりに同意します</label>
      <div id="ed-turnstile" class="ed-turnstile" data-sitekey="${TURNSTILE_SITEKEY}"></div>
      <p><button id="ed-submit" class="btn primary">この作品を投稿する</button></p>
      <p id="ed-submit-msg" role="status"></p>

      <h3>GitHub から送ることもできます</h3>
      <p>GitHub のアカウントをお持ちなら、作品のファイルを<a href="https://github.com/apoplexy-yyyy/origamiStep" target="_blank" rel="noopener">リポジトリ</a>へのプルリクエストで送ることもできます。管理者がマージすると、自動でこのサイトに載ります。投稿者の名前には、GitHub のアカウント名が入ります。LLM などで作品データを直接書いて送ることもできます。送り方は <a href="https://github.com/apoplexy-yyyy/origamiStep/blob/main/CONTRIBUTING.md" target="_blank" rel="noopener">CONTRIBUTING.md</a> をご覧ください。</p>
      <p><button id="ed-gh-save" class="btn ghost">GitHub 用のファイルを保存</button> <span id="ed-gh-msg" class="ed-err"></span></p>
    </section>`,
  scripts: EDITOR_SCRIPTS,
});

// ---- 管理ページ（検索に出さない。どこからもリンクしない）--------------------
const ADMIN_SCRIPTS = ['geometry', 'rigid', 'layers', 'fold-engine', 'renderer', 'view3d', 'app', 'editor/autopage', 'editor/admin'];
page({
  file: 'admin.html',
  title: `投稿の管理 | ${SITE}`,
  desc: '管理者用のページです。',
  active: 'admin',
  noindex: true,
  body: `    <section id="admin" class="article">
      <h1>投稿の管理</h1>
      <div id="adm-login" class="adm-login">
        <label>合言葉 <input type="password" id="adm-token" autocomplete="current-password"></label>
        <button id="adm-login-btn" class="btn">開く</button>
      </div>
      <p id="adm-msg" role="status"></p>
      <div id="adm-main" hidden>
        <div class="adm-tabs">
          <button class="btn ghost" data-tab="pending">審査待ち</button>
          <button class="btn ghost" data-tab="approved">採用</button>
          <button class="btn ghost" data-tab="rejected">却下</button>
          <button class="btn ghost" data-tab="all">すべて</button>
          <button id="adm-logout" class="btn ghost">閉じる</button>
        </div>
        <table class="adm-list">
          <thead><tr><th>受付日時</th><th>作品名</th><th>手順</th><th>状態</th><th></th></tr></thead>
          <tbody id="adm-rows"></tbody>
        </table>

        <div id="adm-detail" hidden>
          <div id="adm-head"></div>
          <div class="adm-actions">
            <button id="adm-approve" class="btn primary">採用する</button>
            <button id="adm-reject" class="btn">却下する</button>
            <button id="adm-pending" class="btn ghost">審査待ちに戻す</button>
            <button id="adm-download" class="btn ghost">データを保存（JSON）</button>
            <button id="adm-delete" class="btn ghost">削除</button>
            <textarea id="adm-memo" rows="2" maxlength="1000" placeholder="メモ（投稿者には見えません）"></textarea>
            <button id="adm-save-memo" class="btn ghost">メモを保存</button>
          </div>
          <p class="note">採用した作品をサイトに載せるには、手元で次を実行してから、いつもどおりビルドして公開します：<br><code id="adm-import"></code></p>

          <div class="adm-draft">
            <div class="adm-draft-label">作品ページ案</div>
            <div class="viewer-head"><h1 id="adm-title"></h1></div>
            <p id="adm-fold-msg" class="ed-err"></p>
${VIEWER}
            <table id="adm-spec" class="spec"></table>
            <div id="adm-text" class="article"></div>
            <p class="note">説明文・紹介文・ポイント・難しさ・時間は、折り方から自動で作っています。取り込むと、この文がそのまま入ります。直したいときは、取り込んだあとに tools/submitted.json と js/models の作品ファイルを書き換えてください。</p>
          </div>
        </div>
      </div>
    </section>`,
  scripts: ADMIN_SCRIPTS,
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
  desc: `${SITE}のプライバシーポリシー（広告配信・アクセス解析・Cookie の利用について）と免責事項です。`,
  active: 'privacy',
  body: `    <nav class="crumbs" aria-label="現在地"><a href="index.html">トップ</a> › プライバシーポリシー・免責事項</nav>
    <section class="article">
      <h1>プライバシーポリシー・免責事項</h1>

      <h2>広告の配信について</h2>
      <p>当サイトでは、第三者配信の広告サービス「忍者AdMax」（忍者ツールズ株式会社）と「Google アドセンス」を利用しています（利用を予定している場合を含みます）。広告配信事業者は、ユーザーの興味に応じた広告を表示するために Cookie（クッキー）を使用することがあります。Cookie を使用することで、当サイトや他のサイトへの過去のアクセス情報に基づいて広告を配信できます。</p>
      <p>「忍者AdMax」では、広告を配信するために、Cookie やブラウザの保存領域（localStorage）に識別用の番号を保存し、ご覧のページの URL などの情報とあわせて、忍者ツールズ株式会社と、その提携する広告配信事業者へ送ることがあります。情報の使い方と、Cookie などを止める方法は、<a href="https://corp.ninja.co.jp/isplaw/privacy/cookie/" target="_blank" rel="noopener">忍者ツールズ株式会社の案内（Cookie その他の技術の利用について）</a>をご覧ください。</p>
      <p>Google が Cookie を使用することにより、当サイトや他のサイトへのアクセス情報に基づいて、ユーザーに広告を配信することがあります。パーソナライズ広告は、<a href="https://adssettings.google.com/" target="_blank" rel="noopener">Google の広告設定</a>で無効にできます。また、<a href="https://www.aboutads.info/" target="_blank" rel="noopener">www.aboutads.info</a> にアクセスすれば、第三者配信事業者による Cookie の使用を無効にできます。</p>
      <p>Google による広告での Cookie の使用については、<a href="https://policies.google.com/technologies/ads?hl=ja" target="_blank" rel="noopener">Google のポリシーと規約（広告）</a>をご覧ください。</p>

      <h2>アクセス解析について</h2>
      <p>当サイトでは、どのページがどのくらい見られているかを知り、サイトをよくするために、Google のアクセス解析ツール「Google アナリティクス」を使用しています。Google アナリティクスは Cookie を使って、ご覧になったページ、参照元、お使いのブラウザや端末の種類、おおまかな地域などの情報を集め、Google に送ります。集めた情報から、運営者が個人を特定することはありません。</p>
      <p>情報の使われ方は、<a href="https://policies.google.com/technologies/partner-sites?hl=ja" target="_blank" rel="noopener">Google のサービスを使用するサイトやアプリから収集した情報の Google による使用</a>をご覧ください。アクセス解析を止めたいときは、ブラウザの設定で Cookie を無効にするか、<a href="https://tools.google.com/dlpage/gaoptout?hl=ja" target="_blank" rel="noopener">Google アナリティクス オプトアウト アドオン</a>をお使いください。</p>

      <h2>ブラウザに保存する情報</h2>
      <p>アニメーションの「速さ」と、矢印・折り線を表示するかどうかの設定を、次回も同じように表示するために、お使いのブラウザ（localStorage）に保存しています。また、<a href="submit.html">作品の投稿ページ</a>で作っている途中の作品（下書き）も、同じくお使いのブラウザに保存します。これらの情報は、投稿ボタンを押すまで当サイトのサーバーには送信されません。</p>

      <h2>作品の投稿でいただく情報</h2>
      <p><a href="submit.html">作品の投稿ページ</a>から投稿された場合、次の情報を受け取り、Cloudflare 社のサーバーに保存します。</p>
      <ul>
        <li>作品名と、折り方のデータ（紙の形と各手順の折り線など）</li>
        <li>投稿者の名前（入力された場合のみ。作品を掲載するときに、作品ページに表示します）</li>
        <li>受け付けた日時</li>
      </ul>
      <p>これらは、投稿の確認と、作品を掲載するために使います。連絡先は受け取りません。掲載しなかった投稿は、確認後に削除することがあります。</p>
      <p>短い時間に何度も投稿されることを防ぐため、送信元の IP アドレスを元に戻せない形（ハッシュ値）にして、10 分間だけ投稿の回数を数えます。IP アドレスそのものは保存しません。</p>
      <p>投稿がロボットによるものでないことを確かめるため、Cloudflare 社の「Turnstile」を使うことがあります。その際、お使いのブラウザや端末の情報が Cloudflare 社に送られます。詳しくは <a href="https://www.cloudflare.com/ja-jp/privacypolicy/" target="_blank" rel="noopener">Cloudflare のプライバシーポリシー</a>をご覧ください。</p>

      <h2>お問い合わせでいただいた個人情報</h2>
      <p>メールや X でお問い合わせいただいた際のお名前・メールアドレスなどは、お問い合わせへの回答のためにのみ使用し、ご本人の同意なく第三者に提供することはありません（法令に基づく場合を除きます）。</p>

      <h2>免責事項</h2>
      <p>当サイトの折り方やアニメーションは、できるかぎり正確になるよう作成していますが、その正確性や完全性を保証するものではありません。当サイトの情報を利用したことによって生じたいかなる損害についても、責任を負いかねます。紙の端で手を切ったり、小さなお子さまが紙を口に入れたりしないよう、ご注意ください。</p>
      <p>当サイトからリンクしている外部サイトの内容については、責任を負いかねます。</p>

      <h2>著作権について</h2>
      <p>当サイトの文章・図・アニメーションの著作権は運営者に帰属します。紙飛行機・かぶと・いぬの顔・ねこの顔・チューリップ・コップ・パクパク・鶴・やっこさん・ぴょんぴょんガエル・にそうぶね・だましぶね・はかま・はばたくとり・おりはつるは、昔から伝わる伝承作品です。創作した方がいる作品と、利用者から投稿された作品は、作品ページにその旨を記載しています。創作作品の著作権は、創作した方に帰属します。</p>

      <h2>改定</h2>
      <p>このポリシーは、必要に応じて予告なく改定することがあります。</p>
      <p class="note">制定：${YEAR}年12月</p>
    </section>`,
});

fs.writeFileSync(path.join(root, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${SITEMAP.map((u) => `  <url><loc>${u}</loc></url>`).join('\n')}
</urlset>
`);
console.log('wrote', 'sitemap.xml');

// 折り方の文（手順の説明・できあがりの文）は、ページではなく画面で訳すので、ここでまとめて確かめる
const MODEL_TEXTS = (() => {
  const vm = require('vm'), ctx = vm.createContext({});
  vm.runInContext('var window = this;', ctx);
  for (const f of APP_SCRIPTS) if (f !== 'app') vm.runInContext(fs.readFileSync(path.join(root, 'js', f + '.js'), 'utf8'), ctx, { filename: f });
  return ctx.Origami.models.flatMap((m) => [m.name, m.finishText || `${m.name}のできあがり！`, ...m.steps.map((s) => s.text || ctx.Origami.Engine.autoText(s))].map((s) => [s, m.id]));
})();
for (const [s, id] of MODEL_TEXTS) { EN.onMissing = (x) => { if (!NO_EN.has(x)) NO_EN.set(x, 'js/models/' + id); }; EN.tr(s); }
if (NO_EN.size) console.warn(`英訳がない文が ${NO_EN.size} 件あります（英語のページでは日本語のまま出ます。js/en.js か tools/en-pages.js に足してください）：\n` +
  [...NO_EN].map(([s, f]) => `  [${f}] ${s}`).join('\n'));

module.exports = { noEnglish: [...NO_EN.keys()], pages: WRITTEN, scripts: Array.from(new Set(['i18n', 'en', 'editor/en'].concat(APP_SCRIPTS, EDITOR_SCRIPTS, ADMIN_SCRIPTS))) };

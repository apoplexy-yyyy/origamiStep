# おりがみステップ

折り紙の折り方を、紙が実際に折れていくアニメーションで1手ずつ見せるサイトです。

公開ページ：https://origamistep.pages.dev/

- ビルド不要の素の HTML / CSS / JavaScript。`index.html` をブラウザで開くだけで動きます。
- 作品：紙飛行機・かぶと・いぬの顔・ねこの顔・チューリップ・コップ・鶴
- ページの HTML は `node tools/build-pages.js` で作ります（文章は tools/build-pages.js を編集）。
- 検証：`node tools/verify-rigid.js`（花弁折り・中割り折りの剛体の動き）、`node tools/test-collision.js`、`node tools/check-connections.js`
- デバッグ表示：作品ページの URL に `?debug` を付けると、段階ごとに止めて交差を調べられます。
- 公開（Cloudflare Pages に直接アップロード）：`node tools/make-dist.js` で `dist/` を作り、`npx wrangler pages deploy dist --project-name origamistep --branch main` を実行します。初回だけ `npx wrangler login` が必要です。

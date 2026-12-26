// 全作品（または指定した下書き JSON）を、作品ページと同じ描き方で、はじめから終わりまで1コマずつ描けるかを確かめる
//   node tools/check-play.js [作品のid または 下書き.json …]
// 途中でエラーになる手順や、座標が数でなくなる手順があると、画面ではそこから進まなくなる
const fs = require('fs'), path = require('path');
global.window = global;
const root = path.join(__dirname, '..'), load = (f) => (0, eval)(fs.readFileSync(path.join(root, 'js', f + '.js'), 'utf8'));
for (const f of ['geometry', 'rigid', 'layers', 'fold-engine', 'renderer', 'view3d']) load(f);
const O = global.Origami, args = process.argv.slice(2);
const files = args.filter((a) => a.endsWith('.json')), ids = args.filter((a) => !a.endsWith('.json'));
// 公開している作品（トップページが読みこむもの）
const all = [...fs.readFileSync(path.join(root, 'index.html'), 'utf8').matchAll(/js\/(models\/[a-z0-9-]+)\.js/g)].map((x) => x[1]);
if (ids.length || !files.length) for (const s of all) if (!ids.length || ids.includes(s.slice(7))) load(s);
const models = (O.models || []).concat(files.map((f) => Object.assign({}, JSON.parse(fs.readFileSync(f, 'utf8')).model, { id: path.basename(f) })));
let bad = 0;
for (const src of models) {
  const svg = { setAttribute() {}, innerHTML: '' }, r = new O.Renderer(svg, { pad: 0.05 });
  let m = null, n = 0;
  const draw = (where, items, guides) => {
    try {
      r.render(items(), guides || [], 1, []);
      if (/NaN|undefined/.test(svg.innerHTML)) throw new Error('座標が数になっていません');
      n++;
      return true;
    } catch (e) { bad++; console.log(`NG ${src.id} ${where}：${e.message}`); return false; }
  };
  try { m = O.Engine.compileModel(src); } catch (e) { bad++; console.log(`NG ${src.id}：${e.message}`); continue; }
  m.compiled.forEach((c, i) => {
    r.setTarget(O.G.bbox(m.states[i].concat(m.states[i + 1]).map((f) => f.pts)), true);
    if (!draw(`手順${i + 1}の図`, () => O.Engine.still(m.shown[i], 1), c.guides)) return;
    for (const cs of c.pre ? [c.pre, c] : [c]) for (let k = 0; k <= 20; k++) if (!draw(`手順${i + 1} t=${(k / 20).toFixed(2)}`, () => O.Engine.frame(cs, k / 20, { loose: 1 }))) return;
  });
  draw('完成図', () => O.Engine.still(m.states[m.states.length - 1], 1));
  if (m.finish3d) { const v = O.View3D.build(m); for (let k = 0; k <= 12; k++) if (!draw('立体', () => O.View3D.frame(v, k / 2))) break; }
  console.log(`${src.id}：${n} コマ`);
}
console.log(bad ? `${bad} 件の問題` : 'すべて OK');
process.exit(bad ? 1 : 0);

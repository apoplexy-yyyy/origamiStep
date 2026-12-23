// 英語のページ（/en/…）だけで読みこむ：画面に出す日本語の文を、英訳の表（js/en.js など）で置きかえる
//   O.addEN({ '日本語の文': 'English' })  表に足す。{0} {1} … は、そこに入る数字や言葉（中身も訳す）
//   O.tr(文)       1つの文を訳す。表になければ、日本語のまま返す
//   O.trHtml(html) 画面の部品の HTML を、文字と、title などの属性だけ訳す
(function (O) {
  'use strict';
  const JA = /[\u3040-\u30ff\u4e00-\u9fff]/;
  const dict = new Map();
  let patterns = null;
  O.addEN = (d) => { for (const k of Object.keys(d)) dict.set(k, d[k]); patterns = null; };
  O.onMissing = null;   // 表にない文を知らせる（ページを作るときの確認用）

  // {0} の入った文。決まった文字が多いもの（よりくわしいもの）から順に試す
  function compilePatterns() {
    patterns = [];
    for (const [k, v] of dict) {
      if (!/\{\d\}/.test(k)) continue;
      const order = [];
      const re = k.split(/(\{\d\})/).map((x) => {
        if (/^\{\d\}$/.test(x)) { order.push(+x[1]); return '([\\s\\S]+?)'; }
        return x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      }).join('');
      patterns.push({ re: new RegExp('^' + re + '$'), order, v, len: k.replace(/\{\d\}/g, '').length });
    }
    patterns.sort((a, b) => b.len - a.len);
  }
  // 1つの文を、表のとおりに訳す。なければ null
  function look(s) {
    if (!JA.test(s) && !dict.has(s)) return s;
    if (dict.has(s)) return dict.get(s);
    if (!patterns) compilePatterns();
    // 中身まで全部訳せる形を選ぶ。なければ、最初に合った形（中身は作品名など、訳のない言葉）
    let first = null;
    for (const p of patterns) {
      const m = p.re.exec(s);
      if (!m) continue;
      const a = [];
      p.order.forEach((n, i) => { const c = m[i + 1]; a[n] = find(c) || c; });
      const t = p.v.replace(/\{(\d)\}/g, (_, n) => a[n]);
      if (!a.some((c) => JA.test(c))) return t;
      if (first == null) first = t;
    }
    return first;
  }
  // 文がいくつか続いているときは、1文ずつ訳してつなぐ
  function find(s) {
    if (dict.has(s)) return dict.get(s);
    const parts = s.match(/[^。]+。?/g) || [];
    if (parts.length > 1) {
      const t = parts.map(look);
      if (t.every((x) => x != null && !JA.test(x))) return t.join(' ');
    }
    return look(s);
  }
  O.tr = (s) => {
    if (typeof s !== 'string' || !JA.test(s)) return s;
    const [, a, body, b] = /^(\s*)([\s\S]*?)(\s*)$/.exec(s);
    const t = find(body);
    if ((t == null || (JA.test(t) && !dict.has(body))) && O.onMissing) O.onMissing(body);
    return t == null ? s : a + t + b;
  };

  const unesc = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const INLINE = /^<\/?(a|strong|b|i|span|code)\b/;
  // 文の途中のリンクや太字は、<0>…</0> と番号に置きかえて、文まるごとで訳す（言葉の順番が変わるため）
  function segment(list) {
    const whole = list.join('');
    if (!JA.test(whole.replace(/<[^>]*>/g, ''))) return whole;
    const open = [], stack = [];
    const key = list.map((x) => {
      if (x[0] !== '<') return unesc(x);
      if (x[1] !== '/') { open.push(x); stack.push(open.length - 1); return `<${open.length - 1}>`; }
      return stack.length ? `</${stack.pop()}>` : x;
    }).join('');
    const [, a, body, b] = /^(\s*)([\s\S]*?)(\s*)$/.exec(key);
    const v = open.length ? dict.get(body) : null;
    if (v == null) return list.map((x) => (x[0] === '<' ? x : JA.test(x) ? esc(O.tr(unesc(x))) : x)).join('');
    return a + v.split(/(<\/?\d+>)/).map((x) => {
      const m = /^<(\/?)(\d+)>$/.exec(x);
      return !m ? esc(x) : m[1] ? `</${/^<(\w+)/.exec(open[+m[2]])[1]}>` : open[+m[2]];
    }).join('') + b;
  }
  O.trHtml = (html) => {
    const out = [];
    let run = [];
    const flush = () => { if (run.length) out.push(segment(run)); run = []; };
    for (const x of html.match(/<!--[\s\S]*?-->|<(script|style|textarea)\b[\s\S]*?<\/\1>|<[^>]*>|[^<]+/g) || []) {
      if (/^<(!--|script|style|textarea)/.test(x)) { flush(); if (!/^<!--/.test(x)) out.push(x); continue; }
      if (x[0] !== '<') { run.push(x); continue; }
      const tag = JA.test(x) ? x.replace(/ (title|aria-label|placeholder|content)="([^"]*)"/g, (_, k, v) => ` ${k}="${esc(O.tr(unesc(v)))}"`) : x;
      if (INLINE.test(x)) run.push(tag); else { flush(); out.push(tag); }
    }
    flush();
    return out.join('');
  };
})(window.Origami = window.Origami || {});

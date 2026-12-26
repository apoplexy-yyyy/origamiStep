// 管理ページ：投稿の一覧と作品ページ案を見て、採用・却下・メモを付ける
(function (O) {
  'use strict';
  const $ = (s, r) => (r || document).querySelector(s);
  const TOKEN_KEY = 'origami-step.admin';
  const STATUS_LABEL = { pending: '審査待ち', approved: '採用', rejected: '却下' };
  let token = '';
  let tab = 'pending';
  let current = null;

  const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const when = (iso) => { const d = new Date(iso); return isNaN(d) ? '' : `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };

  async function api(path, opts) {
    const r = await fetch('/api/admin/' + path, Object.assign({ headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' } }, opts));
    const j = await r.json().catch(() => ({}));
    if (r.status === 401) { logout(); throw new Error('合言葉が正しくありません'); }
    if (!r.ok || !j.ok) throw new Error(j.error || `エラー（${r.status}）`);
    return j;
  }
  function say(msg, bad) { const el = $('#adm-msg'); el.textContent = msg; el.className = bad ? 'ed-err' : 'ed-ok'; }

  function logout() {
    token = '';
    try { sessionStorage.removeItem(TOKEN_KEY); } catch (e) { /* なし */ }
    $('#adm-main').hidden = true;
    $('#adm-login').hidden = false;
  }
  async function login(t) {
    token = t;
    try {
      await api('list?status=pending');
      try { sessionStorage.setItem(TOKEN_KEY, t); } catch (e) { /* なし */ }
      $('#adm-login').hidden = true;
      $('#adm-main').hidden = false;
      say('');
      loadList();
    } catch (e) { say(e.message, true); }
  }

  async function loadList() {
    document.querySelectorAll('.adm-tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === tab));
    const body = $('#adm-rows');
    body.innerHTML = '<tr><td colspan="5">読み込んでいます…</td></tr>';
    try {
      const { items } = await api('list?status=' + tab);
      body.innerHTML = items.length ? items.map((it) => `<tr class="${current && current.id === it.id ? 'on' : ''}">
        <td>${esc(when(it.createdAt))}</td><td>${esc(it.name)}</td><td>${esc(it.steps)}</td>
        <td><span class="adm-status" data-s="${esc(it.status)}">${esc(STATUS_LABEL[it.status] || it.status)}</span></td>
        <td><button data-open="${esc(it.id)}">開く</button></td></tr>`).join('') : '<tr><td colspan="5">投稿はありません。</td></tr>';
    } catch (e) { body.innerHTML = ''; say(e.message, true); }
  }

  async function open(id) {
    try {
      const { item } = await api('get?id=' + encodeURIComponent(id));
      current = item;
      showDetail();
      loadList();
    } catch (e) { say(e.message, true); }
  }

  function showDetail() {
    const it = current, m = it.model;
    const box = $('#adm-detail');
    box.hidden = false;
    $('#adm-head').innerHTML = `<h2>${esc(m.name)} <span class="adm-status" data-s="${esc(it.status)}">${esc(STATUS_LABEL[it.status])}</span></h2>
      <p class="note">投稿者 ${m.author ? esc(m.author) + 'さん' : '（名前なし）'}・受付番号 ${esc(it.id)}・${esc(when(it.createdAt))}${it.reviewedAt ? '・最後の審査 ' + esc(when(it.reviewedAt)) : ''}</p>`;
    $('#adm-memo').value = it.memo || '';
    $('#adm-import').textContent = `node tools/import-submission.js ${it.id} <作品のid（英数字）>`;
    // 作品ページ案（本番の作品ページと同じ並び）
    $('#adm-title').textContent = `${m.name}の折り方`;
    const pg = O.AutoPage.build(m);
    $('#adm-spec').innerHTML = `<tr><th>難しさ</th><td>${'★'.repeat(pg.level)}${'☆'.repeat(3 - pg.level)}</td></tr>
      <tr><th>手順の数</th><td>${m.steps.length} 手順</td></tr>
      <tr><th>目安の時間</th><td>${esc(pg.time)}</td></tr>
      <tr><th>用意するもの</th><td>${esc(pg.paperText)}</td></tr>
      <tr><th>はじめに上にする面</th><td>${m.startFace === 'back' ? '白い面' : '色の面'}</td></tr>
      <tr><th>作品</th><td>利用者からの投稿作品${m.author ? `（投稿：${esc(m.author)}さん）` : ''}</td></tr>`;
    $('#adm-text').innerHTML = `<p class="note">一覧などに出る説明文：${esc(pg.desc)}</p>
      <h2>${esc(m.name)}について</h2>${pg.intro.map((p) => `<p>${esc(p)}</p>`).join('')}
      <h2>折り方のポイント</h2><ol class="points">${pg.points.map(([h, t]) => `<li><strong>${esc(h)}</strong><p>${esc(t)}</p></li>`).join('')}</ol>
      <h2>うまくいかないときは</h2><dl class="faq">${pg.faq.map(([q, a]) => `<dt>${esc(q)}</dt><dd>${esc(a)}</dd>`).join('')}</dl>`;
    O.Viewer.open(Object.assign({ id: 'sub-' + it.id, color: '#e05a47', level: pg.level, finishText: pg.finishText }, m), {
      lock: document.querySelector('main'),
      done: () => { $('#adm-fold-msg').textContent = ''; },
      fail: (e) => { $('#adm-fold-msg').textContent = 'この作品は折れませんでした：' + e.message; },
    });
    box.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  async function setStatus(status) {
    try {
      const { item } = await api('status', { method: 'POST', body: JSON.stringify({ id: current.id, status, memo: $('#adm-memo').value }) });
      current = item;
      say(`「${STATUS_LABEL[status]}」にしました。`);
      showDetail();
      loadList();
    } catch (e) { say(e.message, true); }
  }
  async function remove() {
    if (!confirm(`「${current.model.name}」の投稿を削除します。元に戻せません。よろしいですか？`)) return;
    try {
      await api('item?id=' + encodeURIComponent(current.id), { method: 'DELETE' });
      say('削除しました。');
      current = null;
      $('#adm-detail').hidden = true;
      loadList();
    } catch (e) { say(e.message, true); }
  }
  function download() {
    const blob = new Blob([JSON.stringify(current, null, 1)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `submission-${current.id}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  function init() {
    if (!$('#admin')) return;
    $('#adm-login-btn').addEventListener('click', () => login($('#adm-token').value.trim()));
    $('#adm-token').addEventListener('keydown', (e) => { if (e.key === 'Enter') login(e.target.value.trim()); });
    $('#adm-logout').addEventListener('click', logout);
    document.querySelectorAll('.adm-tabs button').forEach((b) => b.addEventListener('click', () => { tab = b.dataset.tab; loadList(); }));
    $('#adm-rows').addEventListener('click', (e) => { const b = e.target.closest('[data-open]'); if (b) open(b.dataset.open); });
    $('#adm-approve').addEventListener('click', () => setStatus('approved'));
    $('#adm-reject').addEventListener('click', () => setStatus('rejected'));
    $('#adm-pending').addEventListener('click', () => setStatus('pending'));
    $('#adm-save-memo').addEventListener('click', () => setStatus(current.status));
    $('#adm-delete').addEventListener('click', remove);
    $('#adm-download').addEventListener('click', download);
    let saved = '';
    try { saved = sessionStorage.getItem(TOKEN_KEY) || ''; } catch (e) { /* なし */ }
    if (saved) login(saved);
  }
  document.addEventListener('DOMContentLoaded', init);
})(window.Origami = window.Origami || {});

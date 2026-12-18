// /api/admin/* … 管理者用の API（投稿の一覧・取得・審査結果の記録・削除）
//   Authorization: Bearer <ADMIN_TOKEN> が必要。ADMIN_TOKEN は wrangler pages secret put で登録する
const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' },
});
const STATUSES = ['pending', 'approved', 'rejected'];

async function digest(text) {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
}
// 合言葉の確認（ハッシュどうしを、かかる時間が変わらない方法で比べる）
async function authorized(request, env) {
  if (!env.ADMIN_TOKEN) return false;
  const m = /^Bearer (.+)$/.exec(request.headers.get('Authorization') || '');
  if (!m) return false;
  const a = await digest(m[1]), b = await digest(env.ADMIN_TOKEN);
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

async function listAll(kv) {
  const items = [];
  let cursor;
  do {
    const r = await kv.list({ prefix: 'sub:', cursor });
    for (const k of r.keys) items.push(Object.assign({ id: k.name.slice(4) }, k.metadata || {}));
    cursor = r.list_complete ? null : r.cursor;
  } while (cursor);
  return items.sort((x, y) => String(y.createdAt).localeCompare(String(x.createdAt)));
}

export async function onRequest({ request, env, params }) {
  if (!(await authorized(request, env))) return json({ ok: false, error: '合言葉が正しくありません' }, 401);
  const kv = env.SUBMISSIONS;
  if (!kv) return json({ ok: false, error: '投稿の保存先が設定されていません' }, 500);
  const action = (params.path || []).join('/');
  const url = new URL(request.url);
  const method = request.method;

  if (action === 'list' && method === 'GET') {
    const want = url.searchParams.get('status') || 'all';
    const items = (await listAll(kv)).filter((it) => want === 'all' || it.status === want);
    return json({ ok: true, items });
  }

  if (action === 'get' && method === 'GET') {
    const rec = await kv.get('sub:' + url.searchParams.get('id'), 'json');
    return rec ? json({ ok: true, item: rec }) : json({ ok: false, error: '見つかりません' }, 404);
  }

  if (action === 'status' && method === 'POST') {
    const body = await request.json().catch(() => null);
    if (!body || typeof body.id !== 'string' || !STATUSES.includes(body.status)) return json({ ok: false, error: '指定が正しくありません' }, 400);
    const rec = await kv.get('sub:' + body.id, 'json');
    if (!rec) return json({ ok: false, error: '見つかりません' }, 404);
    rec.status = body.status;
    if (typeof body.memo === 'string') rec.memo = body.memo.slice(0, 1000);
    rec.reviewedAt = new Date().toISOString();
    await kv.put('sub:' + rec.id, JSON.stringify(rec), {
      metadata: { status: rec.status, createdAt: rec.createdAt, name: rec.model.name, nickname: rec.nickname, steps: rec.model.steps.length },
    });
    return json({ ok: true, item: rec });
  }

  if (action === 'item' && method === 'DELETE') {
    const id = url.searchParams.get('id');
    if (!id || !(await kv.get('sub:' + id))) return json({ ok: false, error: '見つかりません' }, 404);
    await kv.delete('sub:' + id);
    return json({ ok: true });
  }

  return json({ ok: false, error: 'その操作はありません' }, 404);
}

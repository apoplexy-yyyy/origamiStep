// POST /api/submit … 投稿エディタから作品を受け取り、「審査待ち」として KV に保存する
import { LIMITS, validateSubmission } from '../../lib/submission.mjs';

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
});

async function sha256(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// Cloudflare Turnstile（ロボット対策）の確認。
// 秘密鍵が未設定なら確認を飛ばすが、それは手元での確認用（.dev.vars に ALLOW_NO_TURNSTILE=1）のときだけ
async function verifyTurnstile(env, token, ip) {
  if (!env.TURNSTILE_SECRET) return env.ALLOW_NO_TURNSTILE === '1';
  if (!token || typeof token !== 'string') return false;
  const form = new FormData();
  form.append('secret', env.TURNSTILE_SECRET);
  form.append('response', token);
  if (ip) form.append('remoteip', ip);
  const r = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body: form });
  const j = await r.json().catch(() => ({}));
  return !!j.success;
}

const RATE = { max: 3, ttl: 600 };  // 同じ人から 10 分に 3 件まで

export async function onRequestPost({ request, env }) {
  if (!env.SUBMISSIONS) return json({ ok: false, error: '投稿の保存先が設定されていません' }, 500);
  if (!env.TURNSTILE_SECRET && env.ALLOW_NO_TURNSTILE !== '1') return json({ ok: false, error: '投稿の受け付けは準備中です。もうしばらくお待ちください' }, 503);
  const text = await request.text();
  if (text.length > LIMITS.bytes) return json({ ok: false, error: 'データが大きすぎます（100KB まで）' }, 413);
  let body;
  try { body = JSON.parse(text); } catch (e) { return json({ ok: false, error: 'データを読めませんでした' }, 400); }
  if (body.agree !== true) return json({ ok: false, error: '投稿の決まりに同意してください' }, 400);

  let sub;
  try { sub = validateSubmission(body); } catch (e) {
    if (e.userError) return json({ ok: false, error: e.message }, 400);
    throw e;
  }

  const ip = request.headers.get('CF-Connecting-IP') || '';
  if (!(await verifyTurnstile(env, body.turnstileToken, ip))) return json({ ok: false, error: 'ロボットでないことの確認ができませんでした。もう一度お試しください' }, 403);

  // 連続投稿の制限（IP はハッシュにして数えるだけで、保存しない）
  const rlKey = 'rl:' + (await sha256('origamistep:' + ip)).slice(0, 32);
  const count = +(await env.SUBMISSIONS.get(rlKey)) || 0;
  if (count >= RATE.max) return json({ ok: false, error: '短い時間に続けて投稿されています。しばらくしてからお試しください' }, 429);
  await env.SUBMISSIONS.put(rlKey, String(count + 1), { expirationTtl: RATE.ttl });

  const rand = [...crypto.getRandomValues(new Uint8Array(4))].map((b) => b.toString(16).padStart(2, '0')).join('');
  const id = Date.now().toString(36) + '-' + rand;
  const createdAt = new Date().toISOString();
  const record = { id, status: 'pending', createdAt, nickname: sub.nickname, model: sub.model, page: sub.page, memo: '' };
  await env.SUBMISSIONS.put('sub:' + id, JSON.stringify(record), {
    metadata: { status: 'pending', createdAt, name: sub.model.name, nickname: sub.nickname, steps: sub.model.steps.length },
  });
  return json({ ok: true, id });
}

export function onRequest() {
  return json({ ok: false, error: 'POST で送ってください' }, 405);
}

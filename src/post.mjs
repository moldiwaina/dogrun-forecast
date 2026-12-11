// SNS 投稿: Threads（無料・画像つき）と X（有料プランのときだけ・文章のみ）
import crypto from 'node:crypto';
import { env, fetchJson, sleep, mdw, md } from './lib.mjs';

const THREADS = 'https://graph.threads.net/v1.0';
export const threadsLen = (t) => [...t].length;
// X の文字数（全角・絵文字は2、URLは23）
export const xLen = (t) => t.replace(/https?:\/\/\S+/g, 'x'.repeat(23)).split('').reduce((n, c) => n + (c.charCodeAt(0) > 0x10ff ? 2 : 1), 0);

const areaLine = (a) => `${a.name} 土${a.days[0].mark} 日${a.days[1].mark}`;

export function composeThreads(f, texts, url, mode) {
  const [sat, sun] = f.dates;
  const head = `【PR】週末わんこおでかけ予報 ${mdw(sat)}・${mdw(sun)}${mode === 'fri' ? '（最新版）' : ''}`;
  const list = f.regions.map((r) => f.areas.filter((a) => a.region === r.id).map(areaLine).join('\n')).filter(Boolean).join('\n');
  const tail = `◎おでかけ日和 ○OK △短時間なら ✕おうちで\n\n▼エリア別のドッグラン一覧・持ち物チェックリスト\n${url}`;
  let body = texts.post;
  let text = `${head}\n\n${body}\n\n${list}\n\n${tail}`;
  while (threadsLen(text) > 490 && body.length > 30) {
    body = body.slice(0, -10).replace(/[、。]?$/, '…');
    text = `${head}\n\n${body}\n\n${list}\n\n${tail}`;
  }
  return text;
}

export function composeX(f, texts, url, mode) {
  const [sat, sun] = f.dates;
  const good = f.areas.filter((a) => a.bestScore >= 80).sort((a, b) => b.bestScore - a.bestScore).map((a) => a.name);
  const okk = f.areas.filter((a) => a.bestScore >= 60 && a.bestScore < 80).map((a) => a.name);
  // 一番多くのエリアが含まれる地方のハッシュタグを足す
  const top = f.regions.map((r) => ({ r, n: f.areas.filter((a) => a.region === r.id && a.bestScore >= 60).length })).sort((a, b) => b.n - a.n)[0];
  const tags = ['#犬とお出かけ', top?.n ? `#${top.r.hashtag}` : '#ドッグラン'].join(' ');
  const head = `【PR】週末わんこおでかけ予報 ${md(sat)}(土)・${md(sun)}(日)${mode === 'fri' ? '最新版' : ''}`;
  const build = (g, o) => [head, g.length && `◎おでかけ日和: ${g.join('・')}${g.length < good.length ? 'など' : ''}`,
    o.length && `○おでかけOK: ${o.join('・')}${o.length < okk.length ? 'など' : ''}`, `持ち物リスト・ドッグラン一覧→${url}`, tags].filter(Boolean).join('\n');
  let g = [...good], o = [...okk], text = build(g, o);
  while (xLen(text) > 280 && (g.length > 1 || o.length)) {
    if (o.length && (o.length >= g.length || g.length <= 1)) o.pop(); else g.pop();
    text = build(g, o);
  }
  return text;
}

// ---- Threads（画像つき投稿。画像は公開URLにある必要がある → サイト公開後に投稿する）
export async function postThreads(text, imageUrl, { madeWithAi }) {
  const token = env('THREADS_ACCESS_TOKEN');
  if (!token) throw new Error('THREADS_ACCESS_TOKEN が未設定');
  const uid = env('THREADS_USER_ID') || (await fetchJson(`${THREADS}/me?fields=id&access_token=${token}`)).id;
  const body = new URLSearchParams({ text, access_token: token, topic_tag: env('THREADS_TOPIC_TAG', '犬とお出かけ') });
  if (imageUrl) { body.set('media_type', 'IMAGE'); body.set('image_url', imageUrl); } else body.set('media_type', 'TEXT');
  if (madeWithAi && env('THREADS_AI_LABEL', '1') === '1') body.set('is_made_with_ai', 'true');
  const c = await fetchJson(`${THREADS}/${uid}/threads`, { method: 'POST', body });
  // 画像の処理が終わるまで待つ（最大約3分）
  for (let i = 0; i < 18; i++) {
    await sleep(10000);
    const s = await fetchJson(`${THREADS}/${c.id}?fields=status,error_message&access_token=${token}`);
    if (s.status === 'FINISHED') break;
    if (s.status === 'ERROR' || s.status === 'EXPIRED') throw new Error(`Threads の画像処理に失敗: ${s.error_message || s.status}`);
  }
  const r = await fetchJson(`${THREADS}/${uid}/threads_publish`, { method: 'POST', body: new URLSearchParams({ creation_id: c.id, access_token: token }) });
  return r.id;
}

// ---- X（API v2 / OAuth 1.0a ユーザー認証）
const pct = (s) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());
export function oauthHeader(method, url, { apiKey, apiSecret, token, tokenSecret }, nonce = crypto.randomBytes(16).toString('hex'), ts = Math.floor(Date.now() / 1000)) {
  const o = { oauth_consumer_key: apiKey, oauth_nonce: nonce, oauth_signature_method: 'HMAC-SHA1', oauth_timestamp: String(ts), oauth_token: token, oauth_version: '1.0' };
  const base = [method, pct(url), pct(Object.keys(o).sort().map((k) => `${pct(k)}=${pct(o[k])}`).join('&'))].join('&');
  o.oauth_signature = crypto.createHmac('sha1', `${pct(apiSecret)}&${pct(tokenSecret)}`).update(base).digest('base64');
  return 'OAuth ' + Object.keys(o).sort().map((k) => `${pct(k)}="${pct(o[k])}"`).join(', ');
}
export function xConfigured() {
  return ['X_API_KEY', 'X_API_SECRET', 'X_ACCESS_TOKEN', 'X_ACCESS_TOKEN_SECRET'].every((k) => env(k));
}
export async function postX(text) {
  const url = 'https://api.x.com/2/tweets';
  const auth = oauthHeader('POST', url, { apiKey: env('X_API_KEY'), apiSecret: env('X_API_SECRET'), token: env('X_ACCESS_TOKEN'), tokenSecret: env('X_ACCESS_TOKEN_SECRET') });
  const r = await fetchJson(url, { method: 'POST', headers: { authorization: auth, 'content-type': 'application/json' }, body: JSON.stringify({ text }) });
  return r.data.id;
}

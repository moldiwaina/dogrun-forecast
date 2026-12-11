// 共通の小物（依存パッケージなし）
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const p = (...xs) => path.join(ROOT, ...xs);

// .env を（あれば）読み込む。既に設定済みの環境変数は上書きしない
export function loadEnv() {
  const f = p('.env');
  if (!fs.existsSync(f)) return;
  for (const line of fs.readFileSync(f, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}
export const env = (k, d = '') => (process.env[k] ?? '').trim() || d;
export const flag = (k) => ['1', 'true', 'yes', 'on'].includes(env(k).toLowerCase());

export const readJson = (f, fallback) => (fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : fallback);
export function writeJson(f, v) {
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, JSON.stringify(v, null, 2) + '\n');
}
export function writeText(f, s) {
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, s);
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const UA = 'dogrun-forecast-bot/0.1 (weekly batch; +https://github.com/)';

// JSON API 用。失敗時は本文の頭をつけて例外にする（キーやトークンはURLから消す）
export async function fetchJson(url, opts = {}, timeoutMs = 60000) {
  const r = await fetch(url, { ...opts, headers: { 'user-agent': UA, ...(opts.headers || {}) }, signal: AbortSignal.timeout(timeoutMs) });
  const text = await r.text();
  if (!r.ok) throw new Error(`HTTP ${r.status} ${safeUrl(url)}: ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : {};
}
export const safeUrl = (u) => String(u).replace(/(access_token|key|token|secret)=[^&]+/gi, '$1=***');

// 日本時間の日付まわり
export const jstNow = (d = new Date()) => new Date(d.getTime() + 9 * 3600e3); // UTC の getter で JST を読む
export const ymd = (d) => d.toISOString().slice(0, 10);
const WD = ['日', '月', '火', '水', '木', '金', '土'];
export const weekday = (iso) => WD[new Date(iso + 'T00:00:00Z').getUTCDay()];
export const md = (iso) => `${+iso.slice(5, 7)}/${+iso.slice(8, 10)}`;
export const mdw = (iso) => `${md(iso)}(${weekday(iso)})`;

// 次の土日（金曜以前に実行 → 今週末。土曜に実行 → 今日と明日。日曜 → 今日のみではなく来週末）
export function nextWeekend(now = new Date()) {
  const j = jstNow(now);
  const dow = j.getUTCDay();
  const toSat = dow === 6 ? 0 : (6 - dow + 7) % 7 || 7;
  const sat = new Date(Date.UTC(j.getUTCFullYear(), j.getUTCMonth(), j.getUTCDate() + toSat));
  const sun = new Date(sat.getTime() + 86400e3);
  return [ymd(sat), ymd(sun)];
}

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// Discord に送る。文字列なら1通、{content, embeds} の配列なら順に送る（失敗しても処理は止めない）
export async function notifyDiscord(message) {
  const url = env('DISCORD_WEBHOOK_URL');
  if (!url) return false;
  const msgs = Array.isArray(message) ? message : [typeof message === 'string' ? { content: message } : message];
  try {
    for (const m of msgs) {
      const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, signal: AbortSignal.timeout(20000),
        body: JSON.stringify({ username: 'わんこおでかけ予報Bot', ...m, content: (m.content || '').slice(0, 1990) }) });
      if (!r.ok) throw new Error(`HTTP ${r.status} ${(await r.text()).slice(0, 120)}`);
      if (msgs.length > 1) await sleep(800);
    }
    return true;
  } catch (e) {
    console.warn(`[warn] Discord 通知に失敗: ${e.message}`);
    return false;
  }
}

export function siteUrl() {
  return env('SITE_URL', 'https://moldiwaina.github.io/dogrun-forecast/').replace(/\/?$/, '/');
}

// 実行の入口
//   node src/run.mjs build  … 天気取得 → 指数計算 → 文章 → 画像 → dist/ にサイト生成（data/state.json に予報を記録）
//   node src/run.mjs post   … 公開済みサイト（または dist/）の予報を Threads / X に投稿
//   node src/run.mjs check  … キーや設定の確認（投稿しない・AIも使わない）
// 環境変数: DRY_RUN=1（投稿しない・AIも使わない）, AI=on（DRY_RUN でもAIを使う）, MODE=thu|fri（未指定なら曜日で決定）
import fs from 'node:fs';
import { loadEnv, env, flag, p, readJson, writeJson, nextWeekend, jstNow, mdw, siteUrl, notifyDiscord, fetchJson } from './lib.mjs';
import { getWeather } from './weather.mjs';
import { summarizeArea } from './score.mjs';
import { writeTexts } from './llm.mjs';
import { pickItems, affiliateEnabled } from './products.mjs';
import { renderImages } from './image.mjs';
import { buildSite } from './site.mjs';
import { composeThreads, composeX, postThreads, postX, xConfigured } from './post.mjs';

loadEnv();
const CONFIG = readJson(p('config/areas.json'));
const STATE_FILE = p('data/state.json');
const DRY = flag('DRY_RUN');
const mode = () => env('MODE') || (jstNow().getUTCDay() === 4 ? 'thu' : 'fri');

// 前回（同じ週末）の予報と比べて、記号が変わったエリアを書き出す
function diff(prev, f) {
  if (!prev || prev.dates?.join() !== f.dates.join()) return [];
  const out = [];
  for (const a of f.areas) a.days.forEach((d, k) => {
    const before = prev.marks?.[a.id]?.[k];
    if (before && before !== d.mark) out.push(`${a.name} ${mdw(d.date)}: ${before}→${d.mark}`);
  });
  return out;
}

async function build() {
  const dates = nextWeekend();
  const m = mode();
  console.log(`[build] ${dates.join('・')} の予報（${m === 'thu' ? '木曜版' : '金曜・最新版'}）`);
  const weather = await getWeather(CONFIG.areas, dates);
  const areas = CONFIG.areas.map((a) => {
    const s = summarizeArea(weather.data[a.id]);
    return { id: a.id, name: a.name, region: a.region, ...s };
  });
  // summarizeArea で label は指数の判定（おでかけ日和など）になるので、天気の名前は wlabel に入れる
  for (const a of areas) a.days.forEach((d, k) => (d.wlabel = weather.data[a.id][k].label));
  const now = new Date();
  const state = readJson(STATE_FILE, { posts: [] });
  const forecast = {
    dates, mode: m, areas, regions: CONFIG.regions,
    weatherSource: weather.source, weatherErrors: weather.errors,
    generatedAt: now.toISOString(),
    generatedLabel: `${mdw(jstNow(now).toISOString().slice(0, 10))} ${String(jstNow(now).getUTCHours()).padStart(2, '0')}時`,
    weekIndex: Math.floor(now.getTime() / (7 * 86400e3)),
  };
  forecast.changes = diff(state.lastForecast, forecast);
  if (forecast.changes.length) console.log(`  前回からの変化: ${forecast.changes.join(' / ')}`);

  const texts = await writeTexts(forecast, m, { useAi: !DRY || env('AI') === 'on' });
  const noteCounts = {};
  for (const a of areas) for (const d of a.days) for (const n of d.notes) noteCounts[n] = (noteCounts[n] || 0) + 1;
  const items = pickItems(noteCounts);
  const pr = affiliateEnabled();
  const images = renderImages(forecast, pr);
  const dogruns = readJson(p('data/dogruns.json'), { areas: {}, sources: [] });
  const n = buildSite(forecast, texts, items, { ...dogruns.areas, _sources: dogruns.sources }, { regions: CONFIG.regions, pr, images });

  state.lastForecast = { dates, at: forecast.generatedAt, marks: Object.fromEntries(areas.map((a) => [a.id, a.days.map((d) => d.mark)])) };
  writeJson(STATE_FILE, state);
  console.log(`[build] dist/ に ${n} ファイル（文章: ${texts.by} / 天気: ${weather.source} / PR表記: ${pr ? 'あり' : 'なし（アフィリエイト未設定）'}）`);
  for (const a of areas) console.log(`  ${a.name.padEnd(4, '　')} ${a.days.map((d) => `${d.mark}${String(d.score).padStart(3)} ${d.wlabel} ${d.tmax}℃ ${d.pop}%`).join(' | ')}`);
}

async function post() {
  const m = mode();
  const url = siteUrl();
  // 本番は公開済みのサイトから読む（画像URLが実際に見られることも確かめる）。ローカル確認は dist/ から
  let f;
  if (DRY && fs.existsSync(p('dist/forecast.json'))) f = readJson(p('dist/forecast.json'));
  else {
    const want = env('EXPECT_GENERATED_AT');
    for (let i = 0; i < 10; i++) {
      f = await fetchJson(`${url}forecast.json?t=${Date.now()}`).catch(() => null);
      if (f && (!want || f.generatedAt === want)) break;
      console.log('  サイトの公開を待っています…');
      await new Promise((r) => setTimeout(r, 30000));
    }
    if (!f) throw new Error(`${url}forecast.json が読めません`);
    if (want && f.generatedAt !== want) throw new Error('サイトが最新版に更新されていません（投稿を中止）');
    const img = await fetch(`${url}card.png`, { method: 'HEAD' });
    if (!img.ok) throw new Error(`投稿用画像が見られません: HTTP ${img.status}`);
  }
  const state = readJson(STATE_FILE, { posts: [] });
  const key = `${f.dates[0]}:${m}`;
  const madeWithAi = !String(f.texts.by).startsWith('template');
  const results = [];

  const tText = composeThreads(f, f.texts, url, m);
  console.log(`---- Threads（${[...tText].length}文字）\n${tText}\n`);
  const xText = composeX(f, f.texts, url, m);
  console.log(`---- X\n${xText}\n`);
  if (DRY) {
    console.log('[post] DRY_RUN のため投稿しません');
    return sendDrafts(f, m, url, tText, xText, []);
  }

  const done = (pf) => state.posts.some((x) => x.key === key && x.platform === pf);
  if (env('THREADS_ACCESS_TOKEN') && !done('threads')) {
    const id = await postThreads(tText, `${url}card.png?v=${Date.parse(f.generatedAt)}`, { madeWithAi });
    results.push({ platform: 'threads', id });
  } else console.log(done('threads') ? '[post] Threads は投稿済み' : '[post] Threads は未設定のためスキップ');
  if (xConfigured() && flag('X_ENABLED') && !done('x')) {
    if (results.length) await new Promise((r) => setTimeout(r, 60000)); // 連続投稿を避けて少しあける
    const id = await postX(xText);
    results.push({ platform: 'x', id });
  } else console.log(done('x') ? '[post] X は投稿済み' : '[post] X は未設定（または X_ENABLED が true でない）のためスキップ');

  for (const r of results) state.posts.push({ key, ...r, at: new Date().toISOString() });
  state.posts = state.posts.slice(-200);
  writeJson(STATE_FILE, state);
  console.log(`[post] 完了: ${results.map((r) => `${r.platform}=${r.id}`).join(', ') || 'なし'}`);
  await sendDrafts(f, m, url, tText, xText, results);
}

// まだ設定していないこと（README「あなたの作業」のうち、プログラムから分かるもの）
export function pendingSetup() {
  const list = [];
  if (!env('THREADS_ACCESS_TOKEN')) list.push('Threads のトークン（README 4）… 設定するまで投稿は Discord に届く下書きを手で貼ってください');
  else if (!flag('POSTING_ENABLED')) list.push('Variables の POSTING_ENABLED=true（README 4）… いまは自動投稿していません');
  if (env('THREADS_ACCESS_TOKEN') && env('HAS_GH_PAT') === 'false') list.push('GH_SECRETS_PAT（Threads トークンの自動更新用・README 4）');
  if (!env('RAKUTEN_AFFILIATE_ID')) list.push('楽天アフィリエイトID（README 3）… いまはリンクから報酬が出ません');
  if (!env('AMAZON_ASSOCIATE_TAG')) list.push('Amazon アソシエイトのタグ（README 3・任意）');
  if (env('HAS_GROQ') === 'false') list.push('Groq のキー（README 2・Gemini が止まったときの予備・任意）');
  return list;
}

// Discord へ: 投稿したらその報告、自動投稿していないなら「手で貼れる下書き」。木曜版には残作業も添える
async function sendDrafts(f, m, url, tText, xText, results) {
  if (!env('DISCORD_WEBHOOK_URL')) return;
  if (!process.env.GITHUB_ACTIONS && !flag('NOTIFY')) return console.log('[post] ローカルなので Discord には送りません（NOTIFY=1 で送る）');
  const label = `${mdw(f.dates[0])}・${mdw(f.dates[1])} ${m === 'thu' ? '木曜版' : '金曜・最新版'}`;
  const posted = results.find((r) => r.platform === 'threads');
  const pending = m === 'thu' ? pendingSetup() : [];
  const head = posted
    ? `✅ 週末わんこおでかけ予報（${label}）を Threads に投稿しました（文章: ${f.texts.by}）`
    : `📝 週末わんこおでかけ予報（${label}）の投稿下書きです（文章: ${f.texts.by}）\nThreads に手で投稿するときは、下の画像を保存して次のメッセージの文章を貼ってください。`;
  const msgs = [{
    content: head + (pending.length ? `\n\n**まだの設定**\n${pending.map((x) => `・${x}`).join('\n')}` : ''),
    embeds: [{ title: 'サイト（エリア別ドッグラン・持ち物リスト）', url, color: 0xe8743b, image: { url: `${url}card.png?v=${Date.parse(f.generatedAt)}` } }],
  }];
  if (!posted) msgs.push({ content: tText }, { content: `X 用（280字以内）:\n${xText}` });
  if (await notifyDiscord(msgs)) console.log(`[post] Discord に${posted ? '報告' : '下書き'}を送りました`);
}

async function check() {
  const rows = [
    ['GEMINI_API_KEY', 'AI 文章（主）'], ['GROQ_API_KEY', 'AI 文章（予備1）'], ['OPENAI_API_KEY', 'AI 文章（予備2・任意）'],
    ['THREADS_ACCESS_TOKEN', 'Threads 投稿'], ['THREADS_USER_ID', 'Threads ユーザーID（任意）'],
    ['RAKUTEN_AFFILIATE_ID', '楽天アフィリエイト'], ['AMAZON_ASSOCIATE_TAG', 'Amazonアソシエイト'],
    ['X_API_KEY', 'X 投稿（有料・任意）'], ['DISCORD_WEBHOOK_URL', '失敗通知（任意）'], ['SITE_URL', `サイトURL（未設定なら ${siteUrl()}）`],
  ];
  for (const [k, label] of rows) console.log(`${env(k) ? '✓' : '–'} ${k.padEnd(22)} ${label}`);
  if (env('THREADS_ACCESS_TOKEN')) {
    const me = await fetchJson(`https://graph.threads.net/v1.0/me?fields=id,username&access_token=${env('THREADS_ACCESS_TOKEN')}`).catch((e) => ({ error: e.message }));
    console.log(me.error ? `✗ Threads トークンが使えません: ${me.error.slice(0, 120)}` : `✓ Threads: @${me.username}`);
  }
  const d = readJson(p('data/dogruns.json'), null);
  console.log(d ? `✓ ドッグラン ${Object.values(d.areas).flat().length}件（${d.updatedAt.slice(0, 10)} 取得）` : '– data/dogruns.json がありません（npm run dogruns）');
}

const cmd = process.argv[2];
const fn = { build, post, check }[cmd];
if (!fn) { console.error('使い方: node src/run.mjs build|post|check'); process.exit(1); }
fn().catch(async (e) => {
  console.error(e);
  if (!DRY || process.env.GITHUB_ACTIONS) await notifyDiscord(`⚠️ わんこおでかけ予報 ${cmd} に失敗: ${e.message.slice(0, 500)}`);
  process.exit(1);
});

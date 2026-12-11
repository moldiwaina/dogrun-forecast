// 文章づくり: Gemini（無料枠）→ Groq（Llama, 無料枠）→ OpenAI → 定型文
// AIには「文章」だけを書かせる。数字はプログラムが決め、AIの文章に元データにない数字があれば捨てて次へ回す。
import { env, sleep, mdw, md } from './lib.mjs';
import { NOTE_TEXT } from './score.mjs';

const ANGLES = [
  '一番おすすめのエリアと、その理由から書き出す',
  '季節の空気感（寒さ・暑さ・日の短さなど）から書き出す',
  '注意が必要な天気（雨・暑さ・寒さ・風）への備えから書き出す',
  'おすすめの時間帯（朝・昼・夕方）の話から書き出す',
  '土曜と日曜のどちらが向いているかの比較から書き出す',
  '持ち物の準備の話から書き出す',
];

export function factsFor(forecast) {
  return forecast.areas.map((a) => ({
    id: a.id,
    エリア: a.name,
    日別: a.days.map((d) => ({
      日付: mdw(d.date), 記号: d.mark, 判定: d.label, 天気: d.wlabel, 最高気温: d.tmax, 最低気温: d.tmin,
      降水確率: d.pop, おすすめ時間帯: d.best?.label ?? null, 注意: d.notes.map((n) => NOTE_TEXT[n]),
    })),
  }));
}

function buildPrompt(forecast, mode) {
  const angle = ANGLES[forecast.weekIndex % ANGLES.length];
  const changes = mode === 'fri' && forecast.changes?.length
    ? `\n# 昨日の予報からの変化（金曜の更新版なので、変化があれば触れる）\n${forecast.changes.map((c) => `- ${c}`).join('\n')}\n` : '';
  return `あなたは犬と暮らす人向けの「週末わんこおでかけ予報」の編集者です。
下の【予報データ】だけを根拠に、${mdw(forecast.dates[0])}・${mdw(forecast.dates[1])}の週末のおでかけ情報を書いてください。

# ルール
- 【予報データ】にない数字（気温・降水確率・日付・料金など）は書かない。数字を書くなら予報データと同じ値だけ。
- 断定しすぎない（「〜の予報」「〜そう」）。誇張・煽り・購入のお願いは書かない。
- 「おでかけOK判定」「短時間ならの判定」のように判定名をそのまま書かず、「お出かけしやすそう」「短めの散歩が安心」など自然な言葉に言いかえる。
- URL・ハッシュタグ・「PR」は書かない（プログラムが付ける）。絵文字は全体で3個まで。
- 今回の書き出し方: ${angle}
- lead: サイト冒頭の挨拶と全体のまとめ。100〜140文字。
- post: SNS投稿の本文。全国の傾向をひとことで。80〜130文字。エリア別の一覧はプログラムが下に付けるので、全エリアを並べない。
- areas: エリアごとのひとことアドバイス（各35〜60文字）。そのエリアの判定・時間帯・注意に合わせる。id はデータの id と同じにする。
${changes}
# 予報データ
${JSON.stringify(factsFor(forecast))}

# 出力（JSONのみ）
{"lead":"","post":"","areas":{"tokyo":""}}`;
}

// ---- 各社の呼び出し（JSON文字列を返す）
async function call(url, headers, body) {
  const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body), signal: AbortSignal.timeout(90000) })
    .catch((e) => ({ ok: false, status: 0, text: async () => e.message }));
  if (r.ok) return r.json();
  const err = new Error(`HTTP ${r.status}: ${(await r.text()).slice(0, 160)}`);
  err.status = r.status;
  throw err;
}
async function withRetry(fn) {
  let last;
  for (const wait of [0, 10000, 30000]) {
    if (wait) await sleep(wait);
    try { return await fn(); } catch (e) {
      last = e;
      if (![0, 429, 500, 502, 503, 504].includes(e.status)) throw e; // キー不正などは再試行しない
    }
  }
  throw last;
}
const PROVIDERS = {
  async gemini(prompt) {
    const key = env('GEMINI_API_KEY');
    if (!key) throw new Error('GEMINI_API_KEY 未設定');
    let last;
    for (const model of env('GEMINI_MODEL', 'gemini-flash-latest,gemini-flash-lite-latest').split(',').map((s) => s.trim())) {
      try {
        const j = await withRetry(() => call(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, { 'x-goog-api-key': key },
          { contents: [{ parts: [{ text: prompt }] }], generationConfig: { responseMimeType: 'application/json', temperature: 0.9 } }));
        return { text: j.candidates?.[0]?.content?.parts?.map((x) => x.text).join('') ?? '', model };
      } catch (e) { last = e; console.warn(`  Gemini(${model}) ${e.message.split('\n')[0]}`); }
    }
    throw last;
  },
  async groq(prompt) {
    const key = env('GROQ_API_KEY');
    if (!key) throw new Error('GROQ_API_KEY 未設定');
    const model = env('GROQ_MODEL', 'llama-3.3-70b-versatile');
    const j = await withRetry(() => call('https://api.groq.com/openai/v1/chat/completions', { authorization: `Bearer ${key}` },
      { model, temperature: 0.9, response_format: { type: 'json_object' }, messages: [{ role: 'user', content: prompt }] }));
    return { text: j.choices[0].message.content, model };
  },
  async openai(prompt) {
    const key = env('OPENAI_API_KEY');
    if (!key) throw new Error('OPENAI_API_KEY 未設定');
    const model = env('OPENAI_MODEL', 'gpt-4o-mini');
    const j = await withRetry(() => call('https://api.openai.com/v1/chat/completions', { authorization: `Bearer ${key}` },
      { model, response_format: { type: 'json_object' }, messages: [{ role: 'user', content: prompt }] }));
    return { text: j.choices[0].message.content, model };
  },
};

// ---- 後片づけと事実チェック
export function clean(s) {
  return String(s ?? '')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/[#＃]\S+/g, '')
    .replace(/[【\[(（]?\s*(PR|ＰＲ|広告|プロモーション)\s*[】\])）]?/g, '')
    .replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}
// 文中の数字がすべて「使ってよい数字」に入っているか
export function allowedNumbers(forecast) {
  const ok = new Set();
  for (const a of forecast.areas) for (const d of a.days) {
    [d.tmax, d.tmin, d.pop, +d.date.slice(5, 7), +d.date.slice(8, 10)].forEach((n) => n != null && ok.add(String(n)));
    if (d.best) [d.best.temp].forEach((n) => ok.add(String(n)));
  }
  for (const d of forecast.dates) ok.add(md(d));
  return ok;
}
export function numbersOk(text, ok) {
  const t = text.replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0));
  // 日付 12/13 はまとめて、それ以外は数字ごとに確認（-1℃ のマイナスは数字だけ見る）
  const dates = t.match(/\d{1,2}\/\d{1,2}/g) || [];
  if (dates.some((d) => !ok.has(d))) return false;
  // 気温・%・円などの単位つきの数字は必ずデータにあるもの。単位のない小さな数（1日・2匹など）は許す
  for (const m of t.replace(/\d{1,2}\/\d{1,2}/g, '').matchAll(/(\d+(?:\.\d+)?)\s*([℃度%％円時]?)/g)) {
    const [, n, unit] = m;
    if (ok.has(n)) continue;
    if (!unit && +n <= 3) continue;
    return false;
  }
  return true;
}

// ---- 定型文（AIが使えないとき）
export function templateText(forecast) {
  const sorted = [...forecast.areas].sort((a, b) => b.bestScore - a.bestScore);
  const good = sorted.filter((a) => a.bestScore >= 80).map((a) => a.name);
  const bad = sorted.filter((a) => a.bestScore < 40).map((a) => a.name);
  const [sat, sun] = forecast.dates.map(mdw);
  const lead = `${sat}・${sun}の週末おでかけ予報です。` +
    (good.length ? `${good.slice(0, 4).join('・')}はおでかけ日和の予報。` : 'どのエリアも天気に注意が必要な週末です。') +
    (bad.length ? `${bad.slice(0, 3).join('・')}は天気が崩れそうなので、室内で過ごせる準備も。` : '') +
    '持ち物チェックリストもあわせてどうぞ。';
  const post = (good.length ? `今週末は${good.slice(0, 3).join('・')}などでおでかけ日和の予報です。` : '今週末は天気が不安定なエリアが多めです。') +
    'おすすめの時間帯や持ち物はページにまとめました。';
  const areas = {};
  for (const a of forecast.areas) {
    const best = a.days.find((d) => d.date === a.bestDate);
    const note = best.notes[0] ? NOTE_TEXT[best.notes[0]] : '';
    areas[a.id] = `${mdw(best.date)}が${best.label}${best.best ? `。${best.best.label}がおすすめ` : ''}${note ? `。${note}` : ''}`;
  }
  return { lead, post, areas };
}

export async function writeTexts(forecast, mode, { useAi = true } = {}) {
  const fallback = templateText(forecast);
  if (!useAi) return { ...fallback, by: 'template' };
  const prompt = buildPrompt(forecast, mode);
  const ok = allowedNumbers(forecast);
  for (const [name, fn] of Object.entries(PROVIDERS)) {
    try {
      const { text, model } = await fn(prompt);
      const j = JSON.parse(text.replace(/^```(json)?|```$/g, '').trim());
      const lead = clean(j.lead), post = clean(j.post);
      if (!lead || !post) throw new Error('lead/post が空');
      if (!numbersOk(lead, ok) || !numbersOk(post, ok)) throw new Error('データにない数字を書いた');
      const areas = {};
      let replaced = 0;
      for (const a of forecast.areas) {
        const t = clean(j.areas?.[a.id]);
        if (t && t.length <= 90 && numbersOk(t, ok)) areas[a.id] = t;
        else { areas[a.id] = fallback.areas[a.id]; replaced++; }
      }
      if (replaced) console.warn(`  ${name}: ${replaced}エリア分は定型文に差し替え`);
      console.log(`[info] 文章: ${name} (${model})`);
      return { lead, post: post.slice(0, 160), areas, by: `${name}:${model}` };
    } catch (e) {
      console.warn(`[warn] ${name}: ${e.message.split('\n')[0].slice(0, 200)}`);
    }
  }
  console.warn('[warn] どのAIも使えないので定型文で作ります');
  return { ...fallback, by: 'template' };
}

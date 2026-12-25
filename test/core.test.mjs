import test from 'node:test';
import assert from 'node:assert/strict';
import { scoreDay } from '../src/score.mjs';
import { numbersOk, clean, templateText } from '../src/llm.mjs';
import { nextWeekend } from '../src/lib.mjs';
import { composeThreads, composeX, xLen, oauthHeader } from '../src/post.mjs';
import { parseCsv } from '../scripts/fetch-dogruns.mjs';
import { parseJma, weatherOf, windLevel, getWeather } from '../src/weather.mjs';

const day = (o) => ({ date: '2026-12-12', kind: 'sunny', tmax: 18, tmin: 10, pop: 10, wind: 0, ...o });

test('おでかけ指数: 晴れ・快適は◎、大雨は✕、猛暑は暑さ注意', () => {
  assert.equal(scoreDay(day()).mark, '◎');
  assert.equal(scoreDay(day({ pop: 90, kind: 'rain' })).mark, '✕');
  const hot = scoreDay(day({ tmax: 33 }));
  assert.ok(hot.score < 40 && hot.notes.includes('heat'));
  assert.ok(scoreDay(day({ tmax: 4, tmin: -2 })).notes.includes('cold'));
});

test('次の週末: 木曜→今週の土日、土曜→今日と明日、日曜→来週', () => {
  assert.deepEqual(nextWeekend(new Date('2026-12-10T09:00:00Z')), ['2026-12-12', '2026-12-13']); // 木 18時JST
  assert.deepEqual(nextWeekend(new Date('2026-12-12T01:00:00Z')), ['2026-12-12', '2026-12-13']); // 土
  assert.deepEqual(nextWeekend(new Date('2026-12-13T01:00:00Z')), ['2026-12-19', '2026-12-20']); // 日
  assert.deepEqual(nextWeekend(new Date('2026-12-11T16:00:00Z')), ['2026-12-12', '2026-12-13']); // 土 1時JST
});

test('事実チェック: データにない気温・%は不可、小さな数は可', () => {
  const ok = new Set(['15', '29', '12', '13', '12/12', '12/13']);
  assert.ok(numbersOk('12/12は最高15℃、降水確率29%の予報。2匹でも', ok));
  assert.ok(!numbersOk('最高20℃まで上がりそう', ok));
  assert.ok(!numbersOk('降水確率は3%', ok));
  assert.ok(!numbersOk('12/14もおすすめ', ok));
  assert.ok(numbersOk('１日ゆっくり', ok));
});

test('AIの文からURL・ハッシュタグ・PRを除く', () => {
  assert.equal(clean('【PR】今週末は晴れ #犬 https://x.com'), '今週末は晴れ');
});

const forecast = {
  dates: ['2026-12-12', '2026-12-13'],
  regions: [{ id: 'kanto', name: '関東', hashtag: '関東ドッグラン' }, { id: 'kansai', name: '関西', hashtag: '関西ドッグラン' }],
  areas: ['東京', '神奈川', '埼玉', '千葉', '大阪', '京都', '兵庫'].map((name, i) => {
    const d1 = { ...day(), ...scoreDay(day()), wlabel: '晴れ', best: { label: '昼', temp: 15 } };
    const d2 = { ...day({ date: '2026-12-13', pop: 60 }), ...scoreDay(day({ pop: 60 })), wlabel: '雨' };
    return { id: `a${i}`, name, region: i < 4 ? 'kanto' : 'kansai', days: [d1, d2], bestScore: d1.score, bestDate: d1.date };
  }),
};

test('投稿文: Threads は500字以内で【PR】始まり、X は280以内', () => {
  const texts = templateText(forecast);
  const t = composeThreads(forecast, texts, 'https://example.com/', 'thu');
  assert.ok(t.startsWith('【PR】') && [...t].length <= 500 && t.includes('東京 土◎'));
  const x = composeX(forecast, texts, 'https://example.com/dogrun-forecast/', 'fri');
  assert.ok(x.startsWith('【PR】') && xLen(x) <= 280 && x.includes('#犬とお出かけ'));
});

test('OAuth 1.0a 署名は決まった形になる', () => {
  const h = oauthHeader('POST', 'https://api.x.com/2/tweets', { apiKey: 'k', apiSecret: 's', token: 't', tokenSecret: 'ts' }, 'nonce', 1700000000);
  assert.match(h, /^OAuth oauth_consumer_key="k", oauth_nonce="nonce", oauth_signature="[^"]+", oauth_signature_method="HMAC-SHA1"/);
});

test('CSV: 引用符・改行入りでも読める', () => {
  assert.deepEqual(parseCsv('名称,緯度\n"A,ドッグラン",35.1\r\n"B ""x""",36\n'), [['名称', '緯度'], ['A,ドッグラン', '35.1'], ['B "x"', '36']]);
});

test('天気の言葉: 公式の対応表どおり（201 は雨ではない）', () => {
  assert.deepEqual(weatherOf('201'), { kind: 'cloudy', label: 'くもり時々晴れ' });
  assert.deepEqual(weatherOf('111'), { kind: 'sunny', label: '晴れのちくもり' });
  assert.deepEqual(weatherOf('125'), { kind: 'storm', label: '晴れ午後は雷雨' });
  assert.equal(weatherOf('123').kind, 'sunny');
  assert.equal(weatherOf('205').kind, 'snow');
  assert.equal(weatherOf('204').kind, 'cloudy');
  assert.equal(weatherOf('313').kind, 'rain');
  assert.throws(() => weatherOf('999'));
});

test('風の言葉: 強さを読み取り、海上だけの風は数えない', () => {
  assert.equal(windLevel('西の風　やや強く　海上　では　西の風　強く'), 1);
  assert.equal(windLevel('北の風　海上　では　はじめ　西の風　強く'), 0);
  assert.equal(windLevel('西の風　やや強く　後　強く'), 2);
  assert.equal(windLevel(undefined), null);
  assert.ok(scoreDay(day({ wind: 2 })).notes.includes('wind'));
  assert.equal(scoreDay(day({ wind: null })).score, scoreDay(day({ wind: 0 })).score);
});

test('紫外線の注意: 5〜9月の晴れの日だけ', () => {
  assert.ok(scoreDay(day({ date: '2027-07-10' })).notes.includes('uv'));
  assert.ok(!scoreDay(day({ date: '2027-07-10', kind: 'cloudy' })).notes.includes('uv'));
  assert.ok(!scoreDay(day()).notes.includes('uv'));
});

// 気象庁の JSON と同じ形の見本（金曜 11時発表）。A = 使わない地域、B = 使う地域
const T = (d, h) => `2026-12-${d}T${h}:00:00+09:00`;
const ar = (code, o) => ({ area: { name: code, code }, ...o });
const jmaSample = () => [
  { reportDatetime: T(25, 11), timeSeries: [
    { timeDefines: [T(25, 11), T(26, '00')], areas: [ar('A', { weatherCodes: ['300', '300'], winds: ['', ''] }), ar('B', { weatherCodes: ['200', '111'], winds: ['北の風', '北の風　やや強く'] })] },
    { timeDefines: [T(25, 12), T(25, 18), T(26, '00'), T(26, '06'), T(26, 12), T(26, 18)], areas: [ar('A', { pops: ['90', '90', '90', '90', '90', '90'] }), ar('B', { pops: ['80', '10', '10', '0', '20', '10'] })] },
    { timeDefines: [T(25, '09'), T(25, '00'), T(26, '00'), T(26, '09')], areas: [ar('PA', { temps: ['1', '1', '1', '1'] }), ar('PB', { temps: ['9', '9', '-1', '10'] })] },
  ] },
  { reportDatetime: T(25, 11), timeSeries: [
    { timeDefines: [T(26, '00'), T(27, '00')], areas: [ar('W', { weatherCodes: ['200', '201'], pops: ['', '30'] })] },
    { timeDefines: [T(26, '00'), T(27, '00')], areas: [ar('PW', { tempsMin: ['', '2'], tempsMax: ['', '8'] })] },
  ] },
];
const areaB = { id: 'b', name: 'B県', jma: '1', jmaArea: 'B', jmaPoint: 'PB' };

test('気象庁: 土曜は短期予報、日曜は週間予報を使う', () => {
  const [sat, sun] = parseJma(jmaSample(), areaB, ['2026-12-26', '2026-12-27']);
  assert.deepEqual(sat, { date: '2026-12-26', kind: 'sunny', label: '晴れのちくもり', tmax: 10, tmin: -1, pop: 20, wind: 1 });
  assert.deepEqual(sun, { date: '2026-12-27', kind: 'cloudy', label: 'くもり時々晴れ', tmax: 8, tmin: 2, pop: 30, wind: null });
  const [today] = parseJma(jmaSample(), areaB, ['2026-12-25']); // 当日: 終わった朝の最低気温は出さない
  assert.equal(today.tmax, 9); assert.equal(today.tmin, null); assert.equal(today.pop, 80);
  assert.throws(() => parseJma(jmaSample(), areaB, ['2026-12-30']), /予報がない/);
});

test('気象庁: 1回失敗してもやり直し、続けて失敗したら例外にする', async () => {
  const realFetch = globalThis.fetch;
  let n = 0;
  const urls = [];
  const ok = () => ({ ok: true, status: 200, text: async () => JSON.stringify(jmaSample()) });
  const ng = () => ({ ok: false, status: 503, text: async () => 'busy' });
  try {
    globalThis.fetch = async (u) => { urls.push(String(u)); return ++n === 1 ? ng() : ok(); };
    const r = await getWeather([areaB], ['2026-12-26'], { waitMs: 0 });
    assert.equal(r.source, '気象庁'); assert.equal(n, 2);
    globalThis.fetch = async (u) => { urls.push(String(u)); return ng(); };
    await assert.rejects(getWeather([areaB], ['2026-12-26'], { waitMs: 0 }), /取得できません/);
    assert.ok(urls.every((u) => u.startsWith('https://www.jma.go.jp/')));
  } finally { globalThis.fetch = realFetch; }
});

test('AI: 数字の作り話は捨てて Groq へ、Groq の文が通ればそれを使う', async () => {
  const { writeTexts } = await import('../src/llm.mjs');
  process.env.GEMINI_API_KEY = 'x'; process.env.GROQ_API_KEY = 'y'; process.env.GEMINI_MODEL = 'm1';
  const realFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url) => {
    calls.push(String(url));
    const bad = { lead: '最高25℃の陽気に', post: 'あたたかい週末', areas: {} };
    const good = { lead: '土曜は最高18℃でおでかけ日和の予報。', post: '土曜がねらい目です', areas: { a0: '昼の時間帯がおすすめ' } };
    const body = String(url).includes('googleapis')
      ? { candidates: [{ content: { parts: [{ text: JSON.stringify(bad) }] } }] }
      : { choices: [{ message: { content: JSON.stringify(good) } }] };
    return { ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) };
  };
  try {
    const r = await writeTexts({ ...forecast, weekIndex: 0 }, 'thu');
    assert.equal(r.by, 'groq:llama-3.3-70b-versatile');
    assert.equal(r.areas.a0, '昼の時間帯がおすすめ');
    assert.ok(r.areas.a1.includes('おでかけ日和')); // AIが書かなかったエリアは定型文
    assert.equal(calls.length, 2);
  } finally {
    globalThis.fetch = realFetch;
    delete process.env.GEMINI_API_KEY; delete process.env.GROQ_API_KEY; delete process.env.GEMINI_MODEL;
  }
});

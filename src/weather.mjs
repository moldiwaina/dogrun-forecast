// 週末の天気: 気象庁の予報（短期 = 明後日まで / 週間 = 7日先まで）。出典を書けば商用でも使える（公共データ利用規約 1.0）
// Open-Meteo の無料版は商用利用が禁止なので使わない（アフィリエイトを入れるため）
import { fetchJson, sleep } from './lib.mjs';
import { JMA_CODES } from './jma-codes.mjs';

// 天気コード → 種類と表示名（気象庁の公式の対応表をもとに、読みやすい表記にする）
export function weatherOf(code) {
  const raw = JMA_CODES[code];
  if (!raw) throw new Error(`気象庁: 知らない天気コード ${code}`);
  const label = raw.replace(/晴/g, '晴れ').replace(/曇/g, 'くもり').replace(/(?<!午)後/g, 'のち').replace('朝の内', '朝のうち');
  const local = raw.includes('山沿い'); // 山沿いだけの雷・雪は数えない
  const kind = raw.includes('雷') && !local ? 'storm'
    : +code >= 400 || (raw.includes('雪') && !local && !/一時|夜は/.test(raw)) ? 'snow'
      : +code >= 300 ? 'rain' : +code >= 200 ? 'cloudy' : 'sunny';
  return { kind, label };
}

// 風の言葉 → 0: ふつう / 1: やや強い / 2: 強い / null: 予報なし。海上だけの風は数えない
export function windLevel(text) {
  if (!text) return null;
  const land = text.replace(/\s/g, '').split('海上')[0];
  if (/強/.test(land.replace(/やや強/g, ''))) return 2;
  return /やや強/.test(land) ? 1 : 0;
}

const num = (v) => (v === '' || v == null ? null : +v);
const pick = (series, code) => series.areas.find((a) => a.area.code === code) ?? series.areas[0];

// 気象庁の1府県分の JSON から、指定した日の予報を取り出す。新しい短期予報を優先し、無い分を週間予報で補う
export function parseJma(res, area, dates) {
  const [sWeather, sPop, sTemp] = res[0].timeSeries;
  const [wWeather, wTemp] = res[1].timeSeries;
  const issued = res[0].reportDatetime.slice(0, 10);
  const sw = pick(sWeather, area.jmaArea), sp = pick(sPop, area.jmaArea), st = pick(sTemp, area.jmaPoint);
  const ww = pick(wWeather, null), wt = pick(wTemp, null);
  return dates.map((date) => {
    const at = (series) => series.timeDefines.findIndex((t) => t.startsWith(date));
    const i = at(sWeather), k = at(wWeather), kt = at(wTemp);
    const code = i >= 0 ? sw.weatherCodes[i] : k >= 0 ? ww.weatherCodes[k] : null;
    if (!code) throw new Error(`気象庁: ${area.name} ${date} の予報がない`);

    // 降水確率: 6時間ごとの値が1日分そろえば、その最大値。そろわなければ週間予報の値
    const pops = sPop.timeDefines.map((t, j) => (t.startsWith(date) ? num(sp.pops[j]) : null)).filter((v) => v != null);
    const weekPop = k >= 0 ? num(ww.pops[k]) : null;
    const pop = pops.length && (pops.length === 4 || weekPop == null) ? Math.max(...pops) : weekPop;

    // 気温: 短期予報は 0時 = 朝の最低、9時 = 日中の最高。発表当日は最低気温が終わっているので最高だけ使う
    const temp = (hour) => { const j = sTemp.timeDefines.findIndex((t) => t.startsWith(`${date}T${hour}`)); return j < 0 ? null : num(st.temps[j]); };
    const today = date === issued;
    const highs = [temp('00'), temp('09')].filter((v) => v != null);
    const tmax = (today ? (highs.length ? Math.max(...highs) : null) : temp('09')) ?? (kt >= 0 ? num(wt.tempsMax[kt]) : null);
    const tmin = (today ? null : temp('00')) ?? (kt >= 0 ? num(wt.tempsMin[kt]) : null);
    if (tmax == null) throw new Error(`気象庁: ${area.name} ${date} の最高気温がない`);

    const { kind, label } = weatherOf(code);
    return { date, kind, label, tmax, tmin, pop, wind: i >= 0 ? windLevel(sw.winds?.[i]) : null };
  });
}

// 取得に失敗したら間をあけてやり直す。それでもだめなら例外（サイトは更新されず、Discord に知らせる）
export async function getWeather(areas, dates, { tries = 3, waitMs = 20000 } = {}) {
  const data = {};
  for (const a of areas) {
    for (let n = 1; ; n++) {
      try {
        data[a.id] = parseJma(await fetchJson(`https://www.jma.go.jp/bosai/forecast/data/forecast/${a.jma}.json`), a, dates);
        break;
      } catch (e) {
        console.warn(`[warn] ${a.name} の天気 ${n}回目 失敗: ${e.message.slice(0, 200)}`);
        if (n >= tries) throw new Error(`天気予報を取得できません（${a.name}）: ${e.message.slice(0, 200)}`);
        await sleep(waitMs * n);
      }
    }
  }
  return { source: '気象庁', data, errors: [] };
}

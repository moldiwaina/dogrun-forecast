// 週末の天気: Open-Meteo（主・地点ごと・時間別あり）→ 気象庁の週間予報（予備・府県単位）
import { fetchJson } from './lib.mjs';

const WMO = (c) =>
  c === 0 ? ['sunny', '快晴'] : c <= 2 ? ['sunny', '晴れ'] : c === 3 ? ['cloudy', 'くもり'] : c <= 48 ? ['cloudy', '霧'] :
  c <= 57 ? ['rain', '小雨'] : c <= 67 ? ['rain', '雨'] : c <= 77 ? ['snow', '雪'] : c <= 82 ? ['rain', 'にわか雨'] :
  c <= 86 ? ['snow', 'にわか雪'] : ['storm', '雷雨'];
const JMA = (c) => {
  const n = +c;
  if (n >= 400) return ['snow', '雪'];
  if (n >= 300) return ['rain', '雨'];
  if (n >= 200) return n === 200 ? ['cloudy', 'くもり'] : n <= 209 || n === 231 ? ['cloudy', 'くもり時々雨'] : ['cloudy', 'くもり'];
  return n === 100 ? ['sunny', '晴れ'] : ['sunny', '晴れ時々くもり'];
};

// 1日の中で一番快適な時間帯（7-10時 / 11-15時 / 16-18時）を時間別予報から選ぶ
const SLOTS = [['朝', 7, 10], ['昼', 11, 15], ['夕方', 16, 18]];
export function bestSlot(hours) {
  if (!hours?.length) return null;
  let best = null;
  for (const [label, from, to] of SLOTS) {
    const hs = hours.filter((h) => h.hour >= from && h.hour <= to);
    if (!hs.length) continue;
    const temp = Math.max(...hs.map((h) => h.temp));
    const pop = Math.max(...hs.map((h) => h.pop ?? 0));
    // 雨・暑さ・寒さを減点。さらに18℃から離れるほど少し減点（冬は昼、夏は朝夕が選ばれやすい）
    const penalty = (pop >= 50 ? 40 : pop >= 30 ? 15 : 0) + (temp >= 28 ? 40 : temp >= 25 ? 20 : 0) + (temp <= 3 ? 15 : temp <= 6 ? 5 : 0) + Math.abs(temp - 18) * 0.5;
    if (!best || penalty < best.penalty) best = { label, temp: Math.round(temp), pop, penalty };
  }
  return best && { label: best.label, temp: best.temp, pop: best.pop };
}

export async function openMeteo(areas, dates) {
  const q = new URLSearchParams({
    latitude: areas.map((a) => a.lat).join(','),
    longitude: areas.map((a) => a.lon).join(','),
    daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,precipitation_sum,wind_speed_10m_max,uv_index_max',
    hourly: 'temperature_2m,precipitation_probability',
    timezone: 'Asia/Tokyo',
    start_date: dates[0],
    end_date: dates.at(-1),
    wind_speed_unit: 'ms',
  });
  let res = await fetchJson(`https://api.open-meteo.com/v1/forecast?${q}`);
  if (!Array.isArray(res)) res = [res];
  const out = {};
  areas.forEach((a, i) => {
    const d = res[i].daily, h = res[i].hourly;
    out[a.id] = dates.map((date) => {
      const k = d.time.indexOf(date);
      if (k < 0) throw new Error(`Open-Meteo: ${a.id} ${date} がない`);
      const [kind, label] = WMO(d.weather_code[k]);
      const hours = h.time.map((t, j) => ({ t, hour: +t.slice(11, 13), temp: h.temperature_2m[j], pop: h.precipitation_probability[j] })).filter((x) => x.t.startsWith(date));
      return {
        date, kind, label,
        tmax: Math.round(d.temperature_2m_max[k]),
        tmin: Math.round(d.temperature_2m_min[k]),
        pop: d.precipitation_probability_max[k],
        rain: d.precipitation_sum[k],
        wind: Math.round(d.wind_speed_10m_max[k]),
        uv: d.uv_index_max[k] == null ? null : Math.round(d.uv_index_max[k]),
        best: bestSlot(hours),
      };
    });
  });
  return { source: 'Open-Meteo', data: out };
}

export async function jma(areas, dates) {
  const out = {};
  for (const a of areas) {
    const res = await fetchJson(`https://www.jma.go.jp/bosai/forecast/data/forecast/${a.jma}.json`);
    const week = res[1].timeSeries;
    const short = res[0].timeSeries;
    out[a.id] = dates.map((date) => {
      const k = week[0].timeDefines.findIndex((t) => t.startsWith(date));
      if (k < 0) throw new Error(`気象庁: ${a.jma} ${date} がない`);
      const w = week[0].areas[0], t = week[1].areas[0];
      let pop = w.pops[k] === '' ? null : +w.pops[k];
      if (pop == null) {
        // 週間予報の初日は降水確率が空 → 短期予報（6時間ごと）の最大値で補う
        const sp = short.find((s) => s.areas[0].pops);
        const vals = sp?.timeDefines.map((td, j) => (td.startsWith(date) ? +sp.areas[0].pops[j] : null)).filter((v) => v != null && !Number.isNaN(v));
        pop = vals?.length ? Math.max(...vals) : null;
      }
      const [kind, label] = JMA(w.weatherCodes[k]);
      const num = (v) => (v === '' || v == null ? null : +v);
      let tmax = num(t.tempsMax[k]), tmin = num(t.tempsMin[k]);
      if (tmax == null) {
        // 初日は週間予報の気温も空 → 短期予報の気温（朝の最低・日中の最高）で補う
        const st = short.find((s) => s.areas[0].temps);
        const vals = st?.timeDefines.map((td, j) => (td.startsWith(date) ? num(st.areas[0].temps[j]) : null)).filter((v) => v != null);
        if (vals?.length >= 2) { tmax = Math.max(...vals); tmin = tmin ?? Math.min(...vals); }
      }
      return { date, kind, label, tmax, tmin, pop, rain: null, wind: null, uv: null, best: null };
    });
  }
  return { source: '気象庁', data: out };
}

// 主系が落ちたら予備へ。どちらもダメなら例外
export async function getWeather(areas, dates) {
  const errors = [];
  for (const fn of [openMeteo, jma]) {
    try {
      const r = await fn(areas, dates);
      for (const a of areas) if (r.data[a.id].some((d) => d.tmax == null)) throw new Error(`${a.name}: 最高気温が欠けている`);
      return { ...r, errors };
    } catch (e) {
      console.warn(`[warn] ${fn.name} 失敗: ${e.message.slice(0, 200)}`);
      errors.push(`${fn.name}: ${e.message.slice(0, 120)}`);
    }
  }
  throw new Error(`天気予報を取得できません: ${errors.join(' / ')}`);
}

// おでかけ指数（0〜100）と、そこから決まる記号・注意点。数字はすべてここで決め、AIには計算させない
export const RANKS = [
  { min: 80, mark: '◎', label: 'おでかけ日和', color: '#e8743b' },
  { min: 60, mark: '○', label: 'おでかけOK', color: '#f2a93b' },
  { min: 40, mark: '△', label: '短時間なら', color: '#7a9cc6' },
  { min: 0, mark: '✕', label: 'おうちで過ごそう', color: '#8a8f98' },
];
export const rankOf = (score) => RANKS.find((r) => score >= r.min);

export function scoreDay(w) {
  const notes = [];
  let s = 100;
  const pop = w.pop ?? 30; // 降水確率が分からないときは「少しあり」扱い
  if (pop >= 80) s -= 70; else if (pop >= 60) s -= 50; else if (pop >= 50) s -= 35; else if (pop >= 30) s -= 15;
  if (pop >= 50) notes.push('rain');
  const t = w.tmax;
  if (t >= 32) s -= 65; else if (t >= 29) s -= 45; else if (t >= 26) s -= 25; else if (t >= 23) s -= 10;
  else if (t < 0) s -= 30; else if (t < 5) s -= 15; else if (t < 10) s -= 5;
  if (t >= 26) notes.push('heat');
  if (t < 10 || (w.tmin ?? 99) <= 3) notes.push('cold');
  if (w.wind === 2) { s -= 20; notes.push('wind'); } else if (w.wind === 1) s -= 10; // 風は言葉の予報（weather.mjs の windLevel）
  if (w.kind === 'storm') { s -= 25; notes.push('storm'); }
  if (w.kind === 'snow') { s -= 20; notes.push('snow'); }
  if (w.kind === 'rain') s -= 10;
  const month = +w.date.slice(5, 7);
  if (w.kind === 'sunny' && month >= 5 && month <= 9) notes.push('uv'); // 予報ではなく、季節の一般的な注意
  const score = Math.max(0, Math.min(100, Math.round(s)));
  return { score, ...rankOf(score), notes };
}

// エリアの週末まとめ（土日の良いほう）
export function summarizeArea(days) {
  const scored = days.map((d) => ({ ...d, ...scoreDay(d) }));
  const best = scored.reduce((a, b) => (b.score > a.score ? b : a));
  return { days: scored, bestDate: best.date, bestScore: best.score };
}

// 注意点 → 決まった文言（AIの文章が使えないときもこれが出る）
export const NOTE_TEXT = {
  heat: '日中のアスファルトは肉球をやけどする熱さに。朝夕の涼しい時間に',
  cold: '朝晩は冷えます。小型犬・短毛の子は防寒ウェアを',
  rain: '雨の可能性大。屋根付き・室内ドッグランが安心',
  wind: '風が強め。落ち物や飛来物に注意',
  storm: '雷の予報。音が苦手な子は無理せずおうちで',
  snow: '雪の予報。足裏の雪玉・融雪剤に注意',
  uv: '紫外線が強い季節。日陰と水分補給を',
};

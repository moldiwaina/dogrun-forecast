// 予報の画像（SVG → PNG）。ogp.png = 1200x630（リンクのカード用）、card.png = 1080x1350（SNS投稿用・縦長）
import { Resvg } from '@resvg/resvg-js';
import { esc, mdw } from './lib.mjs';

const FONT = "'Noto Sans CJK JP','Noto Sans JP','Hiragino Sans','Hiragino Kaku Gothic ProN',sans-serif";
const BG = '#fff8ef', INK = '#3b2f2a', SUB = '#8a7a70';

function paw(x, y, s, color) {
  const c = (cx, cy, r) => `<ellipse cx="${x + cx * s}" cy="${y + cy * s}" rx="${r * s}" ry="${r * 1.15 * s}" fill="${color}"/>`;
  return c(0, 0.35, 0.42) + c(-0.48, -0.22, 0.17) + c(-0.18, -0.5, 0.17) + c(0.18, -0.5, 0.17) + c(0.48, -0.22, 0.17);
}

export function svg(forecast, { width, height, cols, pr }) {
  const [sat, sun] = forecast.dates;
  const top = height > width ? 250 : 165;
  const foot = 70;
  const rows = Math.ceil(forecast.areas.length / cols);
  const gap = 14, pad = 36;
  const cw = (width - pad * 2 - gap * (cols - 1)) / cols;
  const ch = Math.min(150, (height - top - foot - gap * (rows - 1)) / rows);
  const big = height > width;
  let cells = '';
  forecast.areas.forEach((a, i) => {
    const x = pad + (i % cols) * (cw + gap), y = top + Math.floor(i / cols) * (ch + gap);
    cells += `<rect x="${x}" y="${y}" width="${cw}" height="${ch}" rx="18" fill="#fff" stroke="#f0e2d0" stroke-width="2"/>`;
    cells += `<text x="${x + 20}" y="${y + ch / 2 + 11}" font-size="${big ? 34 : 26}" font-weight="700" fill="${INK}">${esc(a.name)}</text>`;
    a.days.forEach((d, k) => {
      const dx = x + cw * (k ? 0.82 : 0.55);
      cells += `<text x="${dx}" y="${y + ch * 0.3 + 4}" font-size="${big ? 20 : 17}" fill="${SUB}" text-anchor="middle">${k ? '日' : '土'}</text>`;
      cells += `<text x="${dx}" y="${y + ch * 0.62 + 8}" font-size="${big ? 46 : 40}" font-weight="700" fill="${d.color}" text-anchor="middle">${d.mark}</text>`;
      cells += `<text x="${dx}" y="${y + ch * 0.9}" font-size="${big ? 19 : 14}" fill="${SUB}" text-anchor="middle">${d.tmax}℃${big ? ' ' : '/'}${d.pop ?? '-'}%</text>`;
    });
  });
  let lx = pad;
  const legend = [['◎', 'おでかけ日和', '#e8743b'], ['○', 'OK', '#f2a93b'], ['△', '短時間なら', '#7a9cc6'], ['✕', 'おうちで', '#8a8f98']]
    .map(([m, l, c]) => {
      const t = `<text x="${lx}" y="${height - 28}" font-size="22" fill="${SUB}"><tspan fill="${c}" font-weight="700">${m}</tspan> ${l}</text>`;
      lx += 22 * (l.length + 2) + 20;
      return t;
    }).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="${FONT}">
<rect width="100%" height="100%" fill="${BG}"/>
${paw(width - 90, big ? 110 : 80, big ? 70 : 55, '#f3d9bd')}
<text x="${pad}" y="${big ? 95 : 70}" font-size="${big ? 60 : 50}" font-weight="900" fill="${INK}">週末わんこおでかけ予報</text>
<text x="${pad}" y="${big ? 165 : 128}" font-size="${big ? 38 : 32}" font-weight="700" fill="#e8743b">${mdw(sat)}・${mdw(sun)}</text>
${big ? `<text x="${pad}" y="215" font-size="24" fill="${SUB}">最高気温・降水確率から「おでかけ指数」を判定</text>` : ''}
${cells}
${legend}
<text x="${width - pad}" y="${height - 28}" font-size="18" fill="${SUB}" text-anchor="end">${pr ? 'PR ・ ' : ''}天気: ${esc(forecast.weatherSource)}の予報を加工</text>
</svg>`;
}

export function png(svgText) {
  return new Resvg(svgText, { font: { loadSystemFonts: true, defaultFontFamily: 'Noto Sans CJK JP' } }).render().asPng();
}

export function renderImages(forecast, pr) {
  return {
    ogp: png(svg(forecast, { width: 1200, height: 630, cols: 4, pr })),
    card: png(svg(forecast, { width: 1080, height: 1350, cols: 2, pr })),
  };
}

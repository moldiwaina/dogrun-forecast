// 静的サイトを dist/ に作る（GitHub Pages / Cloudflare Pages にそのまま置ける）
import fs from 'node:fs';
import { esc, mdw, md, writeText, p, siteUrl, env } from './lib.mjs';
import { NOTE_TEXT, RANKS } from './score.mjs';

const SITE = '週末わんこおでかけ予報';
const CSS = `
*{box-sizing:border-box}body{margin:0;font-family:system-ui,-apple-system,"Hiragino Sans","Noto Sans JP",sans-serif;background:#fff8ef;color:#3b2f2a;line-height:1.7}
main{max-width:860px;margin:0 auto;padding:16px}a{color:#c45a22}header.top{background:#fff;border-bottom:1px solid #f0e2d0}
header.top div{max-width:860px;margin:0 auto;padding:10px 16px;display:flex;justify-content:space-between;align-items:center}
header.top a{text-decoration:none;font-weight:700;color:#3b2f2a}.pr{display:inline-block;background:#3b2f2a;color:#fff;border-radius:4px;padding:0 6px;font-size:12px;font-weight:700}
.prbox{background:#fff;border:1px solid #f0e2d0;border-radius:8px;padding:8px 12px;font-size:13px;color:#6b5d55;margin:12px 0}
h1{font-size:24px;margin:16px 0 4px}h2{font-size:20px;margin:28px 0 8px;border-left:6px solid #e8743b;padding-left:8px}h3{font-size:16px;margin:16px 0 6px;color:#8a7a70}
.lead{background:#fff;border-radius:12px;padding:14px 16px;border:1px solid #f0e2d0}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:10px}
.card{background:#fff;border:1px solid #f0e2d0;border-radius:12px;padding:12px}.card h4{margin:0 0 6px;font-size:18px;display:flex;justify-content:space-between}
.days{display:grid;grid-template-columns:1fr 1fr;gap:6px}.day{background:#fffaf4;border-radius:8px;padding:6px;text-align:center;font-size:13px}
.mark{font-size:30px;font-weight:800;line-height:1.2}.muted{color:#8a7a70;font-size:13px}.advice{font-size:14px;margin:8px 0 0}
ul.check{list-style:none;padding:0}ul.check li{background:#fff;border:1px solid #f0e2d0;border-radius:10px;padding:10px 12px;margin:8px 0}
ul.check li b::before{content:"□ ";color:#e8743b}.buy a{display:inline-block;margin:4px 8px 0 0;font-size:13px;padding:2px 10px;border:1px solid #e8743b;border-radius:999px;text-decoration:none}
table{width:100%;border-collapse:collapse;background:#fff;font-size:14px}td,th{border-bottom:1px solid #f0e2d0;padding:8px;text-align:left;vertical-align:top}
.tag{font-size:11px;border-radius:4px;padding:0 5px;margin-left:4px;background:#e8f1fb;color:#3a6ea5;white-space:nowrap}
footer{font-size:12px;color:#8a7a70;padding:24px 16px 40px;max-width:860px;margin:0 auto}img.ogp{width:100%;border-radius:12px;border:1px solid #f0e2d0}`;

function page({ title, desc, path, body, ogImage = 'ogp.png' }) {
  const url = siteUrl() + path;
  const ga = env('GA_MEASUREMENT_ID');
  return `<!doctype html><html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title><meta name="description" content="${esc(desc)}"><link rel="canonical" href="${url}">
<meta property="og:type" content="website"><meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${url}"><meta property="og:image" content="${siteUrl()}${ogImage}"><meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="data:image/svg+xml,<svg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 100 100%22><text y=%22.9em%22 font-size=%2290%22>🐾</text></svg>">
<style>${CSS}</style>${ga ? `<script async src="https://www.googletagmanager.com/gtag/js?id=${esc(ga)}"></script><script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments)}gtag('js',new Date());gtag('config','${esc(ga)}')</script>` : ''}</head>
<body><header class="top"><div><a href="${siteUrl()}">🐾 ${SITE}</a><a href="${siteUrl()}about.html" class="muted">このサイトについて</a></div></header>
<main>${body}</main>
<footer>天気予報: ${'{{WEATHER}}'} ／ ドッグランの情報: © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors（ODbL）ほか ／ 「おでかけ指数」は予報をもとに機械的に計算した目安です。最新の天気・施設の営業状況は公式情報をご確認ください。<br>当サイトはアフィリエイトプログラム（楽天アフィリエイト・Amazonアソシエイト）を利用しています。</footer>
</body></html>`;
}

const dayBox = (d) => `<div class="day"><div>${mdw(d.date)}</div><div class="mark" style="color:${d.color}">${d.mark}</div><div>${esc(d.label)}</div>
<div class="muted">${esc(d.wlabel)} ${d.tmax}℃/${d.tmin ?? '-'}℃<br>降水 ${d.pop ?? '-'}%${d.best ? ` ・${esc(d.best.label)}がおすすめ` : ''}</div></div>`;

function prBox(pr) {
  return pr ? `<p class="prbox"><span class="pr">PR</span> このページには広告（アフィリエイトリンク）が含まれます。リンク先での購入により運営者が報酬を受け取ることがあります。</p>` : '';
}

function checklist(items, pr) {
  const rel = pr ? 'sponsored noopener' : 'noopener';
  return `<h2 id="checklist">週末の持ち物チェックリスト ${pr ? '<span class="pr">PR</span>' : ''}</h2>
<p class="muted">今週末の天気に合わせて、必要になりそうな順に並べています。</p>
<ul class="check">${items.map((it) => `<li><b>${esc(it.name)}</b><div class="muted">${esc(it.why)}</div>
<div class="buy"><a href="${esc(it.links.rakuten)}" rel="${rel}" target="_blank">楽天で探す</a><a href="${esc(it.links.amazon)}" rel="${rel}" target="_blank">Amazonで探す</a></div></li>`).join('')}</ul>`;
}

export function buildSite(forecast, texts, items, dogruns, { regions, pr, images }) {
  const out = p('dist');
  fs.rmSync(out, { recursive: true, force: true });
  const [sat, sun] = forecast.dates;
  const title = `${SITE} ${md(sat)}・${md(sun)}｜全国のドッグランおでかけ指数`;
  const withWeather = (html) => html.replace('{{WEATHER}}', forecast.weatherSource === 'Open-Meteo' ? '<a href="https://open-meteo.com/">Open-Meteo</a>（CC BY 4.0）' : '気象庁');

  // ---- トップ
  let body = `<h1>${SITE}</h1><p class="muted">${mdw(sat)}・${mdw(sun)}の予報（${esc(forecast.generatedLabel)}更新）</p>
${prBox(pr)}<p class="lead">${esc(texts.lead)}</p>
<p class="muted">${RANKS.map((r) => `<b style="color:${r.color}">${r.mark}</b> ${r.label}`).join('　')}</p>`;
  for (const r of regions) {
    const as = forecast.areas.filter((a) => a.region === r.id);
    if (!as.length) continue;
    body += `<h2>${esc(r.name)}</h2><div class="grid">${as.map((a) => `<div class="card"><h4><span>${esc(a.name)}</span><a href="area/${a.id}.html" class="muted">ドッグラン${(dogruns[a.id] || []).length}か所 ›</a></h4>
<div class="days">${a.days.map(dayBox).join('')}</div><p class="advice">${esc(texts.areas[a.id])}</p></div>`).join('')}</div>`;
  }
  body += checklist(items, pr);
  const files = { 'index.html': withWeather(page({ title, desc: texts.post, path: '', body })) };

  // ---- エリアごと
  for (const a of forecast.areas) {
    const runs = [...(dogruns[a.id] || [])].sort((x, y) => (y.indoor ? 1 : 0) - (x.indoor ? 1 : 0));
    const rainy = a.days.some((d) => d.notes.includes('rain'));
    const notes = [...new Set(a.days.flatMap((d) => d.notes))].map((n) => `<li>${esc(NOTE_TEXT[n])}</li>`).join('');
    const ab = `<p class="muted"><a href="../">← 全国の予報</a></p><h1>${esc(a.name)}のドッグラン 週末おでかけ予報</h1>
${prBox(pr)}<div class="days">${a.days.map(dayBox).join('')}</div><p class="lead" style="margin-top:12px">${esc(texts.areas[a.id])}</p>
${notes ? `<h3>今週末の注意</h3><ul>${notes}</ul>` : ''}
<h2>${esc(a.name)}のドッグラン一覧（${runs.length}か所）</h2>
${rainy ? '<p class="muted">雨の予報があるので、屋根付き・室内のドッグランを上に表示しています（情報があるものだけ）。</p>' : ''}
<p class="muted">オープンデータをもとに自動で作った一覧です。営業日・料金・登録の要否（狂犬病予防注射の証明など）は、おでかけ前に必ず公式情報を確認してください。</p>
<table><tr><th>名前</th><th>情報</th></tr>${runs.map((x) => `<tr><td><b>${esc(x.name)}</b>${x.indoor ? '<span class="tag">屋根・室内</span>' : ''}${x.fee ? `<span class="tag">${esc(x.fee)}</span>` : ''}<div class="muted">${esc(x.address)}</div></td>
<td class="muted">${x.hours ? `時間: ${esc(x.hours)}<br>` : ''}<a href="https://www.google.com/maps/search/?api=1&query=${x.lat},${x.lon}" target="_blank" rel="noopener">地図</a>${x.website ? ` ・<a href="${esc(x.website)}" target="_blank" rel="noopener">公式</a>` : ''}</td></tr>`).join('') || '<tr><td colspan="2">まだ登録がありません</td></tr>'}</table>
${checklist(items, pr)}`;
    files[`area/${a.id}.html`] = withWeather(page({ title: `${a.name}のドッグラン 週末おでかけ予報 ${md(sat)}・${md(sun)}｜${SITE}`, desc: texts.areas[a.id], path: `area/${a.id}.html`, body: ab, ogImage: 'ogp.png' }))
      .replaceAll(`href="${siteUrl()}about.html"`, `href="../about.html"`);
  }

  // ---- このサイトについて（PR表記・データ出典）
  files['about.html'] = withWeather(page({
    title: `このサイトについて｜${SITE}`, desc: `${SITE}の作り方・データの出典・広告について`, path: 'about.html',
    body: `<h1>このサイトについて</h1>
<p>${SITE}は、全国の主なエリアの週末の天気予報から「犬とおでかけしやすいか」を自動で判定し、毎週木曜・金曜に更新しているサイトです。</p>
<h2>おでかけ指数の決め方</h2><p>100点から、降水確率・最高気温（暑さ・寒さ）・風・雷や雪の予報に応じて減点し、${RANKS.map((r) => `${r.mark}${r.label}（${r.min}点以上）`).join('、')}の4段階にしています。文章の一部はAIで作成しています（数字は予報データの値のみを使用）。</p>
<h2>データの出典</h2><ul><li>天気予報: <a href="https://open-meteo.com/">Open-Meteo</a>（CC BY 4.0）、予備として<a href="https://www.jma.go.jp/">気象庁</a>の予報</li>
<li>ドッグランの位置・名前: © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors（ODbL）${dogruns._sources?.length > 1 ? '、' + dogruns._sources.slice(1).map(esc).join('、') : ''}</li></ul>
<h2>広告について <span class="pr">PR</span></h2><p>当サイトは楽天アフィリエイト・Amazonアソシエイト・プログラムに参加しています。持ち物チェックリストなどのリンクから購入されると、運営者が紹介料を受け取ることがあります。Amazonのアソシエイトとして、当サイトは適格販売により収入を得ています。</p>
<h2>お問い合わせ</h2><p>${env('CONTACT_TEXT', '各SNSアカウントのメッセージからご連絡ください。')}</p>`,
  }));

  files['sitemap.xml'] = `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${['', 'about.html', ...forecast.areas.map((a) => `area/${a.id}.html`)].map((u) => `<url><loc>${siteUrl()}${u}</loc><lastmod>${forecast.generatedAt.slice(0, 10)}</lastmod></url>`).join('')}</urlset>\n`;
  files['robots.txt'] = `User-agent: *\nAllow: /\nSitemap: ${siteUrl()}sitemap.xml\n`;
  files['forecast.json'] = JSON.stringify({ ...forecast, texts }, null, 1);
  files['.nojekyll'] = '';
  for (const [f, s] of Object.entries(files)) writeText(`${out}/${f}`, s);
  fs.writeFileSync(`${out}/ogp.png`, images.ogp);
  fs.writeFileSync(`${out}/card.png`, images.card);
  return Object.keys(files).length + 2;
}

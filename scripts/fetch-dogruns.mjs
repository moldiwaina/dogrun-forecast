// ドッグラン一覧を作る → data/dogruns.json
//   1. OpenStreetMap（Overpass API, ODbL）の leisure=dog_park を各エリアで取得
//   2. data/opendata/*.csv（自治体オープンデータ）を取り込む
// 公開の Overpass サーバーは混みやすいので、月1回だけ・エリアごとに間をあけて取得し、結果をコミットしておく。
// 使い方: npm run dogruns   （--csv-only で CSV の取り込みだけやり直す）
import fs from 'node:fs';
import { p, readJson, writeJson, sleep, UA } from '../src/lib.mjs';

const { areas } = readJson(p('config/areas.json'));
const OUT = p('data/dogruns.json');
const ENDPOINTS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];
const csvOnly = process.argv.includes('--csv-only');

function overpassQuery(area) {
  const scope = area.osm.iso ? `area["ISO3166-2"="${area.osm.iso}"]->.a;` : `area["name"="${area.osm.city}"]["admin_level"~"^[67]$"]->.a;`;
  return `[out:json][timeout:90];${scope}(nwr["leisure"="dog_park"](area.a););out center tags;`;
}

async function overpass(query) {
  let last;
  for (const wait of [0, 20000, 60000, 120000]) {
    if (wait) await sleep(wait);
    for (const url of ENDPOINTS) {
      try {
        const r = await fetch(url, { method: 'POST', headers: { 'user-agent': UA, 'content-type': 'application/x-www-form-urlencoded' }, body: 'data=' + encodeURIComponent(query), signal: AbortSignal.timeout(150000) });
        const text = await r.text();
        if (r.ok && text.startsWith('{')) return JSON.parse(text);
        last = `${url} HTTP ${r.status}: ${text.slice(0, 120).replace(/\s+/g, ' ')}`;
      } catch (e) {
        last = `${url}: ${e.message}`;
      }
      console.warn(`  [retry] ${last}`);
    }
  }
  throw new Error(last);
}

const s = (v) => (v == null ? '' : String(v).trim());
function fromOsm(el) {
  const t = el.tags || {};
  const lat = el.lat ?? el.center?.lat;
  const lon = el.lon ?? el.center?.lon;
  const name = s(t['name:ja'] || t.name);
  if (!name || lat == null) return null;
  return {
    name,
    lat: +lat.toFixed(5),
    lon: +lon.toFixed(5),
    address: [t['addr:province'], t['addr:city'], t['addr:quarter'], t['addr:neighbourhood']].filter(Boolean).join(''),
    hours: s(t.opening_hours),
    fee: t.fee === 'no' ? '無料' : t.fee === 'yes' ? '有料' : '',
    website: s(t.website || t['contact:website']),
    indoor: t.indoor === 'yes' || t.covered === 'yes',
    source: 'osm',
    sourceId: `${el.type}/${el.id}`,
  };
}

// ---- 自治体オープンデータ CSV（自治体標準オープンデータセット「公共施設一覧」「公園一覧」などの形）
function decode(buf) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buf).replace(/^﻿/, '');
  } catch {
    return new TextDecoder('shift_jis').decode(buf);
  }
}
export function parseCsv(text) {
  const rows = [];
  let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((x) => x.trim()));
}
const COLS = {
  name: /^(名称|施設名|名前|公園名|name)$/i,
  lat: /^(緯度|latitude|lat)$/i,
  lon: /^(経度|longitude|lon|lng)$/i,
  address: /^(住所|所在地|所在地_連結表記|所在地_全国地方公共団体コード以外)$/,
  hours: /(利用時間|開館時間|利用可能時間)/,
  fee: /(料金|利用料)/,
  website: /^(URL|ホームページ|url)$/,
};
function nearestArea(lat, lon) {
  let best, bd = Infinity;
  for (const a of areas) {
    const d = Math.hypot((a.lat - lat) * 111, (a.lon - lon) * 91);
    if (d < bd) { bd = d; best = a; }
  }
  return bd <= 80 ? best : null;
}
function fromCsvFile(file) {
  const rows = parseCsv(decode(fs.readFileSync(file)));
  const head = rows.shift().map((h) => h.trim());
  const idx = Object.fromEntries(Object.entries(COLS).map(([k, re]) => [k, head.findIndex((h) => re.test(h))]));
  if (idx.name < 0 || idx.lat < 0 || idx.lon < 0) {
    console.warn(`  [skip] ${file}: 名称・緯度・経度の列が見つかりません（見出し: ${head.join(',')}）`);
    return [];
  }
  const allRows = /dog|ドッグ/i.test(file); // ファイル名にドッグランとあれば全行、なければ「ドッグラン」を含む行だけ
  return rows
    .filter((r) => allRows || r.join(' ').includes('ドッグラン'))
    .map((r) => ({
      name: s(r[idx.name]),
      lat: +r[idx.lat],
      lon: +r[idx.lon],
      address: idx.address >= 0 ? s(r[idx.address]) : '',
      hours: idx.hours >= 0 ? s(r[idx.hours]) : '',
      fee: idx.fee >= 0 ? s(r[idx.fee]) : '',
      website: idx.website >= 0 ? s(r[idx.website]) : '',
      indoor: false,
      source: 'opendata',
      sourceId: file.split('/').pop(),
    }))
    .filter((x) => x.name && Number.isFinite(x.lat) && Number.isFinite(x.lon) && x.lat !== 0);
}

// 同じ場所（約150m以内・名前が似ている）は1つにまとめる。自治体データを優先
function dedupe(list) {
  const out = [];
  for (const x of list.sort((a, b) => (a.source === 'opendata' ? -1 : 1) - (b.source === 'opendata' ? -1 : 1))) {
    const dup = out.find((y) => Math.hypot((y.lat - x.lat) * 111000, (y.lon - x.lon) * 91000) < 150);
    if (!dup) out.push(x);
  }
  return out.sort((a, b) => a.name.localeCompare(b.name, 'ja'));
}

async function main() {
  const prev = readJson(OUT, { areas: {} });
  const result = { updatedAt: new Date().toISOString(), sources: ['© OpenStreetMap contributors (ODbL)'], areas: {} };
  for (const [i, area] of areas.entries()) {
    let osm = (prev.areas[area.id] || []).filter((x) => x.source === 'osm');
    if (!csvOnly) {
      if (i) await sleep(8000); // 公開サーバーへの負荷を下げる
      try {
        const data = await overpass(overpassQuery(area));
        osm = data.elements.map(fromOsm).filter(Boolean);
        console.log(`${area.name}: OSM ${data.elements.length}件（名前あり ${osm.length}件）`);
      } catch (e) {
        console.warn(`${area.name}: OSM 取得失敗のため前回のデータを使います（${e.message.slice(0, 120)}）`);
      }
    }
    result.areas[area.id] = osm;
  }
  const dir = p('data/opendata');
  for (const f of fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith('.csv')) : []) {
    const items = fromCsvFile(`${dir}/${f}`);
    let n = 0;
    for (const x of items) {
      const a = nearestArea(x.lat, x.lon);
      if (a) { result.areas[a.id].push(x); n++; }
    }
    console.log(`CSV ${f}: ${n}件を取り込み`);
    if (n) result.sources.push(`自治体オープンデータ: ${f}`);
  }
  for (const id of Object.keys(result.areas)) result.areas[id] = dedupe(result.areas[id]);
  writeJson(OUT, result);
  console.log(`→ data/dogruns.json（合計 ${Object.values(result.areas).flat().length}件）`);
}

if (import.meta.url === `file://${process.argv[1]}`) main().catch((e) => { console.error(e); process.exit(1); });

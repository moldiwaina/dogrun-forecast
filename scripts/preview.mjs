// dist/ をローカルで見る: SITE_URL=http://localhost:4173/ DRY_RUN=1 npm run build && npm run preview
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { p } from '../src/lib.mjs';

const TYPES = { '.html': 'text/html; charset=utf-8', '.png': 'image/png', '.json': 'application/json', '.xml': 'application/xml', '.txt': 'text/plain' };
const port = +process.env.PORT || 4173;
http.createServer((req, res) => {
  let f = p('dist', decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (!f.startsWith(p('dist'))) return res.writeHead(403).end();
  if (fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, 'index.html');
  if (!fs.existsSync(f)) return res.writeHead(404).end('not found');
  res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
}).listen(port, () => console.log(`http://localhost:${port}/`));

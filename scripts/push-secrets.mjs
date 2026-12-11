// .env に書いたキーを GitHub Actions の Secrets に登録する（値は画面に表示しない）。使い方: npm run secrets
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { p } from '../src/lib.mjs';

const NAMES = ['GEMINI_API_KEY', 'GROQ_API_KEY', 'OPENAI_API_KEY', 'RAKUTEN_AFFILIATE_ID', 'AMAZON_ASSOCIATE_TAG',
  'THREADS_ACCESS_TOKEN', 'THREADS_USER_ID', 'X_API_KEY', 'X_API_SECRET', 'X_ACCESS_TOKEN', 'X_ACCESS_TOKEN_SECRET', 'DISCORD_WEBHOOK_URL'];
if (!fs.existsSync(p('.env'))) { console.error('.env が見つかりません（cp .env.example .env）'); process.exit(1); }
const env = {};
for (const line of fs.readFileSync(p('.env'), 'utf8').split('\n')) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
  if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, '');
}
let ok = 0;
for (const name of NAMES) {
  if (!env[name]) { console.log(`– ${name}: 空なのでスキップ`); continue; }
  // 値はコマンド引数ではなく標準入力で渡す（他のプロセスから見えないように）
  const r = spawnSync('gh', ['secret', 'set', name], { input: env[name], stdio: ['pipe', 'ignore', 'pipe'], cwd: p() });
  console.log(r.status === 0 ? `✓ ${name}: 登録しました` : `✗ ${name}: 失敗 ${r.stderr.toString().trim()}`);
  if (r.status === 0) ok++;
}
if (env.SITE_URL) spawnSync('gh', ['variable', 'set', 'SITE_URL', '--body', env.SITE_URL], { stdio: 'inherit', cwd: p() });
console.log(ok ? '\n完了。次回の自動実行から使われます。' : '\n登録したキーはありません。');

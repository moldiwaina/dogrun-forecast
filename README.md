# 週末わんこおでかけ予報ボット

全国の主なエリアの週末の天気から「犬とおでかけしやすいか（おでかけ指数）」を自動で判定し、
毎週 **木曜 18:00（今週末の予報）** と **金曜 12:00（最新版）** に、サイト更新と SNS 投稿を自動で行います。
サイトの「持ち物チェックリスト」から楽天・Amazon の商品ページへ案内します（アフィリエイト）。

```
GitHub Actions（木・金 / 無料）
  build  … 1. 気象庁の予報で11エリアの土日の天気（失敗したら3回までやり直し）
           2. おでかけ指数を計算（降水確率・暑さ寒さ・風・雷雪で減点 → ◎○△✕）※数字はすべてプログラム
           3. 文章を AI で作成 Gemini → Groq(Llama) → OpenAI → 定型文
              （AIの文に予報データにない数字があれば捨てて次へ）
           4. 天気に合わせて持ち物リストを選ぶ（暑い→クールベスト、雨→レインコート…）
           5. 画像（OGP 1200x630 / 投稿用 1080x1350）とサイトを dist/ に作る
  deploy … GitHub Pages に公開
  post   … 公開を確認してから Threads に画像つき投稿（X は有料プランのときだけ）
           先頭に必ず【PR】。同じ週末・同じ回は二重投稿しない
  失敗したら Discord に通知（任意）

月1回 … OpenStreetMap からドッグラン一覧を作り直す（data/dogruns.json）
```

## いまの状態（2026-12-11）

- ✅ コード一式・テスト（`npm test` 9件）・ワークフローまで完成。キーなしのドライランで、実際の天気からサイト・画像・投稿文まで作れることを確認済み
- ✅ ドッグランのデータ: 自治体の「ドッグラン専用」オープンデータはほぼ見つからない（自治体標準オープンデータセットにも項目なし）ため、
  **OpenStreetMap（全国・無料・ODbL）を主データ**にし、自治体の CSV を `data/opendata/` に置けば取り込める形にした
- ✅ OSM から11エリア計 **72か所**取得済み（東京22・神奈川12・埼玉10・千葉10・兵庫9・愛知8・大阪8・宮城4・京都3・福岡3・**札幌0**）。少ないエリアは自治体CSVで補うと良い
- ✅ 2026-12-11 公開済み: https://github.com/moldiwaina/dogrun-forecast （Pages: https://moldiwaina.github.io/dogrun-forecast/ ）
  Secrets: `GEMINI_API_KEY` `DISCORD_WEBHOOK_URL` 登録済み / Variables: `SITE_URL`。Actions の手動実行で build → 公開 → Discord 通知まで成功を確認
- ✅ **Threads を設定するまでは Discord に「投稿下書き」が届きます**（木 18:00・金 12:00）
  1通目: 投稿用画像とサイトURL（木曜版には「まだの設定」の一覧つき）／2通目: Threads にそのまま貼れる本文／3通目: X 用の短い本文
  → 画像を保存して本文を貼れば手動で投稿できます。Threads を設定して `POSTING_ENABLED=true` にすると自動投稿に変わり、Discord には「投稿しました」の報告が届きます
- ✅ 失敗したときも Discord に通知。Threads トークンの自動更新は、Threads 未設定の間はスキップ（エラーにならない）

## あなたの作業（後回しでOK・上から順に）

### 1. 公開する ✅ 済み

### 2. AI のキー ✅ Gemini 済み
- [ ] （任意）予備に `GROQ_API_KEY`（https://console.groq.com → API Keys、無料）→ `.env` に入れて `npm run secrets`
      ※ 今は Gemini が止まった週は定型文になります

### 3. アフィリエイト（入れるとリンクが報酬つきになり、サイト・画像に「PR」表記が自動で出ます）
- [ ] 楽天アフィリエイトID を `.env` の `RAKUTEN_AFFILIATE_ID` に（ふるさと納税Botと同じID）
- [ ] Amazon アソシエイトに登録し、トラッキングID（例 `xxxx-22`）を `AMAZON_ASSOCIATE_TAG` に
      - 登録時のサイトURLに、このサイトと Threads アカウントを入れる
      - 審査は「登録から180日以内に3件の売上」。届かなければ楽天だけで運用（Amazon 欄は空でOK）
- [ ] 楽天アフィリエイトの「サイト情報」に、このサイトと Threads アカウントを追加
- [ ] `npm run secrets`

### 4. Threads（無料）
- [ ] 犬向けの Threads アカウントを用意（ふるさと納税とは別アカウント推奨）
- [ ] Meta の開発者アプリでこのアカウントを Threads テスターに追加（ふるさと納税Botのアプリを使い回してOK）
      → `.env` に `THREADS_APP_ID` `THREADS_APP_SECRET` `THREADS_REDIRECT_URI`
- [ ] `python3 scripts/threads_token.py login --gh`（トークンを取って GitHub にも登録）
- [ ] トークン自動更新用に `GH_SECRETS_PAT` を登録（ふるさと納税Botの README「トークンの更新」と同じ手順）
- [ ] プロフィールにサイトURL、固定投稿に「毎週木・金に週末の予報を出しています」を置く
- [ ] Actions → Weekend forecast を **dry_run オフ** で1回動かして、投稿を目で確認
- [ ] 問題なければリポジトリの Variables に `POSTING_ENABLED` = `true`（以降は木・金に自動投稿）

### 5. 任意
- [ ] X にも出す: API の有料プラン（Basic）に入り、`X_API_KEY` など4つを `.env` に → `npm run secrets` → Variables `X_ENABLED` = `true`
- [x] 失敗通知: `DISCORD_WEBHOOK_URL`（済み）
- [ ] 独自ドメイン: 取ったら Pages に設定し、Variables `SITE_URL` を新しいURLに
- [ ] アクセス解析: Variables `GA_MEASUREMENT_ID`（Google アナリティクス）
- [ ] 自治体のドッグラン CSV を見つけたら `data/opendata/` に置く → Actions → Update dog runs（csv_only でOK）
      - 「名称」「緯度」「経度」の列があれば読めます（自治体標準オープンデータセットの形）。Shift_JIS も可
      - ファイル名に `dogrun` を含めると全行、含めないと「ドッグラン」と書かれた行だけ取り込みます
- [ ] エリアを増やす: `config/areas.json` に1行足すだけ（気象庁コードは https://www.jma.go.jp/bosai/common/const/area.json）

## 試し方（ローカル）

```bash
npm install
npm test
```

```bash
# キーなしで、本物の天気からサイト・画像・投稿文を作る（投稿しない・AIも使わない）
npm run dry
```

```bash
# サイトをブラウザで見る（http://localhost:4173/）
SITE_URL=http://localhost:4173/ DRY_RUN=1 node src/run.mjs build && npm run preview
```

```bash
# AI の文章まで確認（無料枠を1回使う）
DRY_RUN=1 AI=on node src/run.mjs build && DRY_RUN=1 node src/run.mjs post
```

```bash
# キー・トークンの確認
npm run check
```

## ファイル

| ファイル | 役割 |
|---|---|
| `src/run.mjs` | 入口（build / post / check） |
| `src/weather.mjs` | 天気（気象庁の短期予報 → 無い日は週間予報） |
| `src/jma-codes.mjs` | 気象庁の天気コードと天気の言葉の対応表 |
| `src/score.mjs` | おでかけ指数と注意文 |
| `src/llm.mjs` | AI の文章（Gemini → Groq → OpenAI → 定型文）と数字の事実チェック |
| `src/products.mjs` | 持ち物リストと楽天・Amazon リンク |
| `src/image.mjs` / `src/site.mjs` | 画像とサイト |
| `src/post.mjs` | Threads / X への投稿文と投稿 |
| `scripts/fetch-dogruns.mjs` | ドッグラン一覧（OSM + 自治体CSV） |
| `config/areas.json` | エリア（11か所）と地方のハッシュタグ |
| `data/dogruns.json` | ドッグラン一覧（月1回 Actions が更新） |
| `data/state.json` | 前回の予報（金曜版の「変化」に使う）と投稿履歴（Actions が更新） |

## ルールと注意点

- **ステマ規制（景品表示法）**: 投稿の先頭に【PR】、サイトにも PR 表記と広告の説明（about.html）を自動で入れています
- **楽天アフィリエイト**: 誇張表現・クリックのお願いはしない（AI にも禁止している）。Threads は認定SNS
- **Amazon アソシエイト**: サイトに「Amazonのアソシエイトとして…」の定型文を掲載済み。SNS 投稿には Amazon リンクを直接貼らず、サイト経由にしている
- **Threads**: AI で作った文には「AI作成」ラベル（`THREADS_AI_LABEL=0` で外せる）。週2回の投稿で上限（24時間250件）には遠い。トピックタグは1投稿1つ（`#犬とお出かけ`）
- **データの出典表示（必須）**: OpenStreetMap（ODbL）・気象庁（「加工して作成」の記載も必要）はサイトのフッターと about に表示済み。消さないこと
- **天気データ**: 2026-12-25 に Open-Meteo から気象庁へ変更。Open-Meteo の無料版は商用利用が禁止で、アフィリエイトを入れると規約に反するため。これに伴い「朝・昼・夕方がおすすめ」の表示は廃止し、風は言葉の予報（やや強く・強く）、紫外線は5〜9月の晴れの日の一般的な注意に変えた
- **Overpass API（OSM の検索）**: 公開サーバーは混みやすいので月1回・エリアごとに間をあけて取得。失敗したエリアは前回のデータを使います
- **ドッグランの情報**: OSM は誰でも編集できる地図なので、閉鎖済み・名前違いが混ざる可能性あり。サイトに「おでかけ前に公式情報を確認」と表示しています

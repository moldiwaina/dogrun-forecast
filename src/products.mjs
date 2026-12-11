// 季節・天気に合わせた持ち物（チェックリスト）とおすすめ商品リンク（楽天・Amazon の検索結果ページ）
import { env } from './lib.mjs';

// when: 天気の注意点（score.mjs の notes）か、always。kw: 検索キーワード
export const ITEMS = [
  { id: 'water', name: '携帯ウォーターボトル', kw: '犬 携帯 ウォーターボトル', when: ['always'], why: '季節を問わず水分補給は必須' },
  { id: 'manner', name: 'マナーポーチ・うんち袋', kw: '犬 マナーポーチ', when: ['always'], why: 'ドッグランのマナーの基本' },
  { id: 'drive', name: 'ドライブシート', kw: '犬 ドライブシート 防水', when: ['always'], why: '車でのおでかけに。泥汚れ・抜け毛対策' },
  { id: 'towel', name: '吸水タオル', kw: '犬 吸水タオル', when: ['always', 'rain'], why: '帰りの車に乗る前にさっと拭ける' },
  { id: 'cool', name: 'クールベスト・ネッククーラー', kw: '犬 クールベスト', when: ['heat', 'uv'], why: '暑い日の体温上昇をおさえる' },
  { id: 'paw', name: '肉球クリーム・ドッグシューズ', kw: '犬 肉球 保護 シューズ', when: ['heat', 'snow', 'cold'], why: '熱いアスファルト・雪・乾燥から足裏を守る' },
  { id: 'coat', name: '防寒ウェア', kw: '犬 防寒 服', when: ['cold', 'snow', 'wind'], why: '小型犬・短毛の子の冷え対策' },
  { id: 'rain', name: 'レインコート', kw: '犬 レインコート', when: ['rain', 'storm'], why: '小雨の日の散歩・移動に' },
  { id: 'calm', name: 'クレート・キャリー', kw: '犬 クレート 折りたたみ', when: ['storm', 'wind'], why: '雷や強風が苦手な子の避難場所に' },
];

const rakutenSearch = (kw) => `https://search.rakuten.co.jp/search/mall/${encodeURIComponent(kw)}/`;
const amazonSearch = (kw) => `https://www.amazon.co.jp/s?k=${encodeURIComponent(kw)}`;

export function affiliateEnabled() {
  return Boolean(env('RAKUTEN_AFFILIATE_ID') || env('AMAZON_ASSOCIATE_TAG'));
}
export function links(kw) {
  const rid = env('RAKUTEN_AFFILIATE_ID'), tag = env('AMAZON_ASSOCIATE_TAG');
  const r = rakutenSearch(kw), a = amazonSearch(kw);
  return {
    rakuten: rid ? `https://hb.afl.rakuten.co.jp/hgc/${rid}/?pc=${encodeURIComponent(r)}&m=${encodeURIComponent(r)}` : r,
    amazon: tag ? `${a}&tag=${encodeURIComponent(tag)}` : a,
  };
}

// 今週末の天気（全エリアの注意点の集まり）から、持ち物リストを選ぶ。天気に合うものを先に
export function pickItems(noteCounts) {
  const scoreOf = (it) => Math.max(0, ...it.when.map((w) => (w === 'always' ? 0.5 : noteCounts[w] || 0)));
  return ITEMS.map((it) => ({ ...it, weight: scoreOf(it), links: links(it.kw) }))
    .filter((it) => it.weight > 0)
    .sort((a, b) => b.weight - a.weight);
}

import { lookupMarketName, normalizeMarketName } from './engine4/contract/marketNames.js';
import { MARKET_TABLE } from './market-catalog.mjs';

const profiles = [
  {
    match: /大红袍|岩茶|乌龙茶|wuyi|oolong/i,
    terms: { en: 'Wuyi rock tea Da Hong Pao oolong tea', de: 'Wuyi Felsentee Da Hong Pao Oolong', ja: '武夷岩茶 大紅袍 烏龍茶', fr: 'thé oolong Da Hong Pao Wuyi' },
    routes: [['JP','岩茶进口零售和中式乌龙茶渠道'], ['US','特色茶零售及散茶进口条件'], ['SG','华人茶叶零售和餐饮渠道'], ['GB','精品散茶零售']],
  },
  {
    match: /充电宝|磁吸充电|移动电源|power\s*bank|magnetic charger/i,
    terms: { en: 'magnetic power bank', de: 'magnetische Powerbank', ja: 'マグネット式モバイルバッテリー', fr: 'batterie externe magnétique' },
    routes: [['JP','便携充电配件渠道'], ['US','配件零售及电池运输要求'], ['SG','跨境小件渠道及电池运输要求'], ['DE','电子电器合规与配件零售']],
  },
  {
    match: /咖啡器具|咖啡机|手压.*萃取|coffee maker|espresso maker/i,
    terms: { en: 'portable manual coffee maker', de: 'tragbarer manueller Kaffeezubereiter', ja: '携帯 手動 コーヒーメーカー', fr: 'cafetière manuelle portable' },
    supplementTerms: { en: 'manual espresso maker', de: 'Handhebel Espressomaschine Reise', ja: '手動 エスプレッソメーカー 携帯', fr: 'machine espresso manuelle nomade' },
    routes: [['DE','手动咖啡器具零售'], ['JP','便携咖啡器具渠道'], ['AU','户外与旅行器具渠道'], ['FR','家用咖啡器具渠道']],
  },
  {
    match: /洗爪|狗爪|paw\s*clean|pawpure/i,
    terms: { en: 'dog paw cleaner', de: 'Pfotenreiniger für Hunde', ja: '犬 足洗い カップ', fr: 'nettoyeur de pattes pour chien' },
    routes: [['GB','宠物清洁用品渠道'], ['AU','户外遛宠后的便携清洁场景'], ['CA','宠物用品零售及到岸成本'], ['DE','宠物清洁用品对标']],
  },
];

const byCode = new Map(MARKET_TABLE.map(market => [market.code, market]));
export function resolveMarket(value) {
  const key = normalizeMarketName(value);
  if (!key) return;
  const configured = MARKET_TABLE.find(m => [m.code, m.country, m.key, ...m.aliases].some(alias => normalizeMarketName(alias) === key));
  if (configured) return configured;
  const entry = lookupMarketName(value);
  if (!entry) return;
  return byCode.get(entry.code) || {
    ...entry, key: entry.zh, en: entry.country, lang: 'en', tlds: ['.' + entry.code.toLowerCase()],
  };
}

export function describeProduct(product) {
  const text = [product.name, product.description].filter(Boolean).join(' ');
  const profile = profiles.find(candidate => candidate.match.test(text));
  return profile ?? { terms: { en: text.slice(0, 100) }, routes: [] };
}

export function pickMarkets(product) {
  const seenCodes = new Set();
  const explicit = (product.considered_markets || []).map(resolveMarket).filter(m => {
    if (!m || seenCodes.has(m.code)) return false;
    seenCodes.add(m.code);
    return true;
  }).slice(0, 3);
  const markets = explicit.map(market => ({ ...market, selection_reason: '团队指定' }));
  const { routes } = describeProduct(product);
  if (product.auto_markets && markets.length < 3 && routes.length) {
    const compact = /便携|轻薄|旅行|手压|portable|travel|compact/i.test(product.description || '');
    const price = String(product.price || '');
    const amount = Number(price.match(/\d+(?:\.\d+)?/)?.[0]);
    const yuan = /¥|￥|CNY|RMB|元/i.test(price);
    const dollars = /USD|US\$/i.test(price);
    const entryPrice = (yuan && amount <= 300) || (dollars && amount <= 45);
    const ordered = routes
      .map(([code, channel]) => {
        const weight = Number(compact && ['JP', 'SG', 'AU'].includes(code))
          + Number(entryPrice && ['SG', 'AU', 'CA'].includes(code));
        return { code, channel, weight };
      })
      .sort((a, b) => b.weight - a.weight);
    for (const { code, channel, weight } of ordered) {
      if (markets.length === 3) break;
      if (markets.some(market => market.code === code)) continue;
      markets.push({ ...byCode.get(code), selection_reason: `建议优先检索${channel}${weight ? '，并核对便携场景或当前价位' : ''}` });
    }
    return { mode: 'automatic', markets };
  }
  if (markets.length) return { mode: 'explicit', markets };
  return {
    mode: 'default',
    markets: ['US', 'DE', 'JP'].map(code => ({ ...byCode.get(code), selection_reason: '默认对比市场' })),
  };
}

export const SCORE_FACTORS = {
  demand_signal: 6, product_fit: 5, competition_entry: 4, feasibility: 3, evidence_sufficiency: 2,
};
const scoredDimensions = Object.keys(SCORE_FACTORS).slice(0, -1);

export const permittedUses = {
  demand_signal: ['research'],
  product_fit: ['retail', 'research'],
  competition_entry: ['retail', 'research'],
  feasibility: ['regulatory'],
};

const shippingQuote = /(?:运费|运送|配送費|送料|Versandkosten|shipping(?: fee| cost|:)|delivery(?: fee| cost|:)|frais de livraison)/iu;

const compactText = text => typeof text === 'string' ? text.trim().replace(/\s+/g, ' ').toLowerCase() : '';

export function scoreMarket(ratings, evidence, product, estimates) {
  const breakdown = {};
  const basis = {};
  const unknown = [];
  for (const key of scoredDimensions) {
    const rating = ratings?.[key];
    const indexes = Array.isArray(rating?.evidence_index) ? [...new Set(rating.evidence_index)] : [];
    const quote = typeof rating?.source_quote === 'string' ? rating.source_quote.trim().slice(0, 120) : '';
    const supported = !(key === 'competition_entry' && shippingQuote.test(quote))
      && indexes.length && indexes.every(index => {
      const item = evidence[index];
      return Number.isInteger(index) && item?.title && item?.url && ['A', 'B'].includes(item.grade)
        && permittedUses[key].includes(item.usage)
        && (item.market_scope === 'local' || (item.market_scope === 'unknown' && item.targets_market))
        && item.supports !== '同市场快消品参照';
    }) && quote.length >= 6 && indexes.some(index => {
      const item = evidence[index];
      return [item.title, item.snippet].some(value => compactText(value).includes(compactText(quote)));
    });
    const productQuote = typeof rating?.product_quote === 'string' ? rating.product_quote.trim().slice(0, 80) : '';
    const formMatch = key !== 'product_fit'
      || (productQuote.length >= 2 && compactText(product.description).includes(compactText(productQuote)));
    if (supported && formMatch && Number.isInteger(rating.level) && rating.level >= 1 && rating.level <= 5) {
      breakdown[key] = rating.level;
      basis[key] = {
        evidence_index: indexes,
        reason: key === 'product_fit' ? '表单特征「' + productQuote + '」；目标市场对标「' + quote + '」' : '来源摘录「' + quote + '」',
      };
    } else {
      /**
       * 无证据支撑时的兜底估值（1207 修订）：
       * 原逻辑允许模型凭感觉给 2-4 分，且这个估值直接参与最终加权评分。
       * 实测后果：美国本地来源为 0、证据充分度仅 1 分，但模型把需求信号估成 4、
       * 竞争可切入性估成 4，靠这两项（权重 6 和 4）把总分顶到 66 分排第一 —— 
       * 等于「没有证据反而能拿高分」，不符合现实，也会让所有产品都指向同一个市场。
       *
       * 现收紧：无证据支撑的维度最高只能给 3 分（中性上限），
       * 让「有证据支撑的高分」真正压过「没证据的猜测」。
       */
      const estimate = estimates?.[key] ?? rating?.estimate_level;
      const capped = Number.isInteger(estimate) ? Math.max(2, Math.min(3, estimate)) : 3;
      breakdown[key] = capped;
      unknown.push(key);
    }
  }
  return { breakdown, basis, unknown };
}

export function compareCoverage(a, b) {
  const verified = market => Object.keys(market.score_evidence || {}).length;
  const local = market => new Set((market.evidence || [])
    .filter(source => source.market_scope === 'local' && ['retail', 'research'].includes(source.usage))
    .map(source => source.publisher || source.site)).size;
  return verified(b) - verified(a) || local(b) - local(a);
}

export function applyComparativeEstimates(market, estimates) {
  for (const key of market.score_unknown) {
    const candidate = estimates?.[key];
    const index = candidate?.evidence_index;
    const row = market.evidence[index];
    const quote = compactText(candidate?.source_quote);
    if (!Number.isInteger(index) || row?.market_scope === 'foreign'
      || !(row?.market_scope === 'local' || row?.targets_market)
      || !Number.isInteger(candidate.level) || candidate.level < 2 || candidate.level > 4
      || quote.length < 6 || ![row.title, row.snippet].some(text => compactText(text).includes(quote))
      || (row.usage === 'regulatory' && key !== 'feasibility')) continue;
    market.score_breakdown[key] = candidate.level;
  }
}

export function validateTieRanking(markets, response) {
  if (markets.length < 2 || markets.length > 3 || !Array.isArray(response?.ranking) || response.ranking.length !== markets.length) return;
  const byCountry = new Map(markets.map(market => [market.country, market]));
  const ranking = response.ranking.map(country => byCountry.get(resolveMarket(country)?.country));
  if (ranking.some(market => !market) || new Set(ranking).size !== markets.length) return;
  const reason = typeof response.reason === 'string' ? response.reason.trim().slice(0, 160) : '';
  if (!reason) return;
  return { ranking, reason };
}

export function applyRankAdjustment(markets) {
  const topTenths = markets[0].score === 100 ? 0 : markets.length - 1;
  markets.forEach((market, index) => { market.tie_break_tenths = topTenths - index; });
}

export function decideRecommendation(markets, tieRanking) {
  const [top, next] = markets;
  const market = top.country_zh || top.country;
  const evidence = top.score_evidence ?? {};
  const unknown = top.score_unknown ?? [];
  const supported = [
    ['product_fit', '产品适配'],
    ['demand_signal', '需求线索'],
    ['competition_entry', '竞争格局'],
    ['feasibility', '进入条件'],
  ].filter(([key]) => evidence[key]).map(([, label]) => label);
  const close = next && top.score - next.score <= 3;
  const priority = unknown.includes('demand_signal') || unknown.includes('product_fit')
    ? '记录 3 款同类商品的售价、核心规格和近期评价'
    : '对比 3 款同类商品的售价，再核算到岸成本';
  const firstTask = '先在' + market + priority;
  const sameScore = next && top.score === next.score;
  const order = markets.map(item => item.country_zh || item.country).join(' → ');
  const reason = tieRanking
    ? (tieRanking.reason
      ? '匹配分并列，AI 复评顺序为 ' + order + '。' + tieRanking.reason.replace(/[。！？]+$/u, '') + '。'
      : '匹配分并列，本轮按评分引用覆盖、本地对标来源和市场名称排列为 ' + order + '。') + firstTask + '。'
    : sameScore
    ? '匹配分并列，' + market + (compareCoverage(top, next) < 0
      ? '有更多可用的评分引用或本地对标来源，作为首站。'
      : '按候选顺序作为首站。') + firstTask + '。'
    : supported.length
    ? market + '在本轮对比居首，已有' + supported.join('、') + '可供验证。' + firstTask + '。'
    : '把' + market + '作为本轮首站。' + firstTask + '。';
  return {
    country: top.country,
    decision: 'clear',
    confidence: supported.length && !unknown.length && !close ? '中' : '低',
    reason,
    firstTask,
  };
}

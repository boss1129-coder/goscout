/**
 * 本地来源采集（100% 免费，零 API key，零注册，国内直连）
 *
 * 目标：让「日本 / 德国 / 美国」市场拿到**目标国本地站点**的证据，
 * 而不是搜狐、淘宝这类中文转述。这是项目此前的核心短板（九格本地来源恒为 0）。
 *
 * 三条通道，全部免费免 key：
 *
 *   1. kakaku.com 站内搜索（日本，最强）
 *      日本最大比价站，任意品类可用。实测 10 个品类全有结果，每个 80—100 条商品。
 *      页面 Shift_JIS，商品名 + 真实日元价格。国内直连稳定。
 *
 *   2. Open Food Facts 开放商品数据库（德国 / 美国 / 日本 / 法国 / 英国）
 *      全球志愿者录入的真实商品条码库，按国家分站，自带品牌、规格、条码、销售门店。
 *      实测：德国咖啡 1,845 条 / 茶 1,983 条 / 巧克力 4,314 条；美国咖啡 1,124 条；
 *            日本茶 88 条 / 水 51 条。
 *      边界：**只覆盖有食品条码的快速消费品**，咖啡机、保温杯这类耐用品没有条码库，
 *            不要期待它能覆盖。
 *
 *   3. 汇率 API（api.frankfurter.app）— 多市场定价换算，免 key。
 *
 * ─── 明确不可用，勿再尝试（已用 curl / node fetch 逐条实测，2026-12-05）───
 *
 *   日本站：
 *     app.rakuten.co.jp      DNS 被污染（解析到 157.240.21.9 = Facebook 段）
 *     openapi.rakuten.co.jp  TCP 443 不通；三个公共 DNS 给出三个不同 IP，属投毒
 *     www.rakuten.co.jp / search.rakuten.co.jp / shopping.yahoo.co.jp
 *     www.amazon.co.jp / www.yodobashi.com / www.biccamera.com   全部 TCP 超时
 *     my-best.com / www.roomie.jp   站内搜索路由 404
 *
 *   德国站：
 *     geizhals.de / guenstiger.de / moebel.de / idealo.de / mediamarkt.de
 *     kaufland.de / conrad.de / pearl.de / real.de / galaxus.de   Cloudflare 403
 *     otto.de 直连 400；testsieger.de / billiger.de / computerbild.de  前端渲染，HTML 无数据
 *     chip.de 站内搜索 404；giga.de / netzwelt.de / t-online.de 路由 404
 *     hornbach.de 406；coolblue.de 202 空壳
 *
 *   美国站：wirecutter / nytimes 超时
 *
 *   通用搜索引擎：
 *     Bing  大陆 IP 强制 302 到 cn.bing.com，且只按查询第一个词匹配
 *           （搜 portable espresso maker 返回「portable 是什么意思」）
 *           cc=US / setlang=en / ensearch=1 / format=rss 全部无效
 *     DuckDuckGo（含 Instant Answer API）直连超时；挂梯子被 challenge 拦
 *     Brave / Startpage / Ecosia / Mojeek / searx 公共实例  全部不可达
 *     360 / 头条 / 神马  对日文英文查询返回首页导航
 *     夸克  返回买购网 / B站 / 京东联盟，无目标国站
 *
 *   需注册 key（非免 key，不采用）：
 *     eBay Browse API  网关可达（沙箱返回标准 OAuth 错误），免费 5000 次/天，但要注册
 *     博查 Bocha / 秘塔 Metaso / Serper / Exa / Tavily  均需 key
 */

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const TIMEOUT_MS = Number(process.env.LOCAL_FETCH_TIMEOUT_MS || 15_000);

/** 单站抓取，失败一律返回 null，不抛错 */
async function fetchText(url, lang, timeoutMs = TIMEOUT_MS) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      headers: {
        'User-Agent': UA,
        'Accept-Language': lang,
        Accept: 'text/html,application/xhtml+xml',
      },
      signal: ctrl.signal,
      redirect: 'follow',
    });
    if (!res.ok) return null;
    return { buf: Buffer.from(await res.arrayBuffer()), status: res.status, finalUrl: res.url };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function stripTags(s) {
  return String(s)
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#\d+;/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * kakaku.com（日本最大比价站）站内搜索。
 *
 * 三个必须处理的技术细节（错一个就全是乱码或空数组）：
 *   1. 编码是 Shift_JIS，必须 new TextDecoder('shift_jis')；用 UTF-8 解出来是 `・・・l・・`
 *   2. 商品名在 <p class="p-item_name"><a href="...">名称</a>，不是 <h2>
 *   3. 价格在 class="p-item_priceNum"，是纯数字如 3,580
 */
async function kakaku(query, limit = 6) {
  const url = `https://search.kakaku.com/${encodeURIComponent(query)}/`;
  const r = await fetchText(url, 'ja-JP,ja;q=0.9');
  if (!r) return [];

  let html;
  try {
    html = new TextDecoder('shift_jis').decode(r.buf);
  } catch {
    html = r.buf.toString('utf8');
  }
  // 少数页面确实是 UTF-8
  if (!/p-item_name/.test(html)) html = r.buf.toString('utf8');
  if (!/p-item_name/.test(html)) return [];

  // 价格先收齐，按顺序配给商品名
  const prices = [];
  for (const m of html.matchAll(/class="p-item_priceNum[^"]*"[^>]*>([\s\S]{0,40}?)</g)) {
    const v = stripTags(m[1]);
    if (/^[\d,]+$/.test(v)) prices.push(v);
  }

  const out = [];
  let i = 0;
  for (const m of html.matchAll(/<p class="p-item_name">\s*<a[^>]*href="([^"]+)"[^>]*>([\s\S]{0,300}?)<\/a>/g)) {
    if (out.length >= limit) break;
    const name = stripTags(m[2]);
    if (name.length < 4) continue;
    const price = prices[i] || '';
    i += 1;
    out.push({
      title: price ? `${name}（¥${price}）` : name,
      url: m[1].startsWith('http') ? m[1] : `https://kakaku.com${m[1]}`,
      site: 'kakaku.com',
      // 定向日本站采集，明确标本地；域名后缀判断对子域分站不适用。
      market_scope: 'local',
      snippet: price
        ? `価格.com 商品页，标价 ¥${price}（含税参考），日本本地比价站。`
        : '価格.com 商品页，日本本地比价站。',
    });
  }
  return out;
}

/* ---------------------- Open Food Facts 开放商品库 ---------------------- */

/**
 * 市场 → Open Food Facts 分站。
 *
 * 全部实测存在且国内直连可达（2026-12-06 逐站用 en:coffees 验证 count 与属国比例）。
 * 「属国比例」指该分站返回的前 10 条里 countries_tags 含该国的条数——
 * 全部分站实测 10/10 或接近，说明分站返回的确实是该国商品，不是混杂数据。
 *
 * 实测商品总数（咖啡分类，可作为该国数据量参考）：
 *   法国 5,804 / 意大利 1,016 / 瑞士 701 / 英国 608 / 比利时 531
 *   加拿大 506 / 荷兰 423 / 波兰 249 / 澳大利亚 214 / 印度 144
 *   巴西 117 / 泰国 114 / 墨西哥 112 / 奥地利 110 / 土耳其 83
 *   俄罗斯 81 / 沙特 40 / 新加坡 39 / 印尼 37 / 阿联酋 26 / 马来西亚 17
 *   越南 12 / 韩国 6
 *
 * 注意：新加坡、韩国、越南、马来西亚、印尼 数据量很小（6—39 条），
 * 接入后命中率低是正常现象，不是 bug。前端应如实显示条数而非假装有数据。
 */
const OFF_HOSTS = {
  // 原有五国
  Germany: 'de.openfoodfacts.org',
  'United States': 'us.openfoodfacts.org',
  Japan: 'jp.openfoodfacts.org',
  France: 'fr.openfoodfacts.org',
  'United Kingdom': 'uk.openfoodfacts.org',
  // 12/06 新增：用户要求的其他国家 + 数据量充足的邻国
  Singapore: 'sg.openfoodfacts.org',
  'South Korea': 'kr.openfoodfacts.org',
  Russia: 'ru.openfoodfacts.org',
  Canada: 'ca.openfoodfacts.org',
  Australia: 'au.openfoodfacts.org',
  Vietnam: 'vn.openfoodfacts.org',
  Italy: 'it.openfoodfacts.org',
  Spain: 'es.openfoodfacts.org',
  Netherlands: 'nl.openfoodfacts.org',
  Brazil: 'br.openfoodfacts.org',
  Mexico: 'mx.openfoodfacts.org',
  India: 'in.openfoodfacts.org',
  Thailand: 'th.openfoodfacts.org',
  Indonesia: 'id.openfoodfacts.org',
  Malaysia: 'my.openfoodfacts.org',
  Poland: 'pl.openfoodfacts.org',
  Belgium: 'be.openfoodfacts.org',
  Switzerland: 'ch.openfoodfacts.org',
  Austria: 'at.openfoodfacts.org',
  'United Arab Emirates': 'ae.openfoodfacts.org',
  'Saudi Arabia': 'sa.openfoodfacts.org',
  Turkey: 'tr.openfoodfacts.org',
};

/**
 * 品类 → Open Food Facts 分类标签。
 * 只映射真实存在的分类；没有对应分类的品类不硬凑。
 * 覆盖边界：这是食品 / 化妆品 / 日化 / 宠物食品的条码库，
 * 不含咖啡机、保温杯、耳机这类耐用品。
 *
 * 一个品类可挂多个标签：采集器会依次查，任一命中即用，全部失败才算空。
 * 细分类（狗粮/猫粮）比大类（宠物食品）召回更准，所以优先放前面。
 */
const OFF_CATEGORIES = {
  咖啡: ['en:coffees', 'en:instant-coffees'],
  茶: ['en:teas', 'en:herbal-teas'],
  水: ['en:waters', 'en:mineral-waters'],
  巧克力: ['en:chocolates'],
  零食: ['en:snacks'],
  宠物食品: ['en:pet-foods', 'en:cat-foods', 'en:dog-foods'],
  狗粮: ['en:dog-foods'],
  猫粮: ['en:cat-foods'],
  婴儿食品: ['en:baby-foods'],
  化妆品: ['en:cosmetics'],
  洗护: ['en:shampoos', 'en:shower-gels'],
  乳制品: ['en:dairies'],
  饮料: ['en:beverages', 'en:sweetened-beverages'],
  调味品: ['en:condiments', 'en:sauces'],
  面食: ['en:pastas'],
  罐头: ['en:canned-foods'],
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * 查 Open Food Facts 某分站某分类。
 *
 * 该 API 无 key 时限流明显：超限会返回 HTML 或 503，而不是 JSON。
 * 实测（12/06）退避太短会直接丢数据——曾出现美国站偶发返回 0 条，
 * 单独重跑却正常。所以这里用更长的指数退避（2s → 5s → 10s），
 * 并且**宁可慢也不空**：一次分析多等十几秒，好过给用户一个假的「本地证据为零」。
 */
async function queryOff(host, tag, pageSize = 10, retries = 3) {
  const BACKOFF = [2000, 5000, 10000];
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 25_000);
    try {
      const url = `https://${host}/api/v2/search`
        + `?categories_tags=${encodeURIComponent(tag)}`
        + `&page_size=${pageSize}`
        + '&fields=code,product_name,brands,quantity,stores,countries_tags';
      const res = await fetch(url, {
        headers: { 'User-Agent': UA, Accept: 'application/json' },
        signal: ctrl.signal,
        redirect: 'follow',
      });
      const txt = Buffer.from(await res.arrayBuffer()).toString('utf8');
      if (txt.trim().startsWith('{')) {
        const j = JSON.parse(txt);
        return { ok: true, status: res.status, count: j.count || 0, products: j.products || [] };
      }
      // 限流：退避后重试，最后一次仍失败才放弃
      if (attempt < retries) { await sleep(BACKOFF[attempt] || 10000); continue; }
      return { ok: false, status: res.status, reason: 'HTML_OR_RATELIMIT' };
    } catch (e) {
      if (attempt < retries) { await sleep(BACKOFF[attempt] || 10000); continue; }
      return { ok: false, reason: e.message.slice(0, 60) };
    } finally {
      clearTimeout(timer);
    }
  }
  return { ok: false, reason: 'EXHAUSTED' };
}

/** Open Food Facts 记录 → 项目证据结构。只写数据里真实存在的字段。 */
function offToEvidence(p, host) {
  const parts = [];
  if (p.brands) parts.push(`品牌：${String(p.brands).split(',').slice(0, 3).join('、')}`);
  if (p.quantity) parts.push(`规格：${p.quantity}`);
  if (p.stores) parts.push(`销售门店：${String(p.stores).split(',').slice(0, 5).join('、')}`);
  if (p.code) parts.push(`条码：${p.code}`);
  if (p.countries_tags?.length) {
    parts.push(`覆盖国家：${p.countries_tags.map((c) => String(c).replace('en:', '')).join('、')}`);
  }
  return {
    title: String(p.product_name || '').trim() || `(未命名商品 ${p.code || ''})`,
    url: `https://${host}/product/${p.code || ''}`,
    site: host.replace(/^www\./, ''),
    // 按目标国分站定向采集：域名后缀是 .org，靠 scopeOf() 会误判为 unknown。
    market_scope: 'local',
    snippet: parts.join('；').slice(0, 250),
    date: '',
    // 12/06：标注来源性质。开放商品库拿到的是「同市场的快速消费品」，
    // 不是被分析的那个耐用品本身。不加这个标记，报告会把英国速溶咖啡
    // 当成「英国咖啡机市场」的本地证据展示，属实质性误导。
    supports: '同市场快消品参照',
  };
}

/** 关键词 → 该市场是否来自中文品类名 */
/** 耐用品提示词：命中时不做「快消品品类」猜词，避免拿咖啡豆证据冒充咖啡机证据。 */
const DURABLE_HINTS = [
  '咖啡机', '器具', '机器', '设备', '保温杯', '水杯', '杯子', '耳机', '音箱', '家电', '电器',
  'maker', 'machine', 'kettle', 'blender', 'grinder', 'mug', 'bottle', 'headphone',
];

function offTags(keyword) {
  const k = String(keyword || '').trim();
  if (OFF_CATEGORIES[k]) return OFF_CATEGORIES[k];
  if (k.startsWith('en:') || k.startsWith('de:')) return [k];
  // 12/06 修复：服务端传的是产品名（如「咖啡豆」），品类表键是「咖啡」。
  // 只在明确快消品类上做包含匹配；耐用品一律不猜，守住 coversDurables:false。
  const low = k.toLowerCase();
  if (DURABLE_HINTS.some((h) => low.includes(h))) return [];
  const hit = Object.keys(OFF_CATEGORIES).find((cat) => low.includes(cat.toLowerCase()));
  return hit ? OFF_CATEGORIES[hit] : [];
}

/** 某个品类是否在开放商品库覆盖范围内（用于给用户准确预期） */
export function isOpenFoodCategory(keyword) {
  return Object.prototype.hasOwnProperty.call(OFF_CATEGORIES, keyword);
}

/* ------------------------------ 主入口 ------------------------------ */

/** 市场 → 直连站点清单 */
const DIRECT_SOURCES = {
  Japan: [{ name: 'kakaku.com', fn: (q, n) => kakaku(q, n) }],
  Germany: [],
  'United States': [],
};

/**
 * 采集目标国本地来源。
 *
 * @param {string} country    'Japan' | 'Germany' | 'United States' | ...
 * @param {string[]} queries  查询词。第一个用于直连站，全部用于开放商品库
 * @param {{ useOpenData?: boolean, openKeyword?: string }} opts
 * @returns {Promise<Array>} 证据条目，可能为空
 */
export async function collectLocalSources(country, queries, opts = {}) {
  const { useOpenData = true, openKeyword = '' } = opts;
  const list = (queries || []).filter(Boolean);
  const tasks = [];

  // 通道 1：直连站内搜索（日本 kakaku）
  for (const q of list) {
    for (const src of DIRECT_SOURCES[country] || []) {
      tasks.push(src.fn(q, 6).catch(() => []));
    }
  }

  // 通道 2：开放商品库（按国家分站）
  const tags = openKeyword ? offTags(openKeyword) : [];
  if (useOpenData && OFF_HOSTS[country] && tags.length) {
    tasks.push((async () => {
      const out = [];
      const seen = new Set();
      for (const tag of tags) {
        const r = await queryOff(OFF_HOSTS[country], tag, 10);
        if (r.ok) {
          for (const p of r.products) {
            if (!p.product_name || !p.code) continue;
            const ev = offToEvidence(p, OFF_HOSTS[country]);
            if (seen.has(ev.url)) continue;
            seen.add(ev.url);
            out.push(ev);
          }
        }
        await sleep(1200);
      }
      return out;
    })().catch(() => []));
  }

  if (!tasks.length) return [];

  const results = await Promise.all(tasks);
  const seen = new Set();
  const out = [];
  for (const it of results.flat()) {
    if (!it.url || seen.has(it.url)) continue;
    seen.add(it.url);
    out.push(it);
  }
  return out;
}

/**
 * 带诊断信息的采集版本。
 *
 * 为什么需要：collectLocalSources 返回空数组时，调用方无法区分
 *   (a) 该渠道确实没有这个品类的数据，还是
 *   (b) 网络/限流导致抓取失败。
 * 两者在报告里必须说不同的话——(b) 不能说成「本地证据为零」，
 * 那会让用户以为是市场问题，其实是采集中断。
 *
 * @returns {{ items: Array, attempted: string[], failed: string[], note: string }}
 */
export async function collectLocalSourcesVerbose(country, queries, opts = {}) {
  const { useOpenData = true, openKeyword = '' } = opts;
  const host = OFF_HOSTS[country];
  const tags = openKeyword ? offTags(openKeyword) : [];
  const attempted = [];
  const failed = [];
  const items = [];

  // 直连站内搜索
  for (const q of (queries || []).filter(Boolean)) {
    for (const src of DIRECT_SOURCES[country] || []) {
      attempted.push(src.name);
      try {
        const r = await src.fn(q, 6);
        if (r && r.length) items.push(...r);
        else failed.push(`${src.name}:空结果`);
      } catch (e) {
        failed.push(`${src.name}:${String(e.message || e).slice(0, 30)}`);
      }
    }
  }

  // 开放商品库
  if (useOpenData && host) {
    if (!tags.length) {
      attempted.push(`${host}(品类未覆盖)`);
    } else {
      const seen = new Set();
      for (const tag of tags) {
        attempted.push(`${host}:${tag}`);
        const r = await queryOff(host, tag, 10);
        if (r.ok) {
          for (const p of r.products) {
            if (!p.product_name || !p.code) continue;
            const ev = offToEvidence(p, host);
            if (seen.has(ev.url)) continue;
            seen.add(ev.url);
            items.push(ev);
          }
        } else {
          failed.push(`${host}:${tag}:${r.reason || '失败'}`);
        }
        await sleep(1200);
      }
    }
  }

  let note = '';
  if (items.length === 0) {
    if (failed.length) {
      note = `抓取失败（${failed[0]}），不代表该市场没有数据，请重试`;
    } else if (!tags.length && host) {
      // 分站存在但这个品类不在开放商品库覆盖范围内（典型是耐用品）
      note = '该品类不在此数据源覆盖范围（开放商品库只收有食品条码的快消品），不是该市场没有数据';
    } else if (attempted.length === 0) {
      note = '该市场没有可用的本地数据通道';
    } else {
      note = '渠道可达，该品类确无结果';
    }
  }

  return { items, attempted, failed, note };
}

/* ── 官方统计（Eurostat，免 key、A 级市场基本面）─────────────────────
   只覆盖欧盟成员国；不是商品/价格证据，只能用来说明市场基本面。
   全部字段来自官方 API 返回值，抓不到就跳过，绝不估算或编造。 */
const EUROSTAT_GEO = {
  德国: 'DE', 法国: 'FR', 意大利: 'IT', 西班牙: 'ES',
  荷兰: 'NL', 波兰: 'PL', 比利时: 'BE', 奥地利: 'AT',
  Germany: 'DE', France: 'FR', Italy: 'IT', Spain: 'ES',
  Netherlands: 'NL', Poland: 'PL', Belgium: 'BE', Austria: 'AT',
};
const EUROSTAT_LABEL = {
  DE: '德国', FR: '法国', IT: '意大利', ES: '西班牙',
  NL: '荷兰', PL: '波兰', BE: '比利时', AT: '奥地利',
};

const EUROSTAT_SERIES = [
  { code: 'nama_10_pc', params: 'unit=CP_EUR_HAB&na_item=B1GQ', label: '人均 GDP（现价，欧元）', unit: '欧元/人' },
  { code: 'demo_pjan', params: 'sex=T&age=TOTAL', label: '总人口（1 月 1 日）', unit: '人' },
  { code: 'prc_hicp_midx', params: 'coicop=CP00&unit=I15&freq=M', label: '调和消费者物价指数 HICP（2015=100）', unit: '指数点' },
];

async function fetchEurostat(code, geo, params) {
  const url = `https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/${code}`
    + `?format=JSON&lang=EN&geo=${geo}&${params}&lastTimePeriod=1`;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, { headers: { Accept: 'application/json' }, signal: ctrl.signal });
    if (!res.ok) return null;
    const j = await res.json();
    const vals = Object.values(j?.value || {}).filter((v) => Number.isFinite(v));
    if (!vals.length) return null;
    const dim = j?.dimension || {};
    const timeLabel = Object.values(dim.time?.category?.label || {})[0]
      || Object.keys(dim.time?.category?.index || {})[0]
      || '';
    return { url, value: vals[0], time: String(timeLabel), label: String(j.label || code), updated: String(j.updated || '') };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** 取某市场的 Eurostat 官方统计证据；非欧盟市场返回空数组。 */
export async function collectOfficialStats(country) {
  const key = String(country || '').trim();
  const geo = EUROSTAT_GEO[key];
  if (!geo) return [];
  // 服务端 MARKET_TABLE 用英文名（Germany），报告文案统一回中文。
  const label = EUROSTAT_LABEL[geo] || key;
  const items = [];
  for (const s of EUROSTAT_SERIES) {
    const r = await fetchEurostat(s.code, geo, s.params);
    if (!r) continue;
    const num = Number(r.value).toLocaleString('en-US');
    items.push({
      title: `${label} ${r.time} 年${s.label}：${num} ${s.unit}`,
      url: r.url,
      site: 'ec.europa.eu',
      market_scope: 'local',
      snippet: `欧盟统计局 Eurostat 官方数据（数据集 ${s.code}，${r.label}，更新于 ${r.updated || '未标注'}）：${label} ${r.time} 年${s.label} ${num} ${s.unit}。仅作市场基本面参考，不是该产品或同类商品的价格/销量证据。`,
      // 契约要求 YYYY-MM-DD：Eurostat 年度是「2025」、月度是「2025-12」。
      date: /^\d{4}$/.test(r.time) ? `${r.time}-01-01`
        : /^\d{4}-\d{2}$/.test(r.time) ? `${r.time}-01` : r.time,
      supports: '官方统计：市场基本面，非产品/价格证据',
    });
  }
  return items;
}

/** 汇率：多市场定价换算，免 key 免注册 */
export async function exchangeRates(base = 'CNY') {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 10_000);
  try {
    const res = await fetch(`https://api.frankfurter.app/latest?from=${base}&to=JPY,USD,EUR,GBP`, {
      headers: { Accept: 'application/json' },
      signal: ctrl.signal,
    });
    const j = await res.json();
    return { ok: true, base: j.base, date: j.date, rates: j.rates || {} };
  } catch {
    return { ok: false, rates: {} };
  } finally {
    clearTimeout(timer);
  }
}

/** 供 /api/health 与前端提示用 */
export function localSourceStatus() {
  return {
    cost: 'free',
    keyRequired: false,
    channels: {
      kakaku: Object.keys(DIRECT_SOURCES).filter((k) => (DIRECT_SOURCES[k] || []).length > 0),
      openFoodFacts: Object.keys(OFF_HOSTS),
      exchangeRates: 'api.frankfurter.app',
      officialStats: 'ec.europa.eu/eurostat',
    },
    openDataCategories: Object.keys(OFF_CATEGORIES),
    officialStatsMarkets: Object.keys(EUROSTAT_GEO),
    coversDurables: false,
  };
}

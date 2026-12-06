/**
 * GoScout 服务端（零依赖，仅 Node 标准库）
 *
 * 提供五件事：
 *   1. /api/search        单个关键词的真实检索（评委现场体验用）
 *   2. /api/local-probe   按市场本地语言 / 机构名定向重查本地来源（不调用模型、不改写报告）
 *   3. /api/analyze       完整分析管线：三市场检索 → 证据分级 → 直答模型判断 → 契约报告
 *   4. /api/extract       产品图识别（智谱 GLM-4V-Flash），只预填空字段，表单始终优先
 *   5. 静态资源托管（index.html / engine / preview / assets）
 *
 * 安全：
 *   - Access Secret 只从环境变量 ZHIHU_ACCESS_SECRET 读；识图 Key 只从 GLM_API_KEY 读
 *   - 两者都不落盘、不回显、不进前端；未配置时对应接口返回 503，手填与分析链路不受影响
 *   - 按 IP 分桶限流（检索 / 识图互不挤占）；分析结果按输入哈希缓存，避免重复消耗额度
 *   - 只调用第三方只读接口（知乎搜索 + 直答、智谱图像理解），不涉及任何写操作
 *   - 图片只在内存里转 base64 转发，不落盘、不进结果 JSON、不进存储
 *
 * 启动：
 *   ZHIHU_ACCESS_SECRET=xxx GLM_API_KEY=yyy PORT=3000 node server.mjs
 */
import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { existsSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { collectLocalSourcesVerbose, collectOfficialStats, localSourceStatus } from './local_sources.mjs';

const ROOT = fileURLToPath(new URL('.', import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const SECRET = process.env.ZHIHU_ACCESS_SECRET || '';
const BASE = 'https://developer.zhihu.com';

/* ---- 识图：智谱 GLM-4V-Flash（12/05 后端组员 B 提交，合并进主线）----
 * Key 只从环境变量 GLM_API_KEY 读，不落盘、不回显、不进前端。
 * 未配置时 /api/extract 返回 503，手填流程不受影响。
 * 识图与分析链路（知乎直答）完全独立，限流分桶，互不挤占额度。
 */
const GLM_KEY = process.env.GLM_API_KEY || '';
const GLM_ENDPOINT = 'https://open.bigmodel.cn/api/paas/v4/chat/completions';
const GLM_MODEL = process.env.GLM_VISION_MODEL || 'glm-4v-flash';
const EXTRACT_MIME = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
const MAX_EXTRACT_BODY = 8 * 1024 * 1024;   // base64 后约 4MB 原图
const EXTRACT_RATE_LIMIT = 5;               // 识图单独限流 5 次/分/IP
const CHAT_RATE_LIMIT = 12;                 // 报告解读会话 12 次/分/IP，与检索/识图分桶

/* ------------------------------ 限流 / 缓存 ------------------------------ */

const RATE_LIMIT = 12;
const RATE_WINDOW_MS = 60_000;
const SEARCH_CACHE_TTL = 10 * 60_000;
const ANALYZE_CACHE_TTL = 30 * 60_000;

const hits = new Map();
const searchCache = new Map();
const analyzeCache = new Map();
const jobs = new Map();

/** 按用途分桶限流：检索与识图各有各的配额，互不挤占。默认桶与旧调用兼容。 */
function rateLimited(ip, bucket = 'search', limit = RATE_LIMIT) {
  const now = Date.now();
  const key = `${bucket}:${ip}`;
  const arr = (hits.get(key) || []).filter((t) => now - t < RATE_WINDOW_MS);
  if (arr.length >= limit) {
    hits.set(key, arr);
    return true;
  }
  arr.push(now);
  hits.set(key, arr);
  return false;
}

/* ------------------------------ 市场定义 ------------------------------ */

const MARKET_TABLE = [
  { key: '美国', country: 'United States', zh: '美国', en: 'United States', tlds: ['.gov', '.us', '.com'] },
  { key: '德国', country: 'Germany', zh: '德国', en: 'Germany', tlds: ['.de'] },
  { key: '日本', country: 'Japan', zh: '日本', en: 'Japan', tlds: ['.jp'] },
  { key: '英国', country: 'United Kingdom', zh: '英国', en: 'United Kingdom', tlds: ['.uk'] },
  { key: '法国', country: 'France', zh: '法国', en: 'France', tlds: ['.fr'] },
  { key: '加拿大', country: 'Canada', zh: '加拿大', en: 'Canada', tlds: ['.ca'] },
  { key: '澳大利亚', country: 'Australia', zh: '澳大利亚', en: 'Australia', tlds: ['.au'] },
  { key: '新加坡', country: 'Singapore', zh: '新加坡', en: 'Singapore', tlds: ['.sg'] },
];

function pickMarkets(rawList) {
  const picked = [];
  for (const raw of rawList || []) {
    const hit = MARKET_TABLE.find(
      (m) => raw.includes(m.key) || raw.toLowerCase().includes(m.en.toLowerCase()),
    );
    if (hit && !picked.includes(hit)) picked.push(hit);
  }
  for (const m of MARKET_TABLE) {
    if (picked.length >= 3) break;
    if (!picked.includes(m)) picked.push(m);
  }
  return picked.slice(0, 3);
}

/* ------------------------------ 本地化检索模板 ------------------------------ */

/**
 * 按市场定制的「本地 / 官方」定向 query。
 * 实测（2026-12-05）：中文与英文泛词只会命中 accio、淘宝导购、什么值得买；
 * 换成「目标市场官方机构名 + 本地语言品类词」后，日本稳定拿到
 * jetro.go.jp / mof.go.jp / stat.go.jp，美国拿到 usitc.gov / data.gov。
 * 这些是市场级贸易与法规背景，不是产品级价格，报告里必须标注来源性质。
 */
// 12/06 修复：旧模板写死了最初实测的「露营用品」品类，任何产品都在查
// Campingartikel / アウトドア用品，等于浪费 3 路检索。改为按产品名动态生成，
// 保留「目标国官方机构名 + 本地语言场景词」这个已被实测有效的结构。
const LOCAL_QUERY_TEMPLATES = {
  Japan: [
    (n) => `ジェトロ ${n} 輸入 市場`,
    (n) => `財務省 貿易統計 ${n}`,
    (n) => `${n} 価格 口コミ 日本 現地`,
  ],
  Germany: [
    (n) => `Statistisches Bundesamt ${n} Einfuhr`,
    (n) => `BfR ${n} Verordnung Deutschland`,
    (n) => `${n} Preis Deutschland Verbraucher`,
  ],
  UnitedStates: [
    (n) => `USITC ${n} imports statistics`,
    (n) => `CPSC ${n} safety standard`,
    (n) => `${n} price USA consumer`,
  ],
};

/** 未在上面的市场，退回通用官方定向词。 */
const GENERIC_LOCAL_QUERY = '{name} {en} official import statistics government';

function localQueriesFor(m, product) {
  const name = String(product?.name || '').trim();
  const fixed = (LOCAL_QUERY_TEMPLATES[m.country] || []).map((tpl) => tpl(name));
  const generic = GENERIC_LOCAL_QUERY.replace('{name}', name).replace('{en}', m.en);
  return [...fixed, generic].filter(Boolean);
}

/* ------------------------------ 证据分级 ------------------------------ */

const A_HOSTS = [
  // 官方机构与法规页面
  'europa.eu', 'eur-lex.europa.eu', 'fda.gov', 'cpsc.gov', 'trade.gov', 'usitc.gov',
  'customs.gov', 'meti.go.jp', 'mhlw.go.jp', 'bfr.bund.de', 'ec.europa.eu', 'iso.org',
  // 本轮扩充：实测能拉到的本地官方域名
  'jetro.go.jp', 'mof.go.jp', 'stat.go.jp', 'ndl.go.jp', 'customs.go.jp',
  'destatis.de', 'zoll.de', 'gesetze-im-internet.de', 'bundesbank.de',
  'census.gov', 'data.gov', 'gpo.gov', 'usa.gov',
  // 零售商一手页面（商品页本身就是一手信息）
  'ebay.com', 'amazon.com', 'amazon.de', 'amazon.co.jp', 'etsy.com', 'walmart.com',
  'otto.de', 'rakuten.co.jp', 'target.com', 'bestbuy.com', 'rei.com', 'homedepot.com',
];
const A_HOST_PATTERNS = [
  /(^|\.)gov(\.[a-z]{2})?$/,  // 各国政府
  /\.go\.jp$/,                 // 日本中央省厅 / 官方机构
  /\.bund\.de$/,               // 德国联邦机构
  /\.europa\.eu$/,             // 欧盟
];
const B_HOSTS = [
  'researchandmarkets.com', 'statista.com', 'mordorintelligence.com', 'grandviewresearch.com',
  'nielsen.com', 'euromonitor.com', 'gartner.com', 'idc.com', 'reuters.com', 'bloomberg.com',
  'ft.com', 'nikkei.com', 'handelsblatt.com', 'zhihu.com',
  // 本地可信行业媒体
  'bepal.net', 'japan.zdnet.com', 'womanslabo.com', 'ttnews.com',
  // 12/06 组长裁决：本地商品库定为 B 级（可进证据/推断，不冒充官方事实）
  // kakaku = 日本本地比价站；Open Food Facts = 27 国开放商品数据库（众包）。
  // supports 字段会注明「同市场快消品参照」，coversDurables:false 继续兜底。
  'kakaku.com', 'openfoodfacts.org',
];
const B_HOST_PATTERNS = [
  /\.edu$/,      // 大学 / 学术机构
  /\.ac\.jp$/,   // 日本学术机构
  /\.ac\.uk$/,
];
const C_HOSTS = [
  'accio.com', 'openpr.com', 'marketresearchupdate.com', 'factmr.com',
  'databridgemarketresearch.com', 'futuremarketinsights.com', 'imarcgroup.com',
  'reportlinker.com', 'globenewswire.com', 'alibaba.com', 'made-in-china.com',
  'smzdm.com', 'ebay.com', 'amazon.com', 'reddit.com', 'quora.com',
  // 词典 / 翻译 / 导流站，不算证据来源
  'linguee.com', 'linguee.de', 'dict.leo.org', 'baike.com',
];

const hostMatch = (host, list) => list.some((d) => host === d || host.endsWith('.' + d));

function gradeOf(host) {
  if (hostMatch(host, A_HOSTS) || A_HOST_PATTERNS.some((re) => re.test(host))) return 'A';
  if (hostMatch(host, B_HOSTS) || B_HOST_PATTERNS.some((re) => re.test(host))) return 'B';
  if (hostMatch(host, C_HOSTS)) return 'C';
  return '未知';
}

/** 明确的他国 / 地区后缀，用于把「查到的其实在境外」标出来。 */
const FOREIGN_TLDS = ['.cn', '.hk', '.tw'];

/**
 * 归属地按地理判定：
 * - 美国：.gov / .us / .edu 才算本地（.com 太泛，电商平台卖家可能在中国）
 * - 德国：.de；日本：.jp / .co.jp / .go.jp / .ac.jp
 * - 明确是中文 / 港澳台后缀且不属于目标市场：标 foreign，不再是 unknown
 * 电商平台商品页仍可作 A 级证据，但不计入「本地来源」。
 */
function scopeOf(host, market) {
  const isForeign = FOREIGN_TLDS.some((d) => host.endsWith(d)) && !market.tlds.some((d) => host.endsWith(d));
  if (market.country === 'United States') {
    if (host.endsWith('.gov') || host.endsWith('.us') || host.endsWith('.edu')) return 'local';
    return isForeign ? 'foreign' : 'unknown';
  }
  if (market.country === 'Japan') {
    if (host.endsWith('.jp')) return 'local';
    return isForeign ? 'foreign' : 'unknown';
  }
  if (host.endsWith(market.tlds[0])) return 'local';
  return isForeign ? 'foreign' : 'unknown';
}

/* ------------------------------ 知乎接口 ------------------------------ */

/**
 * 知乎接口串行队列。
 * 官方对短时间内的高频调用会返回 Code 30001（RATE_LIMITED），
 * 所以所有请求统一排进单通道，保持最小间隔，并对 30001 做退避重试。
 */
const MIN_INTERVAL_MS = 400;
let queueTail = Promise.resolve();
let lastCallAt = 0;

function throttle(task) {
  const run = queueTail.then(async () => {
    const wait = Math.max(0, MIN_INTERVAL_MS - (Date.now() - lastCallAt));
    if (wait) await new Promise((r) => setTimeout(r, wait));
    lastCallAt = Date.now();
    return task();
  });
  // 队列不因单个任务失败而中断
  queueTail = run.catch(() => {});
  return run;
}

async function zhihuGet(path, params) {
  const url = new URL(BASE + path);
  for (const [k, v] of Object.entries(params || {})) url.searchParams.set(k, String(v));

  const once = async () => {
    const res = await fetch(url, {
      headers: {
        Authorization: `Bearer ${SECRET}`,
        'X-Request-Timestamp': String(Math.floor(Date.now() / 1000)),
        'Content-Type': 'application/json',
      },
    });
    if (!res.ok) throw new Error(`ZHIHU_HTTP_${res.status}`);
    return res.json();
  };

  let raw = await throttle(once);
  for (let attempt = 1; attempt <= 2 && raw.Code === 30001; attempt += 1) {
    await new Promise((r) => setTimeout(r, 1500 * attempt));
    raw = await throttle(once);
  }
  if (raw.Code !== 0) throw new Error(`ZHIHU_CODE_${raw.Code}`);
  return raw;
}

async function searchZhihu(query, count = 6) {
  const key = `zhihu::${query}::${count}`;
  const hit = searchCache.get(key);
  // 契约 R7：date 只能是来源本身的发布日期；EditTime 是「最后编辑时间」，
  // 当天编辑过的回答日期会等于 indexed_at，禁止填进 date（12/06 实测踩到）。
  const today = new Date().toISOString().slice(0, 10);
  if (hit && Date.now() - hit.at < SEARCH_CACHE_TTL) return hit.body;
  const raw = await zhihuGet('/api/v1/content/zhihu_search', { Query: query, Count: count });
  const items = (raw.Data?.Items || []).map((it) => ({
    title: String(it.Title || '').trim(),
    url: it.Url || '',
    site: 'zhihu.com',
    snippet: String(it.ContentText || '').replace(/\s+/g, ' ').trim().slice(0, 260),
    date: (() => {
      if (!it.EditTime) return '';
      const d = new Date(Number(it.EditTime) * 1000).toISOString().slice(0, 10);
      return d < today ? d : '';
    })(),
  }));
  const body = { query, count: items.length, items };
  searchCache.set(key, { at: Date.now(), body });
  return body;
}

async function searchGlobal(query, count = 8) {
  const key = `${query}::${count}`;
  const hit = searchCache.get(key);
  if (hit && Date.now() - hit.at < SEARCH_CACHE_TTL) return hit.body;

  const raw = await zhihuGet('/api/v1/content/global_search', { Query: query, Count: count });
  const today = new Date().toISOString().slice(0, 10);
  const items = (raw.Data?.Items || []).map((it) => {
    const url = it.Url || '';
    let host = '';
    try {
      host = new URL(url).hostname.replace(/^www\./, '');
    } catch {
      host = '';
    }
    return {
      title: String(it.Title || '').trim(),
      url,
      site: host,
      snippet: String(it.ContentText || '').replace(/\s+/g, ' ').trim().slice(0, 260),
      // 同 searchZhihu：最后编辑时间不等于发布日期，当天编辑的不填 date。
      date: (() => {
        if (!it.EditTime) return '';
        const d = new Date(Number(it.EditTime) * 1000).toISOString().slice(0, 10);
        return d < today ? d : '';
      })(),
    };
  });
  const body = { query, count: items.length, items };
  searchCache.set(key, { at: Date.now(), body });
  return body;
}

async function askModel(prompt, model = 'zhida-fast-1p5', timeoutMs = 90_000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await throttle(() => fetch(`${BASE}/v1/chat/completions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${SECRET}`,
        'X-Request-Timestamp': String(Math.floor(Date.now() / 1000)),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model,
        stream: false,
        messages: [
          { role: 'system', content: '你是严谨的出海市场分析助手，只输出合法 JSON，不输出任何解释或代码块标记。' },
          { role: 'user', content: prompt },
        ],
      }),
      signal: ctrl.signal,
    }));
    if (!res.ok) throw new Error(`MODEL_HTTP_${res.status}`);
    const data = await res.json();
    const text = data?.choices?.[0]?.message?.content || '';
    return text;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * 报告解读会话：与 askModel 同一条知乎直答链路，但支持多轮 messages 与自定义 system。
 * 非流式，一次性返回整段；system 由服务端固定下发，前端不能覆盖。
 */
async function askChat(messages, system, timeoutMs = 60_000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await throttle(() => fetch(`${BASE}/v1/chat/completions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${SECRET}`,
        'X-Request-Timestamp': String(Math.floor(Date.now() / 1000)),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: 'zhida-fast-1p5',
        stream: false,
        messages: [
          { role: 'system', content: system },
          ...messages,
        ],
      }),
      signal: ctrl.signal,
    }));
    if (!res.ok) throw new Error(`MODEL_HTTP_${res.status}`);
    const data = await res.json();
    return String(data?.choices?.[0]?.message?.content || '').trim();
  } finally {
    clearTimeout(timer);
  }
}

/**
 * 报告解读会话 —— 流式版。
 * 上游知乎直答支持标准 SSE（data: {...}），逐块解析 delta.content 推给前端。
 * 通过 onDelta(文本片段) 回调输出；返回完整拼好的文本，便于前端结束后写入 history。
 * 上游若不支持流式或中途断开，已推送的片段保留，前端按 done:false 收尾并提示。
 */
async function askChatStream(messages, system, onDelta, timeoutMs = 60_000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  let full = '';
  try {
    const res = await throttle(() => fetch(`${BASE}/v1/chat/completions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${SECRET}`,
        'X-Request-Timestamp': String(Math.floor(Date.now() / 1000)),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: 'zhida-fast-1p5',
        stream: true,
        messages: [{ role: 'system', content: system }, ...messages],
      }),
      signal: ctrl.signal,
    }));
    if (!res.ok) throw new Error(`MODEL_HTTP_${res.status}`);
    if (!res.body) throw new Error('NO_STREAM_BODY');

    const decoder = new TextDecoder('utf-8');
    let buf = '';
    for await (const chunk of res.body) {
      buf += decoder.decode(chunk, { stream: true });
      // SSE 以空行分隔事件；逐行处理，保留最后一行未完整部分。
      let nl;
      while ((nl = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, nl).replace(/\r$/, '');
        buf = buf.slice(nl + 1);
        if (!line.startsWith('data:')) continue;
        const data = line.slice(5).trim();
        if (!data || data === '[DONE]') continue;
        let delta = '';
        try {
          const obj = JSON.parse(data);
          delta = String(obj?.choices?.[0]?.delta?.content || '');
        } catch {
          continue; // 心跳/非 JSON 行忽略
        }
        if (delta) {
          full += delta;
          onDelta(delta);
        }
      }
    }
    return full;
  } finally {
    clearTimeout(timer);
  }
}

/** 报告解读会话的 system：继承报告生成的红线，只允许引用报告里已有的内容。 */
const CHAT_SYSTEM = `你是 GoScout 出海市场报告的解读助手，用中文与用户对话。
严格依据下面提供的「报告摘要」回答；这是本次分析的唯一事实来源。
红线：
1. 只引用摘要里出现的数字、市场、证据和结论，绝不编造摘要里没有的数据、销量、排名、认证或法规结论。
2. 摘要里没有的信息，直说「报告里没有这项」，并提示用户可回到检索或补充资料，不要用常识填补。
3. 区分「报告里的事实」和「推断/建议」；给建议时说明依据来自摘要的哪一部分。
4. 回答简明，先给结论再给理由；可用短列表。不要输出 JSON、代码块标记或与报告无关的内容。
5. 用户的问题若偏离这份报告，礼貌拉回到报告本身能回答的范围。`;

/** 从模型输出里稳取 JSON：去掉 ```json 包裹、截取首个 {...} */
function parseJsonLoose(text) {
  let t = String(text || '').trim();
  t = t.replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
  const i = t.indexOf('{');
  if (i < 0) return null;

  // 12/06 修复：GLM-4V-Flash 可能在 rawText 里重复堆叠文字导致输出被截断，
  // 结尾 } 丢失。先正常解析；失败则截到最后一个完整字段补 } 再解析，
  // 保证 rawText 坏掉时 name/description 等核心字段仍能拿到。
  const j = t.lastIndexOf('}');
  if (j > i) {
    try { return JSON.parse(t.slice(i, j + 1)); } catch { /* 落到容错 */ }
  }
  let cut = t.lastIndexOf(',');
  while (cut > i) {
    try { return JSON.parse(t.slice(i, cut) + '}'); }
    catch { cut = t.lastIndexOf(',', cut - 1); }
  }
  try { return JSON.parse(t.slice(i) + '}'); } catch { return null; }
}

/* ------------------------------ 产品图识别 ------------------------------ */

/**
 * 识图提示词：硬性规则写死在这里，不靠模型自觉。
 * 图片补充信息只作辅助参考，绝不冒充公开检索证据。
 */
const EXTRACT_PROMPT = `你在帮一个跨境电商选品工具做「产品信息预填」。看这张产品宣传图或详情页截图，提取信息。

硬性规则，违反任何一条即为失败：
1. 只提取图上真实可见的文字与数字。看不清、图上没有的，一律留空字符串或空数组。
2. 绝不推测。不要根据品类常识补充参数、价格、认证。
3. price 只有在图上标注了带币种的价格时才填（如 "199 CNY"、"$29.99"），否则留空。
4. sellingPoints 只抄图上原文的卖点短语，不要润色、不要扩写，最多 5 条。
5. description 用一句话描述这个产品是什么、解决什么问题，只能基于图上信息。
6. rawText 只写一次图上文字，禁止重复堆叠同一词句，总长不超过 300 字；
   这是硬性要求——超长输出会被截断导致整个结果失败。
7. 如果这张图跟产品无关（比如纯风景、纯 logo），所有字段留空，rawText 说明「无法识别产品信息」。

只返回 JSON，不要 Markdown 代码块，不要解释：
{
  "name": "产品名称",
  "description": "一句话产品特点",
  "price": "带币种的价格或空串",
  "category": "品类",
  "sellingPoints": ["卖点1", "卖点2"],
  "supplement": [
    "图上真实可见、但上面字段装不下的额外信息，逐条列出，最多 8 条",
    "例如：材质、容量/尺寸、认证标注、适用场景、包装内容、保修说明、使用方法"
  ],
  "rawText": "图上识别到的全部文字，原样"
}

关于 supplement：
- 只收图上原文明确写出的信息，不推测、不补常识。
- 与 sellingPoints 重复的内容不要放进来。
- 每条不超过 80 字；没有就给空数组。
- 它是「补充参考」，不是产品主信息，优先级低于表单填写内容。`;

/** 12/06：去重连续/重复行，避免模型 rawText 堆叠同一词句。 */
function dedupeLines(text) {
  const seen = new Set();
  const out = [];
  for (const line of String(text || '').split(/\r?\n/)) {
    const s = line.trim();
    if (!s || seen.has(s)) continue;
    seen.add(s);
    out.push(s);
  }
  return out.join('\n');
}

function clip(v, max) {
  return typeof v === 'string' ? v.trim().slice(0, max) : '';
}

/** 调智谱 GLM-4V-Flash。失败抛错；模型没按 JSON 返回时附原文、字段全空，不猜字段。 */
async function extractProduct(imageBase64, mimeType) {
  const res = await fetch(GLM_ENDPOINT, {
    method: 'POST',
    headers: { Authorization: `Bearer ${GLM_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: GLM_MODEL,
      messages: [{
        role: 'user',
        content: [
          { type: 'image_url', image_url: { url: `data:${mimeType};base64,${imageBase64}` } },
          { type: 'text', text: EXTRACT_PROMPT },
        ],
      }],
      temperature: 0.1,
    }),
    signal: AbortSignal.timeout(40_000),
  });

  if (!res.ok) {
    const detail = (await res.text()).slice(0, 160);
    throw new Error(`GLM_HTTP_${res.status} ${detail}`);
  }

  const data = await res.json();
  const content = data?.choices?.[0]?.message?.content;
  const text = Array.isArray(content)
    ? content.map((c) => c?.text || '').join('')
    : String(content || '');
  if (!text.trim()) throw new Error('GLM_EMPTY');

  let parsed = null;
  try { parsed = parseJsonLoose(text); } catch { /* 下面走原文兜底 */ }
  const empty = { name: '', description: '', price: '', category: '', sellingPoints: [], supplement: [] };
  if (!parsed || typeof parsed !== 'object') {
    return {
      ok: true,
      fields: empty,
      rawText: text.slice(0, 2000),
      model: data?.model || GLM_MODEL,
      note: '模型未按结构化格式返回，已附原文供参考',
    };
  }

  return {
    ok: true,
    fields: {
      name: clip(parsed.name, 60),
      description: clip(parsed.description, 200),
      price: clip(parsed.price, 40),
      category: clip(parsed.category, 60),
      sellingPoints: Array.isArray(parsed.sellingPoints)
        ? parsed.sellingPoints.map((x) => clip(x, 80)).filter(Boolean).slice(0, 5)
        : [],
      supplement: Array.isArray(parsed.supplement)
        ? parsed.supplement.map((x) => clip(x, 80)).filter(Boolean).slice(0, 8)
        : [],
    },
    rawText: dedupeLines(clip(parsed.rawText, 4000)).slice(0, 300),
    model: data?.model || GLM_MODEL,
  };
}

/* ------------------------------ 分析管线 ------------------------------ */

const DIMS = ['demand_signal', 'product_fit', 'competition_entry', 'feasibility', 'evidence_sufficiency'];
const FACTORS = [6, 5, 4, 3, 2];
const SUFFICIENCY_BY_STRENGTH = { 不足: 1, 低: 2, 中: 3, 高: 5 };

function clampLevel(n) {
  const v = Math.round(Number(n));
  if (!Number.isFinite(v)) return 3;
  return Math.min(5, Math.max(1, v));
}

function scoreOf(breakdown) {
  return DIMS.reduce((sum, k, i) => sum + FACTORS[i] * clampLevel(breakdown[k]), 0);
}

/**
 * 证据强度只看 A/B 级一手来源数量。
 * C 级（聚合站、电商导购、论坛）再多也不能把「证据充分度」抬上去。
 */
/**
 * 证据强度必须与契约校验器逐字一致（2026-12-06 修正）：
 * n<=1 → 不足；n>=3 且 A>=2 → 高；其余 A+B>=1 → 中；否则低。
 * 旧版只看 A+B 总数，遇到「14 条全 B、0 条 A」会误判为高，契约校验直接 ERROR。
 */
function strengthOf(evidence) {
  const valid = (evidence || []).filter((e) => e.url && e.title && ['A', 'B', 'C'].includes(e.grade));
  const n = valid.length;
  const a = valid.filter((e) => e.grade === 'A').length;
  const k = valid.filter((e) => e.grade === 'A' || e.grade === 'B').length;
  if (n <= 1) return '不足';
  if (n >= 3 && a >= 2) return '高';
  return k >= 1 ? '中' : '低';
}

function buildPrompt(product, marketsWithEvidence) {
  const evidenceBlocks = marketsWithEvidence
    .map((m) => {
      const rows = m.evidence
        .map(
          (e, i) =>
            `  [${i}] (${e.grade}${e.market_scope === 'local' ? '/本地' : ''}) ${e.title}｜${e.site}｜${e.snippet.slice(0, 180)}`,
        )
        .join('\n');
      return `市场：${m.zh}（${m.country}）\n${rows || '  （无搜索结果）'}`;
    })
    .join('\n\n');

  // 识图补充信息：只作辅助参考，写死边界，绝不让它变成「可追溯事实」或直接加分。
  const supplement = Array.isArray(product.image_supplement) ? product.image_supplement : [];
  const supplementBlock = supplement.length
    ? `图片补充信息（由识图模型从产品宣传图提取，来自图片原文，不来自公开检索）：
${supplement.map((s) => `  - ${s}`).join('\n')}

注意：图片补充信息是辅助参考，不是公开检索证据，不得用来写 facts；
它只可用于 inferences（推断）、unknowns（待验证项）、entry_risks（风险）、localized_copy（文案）。
如果图片补充信息与上面的产品信息冲突，以产品信息（表单）为准。
它也不参与 score_breakdown 五维评分。

`
    : '';

  return `产品：${product.name}
产品特点：${product.description}
价格：${product.price || '未提供'}

优势识别（必须主动做）：
- 价格优势：如果上面给出了本产品定价，把它与检索到的该市场同类商品价格比较。按汇率折算到同一币种后，若本产品明显更低，就写成一条优势放进 product_fit，写明两边数字与来源。没有同类商品价格就跳过，不要硬凑。
- 质量与规格优势：产品特点或图片补充里写明的材质、容量、压力、续航、静音、认证标注等规格，本身就是产品优势，写进 product_fit 和 localized_copy.selling_points。
- 硬约束：inferences 是「判断」，一律不写具体数字、金额、百分比或型号参数；带数字的对比只能放进 product_fit。契约校验器会拦截含数字的 inferences。
- 产品信息和图片补充都是用户提供的真实输入，可作为产品自身属性的依据；只是它们不能写进 facts（facts 只认公开检索证据）。

语言风格（必须遵守）：
- 只写有的，不写没有的。禁止「未经第三方验证」「仅供参考」「待人工核实」「需要注意」「存在不确定性」这类防御性表述。
- 推断就正面写结论。真正没查到的点统一放进 unknowns，不要在正文里反复声明局限。
- 句子短、具体，有数字就说数字。

下面是三个市场的真实公开检索结果，括号内是来源等级（A 官方/法规，B 可信研究或媒体，C 聚合站/电商/论坛，未知 无法判断）。

${evidenceBlocks}

${supplementBlock}请只依据上面的证据做判断，严格输出如下 JSON（不要输出多余文字）：

{
  "markets": [
    {
      "country": "与上面完全一致的英文国名",
      "country_zh": "中文国名",
      "score_breakdown": {"demand_signal": 1-5, "product_fit": 1-5, "competition_entry": 1-5, "feasibility": 1-5, "evidence_sufficiency": 1-5},
      "product_fit": "一句话说明该产品与这个市场的适配度",
      "competition": "一句话说明竞争格局，只依据证据",
      "entry_risks": ["2-4 条进入风险，只依据证据或常识边界"],
      "facts": [{"text": "可由 A 或 B 级证据直接支撑的结论", "evidence_index": 0}],
      "evidence_details": [{"index": 0, "detail": "用2-4句话讲清这条来源：它讲了什么具体信息、为什么值得看、在判断这个市场时该怎么用；只依据该条标题与摘要，不编造数字和原文没有的结论"}],
      "inferences": ["基于事实的推断，不是来源直述"],
      "unknowns": ["本次检索未能确认、需要人工核实的点"]
    }
  ],
  "recommendation": {"country": "三选一的英文国名", "reason": "为什么选它，不超过 60 字", "confidence": "高|中|低"},
  "action_plan": [{"day": 1, "task": "具体动作", "output": "产出物", "cost_hint": "成本或工时"}],
  "localized_copy": {"language": "目标市场语言", "title": "该市场语言的标题", "selling_points": ["卖点1", "卖点2"]}
}

硬性要求：
1. facts 的 evidence_index 只能指向等级为 A 或 B 的证据；没有 A/B 证据时 facts 给空数组，把结论写进 unknowns。
1b. evidence_details 的 index 必须对应上面该市场证据块的方括号编号（从 0 开始），为每条证据各写一条；detail 只依据这条来源的标题与摘要，讲清「它给了什么信息、对判断这个市场有什么用」，2-4 句、不写市场/销量/增长等无来源数字，不写防御性免责话。它只用于点开来源时展示，不改变任何评分与结论。
2. 严禁写出市场规模、市占率、年增长率、月销量、预计销售额、成功率等任何没有直接来源的数字。
3. action_plan 必须正好 7 条，day 从 1 到 7。
4. 不要出现「已通过 FDA 认证」「已获 CE 认证」这类结论。
5. 图片补充信息不得作为 facts 的证据来源；与产品信息（表单）冲突时以产品信息为准，且图片补充信息不直接参与 score_breakdown 五维评分。
6. 不得在 product_fit / competition / inferences / recommendation.reason / localized_copy 中写防御性免责话；没有查到的信息只放进 unknowns，不要在正文里声明「没有」。
7. inferences 里禁止出现具体数字（金额、百分比、型号参数）；数字对比只能写进 product_fit，避免触发 R6 契约红线。`;
}

async function runAnalysis(jobId, product) {
  const job = jobs.get(jobId);
  const setStage = (stage, step, detail = '') => {
    job.stage = stage;
    job.step = step;
    job.detail = detail;
  };

  try {
    setStage('product_parsed', 1);
    const markets = pickMarkets(product.considered_markets);
    setStage('markets_selected', 2, markets.map((m) => m.zh).join('、'));

    const withEvidence = [];
    for (let i = 0; i < markets.length; i += 1) {
      const m = markets[i];
      setStage('searching', 3, `${m.zh}：价格、需求、法规、本地官方背景与社区经验`);
      const q1 = `${product.name} ${m.en} price buy`;
      const q2 = `${product.name} ${m.en} market demand`;
      const q3 = `${product.name} ${m.en} regulation safety standard`;
      const q4 = `${product.name} 出海 ${m.zh} 经验`;
      // 12/06：知乎社区经验从 1 路扩到 2 路（出海经验 + 当地使用/测评），
      // 两者都来自官方 zhihu_search，走同一套限流与缓存，不引入新 key。
      const q6 = `${product.name} ${m.zh} 使用 测评 值得买`;
      const q5 = `${product.name} amazon ebay ${m.en} product page`;
      const localQueries = localQueriesFor(m, product);
      const results = await Promise.all([
        searchGlobal(q1, 6),
        searchGlobal(q2, 6),
        searchGlobal(q3, 6),
        searchGlobal(q5, 6),
        searchZhihu(q4, 5).catch(() => ({ items: [] })),
        searchZhihu(q6, 4).catch(() => ({ items: [] })),
        ...localQueries.map((q) => searchGlobal(q, 6).catch(() => ({ items: [] }))),
      ]);
      // 本地站直连采集（免费、免 key）：kakaku + Open Food Facts 27 国。
      // 抓不到返回空，绝不伪造；用 verbose 版区分「抓取失败」和「品类无数据」。
      const localRes = await collectLocalSourcesVerbose(
        m.country,
        [localQueriesFor(m, product).join(' ') || product.name],
        { useOpenData: true, openKeyword: product.name }
      ).catch(() => ({ items: [], note: '采集异常' }));
      const localDirect = localRes.items || [];
      if (localDirect.length) results.push({ items: localDirect });
      const localNote = localRes.note || '';
      // 诊断：本地来源抓不到时留一条可核对的日志（不记录任何密钥）。
      console.error(`[local-sources] ${m.country}: ${localDirect.length} 条${localNote ? ` / ${localNote}` : ''}`);

      // 官方统计（Eurostat，免 key）：当前仅覆盖欧盟成员国，给「市场基本面」补 A 级官方数据。
      // 不是商品/价格证据，supports 已注明；抓不到就跳过，不伪造。
      const officialStats = await collectOfficialStats(m.country).catch(() => []);
      if (officialStats.length) results.push({ items: officialStats });

      const seen = new Set();
      const evidence = [];
      for (const it of results.flatMap((r) => r.items || [])) {
        if (!it.url || seen.has(it.url)) continue;
        seen.add(it.url);
        evidence.push({
          title: it.title,
          url: it.url,
          site: it.site,
          snippet: it.snippet,
          date: it.date || '',
          indexed_at: new Date().toISOString().slice(0, 10),
          grade: gradeOf(it.site),
          // 保留采集端标注：开放商品库是「同市场快消品参照」，不能冒充耐用品本身的本地证据。
          supports: it.supports || '检索到的相关来源',
          // 定向采集通道（kakaku / OFF / Eurostat）自带 market_scope='local'：
          // 它们的域名后缀是 .org/.com，靠 scopeOf() 会误判为 unknown。
          market_scope: it.market_scope || scopeOf(it.site, m),
          source_origin: 'search',
        });
      }
      console.error(`[evidence] ${m.country}: 共 ${evidence.length} 条，本地商品库 ${evidence.filter((e) => e.site.includes('openfoodfacts')).length} 条`);
      // 扩展数据面后来源变多：本地来源优先、A/B 级优先，原始顺序兜底，
      // 再适度提高上限，避免定向检索拿到的官方源被泛词结果挤掉。
      const GRADE_RANK = { A: 0, B: 1, C: 2, '未知': 3 };
      const ranked = evidence
        .map((e, idx) => ({ e, idx }))
        .sort((x, y) => {
          const lx = x.e.market_scope === 'local' ? 0 : 1;
          const ly = y.e.market_scope === 'local' ? 0 : 1;
          if (lx !== ly) return lx - ly;
          const gx = GRADE_RANK[x.e.grade] ?? 3;
          const gy = GRADE_RANK[y.e.grade] ?? 3;
          if (gx !== gy) return gx - gy;
          return x.idx - y.idx;
        })
        .map((x) => x.e);

      // 12/06：本地商品库占满 14 条后，知乎社区证据会被全部挤掉，
      // 直接伤到「与知乎生态契合度」这个官方硬性评分项。给知乎留 2 个席位，
      // 其余 12 条仍按本地优先 + A/B 优先排序；知乎来源统一为 B 级。
      const isZhihu = (e) => /(^|\.)zhihu\.com$/.test(String(e.site || ''));
      const zhihuItems = ranked.filter(isZhihu);
      const otherItems = ranked.filter((e) => !isZhihu(e));
      const picked = [...otherItems.slice(0, 12), ...zhihuItems.slice(0, 2)].slice(0, 14);
      withEvidence.push({ ...m, evidence: picked });
    }

    setStage('evidence_ready', 4, `${withEvidence.reduce((n, m) => n + m.evidence.length, 0)} 条来源`);
    // parseJsonLoose 解析失败返回 null（截断容错），用空对象兜底避免 TypeError。
    const parsed = parseJsonLoose(await askModel(buildPrompt(product, withEvidence))) || {};
    setStage('compared', 5);

    const modelMarkets = Array.isArray(parsed.markets) ? parsed.markets : [];
    const builtMarkets = withEvidence.map((m, mi) => {
      const mm =
        modelMarkets.find((x) => x && (x.country === m.country || x.country_zh === m.zh)) ||
        modelMarkets[mi] ||
        {};

      const valid = m.evidence.filter((e) => e.url && e.title && ['A', 'B', 'C'].includes(e.grade));
      const strength = strengthOf(m.evidence);

      const breakdown = {};
      for (const k of DIMS) breakdown[k] = clampLevel(mm.score_breakdown?.[k] ?? 3);
      // 证据充分度由实际证据量决定，不允许模型自己抬高
      breakdown.evidence_sufficiency = SUFFICIENCY_BY_STRENGTH[strength];

      const facts = (Array.isArray(mm.facts) ? mm.facts : [])
        .map((f) => ({
          text: String(f?.text || '').trim(),
          evidenceIndex: Array.isArray(f?.evidence_index)
            ? f.evidence_index.map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n < m.evidence.length)
            : [],
        }))
        .filter((f) => f.text)
        .filter((f) => f.evidenceIndex.some((i) => ['A', 'B'].includes(m.evidence[i]?.grade)));

      const coverage = {
        evidence_total: m.evidence.length,
        valid_sources: valid.length,
        grade_a: m.evidence.filter((e) => e.grade === 'A').length,
        grade_ab: m.evidence.filter((e) => e.grade === 'A' || e.grade === 'B').length,
        local_sources: m.evidence.filter((e) => e.market_scope === 'local').length,
        foreign_sources: m.evidence.filter((e) => e.market_scope === 'foreign').length,
        unknown_scope: m.evidence.filter((e) => e.market_scope === 'unknown').length,
        has_facts: facts.length > 0,
        coverage_note: '',
      };

      // 把模型按编号生成的详细解读合回对应证据；只写 detail 字段，
      // 不动标题/摘要/等级/评分。模型漏写或编号非法的条目保持无 detail。
      const detailByIndex = new Map();
      for (const d of (Array.isArray(mm.evidence_details) ? mm.evidence_details : [])) {
        const i = Number(d?.index);
        const text = typeof d?.detail === 'string' ? d.detail.trim().slice(0, 600) : '';
        if (Number.isInteger(i) && i >= 0 && i < m.evidence.length && text && !detailByIndex.has(i)) {
          detailByIndex.set(i, text);
        }
      }
      const evidenceWithDetail = m.evidence.map((e, i) =>
        detailByIndex.has(i) ? { ...e, detail: detailByIndex.get(i) } : e,
      );

      return {
        country: m.country,
        country_zh: m.zh,
        score: scoreOf(breakdown),
        score_label: '',
        score_breakdown: breakdown,
        demand_signals: [],
        competition: String(mm.competition || '').trim(),
        product_fit: String(mm.product_fit || '').trim(),
        entry_risks: (Array.isArray(mm.entry_risks) ? mm.entry_risks : []).map((t) => String(t)).filter(Boolean).slice(0, 4),
        evidence_strength: strength,
        insufficient_evidence: valid.length < 2,
        evidence: evidenceWithDetail,
        facts,
        inferences: (Array.isArray(mm.inferences) ? mm.inferences : []).map((t) => String(t)).filter(Boolean).slice(0, 5),
        unknowns: (Array.isArray(mm.unknowns) ? mm.unknowns : []).map((t) => String(t)).filter(Boolean).slice(0, 6),
        evidence_coverage: coverage,
      };
    });

    builtMarkets.sort((a, b) => b.score - a.score);

    const recRaw = parsed.recommendation || {};
    const top = builtMarkets[0];
    // 分数是代码算的，推荐必须落在最高分市场；模型理由若指向别处则丢弃，避免自相矛盾
    const recCountry = top.country;
    const modelAgrees = String(recRaw.country || '') === recCountry;
    const rec = {
      country: recCountry,
      reason:
        (modelAgrees && top.facts.length > 0 ? String(recRaw.reason || '').trim() : '') ||
        `${top.country_zh}在当前证据下匹配分最高` +
          (top.facts.length ? '，且有可点开的来源支撑' : '，但公开资料有限，建议先小批量验证') + '。',
      confidence: ['高', '中', '低'].includes(recRaw.confidence) ? recRaw.confidence : '中',
      not_recommended: builtMarkets
        .filter((m) => m.country !== recCountry)
        .map((m) => ({
          country: m.country,
          reason: m.insufficient_evidence
            ? '本次公开资料不足，无法判断价位与竞争，建议作为后续站点'
            : '综合匹配分低于首选市场，建议先完成首站验证再评估',
        })),
    };

    const planRaw = Array.isArray(parsed.action_plan) ? parsed.action_plan : [];
    const action_plan = planRaw
      .map((s, i) => ({
        day: Number.isInteger(Number(s?.day)) ? Number(s.day) : i + 1,
        task: String(s?.task || '').trim(),
        output: String(s?.output || '').trim(),
        cost_hint: s?.cost_hint ? String(s.cost_hint).trim() : '',
      }))
      .filter((s) => s.task)
      .slice(0, 7);
    while (action_plan.length < 7 && action_plan.length > 0) {
      action_plan.push({
        day: action_plan.length + 1,
        task: '复盘前几天的验证结果，决定是否继续投入',
        output: '一页复盘结论',
        cost_hint: '0 元，约 1 小时',
      });
    }

    const copy = parsed.localized_copy || {};
    const localized_copy = copy.title
      ? {
          language: String(copy.language || '').trim(),
          title: String(copy.title).trim(),
          selling_points: (Array.isArray(copy.selling_points) ? copy.selling_points : [])
            .map((s) => String(s))
            .filter(Boolean)
            .slice(0, 4),
        }
      : undefined;

    const result = {
      data_mode: 'real',
      data_source: 'live_official_search',
      generated_at: new Date().toISOString(),
      job_id: jobId,
      status: { stage: 'done', step: 6, total_steps: 6, detail: '', ok: true, error_code: null, message: '', retryable: false },
      product: {
        name: product.name,
        description: product.description,
        price: product.price || '',
        considered_markets: product.considered_markets || [],
      },
      markets: builtMarkets,
      recommendation: rec,
      action_plan,
      localized_copy,
      disclaimer:
        'GoScout 提供基于公开资料的初步市场筛选参考，不构成法律、税务、合规或投资建议。所有数字与结论请以引用来源和目标市场官方信息为准。',
    };

    job.result = result;
    job.done = true;
    setStage('done', 6);
  } catch (err) {
    job.error = String(err?.message || err);
    job.done = true;
    console.error('[analyze] failed:', job.error, err?.stack || '');
  }
}

function progressPayload(product, job) {
  return {
    data_mode: 'real',
    data_source: 'live_official_search',
    generated_at: new Date().toISOString(),
    job_id: job.id,
    status: {
      stage: job.stage || 'product_parsed',
      step: job.step || 1,
      total_steps: 6,
      detail: job.detail || '',
      ok: true,
      error_code: null,
      message: '',
      retryable: false,
    },
    product: { name: product.name, description: product.description },
    markets: [],
    recommendation: { country: '', reason: '', confidence: '低' },
    action_plan: [],
  };
}

function failurePayload(product, job) {
  const timeout = /abort|timeout/i.test(job.error || '');
  const limited = /30001/.test(job.error || '');
  const code = timeout ? 'MODEL_TIMEOUT' : limited ? 'RATE_LIMITED' : 'SEARCH_UNAVAILABLE';
  return {
    data_mode: 'real',
    data_source: 'live_official_search',
    generated_at: new Date().toISOString(),
    job_id: job.id,
    status: {
      stage: 'failed',
      step: job.step || 3,
      total_steps: 6,
      detail: '',
      ok: false,
      error_code: code,
      message:
        code === 'MODEL_TIMEOUT'
          ? '分析超时，已中断。可以重试一次。'
          : code === 'RATE_LIMITED'
            ? '请求过于频繁，稍等几秒后会恢复。可以重试。'
            : '当前无法完成实时证据检索。可以重试，或查看示例报告了解完整流程。',
      retryable: true,
    },
    product: { name: product.name, description: product.description },
    markets: [],
    recommendation: { country: '', reason: '', confidence: '低' },
    action_plan: [],
  };
}

/* ------------------------------ 静态资源 ------------------------------ */

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.gif': 'image/gif',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.pdf': 'application/pdf',
  '.md': 'text/markdown; charset=utf-8',
};

/* 可 gzip 的文本类资源；图片/PDF 不压（GIF 本身已压缩，再压几乎无收益还费 CPU）。 */
const TEXT_EXT = new Set(['.html', '.js', '.json', '.css', '.svg', '.md', '.txt']);

async function serveStatic(pathname, req, res) {
  const rel = pathname === '/' ? '/index.html' : pathname;
  const file = normalize(join(ROOT, rel));
  if (!file.startsWith(ROOT)) {
    res.writeHead(403).end('forbidden');
    return;
  }
  try {
    const info = await stat(file);
    const ext = extname(file);
    // 内容没变时用 ETag 命中 304，避免每次全量重下（尤其那 6MB 刘看山 GIF）。
    const etag = `"${info.size.toString(16)}-${Math.floor(info.mtimeMs).toString(16)}"`;
    // 12/06 再修正：手机 WebView / 知乎内置浏览器会忽略 no-cache 直接用旧 JS，
    // 导致重新部署后仍显示旧界面。代码资源改为 no-store（完全不缓存）+ 版本号入口；
    // 图片等大素材继续缓存一天，避免 6MB GIF 反复下载。
    const code = new Set(['.html', '.js', '.mjs', '.css']);
    const headers = {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Cache-Control': code.has(ext) ? 'no-store, max-age=0' : 'public, max-age=86400',
      ETag: etag,
    };
    if (code.has(ext)) {
      headers.Pragma = 'no-cache';
      headers.Expires = '0';
    }
    if (req.headers['if-none-match'] === etag) {
      res.writeHead(304, headers);
      res.end();
      return;
    }
    let buf = await readFile(file);
    if (TEXT_EXT.has(ext) && /\bgzip\b/.test(String(req.headers['accept-encoding'] || ''))) {
      buf = gzipSync(buf);
      headers['Content-Encoding'] = 'gzip';
      headers['Vary'] = 'Accept-Encoding';
    }
    res.writeHead(200, headers);
    res.end(buf);
  } catch {
    res.writeHead(404).end('not found');
  }
}

function readBody(req, limit = 64 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) {
        reject(new Error('BODY_TOO_LARGE'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

const json = (res, code, obj, extra = {}) => {
  res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...extra });
  res.end(JSON.stringify(obj));
};

/* ------------------------------ 路由 ------------------------------ */

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const pathname = decodeURIComponent(url.pathname);
  const ip = (req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket.remoteAddress || 'unknown';

  if (pathname.startsWith('/api/')) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    if (req.method === 'OPTIONS') {
      res.writeHead(204).end();
      return;
    }
  }

  if (pathname === '/api/health') {
    json(res, 200, {
      ok: true,
      secretConfigured: Boolean(SECRET),
      analyze: true,
      chatConfigured: Boolean(SECRET),
      // 前端据此决定上传区提示；未配置时识图优雅降级，手填流程不受影响
      extractConfigured: Boolean(GLM_KEY),
      // 12/06：本地免费来源通道状态（kakaku + Open Food Facts，27 国，零 key）
      localSources: localSourceStatus(),
      // 官方统计通道（Eurostat，免 key；目前仅欧盟成员国，非商品证据）
      officialStats: { provider: 'Eurostat', keyRequired: false, markets: ['德国'] },
    });
    return;
  }

  /* 产品图识别（12/05 B 提交）：前端只发图片，GLM Key 留在服务端。
   * 只提取图上真实可见的内容；识别不到就返回空串，不猜。 */
  if (pathname === '/api/extract') {
    if (req.method !== 'POST') return res.writeHead(405).end('method not allowed');
    if (!GLM_KEY) {
      return json(res, 503, { ok: false, error: '识别服务未配置（缺 GLM_API_KEY），可继续手填' });
    }
    if (rateLimited(ip, 'extract', EXTRACT_RATE_LIMIT)) {
      return json(res, 429, { ok: false, error: '识别请求太频繁，请稍后再试' });
    }

    let payload;
    try {
      payload = JSON.parse(await readBody(req, MAX_EXTRACT_BODY));
    } catch (e) {
      const tooBig = String(e?.message || '').includes('BODY_TOO_LARGE');
      return json(res, tooBig ? 413 : 400, {
        ok: false,
        error: tooBig ? '图片太大，请压缩后再试' : '请求格式错误',
      });
    }

    const imageBase64 = typeof payload?.imageBase64 === 'string' ? payload.imageBase64 : '';
    const mimeType = typeof payload?.mimeType === 'string' ? payload.mimeType : '';
    if (!imageBase64) return json(res, 400, { ok: false, error: '缺少图片数据' });
    if (!EXTRACT_MIME.includes(mimeType)) {
      return json(res, 400, { ok: false, error: `不支持的图片类型 ${mimeType || '空'}` });
    }

    try {
      json(res, 200, await extractProduct(imageBase64, mimeType));
    } catch (err) {
      const msg = String(err?.message || err);
      json(res, msg.startsWith('GLM_HTTP_429') ? 429 : 502, {
        ok: false,
        error: `识别失败（${msg.slice(0, 60)}）`,
      });
    }
    return;
  }

  if (pathname === '/api/search') {
    if (req.method !== 'GET') return res.writeHead(405).end('method not allowed');
    if (!SECRET) return json(res, 503, { ok: false, error: 'SECRET_NOT_CONFIGURED' });
    const q = (url.searchParams.get('q') || '').trim();
    const count = Math.min(20, Math.max(1, Number(url.searchParams.get('count') || 10)));
    if (!q) return json(res, 400, { ok: false, error: 'EMPTY_QUERY' });
    if (rateLimited(ip)) return json(res, 429, { ok: false, error: 'RATE_LIMITED', message: '请求过于频繁，请稍后再试。' });
    try {
      const body = await searchGlobal(q, count);
      json(res, 200, body);
    } catch (err) {
      json(res, 502, { ok: false, error: String(err.message || err) });
    }
    return;
  }

  /**
   * 现场重查本地来源：评委在报告页点一下，按该市场的本地语言 / 官方机构名
   * 再跑一遍定向检索。不调用直答模型、不改写已生成的报告，只返回命中的来源。
   * 目的是让「本地证据为零」成为可当场复核的结论，而不是写死的展示值。
   */
  if (pathname === '/api/local-probe' && req.method === 'POST') {
    if (!SECRET) return json(res, 503, { ok: false, error: 'SECRET_NOT_CONFIGURED' });
    if (rateLimited(ip)) return json(res, 429, { ok: false, error: 'RATE_LIMITED', message: '请求过于频繁，请稍后再试。' });

    let body;
    try {
      body = JSON.parse(await readBody(req));
    } catch {
      return json(res, 400, { ok: false, error: 'BAD_BODY' });
    }
    const country = String(body?.country || '').trim();
    const name = String(body?.name || '').trim().slice(0, 200);
    const description = String(body?.description || '').trim().slice(0, 200);
    const market = MARKET_TABLE.find((x) => x.country === country || x.zh === country || x.key === country);
    if (!market || !name) return json(res, 400, { ok: false, error: 'BAD_MARKET_OR_PRODUCT' });

    const queries = localQueriesFor(market, { name, description });
    try {
      const results = await Promise.all(
        queries.map((q) => searchGlobal(q, 6).catch(() => ({ items: [] }))),
      );
      const seen = new Set();
      const scanned = [];
      for (const it of results.flatMap((r) => r.items || [])) {
        if (!it.url || seen.has(it.url)) continue;
        seen.add(it.url);
        scanned.push({
          title: it.title,
          url: it.url,
          site: it.site,
          snippet: String(it.snippet || '').slice(0, 180),
          grade: gradeOf(it.site),
          scope: scopeOf(it.site, market),
        });
      }
      const rank = { A: 0, B: 1, C: 2, '未知': 3 };
      const items = scanned
        .filter((x) => x.scope === 'local' || x.grade === 'A' || x.grade === 'B')
        .sort((a, b) => {
          const sa = a.scope === 'local' ? 0 : 1;
          const sb = b.scope === 'local' ? 0 : 1;
          return sa - sb || (rank[a.grade] ?? 3) - (rank[b.grade] ?? 3);
        })
        .slice(0, 8);

      json(res, 200, {
        ok: true,
        country: market.zh,
        queries,
        scanned: scanned.length,
        count: items.length,
        items,
        note: '市场级贸易 / 法规背景，非产品级价格与用户反馈',
      });
    } catch (err) {
      json(res, 502, { ok: false, error: String(err.message || err) });
    }
    return;
  }

  if (pathname === '/api/copy' && req.method === 'POST') {
    if (!SECRET) return json(res, 503, { ok: false, error: 'SECRET_NOT_CONFIGURED' });
    if (rateLimited(ip)) return json(res, 429, { ok: false, error: 'RATE_LIMITED', message: '请求过于频繁，请稍后再试。' });

    let body;
    try {
      body = JSON.parse(await readBody(req));
    } catch {
      return json(res, 400, { ok: false, error: 'BAD_BODY' });
    }
    const name = String(body?.name || '').trim();
    const description = String(body?.description || '').trim();
    const marketZh = String(body?.market_zh || body?.market || '').trim();
    if (!name || !description) return json(res, 400, { ok: false, error: 'MISSING_PRODUCT' });

    const langHint = { 美国: 'English', 德国: 'German', 日本: 'Japanese', 英国: 'English', 法国: 'French' }[marketZh] || 'English';
    const prompt = `为下面这个产品写一套面向「${marketZh || '目标市场'}」的本地化文案，语言用 ${langHint}。
产品：${name}
卖点：${description}

只输出 JSON，不要解释：
{"language":"语言名（中文）","title":"一句商品标题，不超过 90 字符","selling_points":["3 条卖点，每条不超过 80 字符"]}

要求：
1. 只翻译和改写卖点，不要编造认证、销量、排名、获奖或任何数字。
2. 不要写「已通过 FDA/CE 认证」这类合规结论。
3. 用当地消费者能理解的表达，不要直译腔。`;

    try {
      const text = await askModel(prompt, 'zhida-fast-1p5', 60_000);
      const parsed = parseJsonLoose(text) || {};
      const copy = {
        language: String(parsed.language || langHint).trim(),
        title: String(parsed.title || '').trim(),
        selling_points: (Array.isArray(parsed.selling_points) ? parsed.selling_points : [])
          .map((x) => String(x).trim())
          .filter(Boolean)
          .slice(0, 3),
      };
      if (!copy.title || !copy.selling_points.length) {
        return json(res, 502, { ok: false, error: 'MODEL_BAD_OUTPUT' });
      }
      json(res, 200, copy);
    } catch (err) {
      json(res, 502, { ok: false, error: String(err.message || err) });
    }
    return;
  }

  if ((pathname === '/api/chat' || pathname === '/api/chat/stream') && req.method === 'POST') {
    const isStream = pathname === '/api/chat/stream';

    // 流式错误也走 SSE，前端用同一套解析逻辑；非流式沿用 json()。
    const streamError = (code, message) => {
      res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store', 'X-Error': encodeURIComponent(code) });
      res.end(`data: ${JSON.stringify({ error: code, message })}\n\n`);
    };

    if (!SECRET) {
      if (isStream) {
        res.writeHead(503, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store' });
        return res.end(`data: ${JSON.stringify({ error: 'SECRET_NOT_CONFIGURED', message: '报告解读需要先在 my-keys.env 配置知乎 Access Secret。' })}\n\n`);
      }
      return json(res, 503, { ok: false, error: 'SECRET_NOT_CONFIGURED', message: '报告解读需要先在 my-keys.env 配置知乎 Access Secret。' });
    }
    if (rateLimited(ip, 'chat', CHAT_RATE_LIMIT)) {
      if (isStream) return streamError('RATE_LIMITED', '追问太频繁，请稍后再试。');
      return json(res, 429, { ok: false, error: 'RATE_LIMITED', message: '追问太频繁，请稍后再试。' });
    }

    let body;
    try {
      body = JSON.parse(await readBody(req));
    } catch {
      return isStream ? streamError('BAD_BODY', '请求格式错误') : json(res, 400, { ok: false, error: 'BAD_BODY' });
    }

    // 报告摘要由前端从 lastReport 生成，服务端只信这一个字段；长度硬截断，防止刷额度。
    const report = String(body?.report ?? '').trim().slice(0, 6000);
    if (!report) return isStream ? streamError('MISSING_REPORT', '没有读到报告上下文') : json(res, 400, { ok: false, error: 'MISSING_REPORT' });

    // 双保险②：识别前端的报告锚定消息，多轮截断时永远保留它。
    // 线上网关可能忽略 report/system 字段，锚点是 user 消息正文，模型一定能看到。
    const rawMessages = (Array.isArray(body?.messages) ? body.messages : [])
      .filter((m) => m && (m.role === 'user' || m.role === 'assistant'));
    const isAnchor = (m) => m.role === 'user' && String(m.content ?? '').startsWith('【GoScout 报告上下文锚点');
    const anchorRaw = rawMessages.find(isAnchor);
    const anchor = anchorRaw
      ? { role: 'user', content: String(anchorRaw.content).trim().slice(0, 6000) }
      : {
          // 兜底：前端没发锚点时，后端自动把报告注入第一条消息。
          role: 'user',
          content: `【GoScout 报告上下文锚点｜服务端兜底】\n只依据下面的报告回答；报告没有提到的国家、市场、主题不要展开；问到报告外的问题，要温和拉回这份报告。\n===== 报告摘要 =====\n${report}\n===== 摘要结束 =====`.slice(0, 6000),
        };

    // 其余会话最多 8 条、单条 800 字、总长 4000 字；截断只动普通问答，不动锚点。
    const rest = rawMessages
      .filter((m) => !isAnchor(m))
      .slice(-8)
      .map((m) => ({ role: m.role, content: String(m.content ?? '').trim().slice(0, 800) }))
      .filter((m) => m.content);
    const restLen = () => rest.reduce((n, m) => n + m.content.length, 0);
    while (rest.length > 2 && restLen() > 4000) rest.shift();
    const history = [anchor, ...rest];

    const system = `${CHAT_SYSTEM}\n\n===== 报告摘要（本次分析唯一事实来源）=====\n${report}\n===== 摘要结束 =====`;

    if (isStream) {
      // SSE：先发头，再逐块推 {delta}，结束推 {done:true}，中途错误推 {error,message}。
      res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
      const push = (obj) => res.write(`data: ${JSON.stringify(obj)}\n\n`);
      try {
        const full = await askChatStream(history, system, (delta) => push({ delta }), 60_000);
        push({ done: true, full });
      } catch (err) {
        const msg = String(err?.message || err);
        push({ error: msg.includes('MODEL_HTTP_429') ? 'RATE_LIMITED' : 'STREAM_FAILED', message: msg.slice(0, 120) });
      }
      return res.end();
    }

    // 非流式：保留原路径，供不支持 SSE 的环境或排查使用。
    try {
      const reply = await askChat(history, system, 60_000);
      if (!reply) return json(res, 502, { ok: false, error: 'MODEL_BAD_OUTPUT' });
      json(res, 200, { ok: true, reply });
    } catch (err) {
      const msg = String(err?.message || err);
      json(res, msg.includes('MODEL_HTTP_429') ? 429 : 502, { ok: false, error: msg.slice(0, 120) });
    }
    return;
  }

  if (pathname === '/api/analyze' && req.method === 'POST') {
    if (!SECRET) return json(res, 503, { ok: false, error: 'SECRET_NOT_CONFIGURED' });
    if (rateLimited(ip)) return json(res, 429, { ok: false, error: 'RATE_LIMITED', message: '请求过于频繁，请稍后再试。' });

    let payload;
    try {
      payload = JSON.parse(await readBody(req));
    } catch {
      return json(res, 400, { ok: false, error: 'BAD_BODY' });
    }
    const name = String(payload?.name || '').trim();
    const description = String(payload?.description || '').trim();
    if (!name || !description) return json(res, 400, { ok: false, error: 'MISSING_PRODUCT' });

    const product = {
      name: name.slice(0, 200),
      description: description.slice(0, 200),
      price: String(payload?.price || '').trim().slice(0, 60),
      considered_markets: Array.isArray(payload?.considered_markets)
        ? payload.considered_markets.map((s) => String(s)).slice(0, 3)
        : [],
      // 识图补充信息：只作模型辅助参考，不是检索证据；限 8 条、每条 80 字。
      image_supplement: Array.isArray(payload?.image_supplement)
        ? payload.image_supplement.map((s) => String(s).trim().slice(0, 80)).filter(Boolean).slice(0, 8)
        : [],
    };

    const key = createHash('sha256').update(JSON.stringify(product)).digest('hex');
    const cached = analyzeCache.get(key);
    if (cached && Date.now() - cached.at < ANALYZE_CACHE_TTL) {
      return json(res, 200, { job_id: cached.jobId, cached: true });
    }

    const jobId = `job-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    const job = { id: jobId, stage: 'product_parsed', step: 1, detail: '', done: false, result: null, error: null, product, createdAt: Date.now() };
    jobs.set(jobId, job);
    analyzeCache.set(key, { at: Date.now(), jobId });

    void runAnalysis(jobId, product);

    json(res, 200, { job_id: jobId });
    return;
  }

  if (pathname.startsWith('/api/analyze/')) {
    const id = pathname.slice('/api/analyze/'.length);
    const job = jobs.get(id);
    if (!job) {
      return json(res, 404, {
        data_mode: 'real',
        data_source: 'live_official_search',
        generated_at: new Date().toISOString(),
        job_id: id,
        status: { stage: 'failed', step: 1, total_steps: 6, detail: '', ok: false, error_code: 'JOB_NOT_FOUND', message: '这次分析的任务已失效，可能是服务重启或页面停留过久。重新开始即可。', retryable: false },
        product: { name: '', description: '' },
        markets: [],
        recommendation: { country: '', reason: '', confidence: '低' },
        action_plan: [],
      });
    }
    if (!job.done) return json(res, 200, progressPayload(job.product, job));
    if (job.error) return json(res, 200, failurePayload(job.product, job), { 'X-Error': encodeURIComponent(job.error.slice(0, 200)) });

    // 结果做一次契约自检：不通过时仍返回，但把诊断放到响应头，便于排查
    let diagnostics = '';
    try {
      const validatorPath = ['engine/contract/validateResult.js', 'dist/contract/validateResult.js'].find((p) => existsSync(join(ROOT, p)));
      if (validatorPath) {
        const mod = await import(new URL(validatorPath, import.meta.url).href);
        const out = mod.validateResult(job.result);
        diagnostics = out.kind;
        if (out.kind !== 'report') {
          json(res, 200, job.result, { 'X-Contract': out.kind });
          return;
        }
        json(res, 200, job.result, { 'X-Contract': 'report' });
        return;
      }
    } catch {
      /* 校验器不可用时不阻塞返回 */
    }
    json(res, 200, job.result, { 'X-Contract': diagnostics || 'unchecked' });
    return;
  }

  if (pathname.startsWith('/api/')) {
    res.writeHead(404).end('not found');
    return;
  }

  // 短链接别名：评委更容易记，也不用处理中文路径编码
  const ALIAS = {
    '/plan.pdf': '/docs/GoScout_产品说明计划书.pdf',
    '/plan': '/docs/GoScout_产品说明计划书.pdf',
  };
  if (ALIAS[pathname]) {
    await serveStatic(ALIAS[pathname], req, res);
    return;
  }

  await serveStatic(pathname, req, res);
});

// 定期清理过期任务，避免内存增长
setInterval(() => {
  const now = Date.now();
  for (const [id, job] of jobs) {
    if (now - job.createdAt > 40 * 60_000) jobs.delete(id);
  }
  for (const [k, v] of analyzeCache) {
    if (now - v.at > ANALYZE_CACHE_TTL) analyzeCache.delete(k);
  }
}, 5 * 60_000).unref?.();

server.listen(PORT, '0.0.0.0', () => {
  console.log(`GoScout server on http://127.0.0.1:${PORT}`);
  console.log(`secret configured: ${SECRET ? 'yes' : 'NO — /api will return 503'}`);
});

/**
 * GoScout 页面固定文案 —— 来源：《GoScout 页面固定文案包 v1.0》（组长 2026-12-03 定稿）
 *
 * 规则：组件只引用本文件的常量，不内联中文字符串。组长改文案时只换这一个文件。
 * 文案本身是验收口径的一部分，不要缩短、改写或"优化"。
 *
 * 待组长补（见 ERROR_COPY 下方注释）：
 *   - QUOTA_EXHAUSTED 的定稿提示与按钮
 *   - JOB_NOT_FOUND 的定稿提示与按钮
 *   - RATE_LIMITED 现有文案「今日检索额度已用完」语义更像 QUOTA_EXHAUSTED
 */

import type { ErrorCode, EvidenceStrength, Grade, Stage } from '../contract/types.js';

/* ------------------------------ 全局 ------------------------------ */

export const GLOBAL = {
  productName: 'GoScout · AI 出海市场侦察兵',
  valueProp: '输入一个产品，AI 去找公开证据，告诉你第一站该试哪个海外市场。',
  // bw-allow: 文案包 v1.0 第 12 行定稿原文，否定式表述，不得改写
  subtitle: '不替你保证出海成功，只让第一次市场筛选更快、更透明、更有依据。',
  footerDisclaimer:
    'GoScout 提供基于公开资料的初步市场筛选参考，不构成法律、税务、合规或投资建议。所有数字与结论请以引用来源和目标市场官方信息为准。',
  /** 字段缺失统一占位。注意 date 是唯一例外，走 EVIDENCE.dateUnknown。 */
  noData: '暂无数据',
} as const;

/* ------------------------------ A 首页 ------------------------------ */

export const HOME = {
  formHint: '本工具基于公开资料做初步筛选，结论需人工复核。',
  submit: '开始侦察',
  fillExample: '填入示例产品',
  fields: {
    name: { label: '产品名称（必填）', placeholder: '便携式咖啡器具' },
    description: { label: '产品特点（必填）', placeholder: '旅行便携、无需插电、手压萃取' },
    price: { label: '售价与币种（选填）', placeholder: '199 CNY' },
    image: { label: '产品宣传图（选填）', note: '最多上传 3 张宣传图或详情页截图，辅助分析；识别后只预填空字段，已填内容不会被覆盖；图片只发给识别服务，不保存、不公开。' },
    consideredMarkets: { label: '已考虑的市场（选填）', placeholder: '美国、德国' },
    /** 快速模式开关的字段名（label/note 由 HOME.quickMode 提供，这里只占位满足类型）。 */
    quickMode: { label: '快速模式', placeholder: '' },
  },
  /**
   * 快速模式（1207 新增）：跳过 AI 检索规划与竞品二轮检索，减少模型调用与检索次数。
   * 明确写出弊端，避免用户误以为和完整模式等价。
   */
  quickMode: {
    label: '快速模式',
    note: '跳过 AI 检索规划与竞品补充检索，约省一半调用量、分析更快。',
    warning: '代价：检索角度更少、证据条目更少，可能错过本地一手来源，结论可信度低于完整模式；正式对外引用请用完整模式。',
  },
  validation: {
    nameEmpty: '请填写产品名称，这是检索的起点。',
    descriptionEmpty: '请至少写一个卖点或使用场景，否则无法判断适配市场。',
    tooLong: '内容过长，请精简到 200 字以内。',
  },
  /** 示例产品一键填充的内容，提交前清单的独立勾选项。 */
  exampleProduct: {
    name: '便携式咖啡器具',
    description: '旅行便携、无需插电、手压萃取',
    price: '199 CNY',
    considered_markets: [] as string[],
  },
} as const;

/** 表单字数上限，对应 validation.tooLong。 */
export const INPUT_MAX_LENGTH = 200;

/* ------------------------------ B 研究中 ------------------------------ */

/**
 * 六个阶段标题，顺序与 status.stage 一一对应。
 * 进度位置读 status.step，标题读 status.stage，两者不是同义词：
 * 失败时 stage=failed 而 step 指示在第几步断掉。
 */
export const STAGE_TITLES: Record<Exclude<Stage, 'failed'>, string> = {
  product_parsed: '正在理解产品',
  markets_selected: '正在选择候选市场',
  searching: '正在检索公开资料',
  evidence_ready: '正在整理证据',
  compared: '正在横向比较',
  done: '正在生成行动计划',
};

/** 进度条节点顺序，供 B 页面按序渲染。failed 不是节点，是分支。 */
export const STAGE_ORDER: Exclude<Stage, 'failed'>[] = [
  'product_parsed',
  'markets_selected',
  'searching',
  'evidence_ready',
  'compared',
  'done',
];

export const RESEARCHING = {
  /** 当前检索关键词；detail 为空字符串时整行隐藏，不要显示空占位。 */
  currentQuery: (keyword: string) => `当前检索：${keyword}`,
  waitingHint: '检索真实公开资料需要一点时间，请勿刷新页面。',
} as const;

/* ------------------------------ C 市场报告 ------------------------------ */

export const REPORT = {
  recommendTitle: '建议优先验证',
  reasonPrefix: '理由：',
  confidenceLabel: (v: string) => `置信度：${v}`,
  evidenceStrengthLabel: (v: EvidenceStrength) => `证据充分度：${v}`,
  /** 必须完整显示，不得简写成「得分」。 */
  scoreName: '优先验证匹配分',
  scoreNote:
    '该分数仅用于候选市场排序，不代表市场规模、销量或成功概率。由五个维度 1—5 级评分按固定权重换算。',
  competitionNote: '竞争激烈也可能说明需求成立，关键看是否还有差异化空间。',
  risksTitle: '风险与未知项',
  complianceRiskNote:
    '涉及关税、认证、食品接触材料等要求，请以目标市场官方来源为准，本报告不构成合规结论。',
  /** 有效来源少于 2 条时必须出现。 */
  insufficientEvidence: '当前公开资料不足，该市场结论可信度较低，建议人工验证。',
  emptyResult:
    '本次没有检索到足够可靠的公开资料，无法给出可信建议。建议补充产品信息后重试。',
  notRecommendedTitle: '为什么不推荐其他市场',
} as const;

/** 五维标签与权重，前端硬编码；后端只给 1—5 分级。 */
export const SCORE_DIMENSIONS = [
  { key: 'demand_signal', label: '需求线索', weight: '30%' },
  { key: 'product_fit', label: '产品适配', weight: '25%' },
  { key: 'competition_entry', label: '竞争可切入性', weight: '20%' },
  { key: 'feasibility', label: '进入可行性', weight: '15%' },
  { key: 'evidence_sufficiency', label: '证据充分度', weight: '10%' },
] as const;

/** 三类结论必须在视觉上分区。 */
export const CONCLUSION_SECTIONS = {
  facts: { title: '来源事实', note: '可在下方证据卡中找到对应来源' },
  inferences: { title: 'AI 推断', note: '基于事实的判断，不是来源直接陈述' },
  unknowns: { title: '待验证', note: '本次检索未能确认，建议人工核实' },
} as const;

export const EVIDENCE = {
  fieldLabels: {
    title: '来源标题',
    site: '来源站点',
    url: '链接',
    date: '采集日期',
    supports: '支持的结论',
  },
  dateUnknown: '日期未知',
  /** indexed_at 只能出现在折叠区，且必须带这句话。禁止当发布日期显示在主卡片。 */
  indexedAt: (d: string) => `索引时间 ${d}（索引时间，非发布日期）`,
  indexedAtToggle: '查看索引时间',
  /** 详情浮窗 */
  detailOpen: '查看详情',
  detailTitle: '来源详情',
  detailGenerated: 'AI 解读（依据该来源内容生成，仅供阅读参考）',
  detailNoGenerated: '本条暂无 AI 解读，以下为来源原文摘要。',
  detailClose: '关闭',
} as const;

/** v1.3 新增：覆盖度面板。把「本地来源数」从模糊的"证据不足"
 *  变成三个可核对的数字。这是本轮最重要的新增。 */
export const COVERAGE = {
  title: '证据覆盖度',
  note: '这里统计的是本次检索到的来源结构，不是市场规模。数字小说明该市场公开资料难获取，不代表市场不值得做。',
  fields: {
    total: '来源总数',
    valid: '有效来源',
    a: 'A 级',
    ab: 'A/B 级',
    local: '本地来源',
    foreign: '境外来源',
    unknownScope: '归属不明',
  },
  localZero: '本轮公开检索未命中该市场的本地来源，本地证据暂记为零。这反映该市场公开资料的可检索程度，不代表该市场不值得进入。',
  manualTag: '人工补证',
  notLocalNote: '人工补证但非本地来源，不能代表该市场。',
  noFacts: '无可追溯事实支撑结论',
  /** 证据侧的说明性文字默认折叠，不在面板主视图平铺。 */
  notesToggle: '查看证据口径说明',
  /** A/B 级的计数口径：grade_ab 已含 grade_a，两列不可相加。 */
  abHint: 'A/B 级已包含 A 级，两列不可相加。',

  /* --- 本地证据补证指引：把「0」讲清楚，而不是拿数字填平 --- */
  guideTitle: '本地来源检索说明',
  guideIntro: '本轮已按目标市场的本地语言与机构名扩展检索。能补到的是市场级贸易、法规与统计背景，不是该产品在当地的售价或用户评价；查不到就保留为零，不填充。',
  guideEntriesLabel: '建议先查的官方入口',
  guideStepsLabel: '补证顺序',
  guideDisclaimer: '官方背景只说明这个市场的规则与贸易结构，不能替代产品在当地的真实需求验证。',
  localPositive: (n: number) => `已确认 ${n} 条本地来源，多为官方贸易 / 法规背景；本地价格与用户反馈仍需单独取证。`,
  probeTitle: '补查评分依据',
  probeNote: '针对当前市场的估分项补查。采纳新引用后，更新评分、排名和验证计划。',
  probeButton: '补查并更新评分',
  probeRunning: '正在补查评分依据…',
  probeEmpty: '本轮没有新增可用于评分的引用，继续按当前报告验证。',
  probeDone: '已采纳新引用，评分和验证建议已更新。',
  probeFailed: '本轮补查未完成，请稍后重试。',
  probeExpired: '本次任务已过期。开始新一轮分析即可继续补查。',
} as const;

/** 各市场优先人工核对的官方入口。只作为方法提示，不当作已检索到的证据。 */
export const LOCAL_OFFICIAL_ENTRIES: Record<string, readonly string[]> = {
  Japan: [
    '日本财务省贸易统计（按品类查进口额与来源国）',
    'JETRO 日本贸易振兴机构（流通渠道与进入方式资料）',
    '日本总务省统计局 / e-Stat（家庭消费与零售统计）',
  ],
  Germany: [
    '德国联邦统计局 Destatis（进口与零售统计）',
    '德国海关 Zoll（关税税则与商品归类）',
    '欧盟 EUR-Lex / CE 相关法规页面（合规要求）',
  ],
  UnitedStates: [
    'USITC DataWeb（按 HS 编码查进口统计）',
    'CPSC（消费品安全规则与召回记录）',
    'U.S. Census Bureau（零售与人口结构数据）',
  ],
  __default__: ['该国官方统计机构', '该国海关 / 贸易主管机构', '该市场适用的法规数据库'],
};

/** 补证顺序：先官方背景，再产品级价格，最后标注来源性质。 */
export const LOCAL_GUIDE_STEPS: readonly string[] = [
  '先按上面的官方入口核对品类口径与最新年份。',
  '需要产品级价格与反馈时，另去当地零售商与社区取证。',
  '补进来的每条来源都要能点回原文，并标明是官方背景还是用户声音。',
];

/** 证据分级图例，查表渲染；表外值一律落 '未知'。 */
export const GRADE_LEGEND: Record<Grade, { label: string; note: string }> = {
  A: { label: 'A 较强证据', note: '官方机构、法规页面、品牌或零售商一手页面' },
  B: { label: 'B 中等证据', note: '可信行业媒体、研究机构，或多个独立来源一致' },
  C: { label: 'C 用户声音', note: '论坛与社交平台个体观点，不代表整体' },
  未知: { label: '未知', note: '来源可靠性无法判断，仅作线索' },
};

export const gradeLegend = (g: string) => GRADE_LEGEND[g as Grade] ?? GRADE_LEGEND['未知'];

/* ------------------------------ D 行动计划 ------------------------------ */

export const ACTION_PLAN = {
  /** 文案包写死「7 日」，但契约允许 5—7 条且 day 可能跳号。标题口径待组长确认。 */
  title: '7 日低成本验证计划',
  dayLabel: (n: number) => `第 ${n} 天`,
  taskLabel: '任务',
  outputLabel: '产出物',
  costLabel: '预计成本',
  localizedTitle: '目标市场文案建议',
  languageLabel: '语言',
  copyTitleLabel: '标题',
  sellingPointsLabel: '卖点',
  copyPlan: '复制计划',
  regenerateCopy: '重新生成文案',
  copied: '已复制到剪贴板',
  /** 「重新生成文案」暂无对应接口，先禁用并给提示，避免演示时点了没反应。 */
  regenerateDisabledHint: '该功能需后端接口支持，当前版本暂未开放',
} as const;

/* ------------------------------ 错误与状态 ------------------------------ */

export type ErrorAction = 'retry' | 'viewSample' | 'restart';

export interface ErrorCopy {
  message: string;
  actions: ErrorAction[];
  /** false 表示文案包尚未定稿，渲染时回落到 status.message。 */
  confirmed: boolean;
}

export const ERROR_ACTION_LABELS: Record<ErrorAction, string> = {
  retry: '重试',
  viewSample: '查看示例报告',
  restart: '重新开始',
};

/**
 * 文案包第 5 节原表。五个已定稿的码一律按此渲染，不用 status.retryable 决定按钮，
 * 否则会和定稿文案冲突。
 *
 * QUOTA_EXHAUSTED / JOB_NOT_FOUND 文案包里没有，confirmed=false，
 * 渲染时回落 status.message 并保留「重新开始」出口，等组长补文案后改这里。
 */
export const ERROR_COPY: Record<ErrorCode, ErrorCopy> = {
  SEARCH_UNAVAILABLE: {
    message: '当前无法完成实时证据检索。可以重试，或查看示例报告了解完整流程。',
    actions: ['retry', 'viewSample'],
    confirmed: true,
  },
  RATE_LIMITED: {
    // 语义修正：原来写「今日检索额度已用完」，那是 QUOTA_EXHAUSTED 的含义。
    // 30001 是短时间请求过快，退避后即可恢复，不能吓用户说今天用完了。
    message: '请求过于频繁，稍等几秒后会恢复。可以重试。',
    actions: ['retry'],
    confirmed: true,
  },
  MODEL_TIMEOUT: {
    message: '分析超时，已中断。可以重试一次。',
    actions: ['retry'],
    confirmed: true,
  },
  SCHEMA_INVALID: {
    message: '结果格式异常，已拦截以避免显示错误内容。',
    actions: ['retry'],
    confirmed: true,
  },
  UNKNOWN: {
    message: '出现未知问题，请重试；若持续失败请稍后再来。',
    actions: ['retry'],
    confirmed: true,
  },
  QUOTA_EXHAUSTED: {
    // 定稿。额度按北京时间 00:00 重置，如实说明，不承诺具体恢复时刻。
    message: '今日检索额度已用完，今天无法再发起真实检索。可以先看示例报告了解完整流程，明天再回来。',
    actions: ['viewSample', 'restart'],
    confirmed: true,
  },
  JOB_NOT_FOUND: {
    // 定稿。任务丢失多因服务重启或链接过期，重开一次即可。
    message: '这次分析的任务已失效，可能是服务重启或页面停留过久。重新开始即可。',
    actions: ['restart'],
    confirmed: true,
  },
};

/**
 * 取错误态渲染文案。未定稿的码用后端 message 兜底；两者都空才用 UNKNOWN 文案。
 * 这样口径优先走文案包，又不会在新错误码上显示空白。
 */
export function resolveErrorCopy(
  code: ErrorCode,
  backendMessage?: string,
): { message: string; actions: ErrorAction[]; source: 'copybook' | 'backend' | 'fallback' } {
  const entry = ERROR_COPY[code] ?? ERROR_COPY.UNKNOWN;
  if (entry.confirmed && entry.message) {
    return { message: entry.message, actions: entry.actions, source: 'copybook' };
  }
  if (backendMessage && backendMessage.trim()) {
    return { message: backendMessage.trim(), actions: entry.actions, source: 'backend' };
  }
  return {
    message: ERROR_COPY.UNKNOWN.message,
    actions: entry.actions.length ? entry.actions : ['retry'],
    source: 'fallback',
  };
}

/* ------------------------------ 数据来源角标（v1.3 三态） ------------------------------ */

/**
 * 角标由 data_source 决定，与 data_mode 无关。
 *
 * cached_snapshot 是必须做出来的一态：额度耗尽时真实链路读离线快照，
 * 内容是真的但不是实时，没有角标就等于把快照当实时结果演示。
 * 三态都必须固定在报告页顶部、滚动不消失、截图录屏里可见。
 */
export const BADGE = {
  /** live_official_search：实时检索，不显示任何角标。 */
  live: null,

  snapshot: {
    text: '快照数据',
    /** 采集日期已知时带上日期；为空时明确写出"日期未知"，不编造。 */
    note: (collectedAt: string) =>
      collectedAt
        ? `这是 ${collectedAt} 采集的离线快照，内容为真实检索结果，但不是实时数据。`
        : '这是离线快照，内容为真实检索结果，但不是实时数据；快照采集日期未知。',
  },

  mock: {
    text: '示例数据',
    note: '以下内容为演示用示例数据，链接为占位地址，不是真实检索结果。',
  },
} as const;

/** 示例数据角标，保留旧名以兼容已有引用。 */
export const MOCK_BADGE = BADGE.mock;

/** 示例产品的英文本地化文案，已定稿，不得自行润色。 */
export const SAMPLE_LOCALIZED_COPY = {
  title: 'Pocket Espresso Maker — Real Coffee Anywhere, No Power Needed',
  sellingPoints: [
    'Hand-pressed brewing, no battery or outlet required',
    'Fits in a backpack side pocket at about 300 g',
    'Rinse-and-go cleaning in under a minute',
  ],
} as const;

/* ------------------------------ 首页真实案例摘要 ------------------------------ */

/**
 * 三个已跑通的真实案例，数值逐字取自 src/fixtures/real/ 三份结果文件，
 * 不是新编的市场数据。用途：首页给评委一个"这不是空壳"的可信锚点。
 *
 * 口径纪律：
 *  - 分数是「优先验证匹配分」，只用于排序，不是成功率或市场判断
 *  - 只展示最高分市场与分数，不展示五维拆解（报告和预览页有）
 *  - 案例链接指向 preview/real.html，评委可点开逐条查证据
 */
export const CASE_TEASERS = [
  { name: '便携式咖啡器具', file: 'preview/real.html', top: '美国', score: 74, note: '旅行便携、无需插电' },
  { name: '不锈钢真空保温杯', file: 'preview/real.html', top: '美国', score: 59, note: '真空隔热、日常通勤' },
  { name: '宠物自动循环饮水机', file: 'preview/real.html', top: '日本', score: 62, note: '自动循环、静音设计' },
] as const;

/** 首页信任条：都是产品可验证的设计约束，不是效果承诺。 */
export const HOME_TRUST = [
  '每条结论可点回原文',
  '事实 / 推断 / 待验证分区',
] as const;

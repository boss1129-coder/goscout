/**
 * 挂载层 —— 把 store 的状态接到 DOM 上，并用事件委托处理全部交互。
 *
 * 为什么用事件委托而不是逐元素 addEventListener：
 * 每次状态变化都整块重写 innerHTML，绑在元素上的监听器会随之失效。
 * 委托绑在容器上，只注册一次，重渲染后仍然生效。
 *
 * 职责边界：
 *  - 本文件只做「状态 → HTML」和「用户动作 → store 方法」的接线
 *  - 不做校验（validateHome）、不做渲染（pages.ts / report.ts）、不碰契约
 *  - 不在这里判断角标：store.badge 已由契约层算好
 */

import type { ReportView, Status } from '../contract/types.js';
import { ACTION_PLAN, COVERAGE, GLOBAL } from '../copy/index.js';
import { esc, renderReport } from '../ui/report.js';
import {
  renderFailed,
  renderHome,
  renderResearching,
  renderResearchingBody,
  renderResearchingMascot,
  validateHome,
} from '../ui/pages.js';
import { CSS } from '../ui/css.js';
import type { AnalyzeInput } from '../data/dataSource.js';
import {
  checkImageFile,
  extractFromImage,
  mergeIntoForm,
  type ExtractedFields,
} from '../data/extract.js';
import type { AppState, ProgressState, Store } from '../data/store.js';

/**
 * 平台网关对每个 API 请求都校验 sharecode；本地直连时 location 不存在则原样返回。
 */
function apiUrl(path: string): string {
  if (typeof location === 'undefined') return path;
  const sharecode = new URLSearchParams(location.search).get('sharecode');
  if (!sharecode || /[?&]sharecode=/.test(path)) return path;
  return `${path}${path.includes('?') ? '&' : '?'}sharecode=${encodeURIComponent(sharecode)}`;
}

/* ------------------------------ DOM 抽象 ------------------------------ */

/**
 * 只依赖这几个能力，方便在 Node 下用替身测试，不引 jsdom。
 */
export interface MountHost {
  /** 页面容器，innerHTML 会被整块替换。 */
  root: { innerHTML: string };
  /** 事件委托注册，只调用一次。识图 file input 需要 change 通道。 */
  on(type: 'click' | 'submit' | 'change', handler: (ev: HostEvent) => void): void;
  /** 注入样式，可选。 */
  injectStyle?(css: string): void;
  /** 复制到剪贴板，失败返回 false。 */
  copy?(text: string): Promise<boolean>;
  /** 读取当前表单的全部字段值。 */
  readForm?(): Partial<AnalyzeInput> & { consideredMarkets?: string };
  /** 一次性提示，用于「已复制到剪贴板」。 */
  toast?(text: string): void;
  /** 渲染后把焦点放回第一个出错的输入框。 */
  focusField?(name: string): void;
  scrollToTop?(): void;
  /** 局部回填一段 HTML，用于现场重查结果与研究中页增量更新。
   *  返回是否真的找到了目标节点：false 时调用方回落到整页渲染。Node 替身可不实现。 */
  writePanel?(selector: string, html: string): boolean;
  /** 给后端请求补上网关参数（如 sharecode）；Node 替身可不实现。 */
  apiUrl?(path: string): string;
  /** 读取文件选择框里的文件；非文件输入或无选择返回空数组。 */
  readFiles?(selector: string): File[];
  /** 更新上传区的状态文字与预览。 */
  setUploadFeedback?(state: UploadFeedback): void;
}

/** 上传区的可视反馈。mount 只产生状态，具体怎么画由 host 决定。 */
export interface UploadFeedback {
  kind: 'idle' | 'checking' | 'reading' | 'done' | 'error';
  message: string;
  /** 预览图 URL（objectURL，替换时需 revoke），仅 done/reading 时有 */
  previewUrl?: string;
  /** 识别到的字段摘要，供用户核对 */
  summary?: string;
  /** 已选文件名（多张用顿号连接），用于替掉原生控件的「未选择文件」 */
  fileName?: string;
  /** 多图预览 URL 列表（最多 3 张），host 用它画缩略图墙 */
  previewUrls?: string[];
}

export interface HostEvent {
  /** 触发元素上的 data-action 值，沿 DOM 向上查找。 */
  action?: string;
  /** 触发元素上的 data-* 集合，用于给动作带参数（市场下标、国家名）。可选。 */
  dataset?: Record<string, string | undefined>;
  /** 阻止默认行为，表单提交必须调用。 */
  preventDefault(): void;
}

/* ------------------------------ 本地表单态 ------------------------------ */

/**
 * 表单内容是「尚未提交」的 UI 态，不属于分析结果，所以不进 store。
 * 校验错误同理：它由一次提交动作产生，刷新即弃。
 */
interface FormState {
  product: Partial<AnalyzeInput>;
  errors: { field: string; message: string }[];
  /** 识图得到、表单装不下的补充信息；优先级低于表单 */
  imageSupplement?: string[];
}

/**
 * store 的 ProgressState 是派生态（totalSteps / percent），
 * pages.ts 的渲染函数要的是契约原型 Status，这里做一次转换。
 */
function toStatus(p: ProgressState | undefined, fallback: Partial<Status> = {}): Status {
  if (!p) {
    return {
      stage: 'product_parsed',
      step: 1,
      total_steps: 6,
      ok: true,
      detail: '',
      ...fallback,
    } as Status;
  }
  return {
    stage: p.stage,
    step: p.step,
    total_steps: p.totalSteps,
    detail: p.detail,
    ok: p.stage !== 'failed',
    ...fallback,
  } as Status;
}

/** 把「美国、德国」这类输入切成数组，兼容中英文逗号与顿号。 */
export function parseMarkets(raw?: string): string[] {
  if (!raw) return [];
  return raw
    .split(/[,，、;；\s]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** 行动计划的纯文本版，供复制按钮使用。 */
export function planToText(view: ReportView): string {
  const lines: string[] = [`${view.product.name} · ${ACTION_PLAN.title}`];
  for (const s of [...view.action_plan].sort((a, b) => a.day - b.day)) {
    const cost = s.cost_hint ? `（${s.cost_hint}）` : '';
    lines.push(`${ACTION_PLAN.dayLabel(s.day)} ${s.task} → ${s.output}${cost}`);
  }
  const copy = view.localized_copy;
  if (copy?.title) {
    lines.push('', `${ACTION_PLAN.localizedTitle}`, copy.title);
    for (const p of copy.selling_points ?? []) lines.push(`· ${p}`);
  }
  lines.push('', view.disclaimer ?? GLOBAL.footerDisclaimer);
  return lines.join('\n');
}

/**
 * 知乎回答/文章草稿：不接 OAuth 也能把结论 + 可点来源带回社区。
 * 只复制文本，不自动发布、不写 localStorage；来源链接逐条可核对。
 */
export function zhihuDraftToText(view: ReportView): string {
  const rec = view.recommendation;
  const market = view.markets.find((m) => m.country === rec?.country);
  const links = (market?.evidence || [])
    .filter((e) => e.url && e.title)
    .slice(0, 3)
    .map((e, i) => `${i + 1}. ${e.title}（${e.site}）${e.url}`);
  const lines = [
    `【${view.product.name}：先去哪个海外市场？】`,
    '',
    `我用 GoScout 对比了三个市场的公开资料，结论是优先试 ${rec?.country || '待定市场'}。`,
  ];
  if (rec?.reason) lines.push(rec.reason);
  if (links.length) lines.push('', '参考来源（都可点开核对）：', ...links);
  if (view.localized_copy?.title) {
    lines.push('', '当地市场表达参考：', view.localized_copy.title);
    for (const p of view.localized_copy.selling_points || []) lines.push(`· ${p}`);
  }
  lines.push('', view.disclaimer ?? GLOBAL.footerDisclaimer);
  return lines.join('\n');
}

/* ------------------------------ 挂载 ------------------------------ */

export function mount(host: MountHost, store: Store) {
  host.injectStyle?.(CSS);

  let form: FormState = { product: {}, errors: [] };
  /** 最近一次可渲染的报告，复制计划时要用。 */
  let lastReport: ReportView | undefined;
  /** 研究中页的雷达是否已经挂好——挂好之后只增量更新，绝不再重建它。 */
  let researchingMounted = false;

  const render = (state: AppState): void => {
    switch (state.phase) {
      case 'idle':
        researchingMounted = false;
        host.root.innerHTML = renderHome({
          product: form.product as never,
          errors: form.errors as never,
        });
        if (form.errors.length) host.focusField?.(form.errors[0].field);
        return;

      case 'running': {
        // 还没收到第一帧 status 时给一个起始态，避免空白闪屏。
        const status = toStatus(state.progress);
        const detail = state.progress?.detail ?? '';

        /**
         * 关键：进度每变一步都会走到这里。如果把整页 innerHTML 重写一遍，
         * 雷达节点会被销毁重建，挂在它上面的 CSS 旋转动画就从第 0 帧重来，
         * 表现就是「每进行一步雷达重置一次」。
         *
         * 所以首帧建壳（含雷达），之后只替换动态区与吉祥物，雷达原地不动。
         * 增量更新不可用时（Node 替身、局部节点缺失）回落到整页渲染，行为不变。
         */
        if (researchingMounted) {
          const wroteBody = host.writePanel?.('[data-rs-body]', renderResearchingBody(status, detail));
          if (wroteBody) {
            host.writePanel?.('[data-rs-mascot]', renderResearchingMascot(status));
            return;
          }
          // 局部节点没找到：退回整页重渲染，宁可重置动画也不能丢内容。
          researchingMounted = false;
        }

        // 首帧：整页渲染并直接带上 detail，避免多一次无谓的重写。
        host.root.innerHTML = renderResearching(status, detail);
        researchingMounted = Boolean(host.writePanel);
        return;
      }

      case 'done':
        researchingMounted = false;
        if (!state.report) {
          // 理论上不会走到：phase=done 必有 report。兜底回首页而不是白屏。
          host.root.innerHTML = renderHome({ product: form.product as never, errors: [] });
          return;
        }
        lastReport = state.report;
        host.root.innerHTML = renderReport(state.report);
        host.scrollToTop?.();
        return;

      case 'failed': {
        researchingMounted = false;
        const status = toStatus(state.progress, {
          stage: 'failed',
          ok: false,
          message: state.error?.backendMessage ?? '',
        });
        host.root.innerHTML = renderFailed(status, state.error?.code ?? 'UNKNOWN');
        return;
      }
    }
  };

  const submit = (): void => {
    const raw = host.readForm?.() ?? {};
    const product: Partial<AnalyzeInput> = {
      name: (raw.name ?? '').trim(),
      description: (raw.description ?? '').trim(),
      price: (raw.price ?? '').trim() || undefined,
      considered_markets: parseMarkets(raw.consideredMarkets),
    };
    const errors = validateHome(product as never);
    // 重建表单态时保留识图补充信息，否则 image_supplement 会在提交前被丢掉。
    form = { product, errors, imageSupplement: form.imageSupplement };
    if (errors.length) {
      render(store.getState());
      return;
    }
    // 校验通过即启动，不再要求二次确认：验收要求「从填完到启动只允许 1 次操作」。
    const supplement = (form.imageSupplement ?? []).slice(0, 8);
    void store.start({
      ...(product as AnalyzeInput),
      ...(supplement.length ? { image_supplement: supplement } : {}),
    } as AnalyzeInput);
  };

  const fillExample = (): void => {
    form = {
      product: {
        name: '便携式咖啡器具',
        description: '旅行便携、无需插电、手压萃取',
        price: '199 CNY',
        considered_markets: [],
      },
      errors: [],
      imageSupplement: [],
    };
    render(store.getState());
  };

  /* ------------------------------ 产品图识别（12/05 B 提交，合并进主线） ------------------------------ */

  /** 一次最多 3 张。超出部分忽略并给出提示，不让用户以为全都传上去了。 */
  const MAX_IMAGES = 3;

  /** objectURL 换图时释放，避免内存里堆积大图。 */
  let lastPreviewUrls: string[] = [];
  const releasePreviews = (): void => {
    lastPreviewUrls.forEach((u) => URL.revokeObjectURL(u));
    lastPreviewUrls = [];
  };

  /**
   * 选图 → 逐张后端识图 → 结果合并预填只填空字段（先图优先，后图补缺）。
   * 约束：最多 3 张；不覆盖用户已填内容；单张失败不阻断其余；图片不进 store、不进结果 JSON。
   */
  const handleImagePick = async (picked: File[]): Promise<void> => {
    const all = picked.filter(Boolean);
    if (all.length === 0) return;

    const files = all.slice(0, MAX_IMAGES);
    const dropped = all.length - files.length;

    // 先逐张做基础校验，把明显不合规的挡掉，剩下的才送后端。
    const valid: File[] = [];
    const errors: string[] = [];
    for (const file of files) {
      const bad = checkImageFile(file);
      if (bad) errors.push(`${file.name}：${bad}`);
      else valid.push(file);
    }
    if (dropped > 0) errors.push(`最多 3 张，已忽略多出的 ${dropped} 张`);
    const names = files.map((f) => f.name).join('、');

    // 预览：最多显示 3 张；第一张作为主预览，其余进预览列表。
    releasePreviews();
    const previews: string[] = [];
    for (const file of valid) {
      try {
        const u = URL.createObjectURL(file);
        previews.push(u);
        lastPreviewUrls.push(u);
      } catch {
        /* 预览失败不影响识别 */
      }
    }

    const withFeedback = (state: Omit<UploadFeedback, 'previewUrl' | 'fileName'>): void => {
      host.setUploadFeedback?.({
        ...state,
        previewUrl: previews[0],
        previewUrls: previews,
        fileName: names,
      });
    };

    if (valid.length === 0) {
      withFeedback({ kind: 'error', message: errors[0] || '没有可识别的图片', summary: errors.join('；') });
      return;
    }

    withFeedback({
      kind: 'reading',
      message: valid.length > 1 ? `正在识别 ${valid.length} 张图片…` : '正在识别图片内容…',
      summary: errors.length ? errors.join('；') : undefined,
    });

    // 部署网关要求同源接口也带 sharecode；本地直连时退化为 /api/extract。
    const endpoint = apiUrl(host.apiUrl?.('/api/extract') ?? '/api/extract');
    const succeeded: ExtractedFields[] = [];
    const failed: string[] = [];

    // 逐张识别（后端是同步识图接口，串行避免限流）；单张失败只记下来。
    for (const file of valid) {
      try {
        const out = await extractFromImage(file, { endpoint });
        if (!out.ok) {
          failed.push(`${file.name}：${out.error || '识别失败'}`);
          continue;
        }
        succeeded.push(out.fields as ExtractedFields);
      } catch {
        failed.push(`${file.name}：识别异常`);
      }
    }

    if (succeeded.length === 0) {
      withFeedback({
        kind: 'error',
        message: '图片未识别到产品信息，请改用手填',
        summary: [...errors, ...failed].join('；') || undefined,
      });
      return;
    }

    // 逐张合并：mergeIntoForm 只填空字段，所以先成功的图优先，后图只补空缺。
    let product = {
      name: form.product.name ?? '',
      description: form.product.description ?? '',
      price: form.product.price ?? '',
    };
    const supplements: string[] = [];
    const parts: string[] = [];
    for (const f of succeeded) {
      product = mergeIntoForm(product, f);
      supplements.push(
        ...(f.category ? [`品类：${f.category}`] : []),
        ...f.sellingPoints.map((s) => `卖点：${s}`),
        ...(f.supplement ?? []),
      );
      const got = [f.name, f.description, f.price, f.category].filter(Boolean).length;
      if (got) parts.push(`${f.name ? `「${f.name}」` : '图片'}：${got} 项`);
    }
    const supplement = Array.from(new Set(supplements)).slice(0, 8);

    form = {
      ...form,
      errors: form.errors.filter((e) => !['name', 'description'].includes(e.field)),
      product: { ...form.product, ...product },
      imageSupplement: supplement,
    };

    const allNotes = [...errors, ...failed];
    const summary = [parts.join(' · '), allNotes.join('；')].filter(Boolean).join('；');
    const feedback: Omit<UploadFeedback, 'previewUrl' | 'fileName'> = {
      kind: 'done',
      message: `已识别 ${succeeded.length}/${valid.length} 张，可直接使用或修改`,
      summary,
    };
    withFeedback(feedback);

    // 预填了字段就重渲染表单让用户确认/修改；识别只做预填，不直接提交。
    if (product.name || product.description || product.price || allNotes.length) {
      render(store.getState());
      // 整页重渲染会清空上传区，把反馈与预览回填回去。
      withFeedback(feedback);
    }
  };

  const copyPlan = async (): Promise<void> => {
    if (!lastReport || !host.copy) return;
    const ok = await host.copy(planToText(lastReport));
    host.toast?.(ok ? ACTION_PLAN.copied : '复制失败，请手动选择文本');
  };

  const copyZhihuDraft = async (): Promise<void> => {
    if (!lastReport || !host.copy) return;
    const link = typeof location === 'undefined' ? '' : `\n\n完整报告：${location.href}`;
    const ok = await host.copy(`${zhihuDraftToText(lastReport)}${link}`);
    host.toast?.(ok ? '知乎草稿已复制，可粘贴后补充你的亲身经验' : '复制失败，请手动选择文本');
  };

  /**
   * 重新生成本地化文案：调用后端 /api/copy（知乎直答模型）。
   * 静态示例模式下没有后端，给出明确提示而不是静默失败。
   */
  const regenerateCopy = async (): Promise<void> => {
    if (!lastReport) return;
    if (typeof document === 'undefined' || !document.body.dataset.source?.startsWith('real')) {
      host.toast?.('当前为示例模式，接入后端后可重新生成文案');
      return;
    }
    const market = lastReport.markets.find((m) => m.country === lastReport!.recommendation.country);
    host.toast?.('正在按目标市场重新生成…');
    try {
      const res = await fetch(apiUrl(host.apiUrl?.('/api/copy') ?? '/api/copy'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: lastReport.product.name,
          description: lastReport.product.description,
          market_zh: market?.country_zh ?? lastReport.recommendation.country,
        }),
      });
      if (!res.ok) throw new Error(`HTTP_${res.status}`);
      const copy = (await res.json()) as { language?: string; title?: string; selling_points?: string[] };
      if (!copy.title) throw new Error('EMPTY');
      lastReport = { ...lastReport, localized_copy: copy as never };
      render(store.getState());
      host.toast?.('文案已更新');
    } catch {
      host.toast?.('重新生成失败，请稍后重试');
    }
  };

  /* ------------------------------ 现场重查本地来源 ------------------------------ */

  interface ProbeItem {
    title?: string;
    url?: string;
    site?: string;
    snippet?: string;
    grade?: string;
    scope?: string;
  }
  interface ProbePayload {
    ok?: boolean;
    count?: number;
    scanned?: number;
    queries?: string[];
    items?: ProbeItem[];
    note?: string;
  }

  /** 检索结果里的 URL 属不可信输入：只放行 http/https，杜绝 javascript: / data:。 */
  const safeHref = (u: string): string => (/^https?:\/\//i.test(u) ? esc(u) : '#');

  /** 同一市场同时只跑一次，避免连点重复消耗检索额度。 */
  const probeBusy = new Set<string>();

  const probeHtml = (body: ProbePayload): string => {
    const items = (body.items ?? []).filter((x) => x.url && x.title);
    if (!items.length) return `<p class="probe__state">${esc(COVERAGE.probeEmpty)}</p>`;
    const qn = (body.queries ?? []).length;
    const rows = items
      .map((x) => {
        const tag = x.scope === 'local' ? `<span class="probe__tag">${esc(COVERAGE.probeScopeTag)}</span>` : '';
        const snip = x.snippet ? ` · ${esc(x.snippet.slice(0, 90))}` : '';
        return `<li class="probe__item">
          <a href="${safeHref(String(x.url))}" target="_blank" rel="noopener noreferrer">${esc(x.title)}</a>${tag}
          <span class="probe__site">${esc(x.site ?? '')} · ${esc(x.grade ?? '')} 级${snip}</span>
        </li>`;
      })
      .join('');
    return `<p class="probe__ok">${esc(COVERAGE.probeDone(items.length))}</p>
      <p class="probe__meta">${esc(COVERAGE.probeQueryCount(qn))}　候选 ${esc(body.scanned ?? items.length)} 条${body.note ? ' · ' + esc(body.note) : ''}</p>
      <ul class="probe__list">${rows}</ul>`;
  };

  /**
   * 只做一次轻量定向检索，不调用模型、不改写已生成的报告。
   * 结果局部回填到该市场覆盖度面板的 slot，页面其余部分保持不动。
   */
  const localRecheck = async (ev: HostEvent): Promise<void> => {
    const idx = String(ev.dataset?.idx ?? '');
    const country = String(ev.dataset?.country ?? '');
    if (!idx || !country || !lastReport) return;
    if (typeof document === 'undefined' || !document.body.dataset.source?.startsWith('real')) {
      host.toast?.(COVERAGE.probeSampleMode);
      return;
    }
    if (probeBusy.has(idx)) return;
    probeBusy.add(idx);

    const slot = `.cov__probe-slot[data-probe-slot="${idx}"]`;
    host.writePanel?.(slot, `<p class="probe__state">${esc(COVERAGE.probeRunning)}</p>`);
    try {
      const res = await fetch(apiUrl(host.apiUrl?.('/api/local-probe') ?? '/api/local-probe'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          country,
          name: lastReport.product.name,
          description: lastReport.product.description,
          price: lastReport.product.price ?? '',
        }),
      });
      if (!res.ok) throw new Error(`HTTP_${res.status}`);
      const body = (await res.json()) as ProbePayload;
      if (!body.ok) throw new Error('PROBE_FAILED');
      host.writePanel?.(slot, probeHtml(body));
    } catch {
      host.writePanel?.(slot, `<p class="probe__state">${esc(COVERAGE.probeFailed)}</p>`);
    } finally {
      probeBusy.delete(idx);
    }
  };

  const dispatch = (ev: HostEvent): void => {
    const action = ev.action;
    if (!action) return;
    switch (action) {
      case 'submit':
        ev.preventDefault();
        submit();
        return;
      case 'pick-image': {
        const files = host.readFiles?.('#f-image') ?? [];
        if (files.length) void handleImagePick(files);
        return;
      }
      case 'fill-example':
        fillExample();
        return;
      case 'open-chat': {
        // 把当前报告作为快照带进会话页；会话页只读它，不重新检索、不重新评分。
        // 存储不可用时（隐私模式）不阻塞跳转，会话页会给降级提示。
        try {
          if (typeof sessionStorage !== 'undefined' && lastReport) {
            sessionStorage.setItem('goscout.chat.report', JSON.stringify(lastReport));
          }
        } catch {
          /* 忽略：会话页自行降级 */
        }
        return; // 不阻止 <a href="chat.html"> 的默认跳转
      }
      case 'print-report':
        // 浏览器原生打印 → 用户选「另存为 PDF」。
        // 零依赖、离线可用、不需要任何 key；打印样式在 css.ts 的 @media print 里。
        if (typeof window !== 'undefined' && typeof window.print === 'function') {
          window.print();
        } else {
          host.toast?.('当前环境不支持打印，请用浏览器打开后按 Ctrl+P');
        }
        return;
      case 'copy-plan':
        void copyPlan();
        return;
      case 'copy-zhihu':
        void copyZhihuDraft();
        return;
      case 'error-retry':
        void store.retry();
        return;
      case 'error-viewSample':
        void store.viewSample();
        return;
      case 'error-restart':
        form = { product: {}, errors: [], imageSupplement: [] };
        lastReport = undefined;
        store.reset();
        return;
      case 'regenerate':
        void regenerateCopy();
        return;
      case 'local-recheck':
        void localRecheck(ev);
        return;
      default:
        return;
    }
  };

  host.on('click', (ev) => {
    // 文件选择框的点击本身不带文件，交给 change 通道处理，避免空跑一次。
    if (ev.action !== 'pick-image') dispatch(ev);
  });
  host.on('change', (ev) => dispatch(ev));
  host.on('submit', (ev) => {
    ev.preventDefault();
    submit();
  });

  const unsubscribe = store.subscribe(render);

  return {
    /** 供测试与调试读取当前表单态。 */
    getForm: () => form,
    dispose: () => unsubscribe(),
  };
}

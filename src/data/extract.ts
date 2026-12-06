/**
 * 产品图识别 —— 从宣传图/详情页截图中提取产品信息。
 *
 * 设计要点（对齐项目既有原则）：
 *  1. **不编造**：只提取图上真实可见的内容；看不清就返回空串，绝不猜。
 *  2. **用户可改**：识别结果只做「预填」，用户确认后才进表单，不直接提交。
 *  3. **不外泄**：图片只发给识别服务，不落盘、不入结果 JSON、不进本地存储。
 *  4. **可降级**：识别失败不影响主流程，用户仍可手填。
 *
 * 后端端点约定（待接入，与 /api/analyze 同风格）：
 *   POST {baseUrl}/extract   body: { imageBase64, mimeType }
 *   -> { ok: true, fields: { name, description, price, category, sellingPoints[] },
 *        rawText?: string, model?: string }
 *
 * 为什么必须走后端：
 *   智谱 Key 不能放前端。前端 F12 就能拿到，且会被刷爆额度。
 */

/** 识别出的字段。全部可为空——识别不到就是空串，不用猜。 */
export interface ExtractedFields {
  /** 产品名称，如「便携式咖啡器具」 */
  name: string;
  /** 一句话产品特点/用途 */
  description: string;
  /** 图上标注的售价（含币种），没有则空 */
  price: string;
  /** 品类，如「户外/旅行咖啡器具」 */
  category: string;
  /** 图上列出的卖点，逐条 */
  sellingPoints: string[];
  /** 表单装不下的额外信息（材质/规格/认证/场景等），作为分析补充参考，优先级低于表单 */
  supplement: string[];
}

export interface ExtractResult {
  ok: boolean;
  fields?: ExtractedFields;
  /** 图上识别到的全部文字，供用户核对 */
  rawText?: string;
  /** 实际使用的模型名，透明可查 */
  model?: string;
  /** 失败原因，面向用户，不含堆栈 */
  error?: string;
}

export const EMPTY_FIELDS: ExtractedFields = {
  name: '',
  description: '',
  price: '',
  category: '',
  sellingPoints: [],
  supplement: [],
};

/* ------------------------------ 本地校验 ------------------------------ */

/** 允许的图片类型（后端也会校验，这里先挡一道，省一次请求）。 */
export const ACCEPTED_MIME = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'] as const;

/** 单张上限 4MB。超了压缩不了就报错，不静默截断。 */
export const MAX_IMAGE_BYTES = 4 * 1024 * 1024;

export function checkImageFile(file: { type: string; size: number }): string | null {
  if (!ACCEPTED_MIME.includes(file.type as (typeof ACCEPTED_MIME)[number])) {
    return `只支持 JPG / PNG / WebP / GIF，当前是 ${file.type || '未知类型'}`;
  }
  if (file.size > MAX_IMAGE_BYTES) {
    return `图片不能超过 ${Math.round(MAX_IMAGE_BYTES / 1024 / 1024)}MB，当前 ${(file.size / 1024 / 1024).toFixed(1)}MB`;
  }
  if (file.size === 0) {
    return '图片是空文件';
  }
  return null;
}

/* ------------------------------ 后端实现 ------------------------------ */

export interface ExtractorOptions {
  baseUrl?: string;
  /**
   * 完整的识图接口 URL。部署网关要求同源请求也带 sharecode 时，
   * 由挂载层用 host.apiUrl('/api/extract') 传入；优先于 baseUrl 拼接。
   */
  endpoint?: string;
  fetchImpl?: typeof fetch;
  /** 超时毫秒数。识别是同步请求，给足时间但不能无限等。 */
  timeoutMs?: number;
}

/**
 * 走后端识图。后端持 GLM Key（环境变量 GLM_API_KEY），前端只发图片。
 * 失败时返回 ok:false + 人话原因，不抛异常，调用方不需要 try/catch。
 */
export async function extractFromImage(
  file: Blob,
  options: ExtractorOptions = {},
): Promise<ExtractResult> {
  const { baseUrl = '/api', endpoint, fetchImpl = fetch, timeoutMs = 45_000 } = options;
  const url = endpoint || `${baseUrl}/extract`;

  let base64: string;
  try {
    base64 = await blobToBase64(file);
  } catch {
    return { ok: false, error: '读取图片失败，请重试或换一张图' };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ imageBase64: base64, mimeType: file.type }),
      signal: controller.signal,
    });
    if (!res.ok) {
      // 服务端对 503 已给出更准确的原因（缺哪个 key、能否继续手填），优先用它；
      // 只有解析不到 body 时才回落到本地措辞。否则那句「请联系管理员」会把
      // 「可继续手填」这个可执行提示盖掉。
      let serverMsg = '';
      try {
        const body = (await res.json()) as { error?: string };
        serverMsg = typeof body.error === 'string' ? body.error.trim() : '';
      } catch {
        /* 非 JSON 响应，走下面的兜底表 */
      }
      const map: Record<number, string> = {
        413: '图片太大，请压缩后再试',
        429: '识别请求太频繁，请稍后再试',
        503: '识别服务未配置，可继续手填',
      };
      return { ok: false, error: serverMsg || map[res.status] || `识别服务返回 ${res.status}` };
    }
    const body = (await res.json()) as ExtractResult;
    if (!body.ok) {
      return { ok: false, error: body.error || '识别失败，请改用手填' };
    }
    return {
      ok: true,
      fields: normalizeFields(body.fields),
      rawText: typeof body.rawText === 'string' ? body.rawText.slice(0, 2000) : undefined,
      model: body.model,
    };
  } catch (e) {
    const aborted = (e as { name?: string })?.name === 'AbortError';
    return {
      ok: false,
      error: aborted ? '识别超时，请重试或改用手填' : '识别服务连不上，请改用手填',
    };
  } finally {
    clearTimeout(timer);
  }
}

/* ------------------------------ 工具 ------------------------------ */

function normalizeFields(f: Partial<ExtractedFields> | undefined): ExtractedFields {
  const str = (v: unknown, max: number): string =>
    typeof v === 'string' ? v.trim().slice(0, max) : '';
  const list = (v: unknown, max: number, cap: number): string[] =>
    Array.isArray(v)
      ? v.map((x) => str(x, max)).filter(Boolean).slice(0, cap)
      : [];
  return {
    name: str(f?.name, 60),
    description: str(f?.description, 200),
    price: str(f?.price, 40),
    category: str(f?.category, 60),
    sellingPoints: list(f?.sellingPoints, 80, 5),
    // 表单装不下的额外信息，最多 8 条
    supplement: list(f?.supplement, 80, 8),
  };
}

async function blobToBase64(blob: Blob): Promise<string> {
  // Node 环境（测试）没有 FileReader，走 arrayBuffer；
  // 浏览器优先用 FileReader，大图更省内存。
  if (typeof FileReader === 'undefined') {
    const buf = await blob.arrayBuffer();
    const bytes = new Uint8Array(buf);
    let bin = '';
    // 分块拼接，避免超大图触发 apply 参数上限
    const CHUNK = 0x8000;
    for (let i = 0; i < bytes.length; i += CHUNK) {
      bin += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
    }
    return typeof btoa === 'function' ? btoa(bin) : Buffer.from(bytes).toString('base64');
  }

  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const s = String(reader.result || '');
      // 去掉 data:image/...;base64, 前缀，只留纯 base64
      const i = s.indexOf(',');
      resolve(i >= 0 ? s.slice(i + 1) : s);
    };
    reader.onerror = () => reject(new Error('read failed'));
    reader.readAsDataURL(blob);
  });
}

/**
 * 把识别结果合并进表单：只填空字段，不覆盖用户已经手打的内容。
 * 这是「预填」而非「覆盖」——用户已经输入的不能被机器悄悄改掉。
 */
export function mergeIntoForm(
  current: { name: string; description: string; price: string },
  extracted: ExtractedFields,
): { name: string; description: string; price: string } {
  return {
    name: current.name.trim() ? current.name : extracted.name,
    description: current.description.trim() ? current.description : extracted.description,
    price: current.price.trim() ? current.price : extracted.price,
  };
}

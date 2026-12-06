/**
 * 浏览器侧的 MountHost 实现。
 *
 * mount.ts 不认识 document，全部真实 DOM 操作集中在这里，
 * 所以挂载逻辑可以在 Node 下用替身测试，不引 jsdom。
 */
/** 沿 DOM 向上找最近的 data-action，返回元素本身以便读取它的 data-* 参数。 */
function findActionEl(start) {
    let el = start;
    while (el && el !== document.body) {
        if (el.dataset?.action)
            return el;
        el = el.parentElement;
    }
    return null;
}
export function createBrowserHost(root) {
    let styleEl;
    let toastTimer;
    return {
        root,
        on(type, handler) {
            root.addEventListener(type, (raw) => {
                const el = findActionEl(raw.target);
                const ev = {
                    action: type === 'submit' ? 'submit' : el?.dataset.action,
                    dataset: el ? { ...el.dataset } : undefined,
                    preventDefault: () => raw.preventDefault(),
                };
                handler(ev);
            });
        },
        injectStyle(css) {
            if (!styleEl) {
                styleEl = document.createElement('style');
                styleEl.dataset.goscout = 'true';
                document.head.appendChild(styleEl);
            }
            styleEl.textContent = css;
        },
        readForm() {
            const form = root.querySelector('form');
            if (!form)
                return {};
            const data = new FormData(form);
            const get = (k) => String(data.get(k) ?? '');
            return {
                name: get('name'),
                description: get('description'),
                price: get('price'),
                consideredMarkets: get('consideredMarkets'),
            };
        },
        /** 读文件框里的第一个文件。非 file 输入或无选择返回 undefined。 */
        readFile(selector) {
            const el = root.querySelector(selector);
            if (!el || el.type !== 'file')
                return undefined;
            return el.files?.[0];
        },
        /** 把识图进度画到上传区。全部走 data-* 钩子，不依赖具体结构。 */
        setUploadFeedback(state) {
            const status = root.querySelector('[data-upload-status]');
            const preview = root.querySelector('[data-upload-preview]');
            const img = root.querySelector('[data-preview-img]');
            const result = root.querySelector('[data-upload-result]');
            if (status) {
                status.textContent = state.message;
                status.className = `upload__status upload__status--${state.kind}`;
            }
            if (preview) {
                const show = Boolean(state.previewUrl);
                preview.hidden = !show;
                if (show && img)
                    img.src = state.previewUrl;
            }
            if (result) {
                result.textContent = state.summary || '';
                result.hidden = !state.summary;
            }
        },
        async copy(text) {
            // clipboard API 需要安全上下文；http 访问或旧浏览器会失败，回退到临时 textarea。
            try {
                if (navigator.clipboard?.writeText) {
                    await navigator.clipboard.writeText(text);
                    return true;
                }
            }
            catch {
                /* 继续走回退 */
            }
            try {
                const ta = document.createElement('textarea');
                ta.value = text;
                ta.setAttribute('readonly', '');
                ta.style.cssText = 'position:fixed;left:-9999px;top:0';
                document.body.appendChild(ta);
                ta.select();
                const ok = document.execCommand('copy');
                document.body.removeChild(ta);
                return ok;
            }
            catch {
                return false;
            }
        },
        toast(text) {
            let el = document.querySelector('.toast');
            if (!el) {
                el = document.createElement('div');
                el.className = 'toast';
                el.setAttribute('role', 'status');
                document.body.appendChild(el);
            }
            el.textContent = text;
            el.classList.add('toast--on');
            if (toastTimer)
                clearTimeout(toastTimer);
            toastTimer = setTimeout(() => el?.classList.remove('toast--on'), 2000);
        },
        focusField(name) {
            const el = root.querySelector(`[name="${name}"]`);
            el?.focus();
        },
        scrollToTop() {
            window.scrollTo({ top: 0, behavior: 'smooth' });
        },
        writePanel(selector, html) {
            const el = root.querySelector(selector);
            if (el)
                el.innerHTML = html;
        },
        /**
         * 研究中页局部更新：只改进度条 / 步骤文案 / 阶段高亮 / 当前检索，
         * 不重建整页，避免每次轮询都换掉 <img> 让刘看山动图反复重播。
         * 结构对不上（例如还没渲染研究中页）返回 false，由调用方回退整页渲染。
         */
        patchProgress(status, detail) {
            const fill = root.querySelector('.rs__fill');
            const bar = root.querySelector('.rs__bar');
            const stages = root.querySelectorAll('.stage');
            if (!fill || !bar || !stages.length)
                return false;
            const total = status.total_steps || 6;
            const step = Math.max(1, Math.min(status.step || 1, total));
            const pct = Math.round((step / total) * 100);
            bar.setAttribute('aria-valuenow', String(step));
            fill.style.width = `${pct}%`;
            const meta = root.querySelector('.rs__meta');
            if (meta)
                meta.textContent = `第 ${step} / ${total} 步`;
            const order = [
                'product_parsed',
                'markets_selected',
                'searching',
                'evidence_ready',
                'compared',
                'done',
            ];
            const doneIdx = order.indexOf(status.stage);
            stages.forEach((el, i) => {
                const st = i < doneIdx ? 'done' : i === doneIdx ? 'active' : 'todo';
                const node = el;
                node.className = `stage stage--${st}`;
                node.dataset.state = st;
            });
            const q = root.querySelector('.rs__query');
            const hasDetail = Boolean(detail.trim());
            if (hasDetail) {
                if (!q)
                    return false; // 需要新建检索行 → 交给整页渲染
                q.textContent = `当前检索：${detail.trim()}`;
            }
            else if (q) {
                q.remove();
            }
            return true;
        },
        apiUrl(path) {
            // 网关要求同源接口也带 sharecode；从当前页面 URL 继承，避免硬编码。
            const sc = new URLSearchParams(location.search).get('sharecode');
            if (!sc)
                return path;
            return `${path}${path.includes('?') ? '&' : '?'}sharecode=${encodeURIComponent(sc)}`;
        },
    };
}

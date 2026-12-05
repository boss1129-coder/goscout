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
        apiUrl(path) {
            // 网关要求同源接口也带 sharecode；从当前页面 URL 继承，避免硬编码。
            const sc = new URLSearchParams(location.search).get('sharecode');
            if (!sc)
                return path;
            return `${path}${path.includes('?') ? '&' : '?'}sharecode=${encodeURIComponent(sc)}`;
        },
    };
}

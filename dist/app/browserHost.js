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
    // 站内跳转必须带上平台 sharecode，否则网关返回「链接不完整」。
    document.addEventListener('click', (ev) => {
        if (ev.defaultPrevented || ev.button !== 0 || ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey)
            return;
        const target = ev.target;
        const a = target?.closest?.('a[href]');
        if (!a)
            return;
        const href = a.getAttribute('href') || '';
        if (!href || /^(https?:|mailto:|tel:|#)/i.test(href))
            return;
        const url = new URL(a.href, location.href);
        if (url.origin !== location.origin)
            return;
        const sharecode = new URLSearchParams(location.search).get('sharecode');
        if (!sharecode)
            return;
        url.searchParams.set('sharecode', sharecode);
        a.setAttribute('href', `${url.pathname}${url.search}${url.hash}`);
    }, true);
    let styleEl;
    let toastTimer;
    root.addEventListener('change', event => {
        const picker = event.target;
        if (!(picker instanceof HTMLSelectElement) || !picker.matches('[data-market-picker]') || !picker.value)
            return;
        const input = picker.closest('.market-combo')?.querySelector('input');
        if (input) {
            input.value = picker.value;
            input.focus();
        }
        picker.selectedIndex = 0;
    });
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
                considered_markets: data.getAll('consideredMarkets').map(value => String(value).trim()).filter(Boolean),
                auto_markets: data.has('auto_markets'),
                quick_mode: data.has('quick_mode'),
            };
        },
        /** 读文件框里的全部文件（多选）。非 file 输入或无选择返回空数组。 */
        readFiles(selector) {
            const el = root.querySelector(selector);
            if (!el || el.type !== 'file')
                return [];
            return Array.from(el.files ?? []);
        },
        /** 把识图进度画到上传区。全部走 data-* 钩子，不依赖具体结构。 */
        setUploadFeedback(state) {
            const status = root.querySelector('[data-upload-status]');
            const preview = root.querySelector('[data-upload-preview]');
            const img = root.querySelector('[data-preview-img]');
            const result = root.querySelector('[data-upload-result]');
            const name = root.querySelector('[data-upload-filename]');
            if (status) {
                status.textContent = state.message;
                status.className = `upload__status upload__status--${state.kind}`;
            }
            if (preview) {
                // 单张仍用原来的单图槽（兼容只传 previewUrl 的调用）
                const show = Boolean(state.previewUrl);
                preview.hidden = !show;
                if (img) {
                    img.hidden = !show;
                    if (show)
                        img.src = state.previewUrl;
                    else
                        img.removeAttribute('src');
                }
                // 多图：在主图后面追加缩略图墙，最多 3 张。
                let wall = preview.querySelector('.upload__thumbs');
                if (!wall) {
                    wall = document.createElement('div');
                    wall.className = 'upload__thumbs';
                    preview.appendChild(wall);
                }
                const urls = state.previewUrls && state.previewUrls.length > 1 ? state.previewUrls : [];
                wall.innerHTML = urls.map((u) => `<img src="${u}" alt="产品图预览" />`).join('');
                wall.hidden = urls.length === 0;
            }
            if (result) {
                result.textContent = state.summary || '';
                result.hidden = !state.summary;
            }
            if (name) {
                // 文件名回显：让「选了什么」在页面上看得见，替掉原生控件的「未选择文件」
                const fname = state.fileName ?? '';
                name.textContent = fname || '未选择文件';
                name.classList.toggle('upload__filename--set', Boolean(fname));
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
            if (!el)
                return false;
            el.innerHTML = html;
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

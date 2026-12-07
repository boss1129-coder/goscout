/* GoScout 来源证据详情浮窗（1206）。app.html 与各预览页共用这一份。
   用 document 级事件委托，动态渲染的证据卡片也能点开。字段用 textContent 写入防注入。 */
(function () {
  if (window.__goscoutEvDialog) return;
  window.__goscoutEvDialog = true;
  function ensure() {
    var d = document.querySelector('.ev-dialog');
    if (d) return d;
    d = document.createElement('div');
    d.className = 'ev-dialog';
    d.setAttribute('role', 'dialog');
    d.setAttribute('aria-modal', 'true');
    d.setAttribute('aria-label', '来源详情');
    d.setAttribute('data-open', 'false');
    d.innerHTML =
      '<div class="ev-dialog__panel" role="document">' +
      '<button type="button" class="ev-dialog__close" data-ev-close aria-label="关闭">×</button>' +
      '<p class="ev-dialog__eyebrow">来源详情 / Source Detail</p>' +
      '<h3 class="ev-dialog__title" data-ev-title></h3>' +
      '<div class="ev-dialog__meta">' +
      '<span data-ev-grade></span>' +
      '<span>站点：<b data-ev-site></b></span>' +
      '</div>' +
      '<p class="ev-dialog__label" data-ev-label></p>' +
      '<p class="ev-dialog__body" data-ev-body></p>' +
      '<p class="ev-dialog__note" data-ev-note></p>' +
      '<div class="ev-dialog__foot">' +
      '<a class="ev-dialog__link" data-ev-link target="_blank" rel="noopener noreferrer">打开来源原文 ↗</a>' +
      '</div>' +
      '</div>';
    document.body.appendChild(d);
    d.addEventListener('click', function (e) {
      if (e.target === d || (e.target.closest && e.target.closest('[data-ev-close]'))) close();
    });
    return d;
  }
  function close() {
    var d = document.querySelector('.ev-dialog');
    if (d) d.setAttribute('data-open', 'false');
    document.body.style.overflow = '';
  }
  document.addEventListener('click', function (e) {
    var btn = e.target.closest && e.target.closest('[data-action="ev-detail"]');
    if (!btn) return;
    var li = btn.closest('.ev');
    var src = li && li.querySelector('.ev__detail-data');
    if (!src) return;
    var d = ensure();
    var generated = src.getAttribute('data-generated') === '1';
    var body = d.querySelector('[data-ev-body]');
    body.textContent = src.textContent || '';
    body.className = 'ev-dialog__body' + (generated ? '' : ' ev-dialog__body--raw');
    d.querySelector('[data-ev-title]').textContent = src.getAttribute('data-title') || '';
    d.querySelector('[data-ev-site]').textContent = src.getAttribute('data-site') || '—';
    var gradeBox = d.querySelector('[data-ev-grade]');
    gradeBox.innerHTML = '';
    var tag = document.createElement('span');
    tag.className = 'ev-dialog__tag';
    tag.textContent = src.getAttribute('data-grade-label') || '来源';
    gradeBox.appendChild(tag);
    var supports = src.getAttribute('data-supports') || '';
    d.querySelector('[data-ev-label]').textContent = generated
      ? (supports ? '支持结论：' + supports + ' · AI 解读' : 'AI 解读')
      : '来源原文摘要';
    d.querySelector('[data-ev-note]').textContent = generated
      ? '本段解读由 AI 依据该来源内容生成，仅供阅读参考。'
      : '本条暂无 AI 解读，以下展示来源原文摘要。';
    var link = d.querySelector('[data-ev-link]');
    var url = src.getAttribute('data-url') || '';
    if (/^https?:\/\//i.test(url)) { link.href = url; link.style.display = ''; }
    else { link.removeAttribute('href'); link.style.display = 'none'; }
    d.setAttribute('data-open', 'true');
    document.body.style.overflow = 'hidden';
    d.querySelector('[data-ev-close]').focus();
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') close();
  });
})();

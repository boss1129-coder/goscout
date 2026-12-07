/**
 * 静态预览页统一后处理（1207 最终审计）：
 *
 * 1. preview/pages.html、preview/report.html、preview/real.html 位于 preview/ 子目录，
 *    但页面壳里的站内链接是根路径写法（live-search.html / chat.html / preview/api-evidence.html）。
 *    不修正会解析到 /preview/live-search.html 这类不存在的地址。
 * 2. 预览页没有挂载 browserHost，站内跳转必须自己补 sharecode，
 *    否则平台网关会返回「链接不完整」。
 */
const SHARECODE_SCRIPT = `<script>
(function(){
  var sc = new URLSearchParams(location.search || '').get('sharecode');
  if (!sc) return;
  function patch(a){
    if (!a) return;
    var href = a.getAttribute('href') || '';
    if (!href || href.charAt(0) === '#' || /^(https?:|mailto:|tel:)/i.test(href)) return;
    var url = new URL(a.href, location.href);
    if (url.origin !== location.origin) return;
    url.searchParams.set('sharecode', sc);
    a.setAttribute('href', url.pathname + url.search + url.hash);
  }
  Array.prototype.forEach.call(document.querySelectorAll('a[href]'), patch);
  document.addEventListener('click', function (ev) {
    var el = ev.target;
    patch(el && el.closest ? el.closest('a[href]') : null);
  }, true);
})();
<\/script>`;
/** 修正预览页相对路径并注入 sharecode 透传脚本。 */
export function finalizePreviewHtml(html) {
    const fixed = html
        .replace(/href="(?:app|index|live-search|chat)\.html"/g, (m) => m.replace('href="', 'href="../'))
        .replace(/href="preview\/api-evidence\.html"/g, 'href="api-evidence.html"')
        .replace(/href="docs\//g, 'href="../docs/')
        .replace(/src="assets\//g, 'src="../assets/');
    return fixed.replace('</body>', `${SHARECODE_SCRIPT}\n</body>`);
}

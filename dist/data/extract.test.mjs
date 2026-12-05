/**
 * 产品图识别测试。
 *
 * 重点验证四件事：
 *  1. 前端本地校验能挡住错误类型/超大文件（省一次请求）
 *  2. 失败路径不抛异常，返回人话
 *  3. 预填只填空字段，不覆盖用户已输入内容
 *  4. 后端返回的多余字段/超长内容被裁剪，不会污染表单
 */
import { ACCEPTED_MIME, EMPTY_FIELDS, MAX_IMAGE_BYTES, checkImageFile, extractFromImage, mergeIntoForm, } from '../data/extract.js';
let pass = 0, fail = 0;
const check = (n, c, d = '') => {
    if (c) {
        pass += 1;
        console.log(`  ok    ${n}`);
    }
    else {
        fail += 1;
        console.log(`  FAIL  ${n}${d ? ' — ' + d : ''}`);
    }
};
const fakeBlob = (type, size) => {
    const b = new Blob([new Uint8Array(size)], { type });
    return b;
};
/* ---------------- 1. 本地校验 ---------------- */
console.log('\n[1] 本地校验');
check('jpg 4MB 以内通过', checkImageFile({ type: 'image/jpeg', size: 1024 }) === null);
check('png 通过', checkImageFile({ type: 'image/png', size: 2048 }) === null);
check('webp 通过', checkImageFile({ type: 'image/webp', size: 2048 }) === null);
check('gif 通过', checkImageFile({ type: 'image/gif', size: 2048 }) === null);
check('pdf 被拒', checkImageFile({ type: 'application/pdf', size: 100 }) !== null);
check('空类型被拒', checkImageFile({ type: '', size: 100 }) !== null);
check('0 字节被拒', checkImageFile({ type: 'image/png', size: 0 }) !== null);
check('超 4MB 被拒', checkImageFile({ type: 'image/png', size: MAX_IMAGE_BYTES + 1 }) !== null);
check('恰好 4MB 通过', checkImageFile({ type: 'image/png', size: MAX_IMAGE_BYTES }) === null);
check('ACCEPTED_MIME 含四种', ACCEPTED_MIME.length === 4);
/* ---------------- 2. 失败路径 ---------------- */
console.log('\n[2] 失败路径不抛异常');
const okJson = (obj) => ({ ok: true, status: 200, json: async () => obj });
const errStatus = (status) => ({ ok: false, status, json: async () => ({}) });
const run = async () => {
    // 503
    let r = await extractFromImage(fakeBlob('image/png', 10), {
        fetchImpl: async () => errStatus(503),
    });
    check('503 → ok:false', r.ok === false);
    check('503 提示缺配置', (r.error || '').includes('未配置'), r.error);
    // 413
    r = await extractFromImage(fakeBlob('image/png', 10), {
        fetchImpl: async () => errStatus(413),
    });
    check('413 提示压缩', (r.error || '').includes('压缩'), r.error);
    // 429
    r = await extractFromImage(fakeBlob('image/png', 10), {
        fetchImpl: async () => errStatus(429),
    });
    check('429 提示频繁', (r.error || '').includes('频繁'), r.error);
    // 网络异常
    r = await extractFromImage(fakeBlob('image/png', 10), {
        fetchImpl: async () => { throw new Error('network down'); },
    });
    check('网络异常不抛出', r.ok === false);
    check('网络异常提示手填', (r.error || '').includes('手填'), r.error);
    // 业务失败
    r = await extractFromImage(fakeBlob('image/png', 10), {
        fetchImpl: async () => okJson({ ok: false, error: '图上无法识别产品' }),
    });
    check('业务失败透传原因', r.ok === false && (r.error || '').includes('无法识别'), r.error);
    /* ---------------- 3. 成功与裁剪 ---------------- */
    console.log('\n[3] 成功路径与字段裁剪');
    r = await extractFromImage(fakeBlob('image/png', 10), {
        fetchImpl: async () => okJson({
            ok: true,
            model: 'glm-4v-flash',
            fields: {
                name: '  便携式咖啡器具  ',
                description: '旅行便携',
                price: '199 CNY',
                category: '户外咖啡',
                sellingPoints: ['免插电', '', '手压萃取', '可拆洗', '轻量', '第六个应被裁掉'],
            },
        }),
    });
    check('成功 ok:true', r.ok === true);
    check('name 已 trim', r.fields?.name === '便携式咖啡器具', r.fields?.name);
    check('卖点最多 5 条', r.fields?.sellingPoints.length === 5, String(r.fields?.sellingPoints.length));
    check('空卖点被剔除', !r.fields?.sellingPoints.includes(''));
    check('model 透传', r.model === 'glm-4v-flash');
    r = await extractFromImage(fakeBlob('image/png', 10), {
        fetchImpl: async () => okJson({
            ok: true,
            fields: { name: 'x'.repeat(200), description: 'y'.repeat(500) },
        }),
    });
    check('name 截到 60', (r.fields?.name.length ?? 0) === 60, String(r.fields?.name.length));
    check('description 截到 200', (r.fields?.description.length ?? 0) === 200);
    r = await extractFromImage(fakeBlob('image/png', 10), {
        fetchImpl: async () => okJson({ ok: true, fields: { name: 123, sellingPoints: 'oops' } }),
    });
    check('字段类型错误时降级为空', r.fields?.name === '' && Array.isArray(r.fields?.sellingPoints));
    /* ---------------- 4. 预填不覆盖 ---------------- */
    console.log('\n[4] 预填只填空字段');
    const cur = { name: '我已填写', description: '', price: '' };
    const ext = { ...EMPTY_FIELDS, name: '机器识别名', description: '机器描述', price: '88 CNY' };
    const m = mergeIntoForm(cur, ext);
    check('已填的 name 不被覆盖', m.name === '我已填写', m.name);
    check('空的 description 被填', m.description === '机器描述', m.description);
    check('空的 price 被填', m.price === '88 CNY', m.price);
    const allFilled = { name: 'a', description: 'b', price: 'c' };
    const m2 = mergeIntoForm(allFilled, ext);
    check('三项都已填时全不覆盖', m2.name === 'a' && m2.description === 'b' && m2.price === 'c');
    const blank = mergeIntoForm({ name: '  ', description: '', price: '' }, ext);
    check('纯空格视为未填', blank.name === '机器识别名', blank.name);
};
/* ---------------- 5. 表单优先（12/05 新增） ---------------- */
console.log('\n[5] 表单优先：识图只预填，不覆盖');
// 场景1：用户已填表单，识图返回不同内容
const userFilled = { name: '用户手填产品', description: '用户手填描述', price: '999 CNY' };
const imageSays = { ...EMPTY_FIELDS, name: '图片识别名', description: '图片描述', price: '1 CNY' };
const mergedPriority = mergeIntoForm(userFilled, imageSays);
check('全填时表单完全优先', mergedPriority.name === '用户手填产品'
    && mergedPriority.description === '用户手填描述'
    && mergedPriority.price === '999 CNY', JSON.stringify(mergedPriority));
// 场景2：部分填写，只补空的
const partial = { name: '用户手填产品', description: '', price: '' };
const mergedPartial = mergeIntoForm(partial, imageSays);
check('部分填写时只补空字段', mergedPartial.name === '用户手填产品'
    && mergedPartial.description === '图片描述'
    && mergedPartial.price === '1 CNY', JSON.stringify(mergedPartial));
// 场景3：识图与表单冲突时以表单为准（用户改过的值）
const conflict = { name: '用户改过的名字', description: '用户确认的描述', price: '88 CNY' };
const mergedConflict = mergeIntoForm(conflict, imageSays);
check('冲突时以表单为准', mergedConflict.name === conflict.name
    && mergedConflict.description === conflict.description
    && mergedConflict.price === conflict.price);
void run().then(() => {
    console.log(`\n=== ${pass} passed, ${fail} failed ===`);
    process.exit(fail === 0 ? 0 : 1);
});

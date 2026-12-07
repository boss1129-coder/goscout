/**
 * 刘看山形象层测试 —— 覆盖素材映射、状态映射、无障碍与 reduced-motion 回落。
 */
import assert from 'node:assert/strict';
import { animForStage, mascotBase, renderMascot, setMascotBase, } from './mascot.js';
let passed = 0;
function ok(name, fn) {
    fn();
    passed += 1;
    console.log(`  ok    ${name}`);
}
ok('六个动作都有动图与静帧文件名', () => {
    for (const anim of ['greet', 'sway', 'computer', 'idle', 'sleepy', 'dribble']) {
        assert.ok(renderMascot(anim).includes(anim));
    }
});
ok('renderMascot 输出装饰性元素（aria-hidden + 空 alt）', () => {
    const html = renderMascot('greet');
    assert.ok(html.includes('aria-hidden="true"'));
    assert.ok(html.includes('alt=""'));
});
ok('默认输出动图 + 静帧两张，由 CSS 决定显示', () => {
    const html = renderMascot('computer');
    assert.ok(html.includes('mascot__anim'));
    assert.ok(html.includes('mascot__still'));
    assert.ok(!html.includes('mascot--static'));
});
ok('staticOnly 只输出报告页静帧，不带动图', () => {
    const html = renderMascot('idle', { staticOnly: true });
    assert.ok(html.includes('mascot--static'));
    assert.ok(html.includes('data-mascot="still"'));
    assert.ok(!html.includes('mascot__anim'));
});
ok('尺寸档位映射到三个类名', () => {
    assert.ok(renderMascot('idle', { size: 'sm' }).includes('mascot--sm'));
    assert.ok(renderMascot('idle', { size: 'md' }).includes('mascot--md'));
    assert.ok(renderMascot('idle', { size: 'lg' }).includes('mascot--lg'));
});
ok('研究中阶段映射：检索阶段用电脑，失败用瞌睡，默认待机', () => {
    assert.equal(animForStage('searching'), 'computer');
    assert.equal(animForStage('evidence_ready'), 'computer');
    assert.equal(animForStage('failed'), 'sleepy');
    assert.equal(animForStage('compared'), 'dribble');
    assert.equal(animForStage('product_parsed'), 'sway');
    assert.equal(animForStage('done'), 'idle');
    assert.equal(animForStage('markets_selected'), 'sway');
});
ok('素材基址可配置（preview 子目录需要退一级）', () => {
    const before = mascotBase();
    setMascotBase('../assets/kanshan/');
    assert.equal(mascotBase(), '../assets/kanshan/');
    assert.ok(renderMascot('idle').startsWith('<span class="mascot'));
    assert.ok(renderMascot('idle').includes('../assets/kanshan/'));
    setMascotBase(before);
    assert.equal(mascotBase(), 'assets/kanshan/');
});
ok('额外类名透传（用于首页等特殊定位）', () => {
    assert.ok(renderMascot('greet', { className: 'mascot--hero' }).includes('mascot--hero'));
});
console.log(`=== ${passed} passed ===`);

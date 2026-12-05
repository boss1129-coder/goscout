#!/usr/bin/env node
/**
 * GoScout 禁用词检查（依据《页面固定文案包 v1.0》第 9 节）
 *
 * 用法：
 *   node scripts/check-banned-words.mjs                 # 扫默认目录
 *   node scripts/check-banned-words.mjs src             # 指定目录/文件
 *   node scripts/check-banned-words.mjs --strict-data   # 数据文件里的待核实词也算失败
 *   node scripts/check-banned-words.mjs --json          # 机器可读输出（给 CI）
 *
 * 退出码：0 通过 / 1 有违规
 *
 * 两档规则：
 *   硬禁用 —— 任何位置出现即失败，否定句也不算（这类话本身就是结论性承诺）
 *   待核实 —— 文案包允许"有可点击来源时展示"，但代码里默认视为违规；
 *             同一行出现否定语（不代表/不构成/而非…）时放行，用于评分说明这类
 *             必须写"不代表市场规模"的正确句子；数据文件里只报警告。
 *
 * 局限（写在明处）：否定语只看同一行，无法判断该行旁边是否真有可点击链接。
 * 它拦的是"随手写出结论性数字"，不是替代人工复核。
 */

import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const argv = process.argv.slice(2);
const JSON_OUT = argv.includes('--json');
const STRICT_DATA = argv.includes('--strict-data');
const TARGETS = argv.filter((a) => !a.startsWith('-'));
const SCAN_DIRS = TARGETS.length ? TARGETS : ['src', 'app', 'pages', 'components'];

const CODE_EXT = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.vue', '.svelte', '.html', '.css', '.scss']);
const DATA_EXT = new Set(['.json', '.json5']);
const DOC_EXT = new Set(['.md', '.mdx']);

const SKIP_DIRS = new Set(['node_modules', 'dist', 'build', '.git', '.next', 'coverage', '.vite', 'out']);

// 默认豁免：文案包原文本身就在罗列这些词；本脚本也含这些词
const EXEMPT = [
  /文案包.*\.md$/i,
  /check-banned-words\.mjs$/,
  /node_modules/,
];

const NEGATION = /不代表|不构成|不是|而非|不属于|非|不保证|不承诺|不得|禁止|仅作|仅供参考/;

/**
 * 显式豁免：同一行或紧邻上一行写 `bw-allow: 理由`。
 * 理由必填，且会在报告里列出来，便于组长复核。
 * 用途只有一种：文案包定稿原文本身含该词（例如否定式的「不替你保证出海成功」）。
 * 不要用它消掉真实问题。
 */
const ALLOW_PAT = /bw-allow\s*[:：]\s*(\S[^\n*]*)/;

function allowReason(lines, i) {
  const here = ALLOW_PAT.exec(lines[i]);
  if (here) return here[1].trim();
  const above = i > 0 ? ALLOW_PAT.exec(lines[i - 1]) : null;
  return above ? above[1].trim() : null;
}

/** @type {{term:string, re:RegExp, tier:'hard'|'soft', why:string}[]} */
const RULES = [
  // ── 硬禁用：营销承诺、伪造资质、伪造来源 ──
  { term: '稳赚', re: /稳赚/g, tier: 'hard', why: '收益承诺' },
  { term: '必火', re: /必火/g, tier: 'hard', why: '效果承诺' },
  { term: '保证成功', re: /保证[^，。；\s]{0,6}成功/g, tier: 'hard', why: '结果保证' },
  { term: '已通过 FDA 认证', re: /已\s*(通过|获得|取得)\s*FDA\s*认证|FDA\s*认证/gi, tier: 'hard', why: '伪造资质' },
  { term: '已获 CE 认证', re: /已\s*(通过|获得|取得)\s*CE\s*认证|CE\s*认证/gi, tier: 'hard', why: '伪造资质' },
  { term: '数据来源：AI 分析', re: /(数据)?来源\s*[:：]\s*AI\s*分析/gi, tier: 'hard', why: '来源必须具体链接' },

  // ── 待核实：只有可点击来源时才能出现的量化口径 ──
  { term: '市场规模', re: /市场规模/g, tier: 'soft', why: '需可点击来源，否则不展示该字段' },
  { term: '市占率', re: /市占率|市场占有率/g, tier: 'soft', why: '需可点击来源' },
  { term: '年增长率', re: /年增长率|年复合增长率|CAGR/gi, tier: 'soft', why: '需可点击来源' },
  { term: '月销量', re: /月销量|月售|月销\s*\d/gi, tier: 'soft', why: '需可点击来源' },
  { term: '预计销售额', re: /预计销售额|预估销售额/g, tier: 'soft', why: '需可点击来源' },
  { term: '成功率', re: /成功率/g, tier: 'soft', why: '不得承诺成功概率' },
  { term: '保证', re: /保证/g, tier: 'soft', why: '平台不做结果承诺' },
];

function isExempt(file) {
  const rel = path.relative(ROOT, file).split(path.sep).join('/');
  return EXEMPT.some((re) => re.test(rel));
}

function walk(target, out) {
  let st;
  try {
    st = fs.statSync(target);
  } catch {
    return out.push({ error: `路径不存在：${path.relative(ROOT, target)}` });
  }
  if (st.isFile()) return out.push({ file: target });
  for (const name of fs.readdirSync(target)) {
    if (SKIP_DIRS.has(name)) continue;
    walk(path.join(target, name), out);
  }
  return out;
}

const files = [];
for (const t of SCAN_DIRS) walk(path.resolve(ROOT, t), files);

const findings = [];
const missing = [];
const suppressed = [];
let scanned = 0;

for (const f of files) {
  if (f.error) {
    missing.push(f.error);
    continue;
  }
  const ext = path.extname(f.file).toLowerCase();
  const isCode = CODE_EXT.has(ext);
  const isData = DATA_EXT.has(ext);
  const isDoc = DOC_EXT.has(ext);
  if (!isCode && !isData && !isDoc) continue;
  if (isExempt(f.file)) continue;

  let text;
  try {
    text = fs.readFileSync(f.file, 'utf8');
  } catch {
    continue;
  }
  scanned += 1;

  const lines = text.split(/\r?\n/);
  lines.forEach((line, i) => {
    const allowed = allowReason(lines, i);
    for (const rule of RULES) {
      rule.re.lastIndex = 0;
      let m;
      while ((m = rule.re.exec(line)) !== null) {
        // 硬禁用没有否定句豁免：否定句里出现"稳赚"一样拦
        if (rule.tier === 'soft' && NEGATION.test(line)) continue;
        if (allowed) {
          suppressed.push({
            file: path.relative(ROOT, f.file).split(path.sep).join('/'),
            line: i + 1,
            term: rule.term,
            reason: allowed,
          });
          continue;
        }
        findings.push({
          file: path.relative(ROOT, f.file).split(path.sep).join('/'),
          line: i + 1,
          column: m.index + 1,
          term: rule.term,
          tier: rule.tier,
          kind: isData ? 'data' : isDoc ? 'doc' : 'code',
          why: rule.why,
          snippet: line.trim().slice(0, 100),
        });
        if (m[0].length === 0) rule.re.lastIndex += 1;
      }
    }
  });
}

// 判定：代码里的硬/软违规都算失败；数据与文档里的软词只警告（来源标题可能真含这些词）
const failing = findings.filter((x) => x.kind === 'code' || x.tier === 'hard' || (STRICT_DATA && x.kind === 'data'));

if (JSON_OUT) {
  console.log(JSON.stringify({ ok: failing.length === 0, failing, warnings: findings.filter((x) => !failing.includes(x)), suppressed, missing }, null, 2));
} else {
  const hard = findings.filter((x) => x.tier === 'hard');
  const softFail = findings.filter((x) => x.tier === 'soft' && x.kind === 'code');
  const softWarn = findings.filter((x) => x.tier === 'soft' && x.kind !== 'code');

  if (missing.length) {
    console.log('提示：以下路径未扫描');
    for (const m of missing) console.log(`  · ${m}`);
    console.log('');
  }

  if (suppressed.length) {
    console.log(`已豁免 ${suppressed.length} 处（bw-allow，需组长复核）`);
    for (const s of suppressed) console.log(`  · ${s.file}:${s.line} 「${s.term}」 理由：${s.reason}`);
    console.log('');
  }

  if (!scanned) {
    console.log('! 未找到可扫描的源码文件，检查未生效。请确认目录或先建工程骨架。');
  } else if (!findings.length) {
    console.log(`✓ 禁用词检查通过：已扫描 ${scanned} 个文件，未发现第 9 节违禁表述`);
  } else {
    const print = (title, list) => {
      if (!list.length) return;
      console.log(title);
      for (const x of list) {
        console.log(`  ${x.file}:${x.line}:${x.column}  「${x.term}」—— ${x.why}`);
        console.log(`      ${x.snippet}`);
      }
      console.log('');
    };
    print(`✗ 硬禁用（必须改）`, hard);
    print(`✗ 待核实词出现在代码里（必须改或补可点击来源）`, softFail);
    print(`! 待核实词出现在数据/文档里（确认有来源再放行）`, softWarn);
    console.log(failing.length ? `共 ${failing.length} 处需处理。` : `仅 ${softWarn.length} 处待人工确认，未阻塞。`);
  }
}

process.exit(failing.length ? 1 : 0);

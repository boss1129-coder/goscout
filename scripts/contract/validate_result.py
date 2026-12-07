#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""GoScout 结果校验器（契约 v1.3 + 三条红线）

用法:
    python validate_result.py <result.json> [--schema goscout_result.schema.json]
                              [--raw <原始检索返回目录>] [--states]

    --states  输入文件是 goscout_mock_states.json 这种"多响应样例"字典，
              逐个键校验（每个值都是一个独立响应）。

退出码: 0 = 通过(可能含 WARN)，1 = 有 ERROR，2 = 用法/文件错误。

设计原则:
  * schema 文件是字段唯一真源，本脚本不内置字段名，schema 变更自动跟随。
  * schema 表达不了的验收口径（红线、证据判定、下标合法性）由 RULES 段补充。
  * 不依赖第三方包，队友任意机器可直接跑。

v1.2 适配要点:
  * status 升为必填，含 step(1-6) / total_steps(const 6)；支持 schema 的 const 关键字。
  * 非终态(stage != done)允许 markets / action_plan 为空数组，不按终态规则拦截。
  * facts 为对象数组 {text, evidence_index[]}，校验下标是否越界。
  * evidence_strength 按组长给定的唯一算法重算，并校验与
    insufficient_evidence、score_breakdown.evidence_sufficiency 的强绑定。
  * date 只认来源发布日期；禁止用 EditTime 填充（indexed_at 承载索引时间）。
"""
import json
from urllib.parse import urlparse
import os
import re
import sys
from datetime import datetime

ERRORS, WARNS = [], []


def err(code, msg):
    ERRORS.append(f"[ERROR][{code}] {msg}")


def warn(code, msg):
    WARNS.append(f"[WARN ][{code}] {msg}")


# ---------------------------------------------------------------- schema 子集校验
def check_schema(node, sch, path="$"):
    """draft-07 常用子集: type/required/properties/items/enum/const/min-max/minItems-maxItems"""
    if not isinstance(sch, dict):
        return

    if "const" in sch and node != sch["const"]:
        err("SCHEMA", f"{path} 必须恒为 {sch['const']!r}，实际为 {node!r}")
        return

    if "enum" in sch and node not in sch["enum"]:
        err("SCHEMA", f"{path} 取值 {node!r} 不在允许集合 {sch['enum']}")
        return

    t = sch.get("type")
    type_map = {
        "object": dict, "array": list, "string": str,
        "integer": int, "number": (int, float), "boolean": bool,
    }
    if t in type_map:
        if t == "integer" and isinstance(node, bool):
            err("SCHEMA", f"{path} 应为 integer，实际为 boolean")
            return
        if not isinstance(node, type_map[t]):
            err("SCHEMA", f"{path} 应为 {t}，实际为 {type(node).__name__}")
            return

    if isinstance(node, dict):
        for k in sch.get("required", []):
            if k not in node:
                err("SCHEMA", f"{path} 缺少必填字段 '{k}'")
        props = sch.get("properties", {})
        for k, v in node.items():
            if k in props:
                check_schema(v, props[k], f"{path}.{k}")
            elif not k.startswith("_"):
                warn("EXTRA_FIELD", f"{path}.{k} 不在契约中（字段只能加不能改名，需组长确认后写入 schema）")

    if isinstance(node, list):
        if "minItems" in sch and len(node) < sch["minItems"]:
            err("SCHEMA", f"{path} 至少需要 {sch['minItems']} 项，实际 {len(node)} 项")
        if "maxItems" in sch and len(node) > sch["maxItems"]:
            err("SCHEMA", f"{path} 最多 {sch['maxItems']} 项，实际 {len(node)} 项")
        if "items" in sch:
            for i, it in enumerate(node):
                check_schema(it, sch["items"], f"{path}[{i}]")

    if isinstance(node, (int, float)) and not isinstance(node, bool):
        if "minimum" in sch and node < sch["minimum"]:
            err("SCHEMA", f"{path} = {node} 小于最小值 {sch['minimum']}")
        if "maximum" in sch and node > sch["maximum"]:
            err("SCHEMA", f"{path} = {node} 大于最大值 {sch['maximum']}")


# ---------------------------------------------------------------- 红线与验收规则
PLACEHOLDER_HOSTS = ("example.com", "example.org", "example.net", "localhost", "127.0.0.1", "test.com")
MOCK_WORDS = ("示例", "占位", "placeholder", "lorem ipsum", "待填", "TODO")
SECRET_PAT = re.compile(
    r"(access[_-]?secret|api[_-]?key|secret[_-]?key|bearer\s+[A-Za-z0-9._-]{16,}|"
    r"ZHIHU[_A-Z]*(KEY|SECRET|TOKEN)|[A-Za-z0-9]{32,})", re.I)
NUM_CLAIM_PAT = re.compile(
    r"(\d[\d,.]*\s*(%|％|万|亿|billion|million|units?|件|台|美元|USD|EUR|CNY|元|\$|€))"
    r"|((市场规模|销量|增长率|市占率|月销|年销|share|revenue)\D{0,12}\d)")
DATE_PAT = re.compile(r"^\d{4}-\d{2}-\d{2}$")

# 组长 v1.2 定版：evidence_strength 的唯一判定与强绑定映射
SUFFICIENCY = {"不足": 1, "低": 2, "中": 3, "高": 5}
TERMINAL_STAGE = "done"

# 组长 v1.3 定版：score 必须由代码按整数公式算出，容差 0
SCORE_COEF = {"demand_signal": 6, "product_fit": 5, "competition_entry": 4,
              "feasibility": 3, "evidence_sufficiency": 2}
MOCK_SOURCE = "builtin_mock"
LIVE_SOURCE = "live_official_search"
SNAPSHOT_SOURCE = "cached_snapshot"


def sev(code, data_source):
    """规则等级随 data_source 变化（组长 v1.3 第六节等级总表）。
    builtin_mock 下 R1/R6 属预期告警；实时检索与离线快照两态下一律 ERROR。"""
    mock_only_warn = ("R1_PLACEHOLDER_URL", "R2_MOCK_TEXT", "R6_NUM_IN_INFERENCE")
    if code in mock_only_warn and data_source == MOCK_SOURCE:
        return warn
    return err


def compute_strength(evidence):
    """返回 (evidence_strength, n, a, k)；算法与契约 v1.2 描述逐字一致。"""
    valid = [e for e in evidence
             if (e.get("url") or "").strip()
             and (e.get("title") or "").strip()
             and e.get("grade") in ("A", "B", "C")]
    n = len(valid)
    a = sum(1 for e in valid if e.get("grade") == "A")
    k = a + sum(1 for e in valid if e.get("grade") == "B")
    if n <= 1:
        return "不足", n, a, k
    if n >= 3 and a >= 2:
        return "高", n, a, k
    return ("中" if k >= 1 else "低"), n, a, k


def iter_urls(obj):
    if isinstance(obj, dict):
        for k, v in obj.items():
            if k == "url" and isinstance(v, str):
                yield v
            else:
                yield from iter_urls(v)
    elif isinstance(obj, list):
        for v in obj:
            yield from iter_urls(v)


def collect_raw_urls(raw_dir):
    """从原始检索返回中抽取全部 Url，用于证明结果里的 URL 真的被检索到过。"""
    urls = set()
    if not raw_dir or not os.path.isdir(raw_dir):
        return None
    for root, _, files in os.walk(raw_dir):
        for fn in files:
            if not fn.lower().endswith(".json"):
                continue
            try:
                with open(os.path.join(root, fn), encoding="utf-8") as f:
                    data = json.load(f)
            except Exception as e:
                warn("RAW_UNREADABLE", f"原始返回 {fn} 无法解析: {e}")
                continue
            stack = [data]
            while stack:
                cur = stack.pop()
                if isinstance(cur, dict):
                    for k, v in cur.items():
                        if k.lower() == "url" and isinstance(v, str):
                            urls.add(v.strip())
                        else:
                            stack.append(v)
                elif isinstance(cur, list):
                    stack.extend(cur)
    return urls


def check_status(res, label):
    """status 自洽性（v1.2 升为必填）。返回 stage。"""
    st = res.get("status") or {}
    if not st:
        err("S0_NO_STATUS", f"{label}缺少 status；v1.2 起为顶层必填，每次响应都必须带")
        return None
    stage = st.get("stage")
    ok = st.get("ok")
    code = st.get("error_code")

    if ok is False and stage != "failed":
        err("S1_FAIL_STAGE", f"{label}status.ok=false 但 stage={stage!r}，契约要求此时 stage 必须为 failed")
    if ok is False and code in (None, ""):
        err("S2_FAIL_NO_CODE", f"{label}status.ok=false 但没有 error_code")
    if ok is True and code not in (None, ""):
        err("S3_OK_WITH_CODE", f"{label}status.ok=true 但 error_code={code!r}")
    if ok is False and not (st.get("message") or "").strip():
        warn("S4_NO_MESSAGE", f"{label}失败态没有面向用户的 message，前端无法提示")

    step, total = st.get("step"), st.get("total_steps")
    if isinstance(step, int) and isinstance(total, int) and step > total:
        err("S5_STEP_RANGE", f"{label}status.step={step} 大于 total_steps={total}")
    if stage == TERMINAL_STAGE and isinstance(step, int) and isinstance(total, int) and step != total:
        warn("S6_DONE_STEP", f"{label}stage=done 但 step={step} 未到 total_steps={total}，进度条会停在中途")
    return stage


def cited_coverage_strength(ev, basis, rule):
    dimensions, publishers = set(), set()
    local = False
    for key in ("demand_signal", "product_fit", "competition_entry", "feasibility"):
        entry = basis.get(key)
        if not isinstance(entry, dict):
            continue
        indexes = entry.get("evidence_index")
        for index in indexes if isinstance(indexes, list) else []:
            if type(index) is not int or index < 0 or index >= len(ev):
                continue
            source = ev[index]
            if source.get("grade") not in ("A", "B") or source.get("market_scope") == "foreign":
                continue
            publisher = source.get("publisher") or urlparse(source.get("url") or "").hostname
            if not publisher:
                continue
            dimensions.add(key)
            publishers.add(publisher.removeprefix("www."))
            local = local or source.get("market_scope") == "local"
    if len(dimensions) == 4 and len(publishers) >= 3 and local:
        return "高"
    if len(dimensions) >= 2 and (rule == "scored_coverage_v2" or len(publishers) >= 2):
        return "中"
    return "低" if dimensions else "不足"


def check_market(mk, i, label, ds=MOCK_SOURCE):
    tag = f"{label}{mk.get('country_zh') or mk.get('country') or f'markets[{i}]'}"
    ev = mk.get("evidence") or []
    declared = mk.get("evidence_strength")
    insuf = mk.get("insufficient_evidence")
    bd = mk.get("score_breakdown") or {}

    # --- R5 evidence_strength 唯一判定（v1.2 组长定版算法）
    expected, n, a, k = compute_strength(ev)
    rule = mk.get("evidence_rule")
    new_rule = rule in ("scored_coverage", "scored_coverage_v2")
    if new_rule:
        expected = cited_coverage_strength(ev, mk.get("score_evidence") or {}, rule)
    if declared != expected:
        err("R5_STRENGTH_RULE",
            f"{tag} evidence_strength={declared!r}，按唯一规则应为 {expected!r}"
            f"（有效来源 n={n}, A级 a={a}, A+B k={k}；未知等级不计入有效）")
    if not new_rule and n < 2 and declared != "不足":
        err("R5_EVIDENCE_MIN",
            f"{tag} 有效来源仅 {n} 条（验收要求 ≥2），evidence_strength 必须为『不足』，当前 {declared!r}")

    # --- insufficient_evidence 由后端判定（裁决四：有效来源 n<2 或 facts 为空）。
    # 交付说明明确：「不能由 evidence_strength 反推」，strength=中 配 insuf=true
    # 是合法组合。旧版在这里用 strength 反推并报 ERROR，会误伤三份真实结果。
    if isinstance(insuf, bool):
        should = expected == "不足" if new_rule else (n < 2 or not mk.get("facts"))
        if insuf != should:
            warn("R5_INSUF_BIND",
                 f"{tag} insufficient_evidence={insuf}，按裁决四（n<2 或 facts 为空）应为 {should}；"
                 f"以后端判定为准，仅提示不判错")
    else:
        err("R5_INSUF_TYPE", f"{tag} insufficient_evidence 缺失或非布尔值: {insuf!r}")

    # --- 强绑定 2: evidence_sufficiency 映射
    want_suf = SUFFICIENCY.get(expected)
    got_suf = bd.get("evidence_sufficiency")
    if want_suf is not None and got_suf != want_suf:
        err("R5_SUFFICIENCY_BIND",
            f"{tag} score_breakdown.evidence_sufficiency={got_suf}，"
            f"按 evidence_strength={expected!r} 应为 {want_suf}（不足=1 低=2 中=3 高=5）")

    if expected == "不足" and not (mk.get("unknowns") or []):
        err("R5_UNKNOWN_MISSING", f"{tag} 证据不足但 unknowns 为空，必须写明待人工验证项")

    # --- score 必须等于整数公式结果（v1.3：容差 0，不符即 ERROR）
    # score = 6·demand_signal + 5·product_fit + 4·competition_entry
    #         + 3·feasibility + 2·evidence_sufficiency        理论区间 20—100
    if bd and isinstance(mk.get("score"), int) and set(SCORE_COEF) <= set(bd):
        calc = sum(bd[x] * c for x, c in SCORE_COEF.items())
        if calc != mk["score"]:
            err("R5_SCORE_MISMATCH",
                f"{tag} score={mk['score']}，按整数公式 6a+5b+4c+3d+2e 应为 {calc}"
                f"（容差 0；score 必须由后端代码算出，禁止模型直接输出）")
        if not 20 <= mk["score"] <= 100:
            err("R5_SCORE_RANGE",
                f"{tag} score={mk['score']} 超出理论区间 20—100（五维全为 1 时最低 20）")

    # --- facts 为对象数组，校验 evidence_index 下标合法性（v1.1 起）
    for j, ft in enumerate(mk.get("facts") or []):
        if not isinstance(ft, dict):
            err("R6_FACT_TYPE", f"{tag} facts[{j}] 应为 {{text, evidence_index}} 对象，实际 {type(ft).__name__}"
                                f"（v1.1 起 facts 不再是字符串数组）")
            continue
        text = (ft.get("text") or "").strip()
        idxs = ft.get("evidence_index")
        if not text:
            err("R6_FACT_EMPTY", f"{tag} facts[{j}].text 为空")
        if not isinstance(idxs, list) or not idxs:
            err("R6_FACT_NO_INDEX", f"{tag} facts[{j}] 的 evidence_index 缺失或为空，事实必须可追溯到来源")
            continue
        for ix in idxs:
            if not isinstance(ix, int) or isinstance(ix, bool):
                err("R6_INDEX_TYPE", f"{tag} facts[{j}].evidence_index 含非整数下标 {ix!r}")
            elif ix < 0 or ix >= len(ev):
                err("R6_INDEX_OOB",
                    f"{tag} facts[{j}].evidence_index={ix} 越界（evidence 共 {len(ev)} 条，合法范围 0-{len(ev)-1}）")
            elif not isinstance(ev[ix], dict) or ev[ix].get("grade") not in ("A", "B"):
                grade = ev[ix].get("grade") if isinstance(ev[ix], dict) else None
                err("R6_FACT_GRADE",
                    f"{tag} facts[{j}] 指向 evidence[{ix}]（等级 {grade!r}）；"
                    f"裁决三：事实只认 A/B 级来源，C 级/未知只能进推断或待验证")
        if NUM_CLAIM_PAT.search(text) and not ev:
            err("R6_NUM_NO_SOURCE", f"{tag} 事实含具体数字但没有任何来源: {text[:60]}")

    # 推断里出现无来源数字是最典型的幻觉形态：mock 下 WARN，真实两态下 ERROR
    # 注意只扫 inferences 与 facts，不扫 unknowns——"实际月销量与退货率"是在说这项没查到，
    # 不是给出数字，扫 unknowns 会稳定误报。
    for inf in mk.get("inferences") or []:
        if isinstance(inf, str) and NUM_CLAIM_PAT.search(inf):
            sev("R6_NUM_IN_INFERENCE", ds)(
                "R6_NUM_IN_INFERENCE",
                f"{tag} 推断中含具体数字，必须来自来源而非估算: {inf[:60]}")

    # --- 单条证据
    for j, e in enumerate(ev):
        if not (e.get("supports") or "").strip():
            warn("R7_NO_SUPPORTS", f"{tag} evidence[{j}] 未写 supports，报告页无法说明该来源支持什么结论")
        if e.get("grade") == "未知":
            warn("R7_GRADE_UNKNOWN", f"{tag} evidence[{j}] 等级为『未知』，不计入有效来源，需人工定级")
        d, ia = (e.get("date") or "").strip(), (e.get("indexed_at") or "").strip()
        if d and not DATE_PAT.match(d):
            err("R7_DATE_FORMAT", f"{tag} evidence[{j}].date={d!r} 不是 YYYY-MM-DD")
        if ia and not DATE_PAT.match(ia):
            err("R7_INDEXED_FORMAT", f"{tag} evidence[{j}].indexed_at={ia!r} 不是 YYYY-MM-DD")
        # v1.3 等级总表：日期字段填了 EditTime 一律 ERROR（两态皆然）
        if d and ia and d == ia:
            err("R7_DATE_EQ_INDEXED",
                f"{tag} evidence[{j}] 的 date 与 indexed_at 相同（{d}），"
                f"契约禁止用 EditTime 填 date；date 只能是来源自身的发布日期")


def check_data_source(res, label):
    """v1.3 新增必填 data_source 三态 + 配套必填字段 + 与 data_mode 的派生约束。"""
    ds = res.get("data_source")
    mode = res.get("data_mode")

    if ds is None:
        err("D0_NO_DATA_SOURCE",
            f"{label}缺少 data_source；v1.3 起为顶层必填，前端角标以它为准")
        # 没有 data_source 时按最严格的真实态校验，避免漏过编造来源
        return LIVE_SOURCE

    # 派生约束：data_mode=mock ⟺ data_source=builtin_mock
    if (mode == "mock") != (ds == MOCK_SOURCE):
        err("D1_MODE_BIND",
            f"{label}data_mode={mode!r} 与 data_source={ds!r} 不满足派生约束"
            f"（data_mode=mock ⟺ data_source=builtin_mock）")

    # 配套必填
    if ds == MOCK_SOURCE and not (res.get("mock_source") or "").strip():
        err("D2_NO_MOCK_SOURCE",
            f"{label}data_source=builtin_mock 时 mock_source 必填，如 goscout_mock_result.json@v1.3")
    if ds == SNAPSHOT_SOURCE:
        snap = (res.get("snapshot_collected_at") or "").strip()
        if not snap:
            err("D3_NO_SNAPSHOT_DATE",
                f"{label}data_source=cached_snapshot 时 snapshot_collected_at 必填，前端要展示采集日期")
        elif not DATE_PAT.match(snap):
            err("D4_SNAPSHOT_FORMAT",
                f"{label}snapshot_collected_at={snap!r} 不是 YYYY-MM-DD")

    # 互斥：非对应态不应携带另一态的配套字段，避免角标歧义
    if ds != MOCK_SOURCE and (res.get("mock_source") or "").strip():
        warn("D5_STRAY_MOCK_SOURCE",
             f"{label}data_source={ds!r} 却带了 mock_source，确认是否复制示例数据时残留")
    if ds != SNAPSHOT_SOURCE and (res.get("snapshot_collected_at") or "").strip():
        warn("D6_STRAY_SNAPSHOT_DATE",
             f"{label}data_source={ds!r} 却带了 snapshot_collected_at，确认是否该标为 cached_snapshot")
    return ds


def check_rules(res, raw_urls, label="", cases=False):
    """cases=True 用于 goscout_mock_strength_cases.json 这类"分支覆盖用例"文件：
    它按设计会放 4 个市场、1 条 action_plan、空 URL，不满足正式结果契约。
    此模式只校验市场级逻辑（证据判定 / 评分公式 / facts 下标），
    跳过整体终态规则，避免为了迁就用例而放松正式结果的校验。"""
    ds = check_data_source(res, label)
    # 角标与红线判断一律以 data_source 为准；data_mode 只是兼容字段
    is_mock = ds == MOCK_SOURCE
    stage = check_status(res, label)
    terminal = stage == TERMINAL_STAGE

    # R0 generated_at 可解析
    ts = res.get("generated_at", "")
    try:
        datetime.fromisoformat(ts.replace("Z", "+00:00"))
    except Exception:
        err("R0_TIME", f"{label}generated_at 不是可解析的 ISO8601: {ts!r}")

    # R1 URL 必须可点击；真实两态禁止占位域名
    for u in iter_urls(res):
        if not u.startswith(("http://", "https://")):
            err("R1_URL", f"{label}URL 不是 http(s) 可点击链接: {u!r}")
            continue
        host = u.split("/")[2].lower() if len(u.split("/")) > 2 else ""
        if any(p in host for p in PLACEHOLDER_HOSTS):
            sev("R1_PLACEHOLDER_URL", ds)(
                "R1_PLACEHOLDER_URL",
                f"{label}占位域名 URL: {u}（data_source={ds} 下视为编造来源）")

    # R2 真实两态禁止示例/占位文案
    # 只扫分析内容与证据，不扫 status：status.message/detail 是面向用户的提示文案，
    # 失败态引导"可查看示例报告"属于正当降级，不是把 mock 当真实结果。
    if not is_mock:
        scanned = {k: v for k, v in res.items()
                   if not k.startswith("_")
                   and k not in ("status", "disclaimer", "job_id",
                                 "data_source", "mock_source", "snapshot_collected_at")}
        blob = json.dumps(scanned, ensure_ascii=False)
        for w in MOCK_WORDS:
            if w.lower() in blob.lower():
                sev("R2_MOCK_TEXT", ds)(
                    "R2_MOCK_TEXT",
                    f"{label}data_source={ds} 的结果中出现示例/占位字样 {w!r}，不得当真实结果演示")

    # R3 密钥不进结果
    for m in SECRET_PAT.finditer(json.dumps(res, ensure_ascii=False)):
        token = m.group(0)
        if len(token) >= 32 and token.startswith("http"):
            continue
        warn("R3_SECRET", f"{label}疑似密钥/长凭据片段，请人工确认: {token[:12]}…（已截断）")

    # R4 URL 必须出现在原始检索返回中（防编造/拼接）
    if not is_mock and raw_urls is not None:
        for u in iter_urls(res):
            if u.strip() not in raw_urls:
                err("R4_UNTRACEABLE", f"{label}URL 未出现在任何原始检索返回中，无法溯源: {u}")

    markets = res.get("markets") or []
    plan = res.get("action_plan") or []

    # 分支覆盖用例：只校验市场级逻辑，不套用整体终态规则
    if cases:
        for i, mk in enumerate(markets):
            check_market(mk, i, label, ds)
        return

    # 非终态：markets / action_plan 允许为空，不按终态规则拦截
    if not terminal:
        if markets:
            warn("T1_NONTERMINAL_DATA",
                 f"{label}stage={stage!r} 非终态但 markets 有 {len(markets)} 项，确认是否该为空数组")
        for i, mk in enumerate(markets):
            check_market(mk, i, label, ds)
        return

    # 终态校验
    if len(markets) < 3:
        warn("T2_MARKET_COUNT",
             f"{label}stage=done 但只有 {len(markets)} 个候选市场，验收要求展示 3 个")
    for i, mk in enumerate(markets):
        check_market(mk, i, label, ds)

    if not 5 <= len(plan) <= 7:
        err("T3_PLAN_COUNT", f"{label}stage=done 时 action_plan 应为 5—7 条，实际 {len(plan)} 条")
    days = [a.get("day") for a in plan]
    if days and days != list(range(1, len(days) + 1)):
        warn("R9_DAY_SEQ", f"{label}action_plan 的 day 不是从 1 开始的连续序列: {days}")

    # R8 推荐市场必须在候选中
    rec = res.get("recommendation") or {}
    names = {m.get("country") for m in markets} | {m.get("country_zh") for m in markets}
    if (rec.get("country") or "").strip() and rec["country"] not in names:
        err("R8_REC_ORPHAN", f"{label}recommendation.country={rec['country']!r} 不在 markets 候选中")
    for nr in rec.get("not_recommended") or []:
        if nr.get("country") == rec.get("country"):
            err("R8_REC_CONFLICT", f"{label}{nr['country']} 同时出现在推荐与不推荐中")


# ---------------------------------------------------------------- 入口
def main(argv):
    if len(argv) < 2:
        print(__doc__)
        return 2
    result_path = argv[1]
    here = os.path.dirname(os.path.abspath(result_path))
    schema_path = os.path.join(here, "goscout_result.schema.json")
    raw_dir, states, cases, explicit_schema = None, False, False, False
    i = 2
    while i < len(argv):
        if argv[i] == "--raw" and i + 1 < len(argv):
            raw_dir = argv[i + 1]; i += 2
        elif argv[i] == "--schema" and i + 1 < len(argv):
            schema_path = argv[i + 1]; explicit_schema = True; i += 2
        elif argv[i] == "--states":
            states = True; i += 1
        elif argv[i] == "--cases":
            cases = True; i += 1
        else:
            print(f"未知参数: {argv[i]}"); return 2

    try:
        with open(result_path, encoding="utf-8") as f:
            doc = json.load(f)
    except Exception as e:
        print(f"[FATAL] 结果文件无法解析: {e}")
        return 2

    # 结果文件可能放在子目录（如 fixtures/real/），而契约 schema 只在 fixtures/
    # 根目录存一份。未显式指定 --schema 时向上逐级回溯，否则子目录里的结果会
    # 退化成「仅跑红线规则」，schema 字段校验形同虚设（NO_SCHEMA）。
    if not explicit_schema and not os.path.isfile(schema_path):
        d = here
        for _ in range(4):
            d = os.path.dirname(d)
            cand = os.path.join(d, "goscout_result.schema.json")
            if os.path.isfile(cand):
                schema_path = cand
                break

    schema = None
    if os.path.isfile(schema_path):
        with open(schema_path, encoding="utf-8") as f:
            schema = json.load(f)
        ver = re.search(r"v\d+\.\d+", schema.get("title", ""))
        print(f"契约: {os.path.basename(schema_path)} {ver.group(0) if ver else '(版本未标注)'}")
    else:
        warn("NO_SCHEMA", f"未找到契约文件 {schema_path}，仅执行红线规则")

    raw_urls = collect_raw_urls(raw_dir)
    if raw_dir and raw_urls is None:
        warn("NO_RAW", f"原始返回目录不存在: {raw_dir}，跳过 URL 溯源校验")

    # 分支覆盖用例文件自动识别：忘记加 --cases 时不产生误导性 ERROR。
    # 判定要求同时满足"自带用例标记"和"结构上确实不是正式结果"，
    # 避免把真正违规的正式结果当用例放过。
    if not states and not cases and isinstance(doc, dict):
        marker = next((k for k in ("_purpose", "_kind") if k in doc), None)
        n_mk = len(doc.get("markets") or [])
        n_plan = len(doc.get("action_plan") or [])
        struct_not_formal = n_mk > 3 or (doc.get("markets") and n_plan < 5)
        if marker and struct_not_formal:
            cases = True
            print(f"[自动识别] 检测到分支覆盖用例文件（标记字段 {marker}，"
                  f"{n_mk} 个市场 / {n_plan} 条行动计划），已按用例模式校验；"
                  f"如需按正式结果严格校验，请去掉该标记字段。")

    if states:
        keys = [k for k in doc if not k.startswith("_")]
        print(f"=== 多响应样例校验: {os.path.basename(result_path)}（{len(keys)} 个样例）===")
        for k in keys:
            lab = f"[{k}] "
            if schema:
                check_schema(doc[k], schema, f"${k}")
            check_rules(doc[k], raw_urls, lab)
    else:
        if schema and not cases:
            check_schema(doc, schema)
        check_rules(doc, raw_urls, cases=cases)
        extra = ""
        if doc.get("data_source") == SNAPSHOT_SOURCE:
            extra = f", 快照采集于 {doc.get('snapshot_collected_at')}"
        elif doc.get("data_source") == MOCK_SOURCE:
            extra = f", 出处 {doc.get('mock_source')}"
        print(f"=== GoScout 结果校验: {os.path.basename(result_path)} "
              f"(data_source={doc.get('data_source')}{extra}, "
              f"stage={(doc.get('status') or {}).get('stage')}) ===")

    for line in ERRORS + WARNS:
        print(line)
    print(f"--- 结论: {len(ERRORS)} 个 ERROR, {len(WARNS)} 个 WARN -> "
          f"{'不可用于演示' if ERRORS else '可交付'}")
    return 1 if ERRORS else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))

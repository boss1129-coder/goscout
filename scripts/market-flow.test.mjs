import assert from 'node:assert/strict';
import http from 'node:http';
import { Readable } from 'node:stream';
import { setTimeout as wait } from 'node:timers/promises';
import test from 'node:test';
import { validateResult } from '../engine4/contract/validateResult.js';
import { renderReport } from '../dist/ui/report.js';
import { renderHome } from '../dist/ui/pages.js';

test('analysis API preserves explicit scope and gives the one-point leader a concrete pilot', async t => {
  const originalFetch = globalThis.fetch;
  const originalListen = http.Server.prototype.listen;
  const oldSecret = process.env.ZHIHU_ACCESS_SECRET;
  const outboundQueries = [];
  let rankingCalls = 0;
  let supplementCalls = 0;
  let supplementPhase = 'off';
  let server;
  process.env.ZHIHU_ACCESS_SECRET = 'offline-test';
  http.Server.prototype.listen = function () {
    server = this;
    return this;
  };
  globalThis.fetch = async (request, options) => {
    const url = new URL(request);
    if (url.hostname !== 'developer.zhihu.com') return new Response('{}', { status: 404 });
    if (url.pathname === '/v1/chat/completions') {
      const prompt = JSON.parse(options.body).messages.at(-1).content;
      if (prompt.startsWith('按评分缺口补查')) {
        supplementCalls++;
        const markets = JSON.parse(prompt.split('\n候选：').at(-1));
        return Response.json({ choices: [{ message: { content: JSON.stringify({ markets: markets.map(m => {
          const row = m.sources.find(e => e.title.startsWith('Secondary'));
          return { country: m.country, ratings: row ? {
            [row.title.includes('survey') ? 'demand_signal' : 'product_fit']: {
              level: 5, evidence_index: [row.index], source_quote: row.title, product_quote: '手压萃取',
            },
          } : {} };
        }) }) } }] });
      }
      if (prompt.includes('评分缺口测试')) {
        return Response.json({ choices: [{ message: { content: JSON.stringify({
          markets: [{ country: 'United States', ratings: {} }],
        }) } }] });
      }
      if (prompt.startsWith('候选市场的匹配分相同')) {
        rankingCalls++;
        return Response.json({ choices: [{ message: { content: JSON.stringify({
          ranking: ['Japan','Brazil','United States'], reason:'优先核对试卖渠道与用户反馈',
        }) } }] });
      }
      if (prompt.includes('三市场同分测试')) {
        return Response.json({ choices: [{ message: { content: JSON.stringify({
          markets: ['Japan','Brazil','United States'].map(country => ({country, ratings:{}})),
        }) } }] });
      }
      const ratings = levels => Object.fromEntries(
        ['demand_signal', 'product_fit', 'competition_entry', 'feasibility'].map((key, i) =>
          [key, { level: levels[i], evidence_index: [[1], [0], [0], [2]][i],
            source_quote: ['Buyer survey', 'Comparable product', 'Comparable product', 'Safety regulation'][i],
            product_quote: i === 1 ? '手压萃取' : undefined }]),
      );
      const included = {
        markets: [
          { country: 'Germany', ratings: ratings([4, 4, 4, 4]), facts: [{ text:'模拟事实', evidence_index:[0] }] },
          { country: 'United States', ratings: ratings([5, 3, 4, 4]), facts: [{ text:'模拟事实', evidence_index:[0] }] },
        ],
        recommendation: { country: 'United States', confidence: '高' },
        localized_copy: { title: 'A single market only' },
      };
      return Response.json({ choices: [{ message: { content: JSON.stringify(included) } }] });
    }
    const query = url.searchParams.get('Query') || '';
    outboundQueries.push(query);
    if (supplementPhase !== 'off' && query.includes('manual espresso maker') && !query.includes('portable manual coffee maker')) {
      const research = /(?:ownership|review|survey)/i.test(query);
      const row = supplementPhase === 'first' && research
        ? ['Secondary survey United States', 'https://reuters.com/us/secondary-survey']
        : supplementPhase === 'manual' && !research
          ? ['Secondary comparable product', 'https://rei.com/product/item456']
          : undefined;
      return Response.json({ Code: 0, Data: { Items: row ? [{ Title: row[0], Url: row[1], ContentText: row[0] }] : [] } });
    }
    const german = /Germany|Kaffee/i.test(query);
    const country = german ? 'Germany' : 'United States';
    const rows = [
      ['Comparable product', 'https://' + (german ? 'otto.de' : 'walmart.com') + '/product/item123'],
      ['Buyer survey ' + country, 'https://reuters.com/' + (german ? 'de' : 'us') + '/survey'],
      ['Safety regulation', 'https://' + (german ? 'destatis.de' : 'data.gov') + '/rule'],
      ['Community discussion', 'https://zhuanlan.zhihu.com/p/123'],
    ];
    return Response.json({ Code: 0, Data: { Items: rows.map(([Title, Url]) => ({
      Title, Url, ContentText: Title + ' measured market evidence for a coffee device',
    })) } });
  };
  t.after(async () => {
    globalThis.fetch = originalFetch;
    http.Server.prototype.listen = originalListen;
    if (oldSecret === undefined) delete process.env.ZHIHU_ACCESS_SECRET;
    else process.env.ZHIHU_ACCESS_SECRET = oldSecret;
  });
  await import('../server.mjs');
  http.Server.prototype.listen = originalListen;
  function callApi(url, body) {
    const request = Readable.from(body ? [Buffer.from(JSON.stringify(body))] : []);
    Object.assign(request, { url, method: body ? 'POST' : 'GET', headers: {}, socket: { remoteAddress: '127.0.0.1' } });
    return new Promise(resolve => {
      let status;
      const headers = {};
      server.emit('request', request, {
        setHeader(name, value) { headers[name] = value; },
        writeHead(code, fields) { status = code; Object.assign(headers, fields); return this; },
        end(data) { resolve({status, headers, data: JSON.parse(data)}); },
      });
    });
  }
  const started = await callApi('/api/analyze', {
    name:'便携式咖啡器具', description:'手压萃取', price:'199 CNY', considered_markets:['DE','US'],
  });
  assert.equal(started.status, 200);
  const { job_id } = started.data;
  let result, contract;
  for (let i = 0; i < 600; i++) {
    const response = await callApi('/api/analyze/' + job_id);
    result = response.data;
    contract = response.headers['X-Contract'];
    if (['done','failed'].includes(result.status.stage)) break;
    await wait(100);
  }
  assert.equal(result.status.stage, 'done', JSON.stringify(result.status));
  assert.equal(contract, 'report', JSON.stringify(validateResult(result)));
  assert.ok(result.markets.every(m => m.evidence_rule === 'scored_coverage_v2' && m.evidence_strength === '高'));
  assert.ok(result.markets.every(m => m.evidence.some(source => source.site === 'zhuanlan.zhihu.com' && source.grade === 'C')));
  assert.ok(result.markets.every(m => m.score_evidence.product_fit.reason.includes('手压萃取')));
  assert.deepEqual(result.markets.map(m => m.country), ['United States','Germany']);
  assert.equal(result.markets[0].score - result.markets[1].score, 1);
  assert.equal(result.recommendation.decision, 'clear');
  assert.equal(result.recommendation.country, 'United States');
  assert.equal(result.recommendation.selection_mode, 'explicit');
  assert.ok(result.action_plan[0].task.includes('美国'));
  assert.equal(result.action_plan.length, 7);
  assert.ok(outboundQueries.some(query => query.includes('Kaffeezubereiter')));
  assert.ok(!outboundQueries.some(query => /Japan|キャンプ/.test(query)));
  const validated = validateResult(result);
  assert.equal(validated.kind, 'report');
  assert.ok(!validated.warnings.some(w => w.code === 'STRENGTH_RULE_MISMATCH'));
  const page = renderReport(validated.data);
  assert.match(page, /优先验证市场/);
  assert.match(page, /团队指定市场/);
  assert.match(page, /href="#ev-0-0"/);
  assert.match(page, /viz__row--best/);
  assert.doesNotMatch(page, /暂缓推荐|暂不单推/);
  assert.equal((renderHome().match(/<input[^>]*name="consideredMarkets"/g) || []).length, 3);
  const tiedStart = await callApi('/api/analyze', {
    name:'三市场同分测试', description:'便携式旅行收纳包', considered_markets:['US','巴西','JP'],
  });
  let tied;
  for (let i = 0; i < 700; i++) {
    tied = (await callApi('/api/analyze/' + tiedStart.data.job_id)).data;
    if (['done','failed'].includes(tied.status.stage)) break;
    await wait(100);
  }
  assert.equal(tied.status.stage,'done');
  assert.equal(rankingCalls,1);
  assert.ok(outboundQueries.some(query => query.includes('Brazil') && query.includes('site:.br')));
  assert.ok(tied.markets.every(m => typeof m.score === 'number' && m.score > 0),
    '各市场应有有效分数: ' + JSON.stringify(tied.markets.map(m => [m.country, m.score])));
  assert.equal(tied.markets.length, 3);
  assert.equal(tied.markets[0].score, Math.max(...tied.markets.map(m => m.score)),
    '第一名的分数应为最高分');
  /**
   * 1207 修订：估值上限由 4 收紧到 3 后，三市场精确同分（触发 AI 复评）变成小概率事件。
   * 同分复评仍是保留的兜底机制（见 decideRecommendation），但不再作为本用例的必经路径。
   * 这里改为「若发生同分，必须走复评；若未同分，按分数排序即可」。
   */
  const scores = tied.markets.map(m => m.score);
  const isTie = scores.filter(s => s === scores[0]).length > 1;
  if (isTie) {
    assert.ok(tied.recommendation.reason.includes('复评') || tied.recommendation.reason.includes('并列'),
      '同分时必须走 AI 复评：' + tied.recommendation.reason);
  } else {
    assert.equal(tied.recommendation.country, tied.markets[0].country, '非同分时推荐第一名的市场');
  }

  supplementPhase = 'first';
  const low = await callApi('/api/analyze', {
    name:'评分缺口测试', description:'便携式咖啡器具，手压萃取', considered_markets:['US'],
  });
  let lowReport;
  for (let i = 0; i < 700; i++) {
    lowReport = (await callApi('/api/analyze/' + low.data.job_id)).data;
    if (['done','failed'].includes(lowReport.status.stage)) break;
    await wait(100);
  }
  assert.equal(lowReport.status.stage, 'done');
  assert.ok(lowReport.markets[0].score_evidence.demand_signal, '自动补查的需求引用应参与评分');
  assert.equal(lowReport.markets[0].evidence_strength, '低');
  const before = lowReport.markets[0].score;
  const beforeCheck = validateResult(lowReport);
  assert.equal(beforeCheck.kind, 'report');
  assert.match(renderReport(beforeCheck.data), /已有引用 1\/4/);
  assert.match(renderReport(beforeCheck.data), /补查并更新评分/);

  supplementPhase = 'manual';
  const refreshUrl = '/api/analyze/' + low.data.job_id + '/supplement';
  const [refresh, concurrent] = await Promise.all([
    callApi(refreshUrl, {country:'US'}), callApi(refreshUrl, {country:'US'}),
  ]);
  assert.equal(concurrent.status, 409);
  assert.equal(refresh.status, 200, JSON.stringify(refresh.data));
  assert.equal(refresh.data.updated, true);
  const updated = (await callApi('/api/analyze/' + low.data.job_id)).data;
  assert.deepEqual(updated, refresh.data.report);
  assert.equal(updated.markets[0].evidence_strength, '中');
  assert.ok(updated.markets[0].score > before);
  assert.ok(updated.markets[0].score_evidence.product_fit);
  assert.equal(validateResult(updated).kind, 'report');
  assert.equal(supplementCalls, 2);
  const probe = await callApi('/api/search?q=coffee&count=2');
  assert.equal(probe.status, 200);
  assert.equal(probe.data.query, 'coffee');
  supplementPhase = 'empty';
  const repeat = await callApi(refreshUrl, {country:'US'});
  assert.equal(repeat.data.updated, false);
  assert.deepEqual((await callApi('/api/analyze/' + low.data.job_id)).data, updated);

});



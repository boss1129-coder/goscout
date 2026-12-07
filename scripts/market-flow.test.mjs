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
  for (let i = 0; i < 100; i++) {
    const response = await callApi('/api/analyze/' + job_id);
    result = response.data;
    contract = response.headers['X-Contract'];
    if (['done','failed'].includes(result.status.stage)) break;
    await wait(100);
  }
  assert.equal(result.status.stage, 'done', JSON.stringify(result.status));
  assert.equal(contract, 'report', JSON.stringify(validateResult(result)));
  assert.ok(result.markets.every(m => m.evidence_rule === 'scored_coverage' && m.evidence_strength === '高'));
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
    name:'三市场同分测试', description:'便携式咖啡器具，手压萃取', considered_markets:['US','巴西','JP'],
  });
  let tied;
  for (let i = 0; i < 160; i++) {
    tied = (await callApi('/api/analyze/' + tiedStart.data.job_id)).data;
    if (['done','failed'].includes(tied.status.stage)) break;
    await wait(100);
  }
  assert.equal(tied.status.stage,'done');
  assert.equal(rankingCalls,1);
  assert.ok(outboundQueries.some(query => query.includes('Brazil') && query.includes('site:.br')));
  assert.deepEqual(tied.markets.map(m => [m.country,m.score]), [['Japan',56],['Brazil',56],['United States',56]]);
  assert.match(tied.recommendation.reason,/AI 复评顺序为 日本 → 巴西 → 美国/);
  assert.equal(tied.recommendation.country,'Japan');
  assert.deepEqual(tied.markets.map(m => m.tie_break_tenths), [2,1,0]);
  const rankedReport = validateResult(tied);
  assert.equal(rankedReport.kind,'report');
  const rankedHtml = renderReport(rankedReport.data);
  for (const count of ['56.2','56.1','56.0']) assert.ok(rankedHtml.includes('>' + count + '</span>'));
  assert.ok(rankedHtml.includes('同分复评 +0.2'));

});



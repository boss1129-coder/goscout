import test from 'node:test';
import assert from 'node:assert/strict';
import { deriveCoverageStrength } from '../engine4/contract/evidenceCoverage.js';
import { pickMarkets, describeProduct, scoreMarket, decideRecommendation, compareCoverage, applyComparativeEstimates, validateTieRanking, applyRankAdjustment } from '../market-analysis.mjs';

const coffee = {name: '便携式咖啡器具', description: '无需插电，手压萃取', price: '199 CNY'};
const pet = {name: 'PawPure 360', description: '宠物便携洗爪杯', price: '14.99 USD'};
const codes = (result) => result.markets.map(m => m.key);

test('explicit scope, default comparison and opt-in product screening', () => {
  assert.deepEqual(codes(pickMarkets({...coffee, considered_markets: ['FR']})), ['法国']);
  assert.deepEqual(codes(pickMarkets({...coffee,considered_markets:['巴西','Vietnam','United Arab Emirates']})),['巴西','越南','阿拉伯联合酋长国']);
  assert.deepEqual(codes(pickMarkets(coffee)), ['美国', '德国', '日本']);
  assert.equal(pickMarkets({...coffee, auto_markets: true}).mode, 'automatic');
  assert.notDeepEqual(codes(pickMarkets({...coffee, auto_markets: true})), codes(pickMarkets({...pet, auto_markets: true})));
  assert.deepEqual(codes(pickMarkets({...coffee, considered_markets: ['英国'], auto_markets: true})).slice(0, 1), ['英国']);
  assert.equal(pickMarkets({name:'未知产品', auto_markets:true}).mode, 'default');
  assert.match(describeProduct(coffee).terms.de, /Kaffee/);
});

test('direct market citations and form provenance are required for scoring', () => {
  const evidence = [
    {grade:'A', title:'Shop listing', url:'https://example.jp/item', market_scope:'local', usage:'retail', snippet:'Magnetic charger at ¥3500'},
    {grade:'A', title:'Safety rules', url:'https://example.gov/rule', market_scope:'local', usage:'regulatory', snippet:'Safety lab testing is required'},
    {grade:'B', title:'Buyer survey', url:'https://study.jp/data', market_scope:'local', usage:'research', snippet:'Buyer survey and recent orders'},
  ];
  const rating = (level,index,quote,product_quote) => ({level,evidence_index:[index],source_quote:quote,product_quote});
  const result = scoreMarket({
    demand_signal:rating(5,0,'Magnetic charger'),
    product_fit:rating(4,0,'Magnetic charger','25W'),
    competition_entry:rating(3,1,'Safety lab testing'),
    feasibility:rating(3,1,'Safety lab testing'),
  }, evidence, {name:'SnapGo Air',description:'旅行用磁吸充电宝'});
  assert.deepEqual(result.unknown,['demand_signal','product_fit','competition_entry']);
  assert.equal(result.breakdown.feasibility,3);
  const estimates = scoreMarket({demand_signal:{estimate_level:4}, product_fit:{estimate_level:2}}, [], {description:'武夷岩茶'});
  // 1207 修订：无证据支撑的估值上限由 4 收紧到 3，避免「没证据也能拿高分」
  assert.equal(estimates.breakdown.demand_signal,3);
  assert.equal(estimates.breakdown.product_fit,2);
  assert.equal(estimates.breakdown.feasibility,3);
  assert.deepEqual(estimates.basis,{});
  assert.match(describeProduct({name:'武夷山大红袍'}).terms.ja, /大紅袍/);
  const valid = scoreMarket({
    product_fit:rating(4,0,'Magnetic charger','磁吸充电宝'),
    demand_signal:rating(3,2,'Buyer survey'),
  }, evidence, {name:'SnapGo Air',description:'旅行用磁吸充电宝'});
  assert.equal(valid.breakdown.product_fit,4);
  assert.deepEqual(valid.basis.product_fit.evidence_index,[0]);
  assert.match(valid.basis.product_fit.reason,/表单.*磁吸充电宝.*对标.*Magnetic charger/);
});

test('multiple uncited links and a single publisher cannot give full evidence credit', () => {
  const rows = Array.from({length:10}, (_,i) => ({grade:'A',title:'Example',url:'https://news.example.jp/'+i,market_scope:'local',usage:'research'}));
  const every = Object.fromEntries(['demand_signal','product_fit','competition_entry','feasibility'].map((key,i)=>[key,{reason:'Quote',evidence_index:[i]}]));
  assert.equal(deriveCoverageStrength(rows, {}),'不足');
  assert.equal(deriveCoverageStrength(rows, {demand_signal: every.demand_signal}),'低');
  assert.equal(deriveCoverageStrength(rows, {demand_signal: every.demand_signal, product_fit: every.product_fit}),'中');
  assert.equal(deriveCoverageStrength(rows, every),'中');
  assert.equal(deriveCoverageStrength(rows, every, 'scored_coverage'),'低');
  rows[1].url='https://retail.example.jp/item';
  rows[1].publisher='second.jp';
  rows[2].url='https://third.jp/stat';
  rows[2].publisher='third.jp';
  rows[0].publisher='example.jp';
  rows[3].publisher='example.jp';
  assert.equal(deriveCoverageStrength(rows, every),'高');
  assert.equal(deriveCoverageStrength(rows.map(row => ({...row, market_scope:'unknown'})), every),'中');
});
test('every report chooses one pilot market and provides a concrete action', () => {
  const market = (country, score, unknown = []) => ({country, country_zh:country, score, score_unknown:unknown, score_evidence:{
    demand_signal:{evidence_index:[0], reason:'存在同类商品需求线索'},
    product_fit:{evidence_index:[1], reason:'有同类商品可做价格对标'}
  }});
  for (const markets of [
    [market('US',73), market('DE',72)],
    [market('DE',75), market('US',74)],
    [market('US',68), market('JP',31,['demand_signal','product_fit'])],
    [market('JP',68,['demand_signal','product_fit'])],
  ]) {
    const rec = decideRecommendation(markets);
    assert.equal(rec.decision,'clear');
    assert.equal(rec.country, markets[0].country);
    assert.match(rec.reason, /先/);
    assert.doesNotMatch(rec.reason, /有同类商品可做价格对标/);
    assert.doesNotMatch(rec.reason, /暂缓|暂不|证据不足/);
  }
  const noCitations = {...market('SG',20), score_evidence:{}, score_unknown:['demand_signal','product_fit']};
  const fallback = decideRecommendation([noCitations]);
  assert.equal(fallback.country,'SG');
  assert.match(fallback.reason, /3 款同类商品/);
});

test('compare low-evidence ties without turning estimates into verified scores', () => {
  const source = { title:'Local tea shop listings', snippet:'Three retail packages', market_scope:'local', usage:'retail', publisher:'shop.jp' };
  const estimates = scoreMarket({}, [], {}, {demand_signal:4, product_fit:2});
  // 1207 修订：无证据支撑的估值上限由 4 收紧到 3
  assert.equal(estimates.breakdown.demand_signal,3);
  assert.equal(estimates.breakdown.product_fit,2);
  const empty = {country:'Singapore',score:50,score_evidence:{},evidence:[]};
  const japan = {country:'Japan',score:50,score_evidence:{},score_unknown:['product_fit'],score_breakdown:{product_fit:3,feasibility:4},evidence:[source]};
  assert.ok(compareCoverage(japan,empty)<0);
  assert.match(decideRecommendation([japan,empty]).reason,/匹配分并列.*本地对标/);
  applyComparativeEstimates(japan,{
    product_fit:{level:4,evidence_index:0,source_quote:'Local tea shop'},
    feasibility:{level:2,evidence_index:0,source_quote:'Another listing'},
  });
  assert.equal(japan.score_breakdown.product_fit,4);
  assert.equal(japan.score_breakdown.feasibility,4);
  assert.deepEqual(japan.score_evidence,{});
});

test('three-way ranking requires a permutation and changes the recommendation without changing scores', () => {
  const markets = ['Japan','Singapore','United States'].map(country => ({country,score:50}));
  const ranked = validateTieRanking(markets,{ranking:['新加坡','美国','日本'],reason:'优先核对可接触渠道'});
  assert.deepEqual(ranked.ranking.map(m=>m.country),['Singapore','United States','Japan']);
  const rec = decideRecommendation(ranked.ranking,ranked);
  assert.equal(rec.country,'Singapore');
  assert.match(rec.reason,/AI 复评顺序为 Singapore → United States → Japan/);
  assert.deepEqual(markets.map(m=>m.score),[50,50,50]);
  assert.equal(validateTieRanking(markets,{ranking:['日本','日本','美国'],reason:'重复'}),undefined);
  assert.equal(validateTieRanking(markets,{ranking:['日本','德国','美国'],reason:'多出候选'}),undefined);
});

test('bonus is sub-point for pair ties and at 100 stays on scale', () => {
  const pair = [{country:'Japan',score:49},{country:'Germany',score:49}];
  assert.ok(validateTieRanking(pair,{ranking:['Germany','Japan'],reason:'渠道对标'}));
  applyRankAdjustment(pair);
  assert.deepEqual(pair.map(m => m.tie_break_tenths), [1,0]);
  const perfect = [0,1,2].map(() => ({score:100}));
  applyRankAdjustment(perfect);
  assert.deepEqual(perfect.map(m => m.score + m.tie_break_tenths / 10), [100,99.9,99.8]);
});

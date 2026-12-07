// ISO 3166-1 alpha-2. Only codes in this list are accepted as region names.
const codes = 'AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW'.split(' ');
const english = new Intl.DisplayNames(['en'], { type: 'region' });
const chinese = new Intl.DisplayNames(['zh-CN'], { type: 'region' });
const traditional = new Intl.DisplayNames(['zh-TW'], { type: 'region' });

export function normalizeMarketName(value: unknown): string {
  return typeof value === 'string' ? value.normalize('NFKC').trim().toLowerCase().replace(/[.\s-]+/g, '') : '';
}

const markets = new Map<string, { code: string; country: string; zh: string }>();
for (const code of codes) {
  const country = english.of(code) ?? code;
  const zh = chinese.of(code) ?? code;
  for (const value of [code, country, zh, traditional.of(code)]) {
    const key = normalizeMarketName(value);
    if (key) markets.set(key, { code, country, zh });
  }
}
for (const [alias, code] of Object.entries({
  UK: 'GB', 美国: 'US', USA: 'US', 英国: 'GB', UAE: 'AE', 阿联酋: 'AE', 阿拉伯联合酋长国: 'AE',
  越南: 'VN', 'Viet Nam': 'VN', SouthKorea: 'KR', 韩国: 'KR', 南韩: 'KR', 德国: 'DE',
  澳洲: 'AU', 俄罗斯: 'RU', 土耳其: 'TR', Turkey: 'TR', CzechRepublic: 'CZ', 捷克共和国: 'CZ',
  南非: 'ZA', 印度尼西亚: 'ID', 印尼: 'ID', 沙特: 'SA', 沙特阿拉伯: 'SA', 纽西兰: 'NZ',
})) {
  const target = markets.get(normalizeMarketName(code));
  if (target) markets.set(normalizeMarketName(alias), target);
}

export const marketSuffixes = codes.map(code => '.' + code.toLowerCase()).concat('.uk');
export function lookupMarketName(value: unknown) {
  return markets.get(normalizeMarketName(typeof value === 'string' ? value.trim().replace(/站$/, '') : value));
}

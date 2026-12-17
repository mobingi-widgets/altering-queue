// slots.js - how many works each facility's queue holds (pure). No command says it: a facility of level n holds n + 1
// (2 - 8, the client's table 2026-12-17), and get_alterable_items (free) refuses a work the facility's level is too low
// for (insufficient_facility_level) - the lowest level refused is one over the facility's. A queue that is full answers
// queue_full for its works: full, it holds just what is in it.
'use strict';

// facility -> work -> the facility level it needs; a name with two works (대량 가공, other materials) has both, in the
// connector's order. A work not here (a game update) is left out.
const NEEDS = {
  '금속 가공 시설': {
    '철괴(광석)': 1, '철괴(철 광석)': 1, '철괴': 7, '강철괴': [1, 7], '합금강괴': 2, '타르': 2, '특수강괴': 3, '은합금괴': [4, 6], '운철괴': [5, 7], '백금강괴': 6, '흑철강괴': 7,
  },
  '목재 가공 시설': {
    '목재': [1, 7], '목재+': [1, 7], '상급 목재': 2, '상급 목재+': 3, '부드러운 목재': 3, '단단한 목재': 3, '최상급 목재': [4, 6], '최상급 목재+': [5, 7], '구름결 막대': 5, '특급 목재': 6, '특급 목재+': 7,
  },
  '옷감 가공 시설': {
    '옷감': [1, 7], '옷감+': [1, 7], '상급 옷감': 2, '두꺼운 옷감': 2, '상급 옷감+': 3, '최상급 옷감': [4, 6], '최상급 옷감+': [5, 7], '특급 옷감': 6, '특급 옷감+': 7, '실크': [1, 7], '상급 실크': 2, '최상급 실크': 4, '특급 실크': 6, '식물 섬유': 3, '밧줄': 3, '튼튼한 밧줄': 4,
  },
  '가죽 가공 시설': {
    '가죽': [1, 7], '가죽+': [1, 7], '상급 가죽': 2, '상급 가죽+': 3, '최상급 가죽': [4, 6], '최상급 가죽+': [5, 7], '특급 가죽': 6, '특급 가죽+': 7,
  },
  '약품 가공 시설': {
    '새록 버섯 진액': 1, '튼튼 버섯 가루': 1, '튼튼 버섯 진액': 1, '광휘의 결정(유령 반딧불이)': 1, '새록 버섯 포자': 2, '튼튼 버섯 포자': 2, '쑥쑥 버섯 포자': 2, '쑥쑥 버섯 진액': 2, '흑연 막대': 2, '불꽃의 결정(석양나비)': 2, '아교': 2, '숨숨꽃 가루': 3, '깔끔 버섯 포자': 3, '깔끔 버섯 진액': 3, '얼음의 결정(흰얼음풍뎅이)': 3, '마력 기폭제': 3, '봉인된 분노의 파편': 3, '봉인된 망각의 파편': 3, '봉인된 야성의 파편': 3, '생채기꽃 가루': 4, '증폭 버섯 포자': 4, '증폭 버섯 진액': 4, '전기의 결정(낙엽나방)': 4, '진정초 가루': 5, '솔솔 버섯 포자': 5, '솔솔 버섯 진액': 5, '봉인의 결정(황혼잠자리)': 5, '환영 가루': 5, '끈적 풀 가루': 6, '산뜻 버섯 포자': 6, '산뜻 버섯 진액': 6, '광휘의 결정(달무늬 사슴벌레)': 6, '겹겹 버섯 포자': 7, '겹겹 버섯 진액': 7, '불꽃의 결정(잿불 하늘소)': 7,
  },
  '식재료 가공 시설': {
    '마요네즈': 1, '밀가루': 2, '치즈': 2, '면': 3, '생크림': 3, '물에 불린 콩': 4, '두부': 4, '두유': 4, '숙성된 커다란 고기': 4, '물에 불린 쌀': 5, '밥': 5, '말린 찻잎': 5, '발효된 찻잎': 5, '헤이즐넛 오일': 6, '오트밀': 6, '물에 불린 보리': 7, '보리밥': 7, '요거트': 7,
  },
};
const TOP = 7;

// rows: get_alterable_items' items; works: model.readWorks' of the same moment -> { facility: slots } (only those known)
function slotsOf(rows, works) {
  const nth = new Map();
  const reasons = new Map(rows.map((row) => {
    const n = nth.get(row.DisplayName) ?? 0;
    nth.set(row.DisplayName, n + 1);
    return [`${row.DisplayName}|${n}`, row.Alterable ? 'ok' : row.Reason];
  }));
  const out = {};
  for (const [facility, needs] of Object.entries(NEEDS)) {
    const told = Object.entries(needs).flatMap(([name, levels]) => [levels].flat().map((level, i) => [level, reasons.get(`${name}|${i}`)]))
      .filter(([, reason]) => reason);
    const low = told.filter(([, reason]) => reason === 'insufficient_facility_level').map(([level]) => level);
    const held = works.filter((w) => w.facility === facility).length;
    if (low.length) out[facility] = Math.min(...low);                 // level = the lowest refused - 1, slots = level + 1
    else if (told.some(([, reason]) => reason === 'queue_full')) { if (held) out[facility] = held; }
    else if (told.some(([level]) => level === TOP)) out[facility] = TOP + 1;
  }
  return out;
}

module.exports = { slotsOf, NEEDS };

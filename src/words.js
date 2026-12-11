// words.js - what the overlay says for a failed read or collect (approved wording, 12-11 first mockup). The toast:
// "{시설}에서 받지 못했습니다 · {refusal}".
'use strict';

// a connector failure (connector.js statuses) -> one line (the broken plug's tooltip, a collect's toast)
function connector(error) {
  switch (error?.status) {
    case 'off': return error.reason === 'game_off' ? '게임이 꺼져 있습니다.' : '게임 설정에서 MM AI 에이전트 활성화를 켜 주세요.';
    case 'noexe': return 'AI 커넥터를 찾지 못했습니다 · ☰ → 커넥터 위치 지정…';
    case 'blocked': return '게임에 AI 에이전트 확인 창이 떠 있습니다.';
    default: return 'AI 커넥터 응답이 없습니다.';
  }
}

// the game said nothing is finished there although get_altering_works did (a known mismatch - it catches up)
const notYet = (code) => ['no_completed_work', 'no_completed_work_at_facility', 'not_completed_yet'].includes(code);

// complete_altering_work's refusal code -> why
function refusal(code) {
  if (code === 'not_in_field') return '집 안에서는 받을 수 없습니다';
  if (code === 'blocked') return '게임 화면에 열린 창이 있습니다';
  if (notYet(code)) return '게임에서 아직 완료로 보지 않습니다 · 잠시 뒤 다시 눌러 주세요';
  return `게임이 거절했습니다 (${code})`;
}

module.exports = { connector, refusal, notYet };

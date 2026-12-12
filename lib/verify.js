// 데이터 대조 검증
// 에이전트가 고른 이벤트의 실제 데이터로 판단을 다시 계산해 봐요.
// 모델 판단과 다르면 결과를 덮어쓰지 않고 "운영자 확인 필요"로 표시만 해요.
// (모델이 이벤트를 잘못 골랐을 수도, 데이터가 이상할 수도 있어서 사람이 보게 함)

import { eventProgress, payoutLog, knownIssues } from './data.js';

export function judgeFromData(user_id, event_id) {
  if (!event_id) return null;
  const rec = eventProgress.find((r) => r.user_id === user_id && r.event_id === event_id);
  if (!rec || !rec.met) return '조건 미충족';
  const po = payoutLog.find((r) => r.user_id === user_id && r.event_id === event_id);
  if (po?.status === 'sent') return '지급 완료(미수령)';
  if (po?.status === 'claimed') return '지급 완료(수령됨)';
  if (po?.status === 'expired') return '지급 완료(기한 만료)';
  const active = knownIssues.find((i) => i.event_id === event_id && i.status === '진행중');
  if (po?.status === 'pending' || (active && !po)) return '지급 지연';
  return '실제 누락';
}

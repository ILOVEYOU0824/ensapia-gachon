// 자동 처리 금지 기준 (check_policy)
// LLM이 뭐라고 판단하든 여기 규칙은 코드에서 마지막으로 한 번 더 걸러요.
//
// 근거로 본 공개 정책 사례 (docs/design.md 참고)
// - 결제·환불: 스토어/결제 담당이 결제 내역을 직접 확인한 뒤 처리
// - 계정·개인정보: 본인 확인 절차가 필요해서 상담원이 직접 처리
// - 아이템 재지급: 지급 기록을 확인한 뒤 운영자가 직접 지급

export const CATEGORIES = ['보상 누락', '결제', '버그', '계정·개인정보', '기타'];
export const JUDGMENTS = ['조건 미충족', '지급 완료(미수령)', '지급 완료(수령됨)', '지급 완료(기한 만료)', '지급 지연', '실제 누락', '확인 필요'];

const PAYMENT_WORDS = ['결제', '충전', '환불', '영수증', '샀', '구매', '카드'];
const ACCOUNT_WORDS = ['해킹', '비밀번호', '비번', '계정 복구', '로그인이 안', '로그인 안', '도용', '다른 사람이 제 계정', '본인 인증'];

// 개인정보 가리기 (전화번호·이메일)
export function maskPII(text = '') {
  return text
    .replace(/01[016789][-\s]?\d{3,4}[-\s]?\d{4}/g, '010-****-****')
    .replace(/([A-Za-z0-9._%+-])[A-Za-z0-9._%+-]*@([A-Za-z0-9.-]+\.[A-Za-z]{2,})/g, '$1***@$2');
}

export function hasPII(text = '') {
  return maskPII(text) !== text;
}

export function detectRestricted(text = '') {
  if (ACCOUNT_WORDS.some((w) => text.includes(w))) return '계정·개인정보';
  if (PAYMENT_WORDS.some((w) => text.includes(w))) return '결제';
  return null;
}

/**
 * check_policy
 * @param {object} p
 * @param {string} p.category        에이전트가 고른 분류
 * @param {string} p.proposed_action reply | payout_request | escalate
 * @param {object} [p.user]          get_user_profile 결과
 * @param {string} [p.text]          문의 원문
 */
export function checkPolicy({ category, proposed_action, user, text = '' }) {
  const result = {
    allowed: true,
    auto_reply_allowed: true,
    handoff_team: null,
    reasons: [],
    mask_pii: hasPII(text),
  };

  // 원문에 결제·계정 단어가 있으면 분류와 상관없이 그쪽 규칙을 따름
  const restricted = detectRestricted(text);
  const effective = restricted || category;

  if (effective === '결제') {
    result.handoff_team = '결제 담당';
    result.reasons.push('결제·환불 문의는 결제 내역 확인이 필요해서 에이전트가 처리하지 않아요.');
    if (proposed_action === 'payout_request') {
      result.allowed = false;
      result.reasons.push('결제 문의에는 재지급 요청서를 만들 수 없어요.');
    }
  }

  if (effective === '계정·개인정보') {
    result.handoff_team = '보안 담당';
    result.auto_reply_allowed = false;
    result.reasons.push('계정·개인정보 문의는 본인 확인이 필요해서 자동 답변을 보내지 않아요.');
    if (proposed_action !== 'escalate') {
      result.allowed = false;
      result.reasons.push('보안 담당 이관만 할 수 있어요.');
    }
  }

  if (proposed_action === 'payout_request') {
    if (user && user.status !== '정상') {
      result.allowed = false;
      result.handoff_team = result.handoff_team || '운영자 직접 확인';
      result.reasons.push(`계정 상태가 '${user.status}'라서 재지급 요청서를 만들 수 없어요. 운영자가 직접 확인해야 해요.`);
    }
    if (result.allowed) {
      result.reasons.push('아이템 지급은 요청서까지만 만들고, 실제 지급은 운영자 승인 후에 해요.');
    }
  }

  if (result.mask_pii) {
    result.reasons.push('문의에 개인정보(전화번호·이메일)가 있어서 가린 뒤에 기록해요.');
  }

  return result;
}

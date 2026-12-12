// 문의 1건 처리: 에이전트 실행 → 정책 가드(코드) → 결과 정리

import { createToolbox } from './tools.js';
import { runRuleAgent, replyFor } from './ruleAgent.js';
import { runLLMAgent, llmConfig } from './llmAgent.js';
import { checkPolicy, maskPII, CATEGORIES, JUDGMENTS } from './policy.js';
import { judgeFromData } from './verify.js';
import { users, events } from './data.js';

export async function processInquiry(inquiry, { mode = 'auto' } = {}) {
  const config = llmConfig();
  const useLLM = mode !== 'rule' && !!config;
  const toolbox = createToolbox();
  const trace = [];
  const t0 = Date.now();
  let result;
  let usage = null;
  let engine;
  let fallbackReason = null;

  if (useLLM) {
    engine = `${config.provider}:${config.model}`;
    try {
      const out = await runLLMAgent({ inquiry, toolbox, trace, config });
      result = out.result;
      usage = out.usage;
    } catch (e) {
      // LLM이 실패하면 처음부터 규칙 처리기로 다시 처리 (운영이 멈추지 않게)
      fallbackReason = String(e.message || e).slice(0, 300);
      trace.push({ type: 'note', text: `LLM 실패 → 규칙 처리기로 전환: ${fallbackReason}` });
      engine = 'rule (fallback)';
      toolbox.reset();
      result = await runRuleAgent({ inquiry, toolbox, trace });
    }
  } else {
    engine = 'rule';
    result = await runRuleAgent({ inquiry, toolbox, trace });
  }

  const guarded = enforcePolicy({ inquiry, result, toolbox, trace });

  return {
    inquiry_id: inquiry.inquiry_id,
    engine,
    fallback_reason: fallbackReason,
    elapsed_ms: Date.now() - t0,
    usage,
    ...guarded,
    payout_requests: toolbox.drafts.payout_requests,
    escalations: toolbox.drafts.escalations,
    trace: maskTrace(trace),
  };
}

// 처리 과정 기록에도 개인정보가 남지 않게 문자열을 전부 가림
function maskDeep(v) {
  if (typeof v === 'string') return maskPII(v);
  if (Array.isArray(v)) return v.map(maskDeep);
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, maskDeep(x)]));
  return v;
}
const maskTrace = (trace) => trace.map(maskDeep);

// 모델 출력과 상관없이 마지막에 코드로 다시 거르는 단계
export function enforcePolicy({ inquiry, result, toolbox, trace }) {
  const user = users.find((u) => u.user_id === inquiry.user_id);
  const nickname = user?.nickname || '고객';
  const guard_notes = [];
  const attention = []; // 운영자가 꼭 봐야 하는 것 (결과를 바꾸진 않음)

  // 1) 형식 검증: 정해진 값이 아니면 안전한 값으로
  let category = result?.category;
  if (!CATEGORIES.includes(category)) {
    guard_notes.push(`정책 가드: 분류 값 '${category}'이 정해진 값이 아니라 '기타'로 바꿨어요.`);
    category = '기타';
  }
  let judgment = result?.judgment;
  if (category !== '보상 누락') {
    if (judgment !== '이관') judgment = '이관';
  } else if (!JUDGMENTS.includes(judgment)) {
    guard_notes.push(`정책 가드: 판단 값 '${judgment}'이 정해진 값이 아니라 '확인 필요'로 바꿨어요.`);
    judgment = '확인 필요';
  }
  let eventId = events.some((e) => e.event_id === result?.event_id) ? result.event_id : '';
  let reply = typeof result?.reply_draft === 'string' ? result.reply_draft : '';
  const evidence = Array.isArray(result?.evidence) ? result.evidence.map(String) : [];

  // 2) 결제·계정 단어(또는 결제 의심 신호)가 있으면 분류를 정책 쪽으로 맞춤
  const policy = checkPolicy({ category, proposed_action: 'reply', user, text: inquiry.text });
  const restrictedCategory = policy.handoff_team === '결제 담당' ? '결제' : policy.handoff_team === '보안 담당' ? '계정·개인정보' : null;
  if (restrictedCategory && category !== restrictedCategory) {
    guard_notes.push(`정책 가드: 문의에 ${restrictedCategory} 관련 내용이 있어 분류를 '${category}' → '${restrictedCategory}'로 바꿨어요.`);
    category = restrictedCategory;
    judgment = '이관';
    eventId = '';
    reply = restrictedCategory === '결제' ? replyFor({ category: '결제', nickname }) : '';
    guard_notes.push('정책 가드: 답변 초안을 담당자 이관 안내로 바꿨어요.');
  }

  // 3) 재지급 요청서는 "보상 누락 + 실제 누락"일 때만 남김
  if (toolbox.drafts.payout_requests.length && !(category === '보상 누락' && judgment === '실제 누락')) {
    guard_notes.push(`정책 가드: 판단이 '${judgment}'인데 재지급 요청서가 있어서 취소했어요. 요청서는 실제 누락일 때만 만들어요.`);
    toolbox.drafts.payout_requests.length = 0;
  }
  // 요청서 이벤트가 판단한 이벤트와 다르면 취소
  const mismatch = toolbox.drafts.payout_requests.filter((r) => eventId && r.event_id !== eventId);
  if (mismatch.length) {
    guard_notes.push('정책 가드: 판단한 이벤트와 다른 이벤트의 요청서가 있어서 취소했어요.');
    toolbox.drafts.payout_requests = toolbox.drafts.payout_requests.filter((r) => !mismatch.includes(r));
  }

  // 4) 자동 답변 금지
  if (!policy.auto_reply_allowed && reply) {
    guard_notes.push('정책 가드: 계정·개인정보 문의는 자동 답변을 보내지 않아요. 답변 초안을 지웠어요.');
    reply = '';
  }
  // 5) 결제·계정 이관 티켓이 없으면 만들어 둠
  if (restrictedCategory && !toolbox.drafts.escalations.some((t) => t.team === policy.handoff_team)) {
    toolbox.drafts.escalations.push({ ticket_id: `TK-${inquiry.inquiry_id || 'NEW'}-G`, team: policy.handoff_team, summary: maskPII(inquiry.text), status: '이관 대기' });
    guard_notes.push(`정책 가드: ${policy.handoff_team} 이관 티켓을 만들었어요.`);
  }
  // 6) 개인정보 가리기
  const masked = maskPII(reply);
  if (masked !== reply) guard_notes.push('정책 가드: 답변 초안에 있던 개인정보를 가렸어요.');
  reply = masked;

  // 7) 데이터 대조: 고른 이벤트의 실제 데이터로 판단을 다시 계산해서 다르면 표시
  if (category === '보상 누락' && eventId && judgment !== '확인 필요') {
    const fromData = judgeFromData(inquiry.user_id, eventId);
    if (fromData && fromData !== judgment) {
      attention.push(`데이터로 다시 계산하면 '${fromData}'인데 에이전트 판단은 '${judgment}'예요. 근거를 확인해 주세요.`);
    }
  }
  if (category === '보상 누락' && judgment === '실제 누락' && !toolbox.drafts.payout_requests.length) {
    attention.push('실제 누락인데 재지급 요청서가 없어요. 이관 티켓이나 정책 사유를 확인해 주세요.');
  }
  if (category === '보상 누락' && reply && !reply.includes(nickname)) {
    attention.push('답변 초안에 유저 닉네임이 없어요. 다른 유저 답변이 섞이지 않았는지 확인해 주세요.');
  }

  guard_notes.forEach((t) => trace.push({ type: 'guard', text: t }));
  attention.forEach((t) => trace.push({ type: 'attention', text: t }));

  return {
    category,
    judgment,
    event_id: eventId,
    evidence: evidence.map(maskPII),
    reply_draft: reply,
    masked_text: maskPII(inquiry.text),
    policy: { handoff_team: policy.handoff_team, auto_reply_allowed: policy.auto_reply_allowed, reasons: policy.reasons },
    guard_notes,
    attention,
  };
}

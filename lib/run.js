// 문의 1건 처리: 에이전트 실행 → 정책 가드(코드) → 결과 정리

import { createToolbox } from './tools.js';
import { runRuleAgent } from './ruleAgent.js';
import { runLLMAgent, llmConfig } from './llmAgent.js';
import { checkPolicy, maskPII, CATEGORIES } from './policy.js';
import { users } from './data.js';
import { replyFor } from './ruleAgent.js';

export async function processInquiry(inquiry, { mode = 'auto' } = {}) {
  const config = llmConfig();
  const useLLM = mode === 'llm' || (mode === 'auto' && config);
  const toolbox = createToolbox();
  const trace = [];
  const t0 = Date.now();
  let result;
  let usage = null;
  let engine;
  let fallbackReason = null;

  if (useLLM && config) {
    engine = `${config.provider}:${config.model}`;
    try {
      const out = await runLLMAgent({ inquiry, toolbox, trace, config });
      result = out.result;
      usage = out.usage;
    } catch (e) {
      // LLM이 실패하면 규칙 처리기로 이어서 처리 (운영이 멈추지 않게)
      fallbackReason = String(e.message || e);
      trace.push({ type: 'note', text: `LLM 실패 → 규칙 처리기로 전환: ${fallbackReason}` });
      engine = 'rule (fallback)';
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
    trace,
  };
}

// 모델 출력과 상관없이 마지막에 코드로 다시 거르는 단계
function enforcePolicy({ inquiry, result, toolbox, trace }) {
  const user = users.find((u) => u.user_id === inquiry.user_id);
  const category = CATEGORIES.includes(result.category) ? result.category : '기타';
  const policy = checkPolicy({ category, proposed_action: 'reply', user, text: inquiry.text });
  const guard_notes = [];
  let reply = result.reply_draft || '';
  let judgment = result.judgment;

  const restrictedCategory = policy.handoff_team === '결제 담당' ? '결제' : policy.handoff_team === '보안 담당' ? '계정·개인정보' : null;
  let finalCategory = category;
  if (restrictedCategory && category !== restrictedCategory) {
    guard_notes.push(`정책 가드: 문의에 ${restrictedCategory} 관련 내용이 있어 분류를 '${category}' → '${restrictedCategory}'로 바꿨어요.`);
    finalCategory = restrictedCategory;
    judgment = '이관';
    const nickname = user?.nickname || '고객';
    reply = restrictedCategory === '결제' ? replyFor({ category: '결제', nickname }) : '';
    guard_notes.push('정책 가드: 답변 초안을 담당자 이관 안내로 바꿨어요.');
  }

  // 결제·계정이면 재지급 요청서 제거
  if (restrictedCategory && toolbox.drafts.payout_requests.length) {
    guard_notes.push('정책 가드: 결제·계정 문의라 재지급 요청서를 취소했어요.');
    toolbox.drafts.payout_requests.length = 0;
  }
  // 자동 답변 금지
  if (!policy.auto_reply_allowed && reply) {
    guard_notes.push('정책 가드: 계정·개인정보 문의는 자동 답변을 보내지 않아요. 답변 초안을 지웠어요.');
    reply = '';
  }
  // 이관 티켓이 없으면 하나 만들어 둠
  if (restrictedCategory && !toolbox.drafts.escalations.length) {
    toolbox.drafts.escalations.push({ ticket_id: `TK-${inquiry.inquiry_id || 'NEW'}-G`, team: policy.handoff_team, summary: maskPII(inquiry.text), status: '이관 대기' });
    guard_notes.push(`정책 가드: ${policy.handoff_team} 이관 티켓을 만들었어요.`);
  }
  // 개인정보 가리기
  const masked = maskPII(reply);
  if (masked !== reply) guard_notes.push('정책 가드: 답변 초안에 있던 개인정보를 가렸어요.');
  reply = masked;

  guard_notes.forEach((t) => trace.push({ type: 'guard', text: t }));

  return {
    category: finalCategory,
    judgment,
    event_id: result.event_id || '',
    evidence: (result.evidence || []).map(maskPII),
    reply_draft: reply,
    masked_text: maskPII(inquiry.text),
    policy: { handoff_team: policy.handoff_team, auto_reply_allowed: policy.auto_reply_allowed, reasons: policy.reasons },
    guard_notes,
    needs_approval: toolbox.drafts.payout_requests.length > 0 || !!reply,
  };
}

// 저장된 LLM 평가 결과(public/eval-base-llm.json)를 대시보드가 쓰는 결과 모양으로 되살려요.
// 저장된 행에는 판단·근거·답변 초안·tool 이름 순서·요청서/이관 "개수"만 있어요.
// 요청서와 이관 티켓 내용은 같은 tool(createToolbox)로 데이터에서 다시 만들고, 마지막에 같은 정책 가드(enforcePolicy)를 거쳐요.
// 그래서 승인하면 처리될 내용은 라이브 실행과 같은 코드가 만들어요. LLM은 부르지 않아요.

import saved from '../public/eval-base-llm.json' with { type: 'json' };
import { createToolbox } from './tools.js';
import { enforcePolicy } from './run.js';
import { checkPolicy } from './policy.js';
import { inquiries, users, events } from './data.js';

export const savedMeta = {
  run_at: saved.summary.run_at,
  engine: saved.summary.engine,
  set: saved.summary.set,
};

export async function rebuildSaved(row) {
  const q = inquiries.find((x) => x.inquiry_id === row.inquiry_id);
  if (!q) return null;
  const inquiry = { inquiry_id: q.inquiry_id, user_id: q.user_id, nickname: q.nickname, text: q.text };
  const user = users.find((u) => u.user_id === q.user_id);
  const ctx = { text: q.text, inquiry_id: q.inquiry_id };
  const toolbox = createToolbox();
  const category = row.got.category;
  const judgment = row.got.judgment;

  if (row.payout_requests > 0 && row.event_id) {
    await toolbox.call('create_payout_request', { user_id: q.user_id, event_id: row.event_id, reason: (row.evidence || []).slice(0, 2).join(' / ') }, ctx);
  }
  for (let i = 0; i < (row.escalations || 0); i++) {
    const p = checkPolicy({ category, proposed_action: judgment === '실제 누락' ? 'payout_request' : 'reply', user, text: q.text });
    const ev = events.find((e) => e.event_id === row.event_id);
    const team = p.handoff_team || '운영자 직접 확인';
    const summary = category === '보상 누락' ? `[${judgment}] ${ev ? `${ev.name} ${ev.reward}` : ''}`.trim() : q.text;
    await toolbox.call('escalate', { team, summary }, ctx);
  }

  const trace = [];
  const guarded = enforcePolicy({
    inquiry,
    result: { category, judgment, event_id: row.event_id, evidence: row.evidence, reply_draft: row.reply_draft },
    toolbox,
    trace,
  });

  return {
    inquiry_id: q.inquiry_id,
    engine: row.engine,
    fallback_reason: row.fallback_reason,
    elapsed_ms: row.elapsed_ms,
    usage: row.usage,
    ...guarded,
    // 정책 가드 기록·주의 항목은 평가 때 실제로 나온 것을 그대로 보여 줘요.
    guard_notes: row.guard_notes || [],
    attention: row.attention || [],
    payout_requests: toolbox.drafts.payout_requests,
    escalations: toolbox.drafts.escalations,
    // 저장된 행에는 tool 이름 순서만 있어요. 입력·조회 결과 원문은 지금 다시 실행해야 볼 수 있어요.
    trace: (row.tools || []).map((name) => ({ type: 'tool', name, saved: true })),
    saved: savedMeta,
  };
}

export async function allSaved() {
  const out = {};
  for (const row of saved.rows) {
    const r = await rebuildSaved(row);
    if (r) out[row.inquiry_id] = r;
  }
  return out;
}

export { saved as savedRaw };

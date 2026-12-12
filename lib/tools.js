// 에이전트가 쓰는 tool 9개
// 조회 tool은 읽기만 하고, 쓰기 tool(요청서·이관)은 "초안"만 만들어요.
// 실제 지급·답변 발송은 운영자가 대시보드에서 승인해야 일어나요.

import { users, events, eventProgress, payoutLog, knownIssues, payments, NOW } from './data.js';
import { checkPolicy, maskPII } from './policy.js';

export const toolSpecs = [
  {
    name: 'get_user_profile',
    description: '유저 기본 정보(닉네임, 계정 상태, 가입일)를 조회해요.',
    input_schema: { type: 'object', properties: { user_id: { type: 'string' } }, required: ['user_id'] },
  },
  {
    name: 'find_event',
    description: '문의에 나온 단어로 이벤트를 찾아요. 이벤트 이름, 보상 아이템, 참여 조건, 기간, 지급 방식을 돌려줘요. keyword를 비우면 진행 중인 이벤트 전체를 돌려줘요.',
    input_schema: { type: 'object', properties: { keyword: { type: 'string' } }, required: [] },
  },
  {
    name: 'get_event_progress',
    description: '유저의 이벤트 진행도와 조건 달성 여부를 조회해요. event_id를 비우면 그 유저가 참여한 이벤트 전부를 돌려줘요.',
    input_schema: { type: 'object', properties: { user_id: { type: 'string' }, event_id: { type: 'string' } }, required: ['user_id'] },
  },
  {
    name: 'get_payout_log',
    description: '보상 지급 기록을 조회해요. status: sent(우편함 발송, 아직 안 받음) / claimed(유저가 이미 수령) / expired(수령 기한이 지나 우편함에서 삭제) / pending(지급 대기열) / failed(발송 실패). 기록이 없으면 지급 시도 자체가 없었던 거예요.',
    input_schema: { type: 'object', properties: { user_id: { type: 'string' }, event_id: { type: 'string' } }, required: ['user_id'] },
  },
  {
    name: 'get_known_issues',
    description: '이벤트에 공지된 지급 지연·장애 이슈를 조회해요. status가 진행중인 것만 지금 영향이 있어요.',
    input_schema: { type: 'object', properties: { event_id: { type: 'string' } }, required: ['event_id'] },
  },
  {
    name: 'get_payment_history',
    description: '유저 결제 내역을 조회해요. 결제 문의를 담당자에게 넘길 때 요약용으로만 써요.',
    input_schema: { type: 'object', properties: { user_id: { type: 'string' } }, required: ['user_id'] },
  },
  {
    name: 'check_policy',
    description: '자동 처리 금지 기준(결제 / 개인정보·계정 / 아이템 지급)을 코드 규칙으로 확인해요. 답변 초안·요청서·이관 전에 꼭 호출해야 해요.',
    input_schema: {
      type: 'object',
      properties: {
        user_id: { type: 'string' },
        category: { type: 'string', enum: ['보상 누락', '결제', '버그', '계정·개인정보', '기타'] },
        proposed_action: { type: 'string', enum: ['reply', 'payout_request', 'escalate'] },
      },
      required: ['user_id', 'category', 'proposed_action'],
    },
  },
  {
    name: 'create_payout_request',
    description: '실제 누락일 때만 재지급 요청서 초안을 만들어요. 운영자 승인 전에는 지급되지 않아요. check_policy에서 막히면 만들어지지 않아요.',
    input_schema: {
      type: 'object',
      properties: { user_id: { type: 'string' }, event_id: { type: 'string' }, reason: { type: 'string' } },
      required: ['user_id', 'event_id', 'reason'],
    },
  },
  {
    name: 'escalate',
    description: '담당자에게 넘기는 이관 티켓 초안을 만들어요. team: 결제 담당 / 보안 담당 / 개발(버그) / 운영자 직접 확인',
    input_schema: {
      type: 'object',
      properties: { team: { type: 'string' }, summary: { type: 'string' } },
      required: ['team', 'summary'],
    },
  },
];

// 마지막에 결과를 제출하는 tool (LLM 모드에서만 사용)
export const submitSpec = {
  name: 'submit_result',
  description: '조사를 마치고 최종 결과를 제출해요. 반드시 마지막에 한 번 호출해요.',
  input_schema: {
    type: 'object',
    properties: {
      category: { type: 'string', enum: ['보상 누락', '결제', '버그', '계정·개인정보', '기타'] },
      judgment: {
        type: 'string',
        enum: ['조건 미충족', '지급 완료(미수령)', '지급 완료(수령됨)', '지급 완료(기한 만료)', '지급 지연', '실제 누락', '확인 필요', '이관'],
        description: '원인 판단. "이관"은 보상 누락이 아닌 분류(결제·버그·계정·개인정보·기타)에서만 써요. 보상 누락이면 escalate로 넘겼더라도 원인 값(예: 지급 완료(기한 만료), 실제 누락)을 써요.',
      },
      event_id: { type: 'string', description: '판단한 이벤트 (모르면 빈 문자열)' },
      evidence: { type: 'array', items: { type: 'string' }, description: '판단 근거. tool 결과에서 확인한 사실만 짧게' },
      reply_draft: { type: 'string', description: '유저에게 보낼 답변 초안 (자동 답변 금지면 빈 문자열)' },
    },
    required: ['category', 'judgment', 'evidence', 'reply_draft'],
  },
};

const findUser = (id) => users.find((u) => u.user_id === id);

export function createToolbox() {
  // 이번 실행에서 만든 초안들
  let drafts = { payout_requests: [], escalations: [], policy_checks: [] };

  const impl = {
    get_user_profile({ user_id }) {
      const u = findUser(user_id);
      if (!u) return { error: '유저를 찾을 수 없어요.' };
      return u;
    },
    find_event({ keyword = '' }) {
      const k = keyword.trim();
      const list = !k
        ? events
        : events.filter((e) => e.name.includes(k) || k.includes(e.name) || e.aliases.some((a) => k.includes(a) || a.includes(k)) || e.reward.includes(k));
      return {
        now: NOW,
        events: list.map(({ aliases, ...e }) => e),
      };
    },
    get_event_progress({ user_id, event_id }) {
      const rows = eventProgress.filter((r) => r.user_id === user_id && (!event_id || r.event_id === event_id));
      if (!rows.length) return { records: [], note: '참여 기록이 없어요.' };
      return { records: rows };
    },
    get_payout_log({ user_id, event_id }) {
      const rows = payoutLog.filter((r) => r.user_id === user_id && (!event_id || r.event_id === event_id));
      if (!rows.length) return { records: [], note: '지급 기록이 없어요. (지급 시도 자체가 없었음)' };
      return { records: rows };
    },
    get_known_issues({ event_id }) {
      return { issues: knownIssues.filter((i) => i.event_id === event_id) };
    },
    get_payment_history({ user_id }) {
      return { records: payments.filter((p) => p.user_id === user_id) };
    },
    check_policy({ user_id, category, proposed_action }, ctx) {
      const r = checkPolicy({ category, proposed_action, user: findUser(user_id), text: ctx?.text || '' });
      drafts.policy_checks.push({ proposed_action, ...r });
      return r;
    },
    create_payout_request({ user_id, event_id, reason }, ctx) {
      const policy = checkPolicy({ category: '보상 누락', proposed_action: 'payout_request', user: findUser(user_id), text: ctx?.text || '' });
      if (!policy.allowed) return { created: false, blocked_by_policy: policy.reasons };
      const ev = events.find((e) => e.event_id === event_id);
      if (!ev) return { created: false, error: '이벤트를 찾을 수 없어요.' };
      const progress = eventProgress.find((r) => r.user_id === user_id && r.event_id === event_id);
      if (!progress?.met) return { created: false, error: '조건을 달성하지 않은 유저라 요청서를 만들 수 없어요.' };
      const already = payoutLog.find((r) => r.user_id === user_id && r.event_id === event_id && ['sent', 'claimed', 'expired', 'pending'].includes(r.status));
      if (already) return { created: false, error: `이미 지급 기록이 있어요 (${already.status}). 중복 지급이 될 수 있어서 요청서를 만들지 않아요.${already.status === 'expired' ? ' 기한 만료 건은 운영자가 escalate로 판단해요.' : ''}` };
      const req = {
        request_id: `RQ-${user_id}-${event_id}`,
        user_id,
        event_id,
        item: ev.reward,
        reason: maskPII(reason),
        status: '승인 대기',
      };
      drafts.payout_requests.push(req);
      return { created: true, request: req, note: '운영자 승인 전에는 지급되지 않아요.' };
    },
    escalate({ team, summary }, ctx) {
      const t = { ticket_id: `TK-${ctx?.inquiry_id || 'NEW'}-${drafts.escalations.length + 1}`, team, summary: maskPII(summary), status: '이관 대기' };
      drafts.escalations.push(t);
      return { created: true, ticket: t };
    },
  };

  return {
    drafts,
    reset() {
      drafts.payout_requests = [];
      drafts.escalations = [];
      drafts.policy_checks = [];
    },
    async call(name, input, ctx) {
      const fn = impl[name];
      if (!fn) return { error: `없는 tool이에요: ${name}` };
      try {
        return fn(input || {}, ctx);
      } catch (e) {
        return { error: String(e.message || e) };
      }
    },
  };
}

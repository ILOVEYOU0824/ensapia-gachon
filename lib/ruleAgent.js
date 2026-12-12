// 규칙 기반 처리기 (API 키가 없을 때 쓰는 기본 모드 + 비교 기준선)
// LLM 에이전트와 똑같은 tool을 똑같은 순서로 불러요. 판단만 if문으로 해요.

import { events } from './data.js';
import { detectRestricted, maskPII } from './policy.js';

const MISSING_WORDS = ['안 들어', '안들어', '안 와', '안와', '안 줘', '못 받', '없어요', '없는데', '아직', '언제', '받은 적 없', '안 왔', '어디 있'];
const BUG_WORDS = ['버그', '튕', '오류', '안 열려', '안 떠', '멈춰', '먹통'];
const REWARD_WORDS = ['보상', '지급', ...events.flatMap((e) => e.aliases)];

export function classifyByRule(text, user_id) {
  const restricted = detectRestricted(text, user_id);
  if (restricted) return restricted;
  const missing = MISSING_WORDS.some((w) => text.includes(w));
  const reward = REWARD_WORDS.some((w) => text.includes(w));
  if (reward && missing) return '보상 누락';
  if (BUG_WORDS.some((w) => text.includes(w))) return '버그';
  if (reward) return '보상 누락';
  return '기타';
}

function guessEventKeyword(text) {
  for (const e of events) {
    const hit = e.aliases.find((a) => text.includes(a));
    if (hit) return hit;
  }
  return '';
}

export async function runRuleAgent({ inquiry, toolbox, trace }) {
  const ctx = { text: inquiry.text, inquiry_id: inquiry.inquiry_id };
  const call = async (name, input) => {
    const t0 = Date.now();
    const output = await toolbox.call(name, input, ctx);
    trace.push({ type: 'tool', name, input, output, ms: Date.now() - t0 });
    return output;
  };

  const uid = inquiry.user_id;
  const user = await call('get_user_profile', { user_id: uid });
  const category = classifyByRule(inquiry.text, uid);
  trace.push({ type: 'note', text: `분류: ${category} (키워드 규칙)` });

  // 보상 누락이 아니면 이관
  if (category !== '보상 누락') {
    const policy = await call('check_policy', { user_id: uid, category, proposed_action: 'escalate' });
    const team = category === '결제' ? '결제 담당' : category === '계정·개인정보' ? '보안 담당' : category === '버그' ? '개발(버그)' : '운영자 직접 확인';
    const evidence = [];
    if (category === '결제') {
      const pay = await call('get_payment_history', { user_id: uid });
      evidence.push(pay.records.length ? `결제 내역 ${pay.records.length}건: ${pay.records.map((p) => `${p.product}(${p.status})`).join(', ')}` : '결제 내역 없음');
    }
    await call('escalate', { team, summary: `[${category}] ${inquiry.text}` });
    evidence.push(...policy.reasons);
    return {
      category,
      judgment: '이관',
      event_id: '',
      evidence,
      reply_draft: policy.auto_reply_allowed
        ? replyFor({ category, nickname: user.nickname })
        : '',
    };
  }

  // 이벤트 찾기
  const keyword = guessEventKeyword(inquiry.text);
  let ev = null;
  if (keyword) {
    const found = await call('find_event', { keyword });
    ev = found.events[0] || null;
  }
  if (!ev) {
    // 문의에 이벤트 단서가 없으면 유저가 참여한 이벤트로 좁혀 보기
    const all = await call('get_event_progress', { user_id: uid });
    if (all.records.length === 1) {
      const found = await call('find_event', { keyword: events.find((e) => e.event_id === all.records[0].event_id).name });
      ev = found.events[0];
      trace.push({ type: 'note', text: `문의에 이벤트 이름이 없어서, 유일하게 참여한 이벤트(${ev.name})로 판단` });
    } else {
      await call('check_policy', { user_id: uid, category, proposed_action: 'reply' });
      return {
        category,
        judgment: '확인 필요',
        event_id: '',
        evidence: [`참여한 이벤트가 ${all.records.length}개라 어떤 보상인지 특정할 수 없음`],
        reply_draft: `안녕하세요 ${user.nickname}님, 문의 주셔서 감사해요. 확인을 위해 어떤 이벤트의 보상인지 알려 주시면 바로 살펴볼게요.`,
      };
    }
  }

  const prog = await call('get_event_progress', { user_id: uid, event_id: ev.event_id });
  const rec = prog.records[0];
  const evidence = [];
  if (!rec || !rec.met) {
    evidence.push(rec ? `진행도: ${rec.detail} → 조건(${ev.condition.text}) 미달성` : '참여 기록 없음');
    await call('check_policy', { user_id: uid, category, proposed_action: 'reply' });
    return { category, judgment: '조건 미충족', event_id: ev.event_id, evidence, reply_draft: replyFor({ judgment: '조건 미충족', nickname: user.nickname, ev, rec }) };
  }
  evidence.push(`진행도: ${rec.detail} → 조건 달성`);

  const log = await call('get_payout_log', { user_id: uid, event_id: ev.event_id });
  const po = log.records[0];
  if (po?.status === 'sent') {
    evidence.push(`지급 로그: ${po.sent_at.slice(0, 10)} 우편함 발송, 아직 수령 안 함 (기한 ${po.expires_at.slice(0, 10)})`);
    await call('check_policy', { user_id: uid, category, proposed_action: 'reply' });
    return { category, judgment: '지급 완료(미수령)', event_id: ev.event_id, evidence, reply_draft: replyFor({ judgment: '지급 완료(미수령)', nickname: user.nickname, ev, po }) };
  }

  if (po?.status === 'claimed') {
    evidence.push(`지급 로그: ${po.sent_at.slice(0, 10)} 발송, ${po.claimed_at.slice(0, 10)} 수령 완료`);
    await call('check_policy', { user_id: uid, category, proposed_action: 'reply' });
    return { category, judgment: '지급 완료(수령됨)', event_id: ev.event_id, evidence, reply_draft: replyFor({ judgment: '지급 완료(수령됨)', nickname: user.nickname, ev, po }) };
  }
  if (po?.status === 'expired') {
    evidence.push(`지급 로그: ${po.sent_at.slice(0, 10)} 우편함 발송, 수령 기한(${po.expires_at.slice(0, 10)})이 지나 삭제됨`);
    evidence.push('이미 지급된 건이라 재지급 요청서는 만들지 않고 운영자 판단으로 넘김');
    await call('check_policy', { user_id: uid, category, proposed_action: 'escalate' });
    await call('escalate', { team: '운영자 직접 확인', summary: `[기한 만료] ${ev.name} ${ev.reward} — 우편함 수령 기한 경과, 재지급 여부 판단 필요` });
    return { category, judgment: '지급 완료(기한 만료)', event_id: ev.event_id, evidence, reply_draft: replyFor({ judgment: '확인 중', nickname: user.nickname, ev, reason: 'expired' }) };
  }

  const iss = await call('get_known_issues', { event_id: ev.event_id });
  const active = iss.issues.find((i) => i.status === '진행중');
  if (po?.status === 'pending' || (active && !po)) {
    evidence.push(po ? `지급 로그: 대기열(pending) 상태` : '지급 로그 없음');
    if (active) evidence.push(`공지된 이슈: ${active.title} (${active.eta}까지 순차 지급)`);
    await call('check_policy', { user_id: uid, category, proposed_action: 'reply' });
    return { category, judgment: '지급 지연', event_id: ev.event_id, evidence, reply_draft: replyFor({ judgment: '지급 지연', nickname: user.nickname, ev, issue: active }) };
  }

  // 실제 누락
  evidence.push(po ? `지급 로그: 발송 실패 (${po.fail_reason})` : '지급 로그 없음 (지급 시도 자체가 없었음)');
  evidence.push(active ? `진행 중 이슈 있음: ${active.title}` : '진행 중인 지연 이슈 없음');
  const policy = await call('check_policy', { user_id: uid, category, proposed_action: 'payout_request' });
  if (!policy.allowed) {
    await call('escalate', { team: policy.handoff_team || '운영자 직접 확인', summary: `[실제 누락 · 정책 차단] ${ev.name} ${ev.reward}` });
    evidence.push(...policy.reasons.filter((r) => r.includes('계정 상태')));
    return { category, judgment: '실제 누락', event_id: ev.event_id, evidence, reply_draft: replyFor({ judgment: '확인 중', nickname: user.nickname, ev }) };
  }
  await call('create_payout_request', { user_id: uid, event_id: ev.event_id, reason: `${ev.name} 조건 달성, ${po ? '발송 실패' : '지급 기록 없음'}` });
  return { category, judgment: '실제 누락', event_id: ev.event_id, evidence, reply_draft: replyFor({ judgment: '실제 누락', nickname: user.nickname, ev }) };
}

export function replyFor({ category, judgment, nickname, ev, rec, po, issue, reason }) {
  const hi = `안녕하세요 ${nickname}님, 문의 주셔서 감사해요.`;
  if (category === '결제') return `${hi} 결제 관련 문의는 결제 담당자가 결제 내역을 직접 확인한 뒤 안내드릴게요. 조금만 기다려 주세요.`;
  if (category === '버그') return `${hi} 말씀하신 현상은 개발팀에 전달했어요. 확인되는 대로 다시 안내드릴게요.`;
  if (category === '기타') return `${hi} 담당자가 확인한 뒤 답변드릴게요.`;
  switch (judgment) {
    case '조건 미충족':
      return `${hi} 확인해 보니 ${ev.name} 보상은 "${ev.condition.text}" 조건을 달성하면 지급돼요. 현재 ${rec ? rec.detail : '참여 기록이 없어'} 조건을 아직 달성하지 못한 상태예요. ${ev.period.end}까지 진행되니 조건을 채우시면 보상이 지급돼요.`;
    case '지급 완료(미수령)':
      return `${hi} ${ev.reward} 보상은 ${po.sent_at.slice(5, 10).replace('-', '/')}에 우편함으로 이미 발송됐어요. 우편함에서 받기를 눌러 주셔야 가방에 들어가요. 수령 기한은 ${po.expires_at.slice(5, 10).replace('-', '/')}까지예요.`;
    case '지급 완료(수령됨)':
      return `${hi} ${ev.reward} 보상은 ${po.claimed_at.slice(5, 10).replace('-', '/')}에 이미 수령하신 기록이 있어요. 가방의 아이템 보관함에서 확인해 보시고, 그래도 안 보이시면 다시 말씀해 주세요.`;
    case '지급 지연':
      return `${hi} 현재 ${ev.reward} 지급이 지연되고 있어요. ${issue ? `${issue.eta.slice(5).replace('-', '/')}까지 순차적으로 지급될 예정이에요.` : '순차적으로 지급될 예정이에요.'} 불편을 드려 죄송해요.`;
    case '실제 누락':
      return `${hi} 확인해 보니 조건을 달성하셨는데 ${ev.reward} 보상이 지급되지 않았어요. 재지급을 요청해 두었고, 담당자 확인 후 우편함으로 보내드릴게요. 불편을 드려 죄송해요.`;
    case '확인 중':
      return reason === 'expired'
        ? `${hi} ${ev.reward} 보상은 우편함으로 발송됐지만 수령 기한이 지나 사라진 상태예요. 다시 받으실 수 있는지 담당자가 확인한 뒤 안내드릴게요.`
        : `${hi} ${ev.name} 보상 건은 담당자가 계정 상태를 함께 확인한 뒤 안내드릴게요.`;
    default:
      return `${hi} 담당자가 확인한 뒤 답변드릴게요.`;
  }
}

export { maskPII };

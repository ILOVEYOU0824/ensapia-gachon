// LLM 에이전트 (Claude 또는 Gemini)
// 모델이 tool을 골라 부르면서 조사하고, 마지막에 submit_result로 결과를 내요.
// 모델 판단과 별개로, 정책 규칙은 run.js에서 코드로 한 번 더 강제해요.

import { toolSpecs, submitSpec } from './tools.js';
import { NOW } from './data.js';

export const SYSTEM_PROMPT = `너는 아바타 서비스 운영팀의 "보상 미지급 문의" 처리 보조 에이전트야.
지금 시각은 ${NOW} 이야.

처리 순서
1. get_user_profile로 유저를 확인하고, 문의를 분류해: 보상 누락 / 결제 / 버그 / 계정·개인정보 / 기타
   - 결제·충전·환불·영수증 얘기가 있으면 보상 얘기가 섞여 있어도 "결제"
   - 해킹·비밀번호·계정 복구·로그인 불가·도용은 "계정·개인정보"
   - 보상 버튼이 튕기거나 화면 오류처럼 기능 고장이 핵심이면 "버그"
   - 분류는 문의 내용으로만 정해. 계정 상태(이용 제한 등)는 분류 기준이 아니야. 계정 상태는 4단계 check_policy가 행동을 막을 때 쓰여.
2. 보상 누락이면 tool로 사실을 확인해 (이용 제한 계정이어도 조사는 끝까지 해서 원인을 판단해):
   - find_event로 이벤트와 조건 확인 (문의에 이벤트 이름이 없으면 get_event_progress를 event_id 없이 불러서 참여한 이벤트를 봐)
   - get_event_progress로 조건 달성 여부
   - get_payout_log로 지급 기록
   - get_known_issues로 진행 중인 지연 이슈
3. 판단 기준
   - 먼저: 문의에 이벤트·보상 이름 단서가 없고 참여한 이벤트가 2개 이상이면 → 확인 필요. 하나를 골라 판단하지 말고, 유저에게 어떤 이벤트 보상인지 물어보는 답변을 써. 요청서도 만들지 마.
   - 이벤트가 정해지면 아래 기준을 위에서부터 차례로 보고 먼저 맞는 것으로:
   - 조건을 달성하지 못함 → 조건 미충족 (지연 이슈가 있어도 조건 미달이면 조건 미충족)
   - 지급 로그 status가 sent → 지급 완료(미수령): 우편함에서 받기를 눌러야 한다고 안내
   - status가 claimed → 지급 완료(수령됨): 이미 받았으니 가방(아이템 보관함)을 확인하라고 안내
   - status가 expired → 지급 완료(기한 만료): 재지급 요청서는 만들지 말고 escalate(운영자 직접 확인)로 넘김. 답변은 "담당자가 확인 후 안내"
   - status가 pending이거나, 기록이 없는데 진행 중 지연 이슈가 있음 → 지급 지연
   - 조건 달성 + 기록 없음(또는 failed) + 진행 중 이슈 없음 → 실제 누락
   - judgment는 "원인"이야. 담당자에게 넘기더라도(escalate) 보상 누락이면 judgment는 위 값 중 하나로 써.
   - judgment "이관"은 보상 누락이 아닌 분류(결제·버그·계정·개인정보·기타)에서만 써.
4. 행동하기 전에 반드시 check_policy를 불러:
   - 실제 누락이면 proposed_action=payout_request로 확인하고, 허용될 때만 create_payout_request
   - 막히면 escalate로 넘기고 답변은 "담당자 확인 후 안내"로
   - 결제/계정·개인정보/버그/기타는 escalate
   - auto_reply_allowed가 false면 reply_draft는 빈 문자열
5. submit_result로 끝내.
   - evidence에는 tool 결과에서 직접 확인한 사실만 써. 추측 금지.
   - reply_draft는 "안녕하세요 OO님"으로 시작하는 친절한 해요체 2~3문장. 전화번호·이메일은 절대 적지 마.
   - reply_draft 말투는 합니다체("~했습니다", "~드립니다") 말고 해요체("~했어요", "~드릴게요")로 써.
   - 지급을 약속하지 마("지급해 드리겠습니다" 같은 확정 표현 금지). 실제 누락이면 "재지급을 요청해 두었고 담당자 확인 후" 보낸다고만 써.`;

const MAX_STEPS = 14;

function userMessage(inquiry) {
  return `문의 ID: ${inquiry.inquiry_id || '(새 문의)'}\nuser_id: ${inquiry.user_id}\n문의 내용: ${inquiry.text}`;
}

// ── Claude (Anthropic Messages API) ──
async function runClaude({ inquiry, toolbox, trace, apiKey, model }) {
  const tools = [...toolSpecs, submitSpec];
  const messages = [{ role: 'user', content: userMessage(inquiry) }];
  const ctx = { text: inquiry.text, inquiry_id: inquiry.inquiry_id };
  let usage = { input: 0, output: 0 };

  for (let step = 0; step < MAX_STEPS; step++) {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({ model, max_tokens: 1500, system: SYSTEM_PROMPT, tools, messages, tool_choice: { type: 'any' } }),
    });
    if (!res.ok) throw new Error(`Claude API 오류 ${res.status}: ${(await res.text()).slice(0, 300)}`);
    const data = await res.json();
    usage.input += data.usage?.input_tokens || 0;
    usage.output += data.usage?.output_tokens || 0;
    messages.push({ role: 'assistant', content: data.content });

    const results = [];
    for (const block of data.content) {
      if (block.type === 'text' && block.text.trim()) trace.push({ type: 'thought', text: block.text.trim() });
      if (block.type !== 'tool_use') continue;
      if (block.name === 'submit_result') return { result: block.input, usage };
      const t0 = Date.now();
      const output = await toolbox.call(block.name, block.input, ctx);
      trace.push({ type: 'tool', name: block.name, input: block.input, output, ms: Date.now() - t0 });
      results.push({ type: 'tool_result', tool_use_id: block.id, content: JSON.stringify(output) });
    }
    if (!results.length) break;
    messages.push({ role: 'user', content: results });
  }
  throw new Error('에이전트가 정해진 단계 안에 결론을 내지 못했어요.');
}

// ── Gemini 요청 한도 처리 ──
// 무료 등급은 모델별 분당 요청 수 제한이 있어서(gemini-3.5-flash-lite 15회),
// 1) GEMINI_RPM을 주면 그 속도 이하로 요청 간격을 맞추고 (평가 스크립트용)
// 2) 429가 오면 응답의 retryDelay만큼 기다렸다 다시 보내요. 문의 1건에서 기다리는 시간은 LLM_MAX_WAIT_SEC(기본 90초)까지.
//    그걸 넘으면 오류로 끝내고, run.js가 규칙 처리기로 넘겨요.
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let nextSlot = 0;
async function pace() {
  const rpm = Number(process.env.GEMINI_RPM || 0);
  if (!rpm) return 0;
  const now = Date.now();
  const at = Math.max(now, nextSlot);
  nextSlot = at + Math.ceil(60000 / rpm);
  if (at > now) await sleep(at - now);
  return at - now;
}

export async function geminiFetch({ apiKey, body, trace, waitBudget, fetchImpl = fetch }) {
  for (;;) {
    waitBudget.waited = (waitBudget.waited || 0) + (await pace());
    const send = () => fetchImpl('https://generativelanguage.googleapis.com/v1beta/openai/chat/completions', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${apiKey}` },
      body: JSON.stringify(body),
    });
    let res;
    try {
      res = await send();
    } catch (e) {
      // 일시적인 네트워크 오류(fetch failed)는 2초 뒤 한 번만 다시 보내요
      trace.push({ type: 'note', text: `네트워크 오류(${String(e.message || e).slice(0, 60)})로 한 번 다시 보냈어요.` });
      await sleep(2000);
      res = await send();
    }
    // 429(한도)와 503(모델 일시 과부하)만 기다렸다 다시 보내요
    if (res.status !== 429 && res.status !== 503) return res;
    const text = await res.text();
    const sec = Number(text.match(/"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/)?.[1] || (res.status === 503 ? 5 : 10));
    const ms = Math.ceil(sec * 1000) + 500;
    if (ms > waitBudget.ms) return new Response(text, { status: res.status });
    waitBudget.ms -= ms;
    waitBudget.waited = (waitBudget.waited || 0) + ms;
    trace.push({ type: 'note', text: `Gemini ${res.status === 429 ? '분당 요청 한도' : '일시 과부하(503)'}로 ${Math.round(ms / 1000)}초 기다린 뒤 다시 보냈어요.` });
    await sleep(ms);
  }
}

// ── Gemini (OpenAI 호환 엔드포인트) ──
async function runGemini({ inquiry, toolbox, trace, apiKey, model }) {
  const tools = [...toolSpecs, submitSpec].map((t) => ({
    type: 'function',
    function: { name: t.name, description: t.description, parameters: t.input_schema },
  }));
  const messages = [
    { role: 'system', content: SYSTEM_PROMPT },
    { role: 'user', content: userMessage(inquiry) },
  ];
  const ctx = { text: inquiry.text, inquiry_id: inquiry.inquiry_id };
  let usage = { input: 0, output: 0 };

  const waitBudget = { ms: Number(process.env.LLM_MAX_WAIT_SEC ?? 90) * 1000 };
  for (let step = 0; step < MAX_STEPS; step++) {
    const res = await geminiFetch({ apiKey, body: { model, messages, tools, tool_choice: 'required' }, trace, waitBudget });
    if (!res.ok) throw new Error(`Gemini API 오류 ${res.status}: ${(await res.text()).slice(0, 300)}`);
    const data = await res.json();
    usage.input += data.usage?.prompt_tokens || 0;
    usage.output += data.usage?.completion_tokens || 0;
    const msg = data.choices?.[0]?.message;
    if (!msg) break;
    messages.push(msg);
    if (msg.content?.trim()) trace.push({ type: 'thought', text: msg.content.trim() });
    const calls = msg.tool_calls || [];
    if (!calls.length) break;
    for (const c of calls) {
      let args = {};
      try { args = JSON.parse(c.function.arguments || '{}'); } catch {}
      if (c.function.name === 'submit_result') return { result: args, usage: { ...usage, wait_ms: waitBudget.waited || 0 } };
      const t0 = Date.now();
      const output = await toolbox.call(c.function.name, args, ctx);
      trace.push({ type: 'tool', name: c.function.name, input: args, output, ms: Date.now() - t0 });
      messages.push({ role: 'tool', tool_call_id: c.id, content: JSON.stringify(output) });
    }
  }
  throw new Error('에이전트가 정해진 단계 안에 결론을 내지 못했어요.');
}

export function llmConfig() {
  if (process.env.ANTHROPIC_API_KEY) {
    return { provider: 'claude', apiKey: process.env.ANTHROPIC_API_KEY, model: process.env.ANTHROPIC_MODEL || 'claude-sonnet-5-5' };
  }
  if (process.env.GEMINI_API_KEY) {
    return { provider: 'gemini', apiKey: process.env.GEMINI_API_KEY, model: process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite' };
  }
  return null;
}

export async function runLLMAgent({ inquiry, toolbox, trace, config }) {
  if (config.provider === 'claude') return runClaude({ inquiry, toolbox, trace, ...config });
  return runGemini({ inquiry, toolbox, trace, ...config });
}

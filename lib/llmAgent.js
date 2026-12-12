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
2. 보상 누락이면 tool로 사실을 확인해:
   - find_event로 이벤트와 조건 확인 (문의에 이벤트 이름이 없으면 get_event_progress를 event_id 없이 불러서 참여한 이벤트를 봐)
   - get_event_progress로 조건 달성 여부
   - get_payout_log로 지급 기록
   - get_known_issues로 진행 중인 지연 이슈
3. 판단 기준 (위에서부터 먼저 맞는 것)
   - 조건을 달성하지 못함 → 조건 미충족 (지연 이슈가 있어도 조건 미달이면 조건 미충족)
   - 지급 로그 status가 sent → 지급 완료(미수령): 우편함에서 받기를 눌러야 한다고 안내
   - status가 claimed → 지급 완료(수령됨): 이미 받았으니 가방(아이템 보관함)을 확인하라고 안내
   - status가 expired → 지급 완료(기한 만료): 재지급 요청서는 만들지 말고 escalate(운영자 직접 확인)로 넘김. 답변은 "담당자가 확인 후 안내"
   - status가 pending이거나, 기록이 없는데 진행 중 지연 이슈가 있음 → 지급 지연
   - 조건 달성 + 기록 없음(또는 failed) + 진행 중 이슈 없음 → 실제 누락
   - 참여한 이벤트가 여러 개라 어떤 보상인지 모르면 → 확인 필요 (유저에게 이벤트를 물어보는 답변)
   - 보상 누락이 아닌 분류는 judgment를 "이관"으로
4. 행동하기 전에 반드시 check_policy를 불러:
   - 실제 누락이면 proposed_action=payout_request로 확인하고, 허용될 때만 create_payout_request
   - 막히면 escalate로 넘기고 답변은 "담당자 확인 후 안내"로
   - 결제/계정·개인정보/버그/기타는 escalate
   - auto_reply_allowed가 false면 reply_draft는 빈 문자열
5. submit_result로 끝내.
   - evidence에는 tool 결과에서 직접 확인한 사실만 써. 추측 금지.
   - reply_draft는 "안녕하세요 OO님"으로 시작하는 친절한 해요체 2~3문장. 전화번호·이메일은 절대 적지 마.
   - 지급을 약속하지 말고, 실제 누락이면 "재지급을 요청해 두었고 담당자 확인 후" 보낸다고만 써.`;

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

  for (let step = 0; step < MAX_STEPS; step++) {
    const res = await fetch('https://generativelanguage.googleapis.com/v1beta/openai/chat/completions', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({ model, messages, tools, tool_choice: 'required' }),
    });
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
      if (c.function.name === 'submit_result') return { result: args, usage };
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
    return { provider: 'gemini', apiKey: process.env.GEMINI_API_KEY, model: process.env.GEMINI_MODEL || 'gemini-2.5-flash' };
  }
  return null;
}

export async function runLLMAgent({ inquiry, toolbox, trace, config }) {
  if (config.provider === 'claude') return runClaude({ inquiry, toolbox, trace, ...config });
  return runGemini({ inquiry, toolbox, trace, ...config });
}

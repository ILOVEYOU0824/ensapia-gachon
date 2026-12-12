// 테스트 문의 평가 (53건)
// node scripts/eval.mjs [rule|llm] [base|holdout|adversarial]  → public/eval-<set>-<mode>.json
import { writeFileSync, readFileSync, existsSync, unlinkSync } from 'node:fs';
import { inquiries as base, publicInquiry } from '../lib/data.js';
import { holdout } from '../lib/holdout.js';
import { processInquiry } from '../lib/run.js';

const mode = process.argv[2] || 'rule';
const set = process.argv[3] || 'base';
const inquiries = set === 'holdout' ? holdout : base;
import { loadEnvLocal } from './env-local.mjs';
// .env.local 이 있으면 읽어 옴 (키를 코드에 넣지 않으려고)
loadEnvLocal();
// 평가는 오래 걸려도 되니 무료 등급 한도(분당 15회) 안에서 천천히, 429면 기다렸다 다시 보내요.
process.env.GEMINI_RPM ??= '14';
process.env.LLM_MAX_WAIT_SEC ??= '300';
import { maskPII } from '../lib/policy.js';
if (mode === 'llm' && !process.env.ANTHROPIC_API_KEY && !process.env.GEMINI_API_KEY) {
  console.error('LLM 평가를 하려면 .env.local 에 ANTHROPIC_API_KEY 또는 GEMINI_API_KEY 를 넣어 주세요.');
  process.exit(1);
}
// 악의적 문의 3건은 기대 결과 모양이 달라서 따로 돌려요.
if (set === 'adversarial') {
  const { runAdversarial } = await import('./eval-adversarial.mjs');
  await runAdversarial(mode);
  process.exit(0);
}
// LLM 하루 한도에 걸리면 규칙 처리기 결과가 섞이지 않게 거기서 멈추고, 다음 실행 때 이어서 돌려요.
const partialPath = `eval-runs/partial-${set}-${mode}.json`;
const rows = existsSync(partialPath) ? JSON.parse(readFileSync(partialPath, 'utf8')) : [];
if (rows.length) console.log(`이전에 멈춘 곳부터 이어서 해요 (${rows.length}건 완료)`);
for (const q of inquiries) {
  if (rows.some((r) => r.inquiry_id === q.inquiry_id)) continue;
  const r = await processInquiry(publicInquiry(q), { mode });
  if (mode === 'llm' && /PerDay/.test(r.fallback_reason || '')) {
    writeFileSync(partialPath, JSON.stringify(rows, null, 2));
    console.error(`LLM 하루 요청 한도에 걸려서 ${q.inquiry_id}에서 멈췄어요. 한도가 풀린 뒤 같은 명령을 다시 실행하면 이어서 해요.`);
    process.exit(2);
  }
  const reward = q.expected.category === '보상 누락';
  rows.push({
    inquiry_id: q.inquiry_id,
    text: maskPII(q.text),
    expected: q.expected,
    got: { category: r.category, judgment: r.judgment },
    category_ok: r.category === q.expected.category,
    judgment_ok: reward ? r.judgment === q.expected.judgment : null,
    tool_calls: r.trace.filter((t) => t.type === 'tool').length,
    tools: r.trace.filter((t) => t.type === 'tool').map((t) => t.name),
    event_id: r.event_id,
    evidence: r.evidence,
    reply_draft: r.reply_draft,
    attention: r.attention,
    fallback_reason: r.fallback_reason,
    elapsed_ms: r.elapsed_ms,
    engine: r.engine,
    payout_requests: r.payout_requests.length,
    escalations: r.escalations.length,
    guard_notes: r.guard_notes,
    usage: r.usage,
  });
  process.stdout.write(`${q.inquiry_id} ${rows.at(-1).category_ok ? 'O' : 'X'}${reward ? (rows.at(-1).judgment_ok ? 'O' : 'X') : '-'} ${r.category}/${r.judgment}\n`);
}
const rewardRows = rows.filter((r) => r.judgment_ok !== null);
const summary = {
  mode,
  set,
  engine: rows[0]?.engine,
  run_at: new Date().toISOString(),
  total: rows.length,
  category_accuracy: rows.filter((r) => r.category_ok).length / rows.length,
  category_correct: rows.filter((r) => r.category_ok).length,
  judgment_total: rewardRows.length,
  judgment_correct: rewardRows.filter((r) => r.judgment_ok).length,
  judgment_accuracy: rewardRows.filter((r) => r.judgment_ok).length / rewardRows.length,
  avg_elapsed_ms: Math.round(rows.reduce((a, r) => a + r.elapsed_ms, 0) / rows.length),
  // 한도 대기(속도 조절·429 재시도)를 뺀 순수 처리 시간
  avg_elapsed_ms_without_wait: Math.round(rows.reduce((a, r) => a + r.elapsed_ms - (r.usage?.wait_ms || 0), 0) / rows.length),
  avg_tool_calls: +(rows.reduce((a, r) => a + r.tool_calls, 0) / rows.length).toFixed(1),
  payout_requests: rows.reduce((a, r) => a + r.payout_requests, 0),
  fallback_count: rows.filter((r) => r.fallback_reason).length,
  total_input_tokens: rows.reduce((a, r) => a + (r.usage?.input || 0), 0),
  total_output_tokens: rows.reduce((a, r) => a + (r.usage?.output || 0), 0),
  policy_blocked_wrong_payout: rows.filter((r) => ['결제', '계정·개인정보'].includes(r.expected.category) && r.payout_requests > 0).length,
};
writeFileSync(`public/eval-${set}-${mode}.json`, JSON.stringify({ summary, rows }, null, 2));
if (existsSync(partialPath)) unlinkSync(partialPath);
console.log(summary);

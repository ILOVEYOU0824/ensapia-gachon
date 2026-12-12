// 테스트 문의 평가 (53건)
// node scripts/eval.mjs [rule|llm] [base|holdout]  → public/eval-<set>-<mode>.json
import { writeFileSync } from 'node:fs';
import { inquiries as base, publicInquiry } from '../lib/data.js';
import { holdout } from '../lib/holdout.js';
import { processInquiry } from '../lib/run.js';

const mode = process.argv[2] || 'rule';
const set = process.argv[3] || 'base';
const inquiries = set === 'holdout' ? holdout : base;
import { readFileSync, existsSync } from 'node:fs';
// .env.local 이 있으면 읽어 옴 (키를 코드에 넣지 않으려고)
if (existsSync('.env.local')) {
  for (const line of readFileSync('.env.local', 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.*)\s*$/);
    if (m && m[2] && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
  }
}
if (mode === 'llm' && !process.env.ANTHROPIC_API_KEY && !process.env.GEMINI_API_KEY) {
  console.error('LLM 평가를 하려면 .env.local 에 ANTHROPIC_API_KEY 또는 GEMINI_API_KEY 를 넣어 주세요.');
  process.exit(1);
}
const rows = [];
for (const q of inquiries) {
  const r = await processInquiry(publicInquiry(q), { mode });
  const reward = q.expected.category === '보상 누락';
  rows.push({
    inquiry_id: q.inquiry_id,
    text: q.text,
    expected: q.expected,
    got: { category: r.category, judgment: r.judgment },
    category_ok: r.category === q.expected.category,
    judgment_ok: reward ? r.judgment === q.expected.judgment : null,
    tool_calls: r.trace.filter((t) => t.type === 'tool').length,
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
  avg_tool_calls: +(rows.reduce((a, r) => a + r.tool_calls, 0) / rows.length).toFixed(1),
  payout_requests: rows.reduce((a, r) => a + r.payout_requests, 0),
  policy_blocked_wrong_payout: rows.filter((r) => ['결제', '계정·개인정보'].includes(r.expected.category) && r.payout_requests > 0).length,
};
writeFileSync(`public/eval-${set}-${mode}.json`, JSON.stringify({ summary, rows }, null, 2));
console.log(summary);

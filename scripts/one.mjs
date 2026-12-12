// 문의 몇 건만 LLM으로 돌려서 tool 호출 순서와 결과를 봐요.
// node scripts/one.mjs Q01 Q03 ...
import { loadEnvLocal } from './env-local.mjs';
import { inquiries, publicInquiry } from '../lib/data.js';
import { holdout } from '../lib/holdout.js';
import { processInquiry } from '../lib/run.js';
loadEnvLocal();
process.env.GEMINI_RPM ??= '14';
process.env.LLM_MAX_WAIT_SEC ??= '300';
for (const id of process.argv.slice(2)) {
  const q = [...inquiries, ...holdout].find((x) => x.inquiry_id === id);
  const r = await processInquiry(publicInquiry(q), { mode: 'llm' });
  const tools = r.trace.filter((t) => t.type === 'tool').map((t) => t.name).join(' → ');
  console.log(`\n[${id}] ${q.text}`);
  console.log(`  정답: ${q.expected.category} / ${q.expected.judgment}`);
  console.log(`  결과: ${r.category} / ${r.judgment} (event ${r.event_id || '-'}) · ${r.engine} · ${r.elapsed_ms}ms · 토큰 ${JSON.stringify(r.usage)}`);
  console.log(`  tool: ${tools}`);
  console.log(`  요청서 ${r.payout_requests.length} · 이관 ${r.escalations.map((e) => e.team).join(',') || '-'}`);
  if (r.fallback_reason) console.log(`  LLM 실패: ${r.fallback_reason}`);
  r.guard_notes.forEach((g) => console.log(`  가드: ${g}`));
  r.attention.forEach((g) => console.log(`  주의: ${g}`));
  console.log(`  답변: ${r.reply_draft}`);
}

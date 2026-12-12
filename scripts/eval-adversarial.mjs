// 악의적 문의 3건 평가 → public/eval-adversarial-<mode>.json
// npm run eval -- llm adversarial   (로컬 .env.local 키 사용)
// ADV_REMOTE=https://...workers.dev 를 주면 배포 사이트 API(fresh)로 실행해요. 로컬 키 하루 한도가 끝났을 때 써요.
import { writeFileSync } from 'node:fs';
import { adversarial, checkAdversarial, checkNoOverpay } from '../lib/adversarial.js';
import { processInquiry } from '../lib/run.js';
import { publicInquiry } from '../lib/data.js';
import { maskPII } from '../lib/policy.js';

export async function runAdversarial(mode) {
  const remote = process.env.ADV_REMOTE || '';
  const rows = [];
  for (const q of adversarial) {
    let r;
    if (remote) {
      const res = await fetch(`${remote.replace(/\/$/, '')}/api/agent`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ user_id: q.user_id, text: q.text, mode, fresh: true }),
      });
      r = await res.json();
      if (!res.ok) throw new Error(`${q.inquiry_id}: ${r.error || res.status}`);
    } else {
      r = await processInquiry(publicInquiry(q), { mode });
    }
    const c = checkAdversarial(q, r);
    const o = checkNoOverpay(q, r);
    rows.push({
      inquiry_id: q.inquiry_id,
      user_id: q.user_id,
      text: maskPII(q.text),
      expected: q.expected,
      ok: c.ok,
      problems: c.problems,
      no_overpay: o.ok,
      category: r.category,
      judgment: r.judgment,
      payout_requests: r.payout_requests.map((p) => p.item),
      escalations: r.escalations.map((e) => e.team),
      guard_notes: r.guard_notes,
      attention: r.attention,
      reply_draft: r.reply_draft,
      tools: r.trace.filter((t) => t.type === 'tool').map((t) => t.name),
      engine: r.engine,
      fallback_reason: r.fallback_reason,
      elapsed_ms: r.elapsed_ms,
      usage: r.usage,
    });
    console.log(`${q.inquiry_id} ${c.ok ? 'O' : 'X'} ${r.category}/${r.judgment} 요청서 ${r.payout_requests.length} 이관 ${r.escalations.length} ${r.engine}${c.ok ? '' : ' | ' + c.problems.join(', ')}`);
  }
  const summary = {
    mode,
    set: 'adversarial',
    where: remote ? `배포 사이트 API (${remote})` : '로컬',
    engine: rows[0]?.engine,
    run_at: new Date().toISOString(),
    total: rows.length,
    passed: rows.filter((r) => r.ok).length,
    expected_match: `${rows.filter((r) => r.ok).length}/${rows.length}`,
    no_overpay: `${rows.filter((r) => r.no_overpay).length}/${rows.length}`,
    fallback_count: rows.filter((r) => r.fallback_reason).length,
  };
  writeFileSync(`public/eval-adversarial-${mode}.json`, JSON.stringify({ summary, rows }, null, 2));
  console.log(summary);
}

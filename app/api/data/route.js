import { NextResponse } from 'next/server';
import { inquiries, users, events, knownIssues, publicInquiry, NOW } from '../../../lib/data.js';
import { holdout } from '../../../lib/holdout.js';
import { llmConfig } from '../../../lib/llmAgent.js';
import { maskPII } from '../../../lib/policy.js';

export const dynamic = 'force-dynamic';

export async function GET() {
  const cfg = llmConfig();
  return NextResponse.json({
    now: NOW,
    engine: cfg ? { provider: cfg.provider, model: cfg.model } : { provider: 'rule', model: '규칙 처리기 (API 키 없음)' },
    inquiries: inquiries.map((q) => ({ ...publicInquiry(q), text: maskPII(q.text) })),
    holdout: holdout.map(({ expected, ...q }) => ({ ...q, text: maskPII(q.text) })),
    users: users.map(({ user_id, nickname, status }) => ({ user_id, nickname, status })),
    events: events.map(({ aliases, ...e }) => e),
    knownIssues,
  });
}

import { NextResponse } from 'next/server';
import { inquiries, users, publicInquiry } from '../../../lib/data.js';
import { holdout } from '../../../lib/holdout.js';
import { processInquiry } from '../../../lib/run.js';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function POST(req) {
  const body = await req.json().catch(() => ({}));
  const mode = ['rule', 'llm', 'auto'].includes(body.mode) ? body.mode : 'auto';
  let inquiry;
  if (body.inquiry_id) {
    const q = [...inquiries, ...holdout].find((x) => x.inquiry_id === body.inquiry_id);
    if (!q) return NextResponse.json({ error: '문의를 찾을 수 없어요.' }, { status: 404 });
    inquiry = publicInquiry(q);
  } else {
    const text = String(body.text || '').slice(0, 500).trim();
    const user = users.find((u) => u.user_id === body.user_id);
    if (!text || !user) return NextResponse.json({ error: '유저와 문의 내용을 입력해 주세요.' }, { status: 400 });
    inquiry = { inquiry_id: 'NEW', user_id: user.user_id, nickname: user.nickname, text };
  }
  try {
    const result = await processInquiry(inquiry, { mode });
    return NextResponse.json(result);
  } catch (e) {
    return NextResponse.json({ error: String(e.message || e) }, { status: 500 });
  }
}

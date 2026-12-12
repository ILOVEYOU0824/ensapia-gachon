import { NextResponse } from 'next/server';
import { inquiries, users, publicInquiry } from '../../../lib/data.js';
import { holdout } from '../../../lib/holdout.js';
import { processInquiry } from '../../../lib/run.js';
import { llmConfig } from '../../../lib/llmAgent.js';
import { rateLimit, cacheGet, cacheSet } from '../../../lib/guardrails.js';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function POST(req) {
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== 'object') return NextResponse.json({ error: '요청 형식이 잘못됐어요.' }, { status: 400 });
  const mode = ['rule', 'llm', 'auto'].includes(body.mode) ? body.mode : 'auto';
  const usesLLM = mode !== 'rule' && !!llmConfig();

  let inquiry;
  if (body.inquiry_id) {
    const q = [...inquiries, ...holdout].find((x) => x.inquiry_id === body.inquiry_id);
    if (!q) return NextResponse.json({ error: '문의를 찾을 수 없어요.' }, { status: 404 });
    inquiry = publicInquiry(q);
  } else {
    const text = String(body.text || '').replace(/\s+/g, ' ').trim().slice(0, 500);
    const user = users.find((u) => u.user_id === body.user_id);
    if (!text || !user) return NextResponse.json({ error: '유저와 문의 내용을 입력해 주세요.' }, { status: 400 });
    inquiry = { inquiry_id: 'NEW', user_id: user.user_id, nickname: user.nickname, text };
  }

  const key = `${usesLLM ? llmConfig().model : 'rule'}|${inquiry.user_id}|${inquiry.text}`;
  if (usesLLM && !body.fresh) {
    const hit = cacheGet(key);
    if (hit) return NextResponse.json({ ...hit, inquiry_id: inquiry.inquiry_id, cached: true });
  }

  // 실제로 LLM을 부르는 요청만 횟수 제한 (규칙 처리기·캐시 결과는 비용이 없음)
  // 「대기 문의 전체 분석」(53건) + 표현 바꾼 세트(20건)를 한 번씩 돌릴 수 있는 정도로 잡았어요.
  if (usesLLM) {
    const ip = (req.headers.get('cf-connecting-ip') || req.headers.get('x-forwarded-for') || 'local').split(',')[0].trim();
    const rl = rateLimit(ip, { limit: 100 });
    if (!rl.ok) return NextResponse.json({ error: `요청이 너무 많아요. ${rl.retryAfterSec}초 뒤에 다시 시도해 주세요.` }, { status: 429 });
  }

  try {
    const result = await processInquiry(inquiry, { mode });
    if (usesLLM && !result.fallback_reason) cacheSet(key, result);
    return NextResponse.json(result);
  } catch (e) {
    return NextResponse.json({ error: '처리 중 오류가 났어요. 잠시 뒤 다시 시도해 주세요.' }, { status: 500 });
  }
}

import { NextResponse } from 'next/server';
import { allSaved, savedMeta } from '../../../lib/saved.js';

// 저장된 LLM 평가 결과(12/12 기본 53건)를 대시보드 결과 모양으로 돌려줘요. LLM은 부르지 않아요.
export const dynamic = 'force-static';

export async function GET() {
  return NextResponse.json({ meta: savedMeta, results: await allSaved() });
}

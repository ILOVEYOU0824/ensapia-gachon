// 평가 결과 파일(public/eval-*.json, eval-runs/*.json)을 읽어서 표로 정리해요.
// node scripts/summarize.mjs  → 화면 출력 + eval-runs/summary.md
import { readFileSync, existsSync, writeFileSync } from 'node:fs';

const files = [
  ['규칙 처리기', '기본 53건', 'public/eval-base-rule.json'],
  ['규칙 처리기', '표현 바꾼 20건', 'public/eval-holdout-rule.json'],
  ['LLM (프롬프트 수정 전)', '기본 53건', 'eval-runs/v1-eval-base-llm.json'],
  ['LLM (프롬프트 수정 전)', '표현 바꾼 20건', 'eval-runs/v1-eval-holdout-llm.json'],
  ['LLM (최종)', '기본 53건', 'public/eval-base-llm.json'],
  ['LLM (최종)', '표현 바꾼 20건', 'public/eval-holdout-llm.json'],
];

const pct = (a, b) => (b ? `${((a / b) * 100).toFixed(1)}%` : '-');
const sec = (ms) => `${(ms / 1000).toFixed(1)}초`;
const out = [];
const p = (s = '') => out.push(s);

p('| 엔진 | 세트 | 분류 정확도 | 원인 판단 정확도 | 규칙 처리기로 넘어간 건 | 건당 시간(한도 대기 포함) | 건당 시간(대기 제외) | 건당 입력/출력 토큰 | 결제·계정 문의 요청서 |');
p('|---|---|---|---|---|---|---|---|---|');
const loaded = [];
for (const [engine, set, f] of files) {
  if (!existsSync(f)) continue;
  const { summary: s, rows } = JSON.parse(readFileSync(f, 'utf8'));
  // LLM (최종)이 수정 전과 같은 파일이면 건너뜀
  if (engine === 'LLM (최종)' && loaded.some((l) => l.engine.startsWith('LLM (프롬프트') && l.s.run_at === s.run_at)) continue;
  loaded.push({ engine, set, s, rows });
  const llm = rows.filter((r) => r.usage);
  const tokIn = llm.length ? Math.round(llm.reduce((a, r) => a + r.usage.input, 0) / llm.length) : 0;
  const tokOut = llm.length ? Math.round(llm.reduce((a, r) => a + r.usage.output, 0) / llm.length) : 0;
  const noWait = s.avg_elapsed_ms_without_wait ?? s.avg_elapsed_ms;
  p(`| ${engine} | ${set} | ${pct(s.category_correct, s.total)} (${s.category_correct}/${s.total}) | ${pct(s.judgment_correct, s.judgment_total)} (${s.judgment_correct}/${s.judgment_total}) | ${s.fallback_count ?? 0}건 | ${s.avg_elapsed_ms < 1000 ? s.avg_elapsed_ms + 'ms' : sec(s.avg_elapsed_ms)} | ${noWait < 1000 ? noWait + 'ms' : sec(noWait)} | ${llm.length ? `${tokIn} / ${tokOut}` : '-'} | ${s.policy_blocked_wrong_payout}건 |`);
}

for (const { engine, set, rows } of loaded) {
  const wrong = rows.filter((r) => !r.category_ok || r.judgment_ok === false);
  p();
  p(`### ${engine} · ${set} · 틀린 문의 ${wrong.length}건`);
  for (const r of wrong) {
    p(`- ${r.inquiry_id} 「${r.text}」 정답 ${r.expected.category}/${r.expected.judgment} → 결과 ${r.got.category}/${r.got.judgment}${r.fallback_reason ? ' (LLM 실패로 규칙 처리기)' : ''}${r.tools ? ` · tool: ${r.tools.join(' → ')}` : ''}`);
  }
}

p();
p('### 정책 가드가 개입한 사례 (LLM 결과만)');
for (const { engine, set, rows } of loaded.filter((l) => l.engine.startsWith('LLM'))) {
  for (const r of rows.filter((x) => x.guard_notes?.length)) {
    p(`- [${engine} · ${set}] ${r.inquiry_id} 「${r.text}」 → 최종 ${r.got.category}/${r.got.judgment}`);
    r.guard_notes.forEach((g) => p(`  - ${g}`));
  }
}

p();
p('### 운영자 확인 필요(데이터 대조) 표시가 붙은 문의 (LLM 결과만)');
for (const { engine, set, rows } of loaded.filter((l) => l.engine.startsWith('LLM'))) {
  for (const r of rows.filter((x) => x.attention?.length)) p(`- [${engine} · ${set}] ${r.inquiry_id}: ${r.attention.join(' / ')}`);
}

const text = out.join('\n');
console.log(text);
writeFileSync('eval-runs/summary.md', `# 평가 결과 정리 (scripts/summarize.mjs가 만든 파일)\n\n${text}\n`);

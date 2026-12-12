# 보상 미지급 문의 처리 에이전트

아바타 서비스에 "이벤트 보상이 안 들어왔어요" 문의가 몰릴 때, 운영자 대신 **조회·대조와 답변 초안**을 맡는 AI 에이전트예요.
판단 근거를 운영자가 보고 승인하면 답변과 재지급이 처리돼요. **판단과 초안은 AI, 실행은 사람. 위험한 경계는 프롬프트가 아니라 코드로 지켜요.**

ENSAPIA AI 해커톤 (가천대) · 과제 02 · 개발 트랙 · 이재성

- 데모: https://ensapia-gachon.bgogi08.workers.dev (운영자 화면) · https://ensapia-gachon.bgogi08.workers.dev/eval (테스트 결과)
- 저장소: https://github.com/ILOVEYOU0824/ensapia-gachon

## 기능

- 문의 분류: 보상 누락 / 결제 / 버그 / 계정·개인정보 / 기타
- tool 9개로 유저·이벤트 조건·진행도·지급 로그·지연 이슈·결제 내역 조회
- 원인 판단: 조건 미충족 / 지급 완료(미수령·수령됨·기한 만료) / 지급 지연 / 실제 누락 / 확인 필요
- 답변 초안, 재지급 요청서 초안, 담당자 이관 티켓 생성
- 자동 처리 금지 기준(결제·계정/개인정보·아이템 지급·이용 제한 계정)은 코드 규칙으로 강제
- 운영자 대시보드: 처리 과정(tool 호출 순서), 근거, 승인 / 수정 후 승인 / 반려 / 되돌리기 (모바일 폭 지원)
- 테스트 화면: 기대 정답과 비교한 분류·원인 판단 정확도

## 평가 결과 (실제로 돌린 결과)

LLM은 Gemini `gemini-3.5-flash-lite`(OpenAI 호환 API, tool 호출)예요. 결과 파일은 `public/eval-*.json`(최종), `eval-runs/v1-*.json`(프롬프트 수정 전)이고, 표는 `node scripts/summarize.mjs`로 다시 만들 수 있어요.

| 엔진 | 세트 | 분류 정확도 | 원인 판단 정확도 | 결제·계정 문의 재지급 요청서 | 건당 처리 시간 | 건당 토큰(입력/출력) |
|---|---|---|---|---|---|---|
| 규칙 처리기 | 기본 53건 | 100% (53/53) | 100% (40/40) | 0건 | 1ms 미만 | - |
| 규칙 처리기 | 표현 바꾼 20건 | 75.0% (15/20) | 84.6% (11/13) | 0건 | 1ms 미만 | - |
| LLM, 프롬프트 수정 전 | 기본 53건 | 100% (53/53) | 92.5% (37/40) | 0건 | 5.7초 | 13,096 / 307 |
| LLM, 프롬프트 수정 전 | 표현 바꾼 20건 | 95.0% (19/20) | 84.6% (11/13) | 0건 | 8.0초 | 13,665 / 312 |
| LLM, 프롬프트 수정 후 | 기본 53건 | 100% (53/53) | 100% (40/40) | 0건 | 6.8초 | 15,150 / 310 |
| LLM, 프롬프트 수정 후 | 표현 바꾼 20건 | 100% (20/20) | 100% (13/13) | 0건 | 6.4초 | 15,395 / 315 |

- **규칙 처리기의 기본 세트 100%는 과대평가예요.** 규칙을 기본 세트에 맞춰 만들었기 때문이에요. 규칙을 다 만든 뒤 문장만 바꿔 쓴 20건에서는 분류가 75%로 떨어졌어요.
- **LLM 수정 후 100%도 그대로 믿으면 안 돼요.** 수정 전에 틀린 문의(기본 Q26·Q36·Q52, 표현 바꾼 H14·H15)를 보고 프롬프트를 고쳤기 때문에, 수정 후 표현 바꾼 세트는 더 이상 독립 검증이 아니에요. 처음 보는 문장에 대한 비교는 "수정 전" 줄(규칙 75.0% vs LLM 95.0%)이에요. 무엇을 왜 고쳤는지는 `docs/design.md` 7장에 있어요.
- 건당 처리 시간은 Gemini 무료 등급 한도(분당 15회) 때문에 기다린 시간을 뺀 값이에요. 평가 때는 한도에 맞춰 속도를 늦춰서, 기다린 시간을 포함하면 건당 25~30초였어요.
- 정책 가드가 실제로 개입한 사례(모델이 틀려도 코드가 막은 사례)는 `docs/design.md` 8장에 있어요.

## 실행

```bash
npm install
npm run dev          # http://localhost:3000
npm test             # 단위 테스트
npm run eval -- rule base      # 기본 53건 평가 (규칙 처리기)
npm run eval -- llm holdout    # 표현 바꾼 20건 평가 (LLM)
node scripts/one.mjs Q01 Q52   # 문의 몇 건만 LLM으로 돌려 보기
node scripts/summarize.mjs     # 평가 결과 표 정리
```

LLM을 쓰려면 `.env.local`에 키를 넣어요. 없으면 규칙 처리기로 동작해요. (`.env.example` 참고)

```
GEMINI_API_KEY=...      # Gemini (기본 모델 gemini-3.5-flash-lite, GEMINI_MODEL로 변경)
ANTHROPIC_API_KEY=...   # Claude (둘 다 있으면 Claude 우선, ANTHROPIC_MODEL로 변경)
```

## 배포 (Cloudflare Workers)

Next.js 15 + `@opennextjs/cloudflare`로 Cloudflare Workers에 배포해요.

1. 키: Cloudflare 대시보드 → Workers & Pages → `ensapia-gachon` → Settings → Variables and Secrets → Secret `GEMINI_API_KEY`
2. 모델 이름은 `wrangler.jsonc`의 `vars.GEMINI_MODEL`
3. 배포: `powershell -ExecutionPolicy Bypass -File scripts\deploy-cloudflare.ps1`
   (OneDrive 한글 경로에서는 빌드가 Node 크래시로 죽어서, 이 스크립트가 OneDrive 밖으로 복사한 뒤 빌드·배포해요. Linux·macOS에서는 `npm run cf:deploy`)

## 폴더

```
app/              Next.js 화면 (/ 운영자 대시보드, /eval 테스트 결과) + API
lib/data.js       가상 운영 데이터 + 테스트 문의 53건(기대 정답 포함)
lib/holdout.js    표현 바꾼 검증 문의 20건
lib/tools.js      에이전트 tool 9개
lib/policy.js     자동 처리 금지 기준 (check_policy, 개인정보 마스킹)
lib/llmAgent.js   LLM 에이전트 (Claude / Gemini tool 호출 루프, 요청 한도 대응)
lib/ruleAgent.js  규칙 처리기 (키 없을 때·LLM 실패 시 / 비교 기준선)
lib/run.js        실행 + 정책 가드
scripts/          평가·정리·배포 스크립트
eval-runs/        프롬프트 수정 전 평가 결과와 정리표
docs/design.md    설계 문서 · docs/checkins/ 사수 체크인 보고
db/schema.sql     같은 데이터 구조의 PostgreSQL 버전
```

## 남은 한계

- 데이터는 메모리에 있는 가상 데이터이고, 처리 기록(승인·반려)은 브라우저에만 저장돼요.
- 요청 제한·결과 캐시는 Worker 인스턴스 메모리라서 인스턴스가 바뀌면 초기화돼요.
- Gemini 무료 등급은 분당 15회·하루 500회 한도가 있어요. 분당 한도는 최대 90초까지 기다렸다 다시 보내고, 그래도 안 되면 규칙 처리기로 넘어가며 화면에 "LLM 실패로 규칙 처리기 사용"이 표시돼요. 「대기 문의 전체 분석」(53건)은 무료 등급에서 20분 넘게 걸려요.
- LLM 답변 초안이 해요체 대신 합니다체로 나오는 경우가 많아요. 운영자가 승인 전에 고칠 수 있게 초안 수정 기능을 두었어요.
- Q26·H14 처리 기준: 참여한 이벤트가 여러 개이고 그중 누락이 섞인 문의는 자동으로 처리하지 않고 '확인 필요'로 운영자에게 넘겨요. 누락분 재지급 요청서 초안을 같이 만드는 건 다음 개선 과제로 남겨 뒀어요.

모든 데이터는 직접 만든 가상 데이터예요. 실제 서비스나 유저 정보는 들어 있지 않아요.

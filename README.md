# 보상 미지급 문의 처리 에이전트

아바타 서비스에 "이벤트 보상이 안 들어왔어요" 문의가 몰릴 때, 운영자 대신 **조회·대조와 답변 초안**을 맡는 AI 에이전트예요.
판단 근거를 운영자가 보고 승인하면 답변과 재지급이 처리돼요.

ENSAPIA AI 해커톤 (가천대) · 과제 02 · 개발 트랙 · 이재성

## 기능

- 문의 분류: 보상 누락 / 결제 / 버그 / 계정·개인정보 / 기타
- tool 9개로 유저·이벤트 조건·진행도·지급 로그·지연 이슈·결제 내역 조회
- 원인 판단: 조건 미충족 / 지급 완료(미수령·수령됨·기한 만료) / 지급 지연 / 실제 누락 / 확인 필요
- 답변 초안, 재지급 요청서 초안, 담당자 이관 티켓 생성
- 자동 처리 금지 기준(결제·계정/개인정보·아이템 지급)은 코드 규칙으로 강제
- 운영자 대시보드: 처리 과정(tool 호출 순서), 근거, 승인 / 수정 후 승인 / 반려
- 테스트 화면: 기대 정답과 비교한 분류·원인 판단 정확도

## 실행

```bash
npm install
npm run dev          # http://localhost:3000
npm run eval -- rule base      # 기본 53건 평가
npm run eval -- rule holdout   # 표현 바꾼 20건 평가
```

LLM 에이전트를 쓰려면 `.env.local`(또는 Vercel 환경 변수)에 둘 중 하나를 넣어요. 없으면 규칙 처리기로 동작해요.

```
ANTHROPIC_API_KEY=...   # Claude (기본 모델 claude-sonnet-5-5, ANTHROPIC_MODEL로 변경)
GEMINI_API_KEY=...      # Gemini (기본 모델 gemini-2.5-flash, GEMINI_MODEL로 변경)
```

## 폴더

```
app/            Next.js 화면 (/ 운영자 대시보드, /eval 테스트 결과) + API
lib/data.js     가상 운영 데이터 + 테스트 문의 53건(기대 정답 포함)
lib/holdout.js  표현 바꾼 검증 문의 20건
lib/tools.js    에이전트 tool 9개
lib/policy.js   자동 처리 금지 기준 (check_policy, 개인정보 마스킹)
lib/llmAgent.js LLM 에이전트 (Claude / Gemini tool 호출 루프)
lib/ruleAgent.js 규칙 처리기 (키 없을 때 / 비교 기준선)
lib/run.js      실행 + 정책 가드
db/schema.sql   같은 데이터 구조의 PostgreSQL 버전
docs/design.md  설계 문서
```

모든 데이터는 직접 만든 가상 데이터예요. 실제 서비스나 유저 정보는 들어 있지 않아요.

# 프로젝트 규칙 (Claude Code가 매번 읽는 파일)

## 무엇을 만드는지
ENSAPIA AI 해커톤(가천대) 과제 02 「AI 에이전트로 서비스 운영 업무 개선하기」 개발 트랙 제출물.
아바타 서비스의 "이벤트 보상이 안 들어왔어요" 문의를 처리하는 운영자용 AI 에이전트 + 대시보드.
에이전트는 조회·대조·판단·초안까지만 하고, 답변 발송과 재지급은 운영자 승인 후에만 일어난다.

## 절대 깨면 안 되는 것
- 자동 처리 금지 기준은 코드(`lib/policy.js`의 checkPolicy, `lib/run.js`의 enforcePolicy)로 강제한다. LLM 프롬프트로만 막는 방식으로 바꾸지 않는다.
  - 결제 → 결제 담당 이관, 재지급 요청서 금지
  - 계정·개인정보 → 보안 담당 이관, 자동 답변 금지, 개인정보 마스킹
  - 아이템 지급 → 요청서 초안까지만, 실제 지급은 운영자 승인
  - 이용 제한 계정 → 요청서 금지, 운영자 직접 확인
  - 재지급 요청서는 판단이 "실제 누락"일 때만 남는다
- 판단 값은 7개로 고정: 조건 미충족 / 지급 완료(미수령) / 지급 완료(수령됨) / 지급 완료(기한 만료) / 지급 지연 / 실제 누락 / 확인 필요 (보상 누락이 아니면 "이관")
- API 키는 코드·커밋·README·로그 어디에도 쓰지 않는다. `.env.local`(로컬)과 Cloudflare Worker의 Secret에만 둔다.
- 데이터는 전부 가상 데이터. 실제 서비스·실제 유저 정보를 넣지 않는다.
- 평가 숫자는 실제로 돌린 결과만 쓴다. 기본 세트는 규칙과 같이 만들어져서 과대평가된다는 점을 숨기지 않는다.

## 작업 방식
- 코드를 바꾸면 `npm test`와 `npm run build`를 돌려서 통과를 확인한다.
- 화면은 한국어, 수수하고 깔끔하게. 화려한 그라데이션·이모지 남발 금지.
- 커밋은 작은 단위로, 한국어 메시지.

## 명령어
- `npm run dev` / `npm run build` / `npm test`
- `npm run eval -- rule base`, `npm run eval -- rule holdout`, `npm run eval -- llm holdout`, `npm run eval -- llm base` → `public/eval-<세트>-<모드>.json`

## 배포 (Cloudflare Workers, @opennextjs/cloudflare)
- 주소: https://ensapia-gachon.bgogi08.workers.dev · 설정은 `wrangler.jsonc`(모델 이름 vars), 키는 대시보드 Secret `GEMINI_API_KEY`
- OneDrive 한글 경로에서는 OpenNext 빌드가 Node 크래시(0xC0000409)로 죽는다. OneDrive 밖으로 복사(.env.local 제외)해서 `npx opennextjs-cloudflare build && npx opennextjs-cloudflare deploy`
- Gemini 무료 등급은 모델별 분당 15회·하루 500회. 평가 스크립트는 GEMINI_RPM=14로 속도를 맞추고 429면 retryDelay만큼 기다린다.

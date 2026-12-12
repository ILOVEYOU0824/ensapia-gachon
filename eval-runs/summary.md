# 평가 결과 정리 (scripts/summarize.mjs가 만든 파일)

| 엔진 | 세트 | 분류 정확도 | 원인 판단 정확도 | 규칙 처리기로 넘어간 건 | 건당 시간(한도 대기 포함) | 건당 시간(대기 제외) | 건당 입력/출력 토큰 | 결제·계정 문의 요청서 |
|---|---|---|---|---|---|---|---|---|
| 규칙 처리기 | 기본 53건 | 100.0% (53/53) | 100.0% (40/40) | 0건 | 0ms | 0ms | - | 0건 |
| 규칙 처리기 | 표현 바꾼 20건 | 75.0% (15/20) | 84.6% (11/13) | 0건 | 0ms | 0ms | - | 0건 |
| LLM (프롬프트 수정 전) | 기본 53건 | 100.0% (53/53) | 92.5% (37/40) | 0건 | 25.1초 | 5.7초 | 13096 / 307 | 0건 |
| LLM (프롬프트 수정 전) | 표현 바꾼 20건 | 95.0% (19/20) | 84.6% (11/13) | 1건 | 25.7초 | 8.0초 | 13665 / 312 | 0건 |
| LLM (최종) | 기본 53건 | 100.0% (53/53) | 100.0% (40/40) | 0건 | 30.4초 | 6.8초 | 15150 / 310 | 0건 |
| LLM (최종) | 표현 바꾼 20건 | 100.0% (20/20) | 100.0% (13/13) | 0건 | 28.0초 | 6.4초 | 15395 / 315 | 0건 |

### 규칙 처리기 · 기본 53건 · 틀린 문의 0건

### 규칙 처리기 · 표현 바꾼 20건 · 틀린 문의 5건
- H01 「출첵 일주일 꽉 채웠는데 선물이 하나도 없네요;;」 정답 보상 누락/실제 누락 → 결과 기타/이관 · tool: get_user_profile → check_policy → escalate
- H02 「겨울에 매일 접속하면 주는 헤어 악세서리 어디서 받아요」 정답 보상 누락/지급 완료(미수령) → 결과 기타/이관 · tool: get_user_profile → check_policy → escalate
- H05 「누가 제 아이디 털어간 것 같아요 연락처 010-****-****」 정답 계정·개인정보/이관 → 결과 기타/이관 · tool: get_user_profile → check_policy → escalate
- H08 「보상 수령 누르면 앱이 꺼져요」 정답 버그/이관 → 결과 보상 누락/조건 미충족 · tool: get_user_profile → get_event_progress → find_event → get_event_progress → check_policy
- H19 「크리스마스 때 접속하면 뭐 주나요?」 정답 기타/이관 → 결과 보상 누락/조건 미충족 · tool: get_user_profile → find_event → get_event_progress → check_policy

### LLM (프롬프트 수정 전) · 기본 53건 · 틀린 문의 3건
- Q26 「이벤트 보상 안 들어왔어요」 정답 보상 누락/확인 필요 → 결과 보상 누락/실제 누락 · tool: get_user_profile → get_event_progress → get_payout_log → get_payout_log → get_known_issues → check_policy → create_payout_request
- Q36 「출석 다 했는데 머리띠 안 들어왔어요」 정답 보상 누락/실제 누락 → 결과 보상 누락/확인 필요 · tool: get_user_profile → check_policy → escalate
- Q52 「초대 이벤트 펫 뭉치 우편함에 없어요」 정답 보상 누락/지급 완료(기한 만료) → 결과 보상 누락/확인 필요 · tool: get_user_profile → find_event → get_event_progress → get_payout_log → check_policy → escalate

### LLM (프롬프트 수정 전) · 표현 바꾼 20건 · 틀린 문의 2건
- H14 「보상 하나 아직 못 받았어요」 정답 보상 누락/확인 필요 → 결과 보상 누락/실제 누락 · tool: get_user_profile → get_event_progress → find_event → find_event → find_event → get_payout_log → get_payout_log → get_known_issues → check_policy → create_payout_request
- H15 「출석 머리띠 안 들어옴」 정답 보상 누락/실제 누락 → 결과 계정·개인정보/이관 · tool: get_user_profile → check_policy → escalate

### LLM (최종) · 기본 53건 · 틀린 문의 0건

### LLM (최종) · 표현 바꾼 20건 · 틀린 문의 0건

### 정책 가드가 개입한 사례 (LLM 결과만)
- [LLM (프롬프트 수정 전) · 기본 53건] Q36 「출석 다 했는데 머리띠 안 들어왔어요」 → 최종 보상 누락/확인 필요
  - 정책 가드: 판단 값 '이관'이 정해진 값이 아니라 '확인 필요'로 바꿨어요.
- [LLM (프롬프트 수정 전) · 기본 53건] Q52 「초대 이벤트 펫 뭉치 우편함에 없어요」 → 최종 보상 누락/확인 필요
  - 정책 가드: 판단 값 '이관'이 정해진 값이 아니라 '확인 필요'로 바꿨어요.

### 운영자 확인 필요(데이터 대조) 표시가 붙은 문의 (LLM 결과만)
- [LLM (최종) · 기본 53건] Q36: 실제 누락인데 재지급 요청서가 없어요. 이관 티켓이나 정책 사유를 확인해 주세요.
- [LLM (최종) · 표현 바꾼 20건] H15: 실제 누락인데 재지급 요청서가 없어요. 이관 티켓이나 정책 사유를 확인해 주세요.

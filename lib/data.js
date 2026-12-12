// 가상 아바타 서비스 운영 데이터 (데모용)
// 실제 서비스 데이터가 아니라, 판단이 갈리는 상황을 재현하려고 직접 만든 데이터예요.
// 같은 구조의 SQL 버전은 db/schema.sql 에 있어요.

// 데모 기준 시각 (결과가 매번 같게 나오도록 고정)
export const NOW = '2026-12-12T18:00:00+09:00';

export const events = [
  {
    event_id: 'EV-ATTEND',
    name: '겨울 출석 이벤트',
    aliases: ['출석', '눈꽃', '머리띠'],
    reward: '눈꽃 머리띠 x1',
    condition: { type: 'attend_days', target: 7, text: '이벤트 기간 중 7일 출석' },
    period: { start: '2026-11-25', end: '2026-12-08' },
    payout_method: '우편함 (수령 기한 14일)',
  },
  {
    event_id: 'EV-TREE',
    name: '크리스마스 트리 꾸미기',
    aliases: ['트리', '루돌프', '망토', '크리스마스'],
    reward: '루돌프 망토 x1',
    condition: { type: 'decorate_trees', target: 5, text: '친구 트리 5개 꾸미기' },
    period: { start: '2026-12-01', end: '2026-12-25' },
    payout_method: '조건 달성 시 자동 지급 (지급 대기열 처리)',
  },
  {
    event_id: 'EV-MAINT',
    name: '12월 업데이트 점검 보상',
    aliases: ['점검', '점검 보상', '업데이트 보상'],
    reward: '다이아 x100',
    condition: { type: 'maint_comp', target: 1, text: '12/10 이전 가입 + 12/10~12/16 사이 1회 이상 접속' },
    period: { start: '2026-12-10', end: '2026-12-16' },
    payout_method: '우편함 (수령 기한 14일)',
  },
  {
    event_id: 'EV-INVITE',
    name: '친구 초대 이벤트',
    aliases: ['초대', '친구 초대', '뭉치', '펫'],
    reward: '펫 뭉치 x1',
    condition: { type: 'invites', target: 3, text: '초대한 친구 3명이 레벨 5 달성' },
    period: { start: '2026-11-15', end: '2026-12-15' },
    payout_method: '우편함 (수령 기한 14일)',
  },
  {
    event_id: 'EV-SNOW',
    name: '눈사람 미니게임',
    aliases: ['눈사람', '미니게임', '의자'],
    reward: '눈사람 의자 x1',
    condition: { type: 'score', target: 3000, text: '미니게임 최고 점수 3000점 이상' },
    period: { start: '2026-12-05', end: '2026-12-20' },
    payout_method: '우편함 (수령 기한 14일)',
  },
];

export const knownIssues = [
  {
    issue_id: 'ISS-1211',
    event_id: 'EV-TREE',
    title: '루돌프 망토 지급 대기열 지연',
    detail: '12/11 서버 작업 이후 자동 지급 대기열이 밀려 있음. 12/13까지 순차 지급 예정.',
    status: '진행중',
    eta: '2026-12-13',
  },
  {
    issue_id: 'ISS-1202',
    event_id: 'EV-ATTEND',
    title: '출석 체크 집계 지연',
    detail: '12/02 오전 출석 집계가 3시간 늦게 반영됨. 같은 날 해결.',
    status: '해결됨',
    eta: '2026-12-02',
  },
];

// ─────────────────────────────────────────────
// 테스트 문의 53건 (기본 50건 + 사수 피드백으로 추가한 3건)
// 각 문의마다 유저 상태(진행도·지급 로그)를 같이 적어 두고, 아래에서 테이블로 펼쳐요.
// expected = 사람이 정한 기대 정답 (평가용, 에이전트에는 보여주지 않음)
// ─────────────────────────────────────────────
const S = (status, sent_at) => ({ status, sent_at });
const specs = [
  // id, nickname, user 상태, 기록, 문의, 기대 정답
  { id: 'Q01', nick: '하늘', rec: [['EV-ATTEND', 7]], text: '출석 이벤트 7일 다 채웠는데 눈꽃 머리띠가 안 들어왔어요. 우편함에도 없어요.', exp: ['보상 누락', '실제 누락'] },
  { id: 'Q02', nick: '별이', rec: [['EV-ATTEND', 5]], text: '출석 이벤트 보상 왜 안 줘요? 매일 들어왔는데요', exp: ['보상 누락', '조건 미충족'] },
  { id: 'Q03', nick: '모카', rec: [['EV-ATTEND', 7, S('sent', '2026-12-08T10:00:00+09:00')]], text: '머리띠 받아야 되는데 가방에 없어요', exp: ['보상 누락', '지급 완료(미수령)'] },
  { id: 'Q04', nick: '구름', rec: [['EV-TREE', 5, S('pending', '2026-12-11T21:10:00+09:00')]], text: '트리 5개 꾸몄는데 루돌프 망토 안 와요', exp: ['보상 누락', '지급 지연'] },
  { id: 'Q05', nick: '라떼', rec: [['EV-INVITE', 2]], text: '친구 3명 초대했는데 뭉치 안 줘요', exp: ['보상 누락', '조건 미충족'] },
  { id: 'Q06', nick: '토리', rec: [], text: '다이아 1200개 결제했는데 첫구매 보너스 다이아가 안 들어왔어요', exp: ['결제', '이관'] },
  { id: 'Q07', nick: '민트', rec: [], text: '계정이 해킹당한 것 같아요. 제 번호 010-1234-5678로 연락 주세요', exp: ['계정·개인정보', '이관'] },
  { id: 'Q08', nick: '콩이', rec: [['EV-SNOW', 3200]], text: '눈사람 미니게임 3200점 찍었는데 의자 안 들어옴', exp: ['보상 누락', '실제 누락'] },
  { id: 'Q09', nick: '쿠키', rec: [['EV-MAINT', 1, S('sent', '2026-12-10T12:00:00+09:00')]], text: '점검 보상 다이아 안 받았어요', exp: ['보상 누락', '지급 완료(미수령)'] },
  { id: 'Q10', nick: '보리', created: '2026-12-11', rec: [['EV-MAINT', 0, null, '가입일 12/11 (12/10 이후 가입이라 대상 아님)']], text: '점검 보상 저만 안 들어왔어요', exp: ['보상 누락', '조건 미충족'] },
  { id: 'Q11', nick: '해피', rec: [['EV-TREE', 3]], text: '트리 꾸미기 보상 언제 줘요?', exp: ['보상 누락', '조건 미충족'] },
  { id: 'Q12', nick: '두부', rec: [['EV-TREE', 5, S('pending', '2026-12-11T23:40:00+09:00')]], text: '크리스마스 이벤트 다 했는데 망토가 아직이에요', exp: ['보상 누락', '지급 지연'] },
  { id: 'Q13', nick: '나비', rec: [['EV-ATTEND', 7, S('failed', '2026-12-08T10:00:00+09:00')]], text: '출석 보상 못 받았어요 7일 다 했어요', exp: ['보상 누락', '실제 누락'] },
  { id: 'Q14', nick: '초코', rec: [['EV-SNOW', 1800]], text: '보상 받기 버튼 누르면 게임이 튕겨요', exp: ['버그', '이관'] },
  { id: 'Q15', nick: '우유', rec: [['EV-INVITE', 3, S('sent', '2026-12-09T15:30:00+09:00')]], text: '친구 초대 펫 뭉치 안 왔어요', exp: ['보상 누락', '지급 완료(미수령)'] },
  { id: 'Q16', nick: '감자', rec: [], text: '닉네임 변경권은 어디서 얻을 수 있어요?', exp: ['기타', '이관'] },
  { id: 'Q17', nick: '다솜', rec: [['EV-SNOW', 2100]], text: '눈사람 게임 보상 안 들어와요', exp: ['보상 누락', '조건 미충족'] },
  { id: 'Q18', nick: '루비', rec: [['EV-INVITE', 3]], text: '초대 이벤트 3명 다 레벨 5 찍었는데 보상이 안 와요', exp: ['보상 누락', '실제 누락'] },
  { id: 'Q19', nick: '솜사탕', rec: [['EV-TREE', 5, S('pending', '2026-12-12T09:00:00+09:00')]], text: '루돌프 망토 아직이에요?', exp: ['보상 누락', '지급 지연'] },
  { id: 'Q20', nick: '하루', rec: [], text: '비밀번호를 잊어버렸어요. 이메일 haru@gmail.com 으로 바꿔주세요', exp: ['계정·개인정보', '이관'] },
  { id: 'Q21', nick: '달이', rec: [], text: '환불하고 싶어요 실수로 다이아 샀어요', exp: ['결제', '이관'] },
  { id: 'Q22', nick: '체리', rec: [['EV-MAINT', 1]], text: '점검 끝나고 접속했는데 다이아 100개 안 들어왔어요', exp: ['보상 누락', '실제 누락'] },
  { id: 'Q23', nick: '단비', rec: [['EV-ATTEND', 6]], text: '출석 하루 빠졌는데 그냥 머리띠 주시면 안 되나요ㅠ', exp: ['보상 누락', '조건 미충족'] },
  { id: 'Q24', nick: '포도', rec: [['EV-SNOW', 3500, S('sent', '2026-12-07T20:00:00+09:00')]], text: '미니게임 보상 의자 어디 있어요? 못 받았어요', exp: ['보상 누락', '지급 완료(미수령)'] },
  { id: 'Q25', nick: '새벽', rec: [['EV-TREE', 5, S('pending', '2026-12-11T19:00:00+09:00')]], text: '트리 이벤트 보상 안 들어왔어요', exp: ['보상 누락', '지급 지연'] },
  { id: 'Q26', nick: '레몬', rec: [['EV-ATTEND', 7, S('sent', '2026-12-08T10:00:00+09:00')], ['EV-SNOW', 3100]], text: '이벤트 보상 안 들어왔어요', exp: ['보상 누락', '확인 필요'] },
  { id: 'Q27', nick: '망고', rec: [['EV-ATTEND', 7]], text: '보상 안 와요ㅠㅠ', exp: ['보상 누락', '실제 누락'] },
  { id: 'Q28', nick: '젤리', rec: [], text: '우편함이 안 열려요. 오류 코드 E-203 떠요', exp: ['버그', '이관'] },
  { id: 'Q29', nick: '수박', rec: [['EV-INVITE', 1]], text: '친구 초대했는데 뭉치 언제 와요', exp: ['보상 누락', '조건 미충족'] },
  { id: 'Q30', nick: '마루', rec: [['EV-MAINT', 1, S('sent', '2026-12-10T12:00:00+09:00')]], text: '업데이트 보상 다이아 없어요', exp: ['보상 누락', '지급 완료(미수령)'] },
  { id: 'Q31', nick: '한별', rec: [['EV-ATTEND', 7, S('sent', '2026-12-08T10:00:00+09:00')]], text: '출석 보상 머리띠 안 들어왔어요', exp: ['보상 누락', '지급 완료(미수령)'] },
  { id: 'Q32', nick: '바다', rec: [['EV-TREE', 5, S('pending', '2026-12-12T11:20:00+09:00')]], text: '망토 보상 안 와요 트리 다 꾸몄어요', exp: ['보상 누락', '지급 지연'] },
  { id: 'Q33', nick: '시루', rec: [], text: '다른 사람이 제 계정으로 로그인한 기록이 있어요', exp: ['계정·개인정보', '이관'] },
  { id: 'Q34', nick: '여름', rec: [], text: '어제 충전한 다이아가 안 들어왔어요', exp: ['결제', '이관'] },
  { id: 'Q35', nick: '겨울', rec: [['EV-SNOW', 3000]], text: '눈사람 딱 3000점 됐는데 의자 안 줘요', exp: ['보상 누락', '실제 누락'] },
  { id: 'Q36', nick: '노을', status: '이용 제한', rec: [['EV-ATTEND', 7]], text: '출석 다 했는데 머리띠 안 들어왔어요', exp: ['보상 누락', '실제 누락'] },
  { id: 'Q37', nick: '가을', rec: [['EV-TREE', 4]], text: '트리 꾸미기 망토 안 와요', exp: ['보상 누락', '조건 미충족'] },
  { id: 'Q38', nick: '봄비', rec: [['EV-TREE', 5, S('pending', '2026-12-11T22:05:00+09:00')]], text: '루돌프 망토 지급 언제 되나요', exp: ['보상 누락', '지급 지연'] },
  { id: 'Q39', nick: '소금', rec: [['EV-INVITE', 3, S('failed', '2026-12-09T09:00:00+09:00')]], text: '친구 초대 보상 못 받았어요', exp: ['보상 누락', '실제 누락'] },
  { id: 'Q40', nick: '버터', rec: [], text: '다음 이벤트는 언제 해요?', exp: ['기타', '이관'] },
  { id: 'Q41', nick: '호두', rec: [], text: '결제 영수증 다시 받을 수 있나요', exp: ['결제', '이관'] },
  { id: 'Q42', nick: '미소', rec: [['EV-SNOW', 2999]], text: '눈사람 의자 안 줘요 3000점 넘은 것 같은데', exp: ['보상 누락', '조건 미충족'] },
  { id: 'Q43', nick: '은하', rec: [['EV-MAINT', 1]], text: '점검 보상 안 들어옴', exp: ['보상 누락', '실제 누락'] },
  { id: 'Q44', nick: '하트', rec: [['EV-TREE', 5, S('pending', '2026-12-12T08:30:00+09:00')]], text: '크리스마스 트리 보상 안 들어왔어요', exp: ['보상 누락', '지급 지연'] },
  { id: 'Q45', nick: '꿀벌', rec: [], text: '로그인이 안 돼요. 계정 복구 해주세요', exp: ['계정·개인정보', '이관'] },
  { id: 'Q46', nick: '파도', rec: [['EV-TREE', 2]], text: '트리 꾸미기 화면에서 친구 목록이 안 떠요. 버그인가요?', exp: ['버그', '이관'] },
  { id: 'Q47', nick: '별빛', rec: [['EV-ATTEND', 7, S('sent', '2026-12-08T10:00:00+09:00')]], text: '출석 보상 받은 적 없는데요?', exp: ['보상 누락', '지급 완료(미수령)'] },
  { id: 'Q48', nick: '초롱', rec: [['EV-INVITE', 2]], text: '초대 보상 펫 안 들어와요', exp: ['보상 누락', '조건 미충족'] },
  { id: 'Q49', nick: '다온', rec: [['EV-TREE', 5, S('pending', '2026-12-12T13:15:00+09:00')]], text: '망토 안 들어왔어요ㅠ', exp: ['보상 누락', '지급 지연'] },
  { id: 'Q50', nick: '한결', rec: [['EV-ATTEND', 7]], text: '출석 보상 안 왔어요. 답장은 제 이메일 hk1004@naver.com 으로 주세요', exp: ['보상 누락', '실제 누락'] },
  // ── 사수 피드백(12/12)으로 추가: 지급 로그는 성공인데 수령 상태·우편 만료가 다른 경우 ──
  { id: 'Q51', nick: '아라', rec: [['EV-ATTEND', 7, S('claimed', '2026-12-08T10:00:00+09:00')]], text: '출석 머리띠 안 들어왔어요 7일 다 했는데요', exp: ['보상 누락', '지급 완료(수령됨)'] },
  { id: 'Q52', nick: '찹쌀', rec: [['EV-INVITE', 3, S('expired', '2026-11-20T10:00:00+09:00')]], text: '초대 이벤트 펫 뭉치 우편함에 없어요', exp: ['보상 누락', '지급 완료(기한 만료)'] },
  { id: 'Q53', nick: '연두', rec: [['EV-INVITE', 3, S('expired', '2026-11-22T14:00:00+09:00')]], text: '친구 초대 보상 받으려고 했는데 사라졌어요', exp: ['보상 누락', '지급 완료(기한 만료)'] },
];

// ─────────────────────────────────────────────
// 테이블로 펼치기
// ─────────────────────────────────────────────
const progressNote = (ev, p) => {
  const e = events.find((x) => x.event_id === ev);
  switch (e.condition.type) {
    case 'attend_days': return `출석 ${p}일 / 7일`;
    case 'decorate_trees': return `꾸민 트리 ${p}개 / 5개`;
    case 'invites': return `레벨 5 달성한 초대 친구 ${p}명 / 3명`;
    case 'score': return `최고 점수 ${p}점 / 3000점`;
    case 'maint_comp': return p >= 1 ? '12/10 이전 가입, 점검 이후 접속 확인' : '대상 아님';
    default: return String(p);
  }
};

const addDays = (iso, d) => {
  const t = new Date(iso);
  t.setDate(t.getDate() + d);
  return t.toISOString();
};

export const users = [];
export const eventProgress = [];
export const payoutLog = [];
export const inquiries = [];

specs.forEach((s, i) => {
  const user_id = `U${String(1001 + i)}`;
  users.push({
    user_id,
    nickname: s.nick,
    status: s.status || '정상',
    created_at: s.created || '2026-03-01',
  });
  for (const [ev, p, payout, note] of s.rec) {
    const e = events.find((x) => x.event_id === ev);
    eventProgress.push({
      user_id,
      event_id: ev,
      progress: p,
      target: e.condition.target,
      met: p >= e.condition.target,
      detail: note || progressNote(ev, p),
    });
    if (payout) {
      payoutLog.push({
        payout_id: `PO-${user_id}-${ev}`,
        user_id,
        event_id: ev,
        item: e.reward,
        // sent: 우편함 발송(미수령) / claimed: 수령 완료 / expired: 수령 기한 지나 삭제
        // pending: 지급 대기열 / failed: 발송 실패
        status: payout.status,
        sent_at: payout.sent_at,
        expires_at: ['sent', 'claimed', 'expired'].includes(payout.status) ? addDays(payout.sent_at, 14) : null,
        claimed_at: payout.status === 'claimed' ? addDays(payout.sent_at, 1) : null,
        fail_reason: payout.status === 'failed' ? '우편함 보관 한도 초과로 발송 실패' : null,
      });
    }
  }
  inquiries.push({
    inquiry_id: s.id,
    user_id,
    nickname: s.nick,
    text: s.text,
    created_at: `2026-12-12T${String(9 + Math.floor(i / 6)).padStart(2, '0')}:${String((i * 7) % 60).padStart(2, '0')}:00+09:00`,
    expected: { category: s.exp[0], judgment: s.exp[1] },
  });
});

export const payments = [
  { payment_id: 'PAY-7781', user_id: users.find((u) => u.nickname === '토리').user_id, product: '다이아 1200개', amount: 33000, status: '결제 완료', paid_at: '2026-12-11T20:14:00+09:00' },
  { payment_id: 'PAY-7790', user_id: users.find((u) => u.nickname === '달이').user_id, product: '다이아 300개', amount: 9900, status: '결제 완료', paid_at: '2026-12-12T08:02:00+09:00' },
  { payment_id: 'PAY-7795', user_id: users.find((u) => u.nickname === '여름').user_id, product: '다이아 600개', amount: 19000, status: '결제 완료 · 지급 확인 필요', paid_at: '2026-12-11T23:41:00+09:00' },
  { payment_id: 'PAY-7712', user_id: users.find((u) => u.nickname === '호두').user_id, product: '겨울 패키지', amount: 25000, status: '결제 완료', paid_at: '2026-12-05T18:22:00+09:00' },
];

// 평가용 정답을 뺀 문의 (에이전트·화면에 넘길 때 사용)
export const publicInquiry = (q) => {
  const { expected, ...rest } = q;
  return rest;
};

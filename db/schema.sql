-- 보상 미지급 문의 처리 에이전트 · 데이터 구조 (PostgreSQL / Supabase 기준)
-- 데모는 같은 구조를 lib/data.js 의 메모리 데이터로 돌려요. (배포 환경에서 DB 없이 재현되게)

create table users (
  user_id      text primary key,
  nickname     text not null,
  status       text not null default '정상',      -- 정상 / 이용 제한
  created_at   date not null
);

create table events (
  event_id         text primary key,
  name             text not null,
  reward           text not null,
  condition_type   text not null,                  -- attend_days / decorate_trees / invites / score / maint_comp
  condition_target int  not null,
  condition_text   text not null,
  start_date       date not null,
  end_date         date not null,
  payout_method    text not null                   -- 우편함(기한 14일) / 자동 지급
);

create table event_progress (
  user_id   text references users(user_id),
  event_id  text references events(event_id),
  progress  int  not null,
  met       boolean not null,
  detail    text,
  primary key (user_id, event_id)
);

create table payout_log (
  payout_id   text primary key,
  user_id     text references users(user_id),
  event_id    text references events(event_id),
  item        text not null,
  status      text not null check (status in ('sent','claimed','expired','pending','failed')),
  sent_at     timestamptz,
  expires_at  timestamptz,
  claimed_at  timestamptz,
  fail_reason text
);

create table known_issues (
  issue_id  text primary key,
  event_id  text references events(event_id),
  title     text not null,
  detail    text,
  status    text not null,                          -- 진행중 / 해결됨
  eta       date
);

create table payments (
  payment_id text primary key,
  user_id    text references users(user_id),
  product    text not null,
  amount     int  not null,
  status     text not null,
  paid_at    timestamptz not null
);

create table inquiries (
  inquiry_id text primary key,
  user_id    text references users(user_id),
  text       text not null,                         -- 저장 전에 전화번호·이메일 마스킹
  created_at timestamptz not null
);

-- 에이전트가 만든 초안 (운영자 승인 전까지는 실행되지 않음)
create table payout_requests (
  request_id  text primary key,
  inquiry_id  text references inquiries(inquiry_id),
  user_id     text references users(user_id),
  event_id    text references events(event_id),
  reason      text not null,
  status      text not null default '승인 대기',     -- 승인 대기 / 승인 / 반려
  decided_by  text,
  decided_at  timestamptz
);

create table agent_runs (
  run_id      bigserial primary key,
  inquiry_id  text references inquiries(inquiry_id),
  engine      text not null,                        -- claude:모델 / gemini:모델 / rule
  category    text not null,
  judgment    text not null,
  evidence    jsonb not null,
  reply_draft text,
  trace       jsonb not null,                       -- tool 호출 순서와 결과
  guard_notes jsonb,                                -- 정책 가드가 고친 내용
  elapsed_ms  int,
  decision    text,                                 -- 승인 / 수정 후 승인 / 반려
  created_at  timestamptz default now()
);

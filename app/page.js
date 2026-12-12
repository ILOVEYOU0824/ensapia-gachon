'use client';

import { useEffect, useMemo, useState } from 'react';
import TopBar from './TopBar';
import Icon from './Icon';

const TOOL_LABEL = {
  get_user_profile: '유저',
  find_event: '이벤트',
  get_event_progress: '진행도',
  get_payout_log: '지급 로그',
  get_known_issues: '지연 공지',
  get_payment_history: '결제 내역',
  check_policy: '정책 확인',
  create_payout_request: '요청서 작성',
  escalate: '이관',
  submit_result: '결과 제출',
};

const LS_RESULTS = 'ensapia.results.v1';
const LS_DECISIONS = 'ensapia.decisions.v1';

const load = (k) => {
  try { return JSON.parse(localStorage.getItem(k) || '{}'); } catch { return {}; }
};
const save = (k, v) => {
  try { localStorage.setItem(k, JSON.stringify(v)); } catch {}
};

// 문의 상태: 새 문의(분석 전) / 확인 필요(분석됨, 상담사 결정 전) / 처리 완료(승인·반려)
const statusOf = (id, results, decisions) => {
  if (decisions[id]) return 'done';
  if (results[id]) return 'review';
  return 'new';
};

const fmtTime = (iso) => (iso ? iso.slice(5, 16).replace('T', ' ').replace('-', '/') : '');
// 상담사가 처리한 시각은 브라우저(한국) 시간으로 보여 줌. toISOString()은 UTC라서 그대로 자르면 9시간 어긋나요.
const fmtLocal = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  const p = (n) => String(n).padStart(2, '0');
  return `${p(d.getMonth() + 1)}/${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
};
// 받침이 있으면 '으로', 없거나 ㄹ 받침이면 '로' (예: 결제 담당으로, 운영자 직접 확인으로)
const ro = (w = '') => {
  const c = w.charCodeAt(w.length - 1) - 0xac00;
  if (c < 0 || c > 11171) return w + '로';
  const jong = c % 28;
  return w + (jong === 0 || jong === 8 ? '로' : '으로');
};
const sec = (ms) => (ms == null ? '-' : ms >= 1000 ? `${(ms / 1000).toFixed(1)}초` : `${ms}ms`);

// 판단 값(7개 고정 + 이관)을 상담사가 바로 이해하는 문장·짧은 표시·아이콘으로 풀어 줌. 판단 값 자체는 바꾸지 않아요.
function verdictOf(r) {
  switch (r.judgment) {
    case '실제 누락':
      return { tone: 'red', icon: 'alert', short: '실제 누락', title: '보상이 실제로 빠졌어요', next: '' };
    case '지급 완료(미수령)':
      return { tone: 'green', icon: 'inbox', short: '우편함에 있음', title: '보상은 이미 우편함에 있어요', next: '우편함에서 받는 방법을 안내하면 돼요.' };
    case '지급 완료(수령됨)':
      return { tone: 'green', icon: 'check', short: '이미 받음', title: '유저가 이미 보상을 받았어요', next: '가방(보관함)을 확인하도록 안내하면 돼요.' };
    case '지급 완료(기한 만료)':
      return { tone: 'amber', icon: 'clock', short: '수령 기한 지남', title: '우편함 수령 기한이 지났어요', next: '' };
    case '지급 지연':
      return { tone: 'amber', icon: 'clock', short: '지급 지연', title: '서버 문제로 지급이 늦어지고 있어요', next: '지연 공지와 예상 시점을 안내하면 돼요.' };
    case '조건 미충족':
      return { tone: 'gray', icon: 'lookup', short: '조건 미충족', title: '이벤트 조건을 아직 다 채우지 않았어요', next: '남은 조건을 안내하면 돼요.' };
    case '확인 필요':
      return { tone: 'amber', icon: 'lookup', short: '확인 필요', title: '어떤 보상인지 더 확인이 필요해요', next: '유저에게 어떤 이벤트 보상인지 되물어 보세요.' };
    case '이관':
      return { tone: 'gray', icon: 'handoff', short: `${r.policy?.handoff_team || r.category} 이관`, title: `${r.category} 문의예요`, next: '' };
    default:
      return { tone: 'gray', icon: 'lookup', short: r.judgment, title: r.judgment, next: '' };
  }
}

// 판단 결과로 '다음에 할 일'과 운영자 확인으로 간 이유를 짧게 만듦. 결과에 이미 있는 값만 씀(판단을 새로 하지 않음).
// kind는 문의함 위 요약 숫자에 씀: payout(요청서 승인 대기) / reply(안내 승인 대기) / operator(운영자 확인) / handoff(이관)
const GUIDE = ['지급 완료(미수령)', '지급 완료(수령됨)', '지급 지연', '조건 미충족'];
function shortReason(r) {
  // 계정 상태 같은 정책 사유는 문의 분류 정책(policy.reasons)이나 근거(evidence)에 들어 있어요.
  const reasons = [...(r.policy?.reasons || []), ...(r.evidence || [])];
  for (const t of reasons) {
    const m = t.match(/계정 상태가 '([^']+)'/);
    if (m) return `${m[1]} 계정`;
  }
  const first = r.policy?.reasons?.[0] || '';
  return first ? first.split(/[.,]/)[0] : '재지급 요청서 없음';
}
function nextActionOf(r) {
  const j = r.judgment;
  if (r.payout_requests?.length) return { kind: 'payout', text: '재지급 요청서 · 승인 대기' };
  if (j === '이관') {
    const team = r.policy?.handoff_team || r.escalations?.[0]?.team || r.category;
    return { kind: 'handoff', text: `${team} 이관` + (r.policy?.auto_reply_allowed === false ? ' · 자동 답변 없음' : '') };
  }
  if (GUIDE.includes(j)) return { kind: 'reply', text: '안내 답변 · 승인 대기' };
  if (j === '지급 완료(기한 만료)') return { kind: 'operator', text: '운영자 확인 · 기한 만료 재지급 판단' };
  if (j === '확인 필요') return { kind: 'operator', text: '운영자 확인 · 어떤 보상인지 불분명' };
  if (j === '실제 누락') return { kind: 'operator', text: '운영자 확인 · ' + shortReason(r) };
  return { kind: 'operator', text: '운영자 확인' };
}

// 목록 줄에서는 점 옆 짧은 표시(v.short)와 겹치는 앞부분을 빼요. 예: '결제 담당 이관' + '결제 담당 이관' → 한 번만
function rowAction(r, v) {
  const t = nextActionOf(r).text;
  return t.startsWith(v.short) ? t.slice(v.short.length).replace(/^ · /, '') : t;
}

export default function Dashboard() {
  const [data, setData] = useState(null);
  const [live, setResults] = useState({}); // 이 브라우저에서 지금 실행한 결과
  const [saved, setSaved] = useState({}); // 12/12 LLM 평가 때 저장된 결과
  const [savedMeta, setSavedMeta] = useState(null);
  // 지금 실행한 결과가 있으면 그걸, 없으면 저장된 결과를 보여 줘요.
  const results = useMemo(() => ({ ...saved, ...live }), [saved, live]);
  const [decisions, setDecisions] = useState({});
  const [sel, setSel] = useState(null);
  const [tab, setTab] = useState('review');
  const [busy, setBusy] = useState({});
  const [errors, setErrors] = useState({});
  const [mode, setMode] = useState('auto');
  const [showNew, setShowNew] = useState(false);
  const [extra, setExtra] = useState([]); // 직접 입력한 문의
  const [toast, setToast] = useState(null);

  useEffect(() => {
    fetch('/api/data').then((r) => r.json()).then(setData);
    fetch('/api/saved')
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (!j) return;
        setSaved(j.results || {});
        setSavedMeta(j.meta || null);
      })
      .catch(() => {});
    const r = load(LS_RESULTS);
    const d = load(LS_DECISIONS);
    setResults(r);
    setDecisions(d);
    // 이미 분석해 둔 문의가 있으면 「확인 필요」부터 보여 줌
    if (Object.keys(r).some((id) => !d[id])) setTab('review');
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 6000);
    return () => clearTimeout(t);
  }, [toast]);

  const all = useMemo(() => (data ? [...extra, ...data.inquiries] : []), [data, extra]);
  const counts = useMemo(() => {
    const c = { new: 0, review: 0, done: 0 };
    all.forEach((q) => c[statusOf(q.inquiry_id, results, decisions)]++);
    return c;
  }, [all, results, decisions]);
  const shown = all.filter((q) => statusOf(q.inquiry_id, results, decisions) === tab);
  const todo = useMemo(() => {
    const c = { payout: 0, reply: 0, operator: 0, handoff: 0 };
    let n = 0;
    all.forEach((q) => {
      const r = results[q.inquiry_id];
      if (!r || decisions[q.inquiry_id]) return;
      c[nextActionOf(r).kind]++;
      n++;
    });
    return n ? c : null;
  }, [all, results, decisions]);
  const running = Object.values(busy).filter(Boolean).length;

  const avgMs = useMemo(() => {
    const v = Object.values(live).map(workMs).filter((x) => typeof x === 'number');
    return v.length ? Math.round(v.reduce((a, b) => a + b, 0) / v.length) : null;
  }, [live]);
  const savedOnly = all.filter((q) => saved[q.inquiry_id] && !live[q.inquiry_id] && !decisions[q.inquiry_id]);

  async function run(q) {
    setBusy((b) => ({ ...b, [q.inquiry_id]: true }));
    setErrors((x) => ({ ...x, [q.inquiry_id]: '' }));
    try {
      // 대시보드에서 누르는 실행은 항상 새로 불러요(fresh). 저장된 결과와 섞이지 않게 실행 시각을 남겨요.
      const body = q.custom ? { user_id: q.user_id, text: q.text, mode, fresh: true } : { inquiry_id: q.inquiry_id, mode, fresh: true };
      const res = await fetch('/api/agent', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || '실행 실패');
      json.inquiry_id = q.inquiry_id;
      json.ran_at = new Date().toISOString();
      setResults((r) => {
        const n = { ...r, [q.inquiry_id]: json };
        save(LS_RESULTS, n);
        return n;
      });
    } catch (e) {
      setErrors((x) => ({ ...x, [q.inquiry_id]: String(e.message || e) }));
    } finally {
      setBusy((b) => ({ ...b, [q.inquiry_id]: false }));
    }
  }

  async function runAll(list) {
    const msg = `${list.length}건을 지금 실행해요. 무료 등급 한도 때문에 20분 넘게 걸리고, 그동안 한도를 다 쓸 수 있어요. 계속할까요?`;
    if (!window.confirm(msg)) return;
    const queue = list.filter((q) => !busy[q.inquiry_id]);
    const worker = async () => {
      while (queue.length) await run(queue.shift());
    };
    await Promise.all([worker(), worker(), worker()]);
  }

  function decide(q, status, reply, note) {
    const id = q.inquiry_id;
    const r = results[id];
    const d = {
      status,
      reply,
      note,
      at: new Date().toISOString(),
      payout_requests: status === '반려' ? [] : r?.payout_requests || [],
      escalations: r?.escalations || [],
      edited: reply !== r?.reply_draft,
    };
    // 처리하고 나면 같은 목록의 다음 문의로 넘어감
    const idx = shown.findIndex((x) => x.inquiry_id === id);
    const rest = shown.filter((x) => x.inquiry_id !== id);
    if (idx >= 0 && rest.length) setSel(rest[Math.min(idx, rest.length - 1)].inquiry_id);
    setDecisions((x) => {
      const n = { ...x, [id]: d };
      save(LS_DECISIONS, n);
      return n;
    });
    setToast({ id, text: `${q.nickname} 님 문의를 ${status === '반려' ? '반려했어요' : '처리했어요'}` });
  }

  function undo(id) {
    setDecisions((x) => {
      const n = { ...x };
      delete n[id];
      save(LS_DECISIONS, n);
      return n;
    });
  }

  function resetAll() {
    if (!window.confirm('처리 기록을 모두 지울까요? (이 브라우저에 저장된 결과만 지워져요)')) return;
    setResults({});
    setDecisions({});
    save(LS_RESULTS, {});
    save(LS_DECISIONS, {});
    setTab('new');
  }

  function pick(id) {
    setSel(id);
    // 좁은 화면에서는 문의함과 상세를 번갈아 보여 줘서, 고르면 맨 위로 올려 줌
    if (window.innerWidth <= 900) window.scrollTo({ top: 0 });
  }

  if (!data) return <div className="empty">불러오는 중…</div>;
  const selQ = all.find((q) => q.inquiry_id === sel);
  const isRule = data.engine.provider === 'rule';

  const emptyText = {
    new: '새로 들어온 문의가 없어요.',
    review: counts.new ? '확인할 문의가 없어요. 「새 문의」에서 AI 확인을 먼저 눌러 주세요.' : '확인할 문의가 없어요.',
    done: '아직 처리한 문의가 없어요.',
  }[tab];

  return (
    <>
      <TopBar active="home">
        <span className={'engine' + (isRule ? ' rule' : '')}>
          <i className="dot" />
          {isRule ? '규칙 처리기 (LLM 키 없음)' : <>AI 연결됨<span>{data.engine.model}</span></>}
        </span>
      </TopBar>

      <main className={'app' + (selQ ? ' has-sel' : '')}>
        <aside className="inbox">
          <div className="inbox-head">
            <h2>문의함</h2>
            <button className="btn small" onClick={() => setShowNew((v) => !v)}>{showNew ? '닫기' : '직접 넣기'}</button>
          </div>
          <div className="tabs" role="tablist">
            {[['review', '확인 필요'], ['new', '새 문의'], ['done', '처리 완료']].map(([k, label]) => (
              <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>
                {label}<span className="count">{counts[k]}</span>
              </button>
            ))}
          </div>

          {todo && (
            <dl className="todo" aria-label="처리 전 문의의 다음 할 일">
              <div><dt>요청서 승인 대기</dt><dd>{todo.payout}</dd></div>
              <div><dt>안내 승인 대기</dt><dd>{todo.reply}</dd></div>
              <div><dt>운영자 확인</dt><dd>{todo.operator}</dd></div>
              <div><dt>이관</dt><dd>{todo.handoff}</dd></div>
            </dl>
          )}

          {showNew && (
            <NewInquiry
              users={data.users}
              onAdd={(q) => {
                setExtra((x) => [q, ...x]);
                setSel(q.inquiry_id);
                setShowNew(false);
                setTab('review');
                run(q);
              }}
            />
          )}

          {((tab === 'new' && counts.new > 0) || (tab === 'review' && savedOnly.length > 0) || running > 0) && (
            <div className="inbox-bulk">
              <button
                className="btn block"
                onClick={() => runAll(tab === 'new' ? shown : savedOnly)}
                disabled={running > 0}
              >
                {running > 0
                  ? `AI가 확인하는 중 (${running}건 진행 중)`
                  : tab === 'new'
                    ? `새 문의 ${counts.new}건 AI로 한 번에 확인`
                    : `저장된 결과 ${savedOnly.length}건 전부 지금 다시 실행`}
              </button>
              <p className="bulk-note">무료 등급 한도 때문에 전체 실행은 20분 넘게 걸려요. 시연은 문의를 하나씩 눌러 주세요.</p>
            </div>
          )}

          <div className="list">
            {shown.length === 0 && <div className="empty">{emptyText}</div>}
            {shown.map((q) => {
              const r = results[q.inquiry_id];
              const v = r && verdictOf(r);
              const dec = decisions[q.inquiry_id];
              return (
                <button key={q.inquiry_id} className={'row' + (sel === q.inquiry_id ? ' sel' : '')} onClick={() => pick(q.inquiry_id)}>
                  <div className="row-top">
                    <b>{q.nickname}</b>
                    <span className="muted">{fmtTime(q.created_at)}</span>
                  </div>
                  <div className="row-text">{q.text}</div>
                  {(busy[q.inquiry_id] || r) && (
                    <div className="row-state">
                      {busy[q.inquiry_id] ? (
                        <span className="state"><i className="dot live" />AI가 확인하는 중</span>
                      ) : (
                        <span className="state"><i className={'dot ' + v.tone} />{v.short}</span>
                      )}
                      {r && !busy[q.inquiry_id] && !dec && rowAction(r, v) && <span className="state muted next-action">{rowAction(r, v)}</span>}
                      {r?.attention?.length > 0 && !dec && nextActionOf(r).kind !== 'operator' && <span className="state warn">상담사 확인 필요</span>}
                      {r && !busy[q.inquiry_id] && <span className="state muted src">{r.saved ? '저장된 결과' : '방금 실행'}</span>}
                      {dec && <span className="state muted">{dec.status === '반려' ? '반려함' : dec.status === '수정 후 승인' ? '고쳐서 승인함' : '승인함'}</span>}
                    </div>
                  )}
                </button>
              );
            })}
          </div>

          <div className="inbox-foot">
            <details>
              <summary>설정<span className="foot-meta">건당 처리 {sec(avgMs)}</span></summary>
              <div className="settings">
                <label>
                  판단 방식
                  <select value={mode} onChange={(e) => setMode(e.target.value)}>
                    <option value="auto">자동 ({isRule ? '규칙 처리기' : 'AI, 실패하면 규칙 처리기'})</option>
                    <option value="rule">규칙 처리기만</option>
                    {!isRule && <option value="llm">AI만</option>}
                  </select>
                </label>
                <div>
                  처리 기록은 이 브라우저에만 저장돼요 <button className="btn small" onClick={resetAll}>기록 초기화</button>
                </div>
              </div>
            </details>
          </div>
        </aside>

        {!selQ ? (
          <section className="conv">
            <div className="empty big">
              <b>문의함에서 문의를 골라 주세요</b>
              AI가 조회한 기록과 답변 초안이 여기에 나와요
            </div>
          </section>
        ) : (
          <Detail
            key={selQ.inquiry_id}
            q={selQ}
            result={results[selQ.inquiry_id]}
            decision={decisions[selQ.inquiry_id]}
            busy={!!busy[selQ.inquiry_id]}
            onRun={() => run(selQ)}
            savedMeta={savedMeta}
            onDecide={(status, reply, note) => decide(selQ, status, reply, note)}
            onUndo={() => undo(selQ.inquiry_id)}
            onBack={() => setSel(null)}
            events={data.events}
            error={errors[selQ.inquiry_id]}
          />
        )}
      </main>

      {toast && (
        <div className="toast" role="status">
          {toast.text}
          <button className="btn small" onClick={() => { undo(toast.id); setSel(toast.id); setToast(null); }}>되돌리기</button>
        </div>
      )}
    </>
  );
}

function NewInquiry({ users, onAdd }) {
  const [uid, setUid] = useState(users[0]?.user_id);
  const [text, setText] = useState('');
  return (
    <div className="newform">
      <label>
        테스트용 유저 (유저마다 이벤트 진행도·지급 기록이 달라요)
        <select value={uid} onChange={(e) => setUid(e.target.value)}>
          {users.map((u) => (
            <option key={u.user_id} value={u.user_id}>{u.nickname} ({u.user_id}){u.status !== '정상' ? ` · ${u.status}` : ''}</option>
          ))}
        </select>
      </label>
      <label>
        문의 내용
        <textarea placeholder="예) 출석 다 했는데 머리띠가 안 들어왔어요" value={text} onChange={(e) => setText(e.target.value)} maxLength={500} />
      </label>
      <button
        className="btn primary"
        disabled={!text.trim()}
        onClick={() => {
          const u = users.find((x) => x.user_id === uid);
          onAdd({ inquiry_id: `NEW-${Date.now().toString().slice(-5)}`, user_id: uid, nickname: u.nickname, text: text.trim(), created_at: new Date().toISOString(), custom: true });
        }}
      >
        문의 넣고 AI로 확인
      </button>
    </div>
  );
}

function Detail({ q, result, decision, busy, onRun, onDecide, onUndo, onBack, events, error, savedMeta }) {
  const [reply, setReply] = useState(decision?.reply ?? result?.reply_draft ?? '');
  const [rejecting, setRejecting] = useState(false);
  const [rejectNote, setRejectNote] = useState('');
  useEffect(() => {
    setReply(decision?.reply ?? result?.reply_draft ?? '');
  }, [result, decision]);

  const ev = result && events.find((e) => e.event_id === result.event_id);
  const edited = result && reply !== (result.reply_draft || '');
  const tools = result ? result.trace.filter((t) => t.type === 'tool').length : 0;
  // AI가 실제로 부른 tool 순서를 상담사 말로 보여 줌 (같은 조회가 이어지면 한 번만)
  const lookups = result
    ? result.trace.filter((t) => t.type === 'tool').map((t) => TOOL_LABEL[t.name] || t.name).filter((l, i, a) => l !== a[i - 1])
    : [];
  const v = result && verdictOf(result);
  const canReply = result?.policy.auto_reply_allowed;
  const byRule = String(result?.engine || '').startsWith('rule');
  // 근거에 이미 나온 문장은 정책 안내에서 빼서 같은 말이 두 번 나오지 않게 함
  const policyReasons = result ? result.policy.reasons.filter((t) => !result.evidence.includes(t)) : [];
  const approveLabel = !result
    ? ''
    : edited
      ? '수정한 내용으로 승인'
      : result.payout_requests.length
        ? '답변 발송 + 재지급 승인'
        : canReply
          ? '답변 발송 승인'
          : '이관 확인';
  const hint = edited
    ? '답변을 고쳤어요'
    : result?.payout_requests.length
      ? '승인하면 답변이 나가고 재지급 요청서가 넘어가요'
      : canReply
        ? '고칠 곳이 있으면 고친 뒤 승인하세요'
        : '';

  const bar = !decision && result && (
    <div className="compose-bar">
      {rejecting ? (
        <>
          <input autoFocus placeholder="반려 사유 (선택)" value={rejectNote} onChange={(e) => setRejectNote(e.target.value)} />
          <button className="btn ghost" onClick={() => setRejecting(false)}>취소</button>
          <button className="btn danger" onClick={() => onDecide('반려', reply, rejectNote)}>반려하기</button>
        </>
      ) : (
        <>
          <button className="btn danger" onClick={() => setRejecting(true)}>반려</button>
          <span className="grow compose-hint">{hint}</span>
          <button className="btn primary" onClick={() => onDecide(edited ? '수정 후 승인' : '승인', reply)}>{approveLabel}</button>
        </>
      )}
    </div>
  );

  return (
    <>
      <section className="conv" id="detail">
        <div className="case-head">
          <button className="back" onClick={onBack}>← 문의함</button>
          <div className="who">
            <b>{q.nickname}</b>
            <span className="meta"><span>{q.user_id}</span><span>{q.inquiry_id}</span><span>{fmtTime(q.created_at)}</span></span>
          </div>
          {result && !decision && !busy && <button className="btn small" onClick={onRun}>지금 다시 실행</button>}
        </div>

        <div className="thread">
          <div className="msg">
            <div className="msg-meta">고객 문의<span>{fmtTime(q.created_at)}</span></div>
            <div className="bubble">{q.text}</div>
          </div>

          {error && <div className="banner red"><Icon name="alert" size={16} /><div>{error}</div></div>}

          {busy ? (
            <div className="card loading" aria-live="polite">
              <div className="bar" /><div className="bar" /><div className="bar" />
              <p>AI가 유저 정보, 이벤트 조건, 지급 기록, 지연 공지를 확인하고 있어요.</p>
            </div>
          ) : !result ? (
            <div className="card start">
              <p>AI가 유저 정보, 이벤트 조건, 지급 기록, 지연 공지를 확인하고 원인과 답변 초안을 만들어요. 보내기와 재지급은 승인해야만 일어나요.</p>
              <button className="btn primary lg" onClick={onRun}>AI로 확인하기</button>
            </div>
          ) : (
            <div className="card verdict">
              <div className="verdict-head">
                <div className="verdict-label">
                  <span className="state"><i className={'dot ' + v.tone} />{result.judgment}</span>
                  <span className="sep">{result.category}</span>
                  <span className="sep">{sourceLabel(result)}</span>
                </div>
                <div className="verdict-title">{v.title}</div>
                {!decision && <div className="verdict-action"><span>다음 할 일</span>{nextActionOf(result).text}</div>}
                {v.next && <div className="verdict-next">{v.next.replace(/\.$/, '')}</div>}
                {lookups.length > 0 && (
                  <ol className="lookups" aria-label="AI가 조회한 순서">
                    {lookups.map((l, i) => <li key={i}>{l}</li>)}
                  </ol>
                )}
              </div>

              {(result.fallback_reason || result.attention?.length > 0 || result.guard_notes.length > 0) && (
                <div className="banners">
                  {result.fallback_reason && (
                    <div className="banner gray"><Icon name="alert" size={16} /><div><b>AI 연결이 안 돼서 규칙 처리기로 판단했어요</b>결과가 덜 정확할 수 있어요. 잠시 뒤 「지금 다시 실행」을 눌러 보세요.</div></div>
                  )}
                  {result.attention?.length > 0 && (
                    <div className="banner amber"><Icon name="alert" size={16} /><div><b>상담사 확인이 필요해요</b><ul>{result.attention.map((t, i) => <li key={i}>{t}</li>)}</ul></div></div>
                  )}
                  {result.guard_notes.length > 0 && (
                    <div className="banner red"><Icon name="alert" size={16} /><div><b>코드 규칙이 AI 결과를 고쳤어요</b><ul>{result.guard_notes.map((t, i) => <li key={i}>{t}</li>)}</ul></div></div>
                  )}
                </div>
              )}

              <div className="compose">
                {canReply ? (
                  <>
                    <label className="compose-label" htmlFor="reply">고객에게 보낼 답변 초안</label>
                    <textarea id="reply" value={reply} onChange={(e) => setReply(e.target.value)} disabled={!!decision} />
                  </>
                ) : (
                  <div className="banner red inset"><Icon name="alert" size={16} /><div><b>자동 답변을 만들지 않았어요</b>계정·개인정보 문의라 보안 담당자가 본인 확인 후 직접 답변해요.</div></div>
                )}
                {bar}
              </div>
            </div>
          )}

          {decision && (
            <div className={'done' + (decision.status === '반려' ? ' red' : '')}>
              <span className="grow">
                {decision.status}<span className="mono done-meta">{fmtLocal(decision.at)}</span>
                {decision.payout_requests.length ? <span className="done-meta">재지급 {decision.payout_requests.length}건 승인</span> : null}
                {decision.note ? ` · 사유: ${decision.note}` : ''}
              </span>
              <button className="btn small" onClick={onUndo}>되돌리기</button>
            </div>
          )}
        </div>
      </section>

      <aside className="side">
        {!result ? (
          <div className="side-sec">
            <div className="side-h">확인한 근거</div>
            <p className="note">AI가 확인하면 근거와 함께 처리될 일이 여기에 나와요</p>
          </div>
        ) : (
          <>
            <div className="side-sec">
              <div className="side-h">확인한 근거</div>
              <ul className="evidence">
                {result.evidence.map((e, i) => <li key={i}>{e}</li>)}
              </ul>
            </div>

            {ev && (
              <div className="side-sec">
                <div className="side-h">이벤트</div>
                <dl className="facts">
                  <dt>이름</dt><dd>{ev.name}</dd>
                  <dt>보상</dt><dd>{ev.reward}</dd>
                  <dt>조건</dt><dd>{ev.condition.text}</dd>
                </dl>
              </div>
            )}

            {policyReasons.length > 0 && (
              <div className="side-sec">
                <div className="side-h">정책 규칙(코드){result.policy.handoff_team ? <span className="side-h-meta">{ro(result.policy.handoff_team)} 이관</span> : null}</div>
                <ul className="plain">{policyReasons.map((t, i) => <li key={i}>{t}</li>)}</ul>
              </div>
            )}

            {(result.payout_requests.length > 0 || result.escalations.length > 0) && (
              <div className="side-sec">
                <div className="side-h">승인하면 함께 처리돼요</div>
                {result.payout_requests.map((r) => (
                  <div key={r.request_id} className="task">
                    <div className="task-top">
                      <span className="task-kind">재지급 요청서</span>
                      <span className="state muted">{decision ? (decision.status === '반려' ? '반려됨' : '승인됨') : '승인 대기'}</span>
                    </div>
                    <div className="task-main">{r.item} → {q.nickname} ({r.user_id})</div>
                    <div className="task-meta"><span>{r.reason}</span><span className="mono">{r.request_id}</span></div>
                  </div>
                ))}
                {result.escalations.map((t) => (
                  <div key={t.ticket_id} className="task">
                    <div className="task-top">
                      <span className="task-kind">이관 티켓</span>
                      <span className="state muted">{t.team}</span>
                    </div>
                    <div className="task-main">{t.summary}</div>
                  </div>
                ))}
              </div>
            )}

            <details className="side-sec trace-box">
              <summary className="side-h">처리 과정<span className="side-h-meta">조회 {tools}회 {sec(workMs(result))}</span></summary>
              <div className="note mono" style={{ marginTop: 4 }}>{result.engine}{result.cached ? ' (같은 문의의 이전 결과)' : ''}</div>
              {result.saved && <p className="note" style={{ margin: '4px 0 0' }}>저장된 결과라 tool 순서만 있어요. 조회 결과 원문은 지금 다시 실행하면 볼 수 있어요</p>}
              <div className="trace">
                {result.trace.map((t, i) => (
                  <div key={i} className={'step ' + t.type}>
                    {t.type === 'tool' && t.saved ? (
                      <code>{t.name}</code>
                    ) : t.type === 'tool' ? (
                      <details>
                        <summary><code>{t.name}</code> <span className="note">{shortInput(t.input)}</span></summary>
                        <pre>{JSON.stringify(t.output, null, 2)}</pre>
                      </details>
                    ) : t.type === 'guard' || t.type === 'attention' ? (
                      <span style={{ color: 'var(--red)' }}>{t.text}</span>
                    ) : (
                      <span className="note">{t.text}</span>
                    )}
                  </div>
                ))}
              </div>
            </details>
          </>
        )}
      </aside>
    </>
  );
}

// 처리에 실제로 걸린 시간(무료 등급 한도 때문에 기다린 시간은 뺌)
function workMs(r) {
  if (typeof r?.elapsed_ms !== 'number') return null;
  return Math.max(0, r.elapsed_ms - (r.usage?.wait_ms || 0));
}

// 저장된 결과인지, 이 화면에서 방금 실행한 결과인지 구분해서 보여 줘요.
function sourceLabel(r) {
  const model = String(r.engine || '').replace(/^gemini:|^claude:/, '');
  const byRule = String(r.engine || '').startsWith('rule');
  if (r.saved) {
    const day = r.saved.run_at ? `${Number(r.saved.run_at.slice(5, 7))}/${Number(r.saved.run_at.slice(8, 10))}` : '';
    return `저장된 결과 · ${day} 평가 · ${model}`;
  }
  return `방금 실행 · ${sec(workMs(r))} · ${byRule ? '규칙 처리기' : model}`;
}

function shortInput(input = {}) {
  return Object.entries(input)
    .map(([k, v]) => `${k}=${String(v).slice(0, 40)}`)
    .join(', ');
}

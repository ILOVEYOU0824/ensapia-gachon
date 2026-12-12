'use client';

import { useEffect, useMemo, useState } from 'react';
import TopBar from './TopBar';
import Icon from './Icon';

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
      return { tone: 'red', icon: 'alert', short: '실제 누락', title: '보상이 실제로 빠졌어요', next: r.payout_requests.length ? '재지급 요청서와 답변을 확인하고 승인해 주세요.' : '정책상 재지급 요청서는 만들지 않았어요. 아래 안내를 확인해 주세요.' };
    case '지급 완료(미수령)':
      return { tone: 'green', icon: 'inbox', short: '우편함에 있음', title: '보상은 이미 우편함에 있어요', next: '우편함에서 받는 방법을 안내하면 돼요.' };
    case '지급 완료(수령됨)':
      return { tone: 'green', icon: 'check', short: '이미 받음', title: '유저가 이미 보상을 받았어요', next: '가방(보관함)을 확인하도록 안내하면 돼요.' };
    case '지급 완료(기한 만료)':
      return { tone: 'amber', icon: 'clock', short: '수령 기한 지남', title: '우편함 수령 기한이 지났어요', next: '재지급 여부는 담당 운영자가 판단해요. 이관을 확인해 주세요.' };
    case '지급 지연':
      return { tone: 'amber', icon: 'clock', short: '지급 지연', title: '서버 문제로 지급이 늦어지고 있어요', next: '지연 공지와 예상 시점을 안내하면 돼요.' };
    case '조건 미충족':
      return { tone: 'gray', icon: 'lookup', short: '조건 미충족', title: '이벤트 조건을 아직 다 채우지 않았어요', next: '남은 조건을 안내하면 돼요.' };
    case '확인 필요':
      return { tone: 'amber', icon: 'lookup', short: '확인 필요', title: '어떤 보상인지 더 확인이 필요해요', next: '유저에게 어떤 이벤트 보상인지 되물어 보세요.' };
    case '이관':
      return { tone: 'gray', icon: 'handoff', short: `${r.policy?.handoff_team || r.category} 이관`, title: `${r.category} 문의예요`, next: `${ro(r.policy?.handoff_team || '담당 부서')} 넘겨요. 이관만 확인하면 돼요.` };
    default:
      return { tone: 'gray', icon: 'lookup', short: r.judgment, title: r.judgment, next: '' };
  }
}

export default function Dashboard() {
  const [data, setData] = useState(null);
  const [results, setResults] = useState({});
  const [decisions, setDecisions] = useState({});
  const [sel, setSel] = useState(null);
  const [tab, setTab] = useState('new');
  const [busy, setBusy] = useState({});
  const [errors, setErrors] = useState({});
  const [mode, setMode] = useState('auto');
  const [showNew, setShowNew] = useState(false);
  const [extra, setExtra] = useState([]); // 직접 입력한 문의
  const [toast, setToast] = useState(null);

  useEffect(() => {
    fetch('/api/data').then((r) => r.json()).then(setData);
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
  const running = Object.values(busy).filter(Boolean).length;

  const avgMs = useMemo(() => {
    const v = Object.values(results).map((r) => r.elapsed_ms).filter((x) => typeof x === 'number');
    return v.length ? Math.round(v.reduce((a, b) => a + b, 0) / v.length) : null;
  }, [results]);

  async function run(q) {
    setBusy((b) => ({ ...b, [q.inquiry_id]: true }));
    setErrors((x) => ({ ...x, [q.inquiry_id]: '' }));
    try {
      const body = q.custom ? { user_id: q.user_id, text: q.text, mode } : { inquiry_id: q.inquiry_id, mode };
      const res = await fetch('/api/agent', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || '실행 실패');
      json.inquiry_id = q.inquiry_id;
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

  async function runAll() {
    const queue = all.filter((q) => !results[q.inquiry_id] && !busy[q.inquiry_id]);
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
          {isRule ? '규칙 처리기 (LLM 키 없음)' : `AI 연결됨 · ${data.engine.model}`}
        </span>
      </TopBar>

      <main className={'app' + (selQ ? ' has-sel' : '')}>
        <aside className="inbox">
          <div className="inbox-head">
            <Icon name="inbox" size={20} />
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

          {tab === 'new' && counts.new > 0 && (
            <div className="inbox-bulk">
              <button className="btn primary block" onClick={runAll} disabled={running > 0}>
                {running > 0 ? `AI가 확인하는 중… (${running}건 진행 중)` : `새 문의 ${counts.new}건 AI로 한 번에 확인`}
              </button>
            </div>
          )}

          <div className="list">
            {shown.length === 0 && <div className="empty">{emptyText}</div>}
            {shown.map((q) => {
              const r = results[q.inquiry_id];
              const v = r && verdictOf(r);
              const dec = decisions[q.inquiry_id];
              const tone = busy[q.inquiry_id] ? 'blue' : v ? v.tone : 'none';
              return (
                <button key={q.inquiry_id} className={'row tone-' + tone + (sel === q.inquiry_id ? ' sel' : '')} onClick={() => pick(q.inquiry_id)}>
                  <div className="row-top">
                    <b>{q.nickname}</b>
                    <span className="muted">{fmtTime(q.created_at)}</span>
                  </div>
                  <div className="row-text">{q.text}</div>
                  {(busy[q.inquiry_id] || r) && (
                    <div className="row-tags">
                      {busy[q.inquiry_id] && <span className="tag blue">AI 확인 중</span>}
                      {r && <span className={'tag ' + v.tone}>{v.short}</span>}
                      {r?.attention?.length > 0 && !dec && <span className="tag amber">주의</span>}
                      {dec && <span className={'tag ' + (dec.status === '반려' ? 'red' : 'gray')}>{dec.status}</span>}
                    </div>
                  )}
                </button>
              );
            })}
          </div>

          <div className="inbox-foot">
            <details>
              <summary>설정 · 건당 AI 처리 시간 {sec(avgMs)}</summary>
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
                  처리 기록은 이 브라우저에만 저장돼요. <button className="btn small" onClick={resetAll}>기록 초기화</button>
                </div>
              </div>
            </details>
          </div>
        </aside>

        {!selQ ? (
          <section className="conv">
            <div className="empty big">
              <Icon name="inbox" size={28} />
              <b>문의함에서 문의를 골라 주세요</b>
              AI가 기록을 확인한 결과와 답변 초안이 여기에 나와요.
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

function Detail({ q, result, decision, busy, onRun, onDecide, onUndo, onBack, events, error }) {
  const [reply, setReply] = useState(decision?.reply ?? result?.reply_draft ?? '');
  const [rejecting, setRejecting] = useState(false);
  const [rejectNote, setRejectNote] = useState('');
  useEffect(() => {
    setReply(decision?.reply ?? result?.reply_draft ?? '');
  }, [result, decision]);

  const ev = result && events.find((e) => e.event_id === result.event_id);
  const edited = result && reply !== (result.reply_draft || '');
  const tools = result ? result.trace.filter((t) => t.type === 'tool').length : 0;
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
    ? '답변을 고쳤어요.'
    : result?.payout_requests.length
      ? '승인하면 답변이 나가고 재지급 요청서가 처리돼요.'
      : canReply
        ? '필요하면 답변을 고친 뒤 승인하세요.'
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
          <button className="btn primary" onClick={() => onDecide(edited ? '수정 후 승인' : '승인', reply)}>
            {canReply && <Icon name="send" size={16} />}
            {approveLabel}
          </button>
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
            <span className="muted">{q.user_id} · {q.inquiry_id} · {fmtTime(q.created_at)}</span>
          </div>
          {result && !decision && !busy && <button className="btn ghost small" onClick={onRun}>다시 분석</button>}
        </div>

        <div className="thread">
          <div className="msg">
            <span className="avatar">{q.nickname.slice(0, 1)}</span>
            <div className="msg-body">
              <div className="msg-meta"><b>{q.nickname}</b><span>고객 · {fmtTime(q.created_at)}</span></div>
              <div className="bubble">{q.text}</div>
            </div>
          </div>

          {error && <div className="banner red"><Icon name="alert" size={16} /><div>{error}</div></div>}

          {busy ? (
            <div className="card loading" aria-live="polite">
              <div className="bar" /><div className="bar" /><div className="bar" />
              <p>AI가 유저 정보, 이벤트 조건, 지급 기록, 지연 공지를 확인하고 있어요.</p>
            </div>
          ) : !result ? (
            <div className="card start">
              <Icon name="lookup" size={24} />
              <p>AI가 유저 정보, 이벤트 조건, 지급 기록, 지연 공지를 확인하고 원인과 답변 초안을 만들어요. 보내기와 재지급은 승인해야만 일어나요.</p>
              <button className="btn primary lg" onClick={onRun}>AI로 확인하기</button>
            </div>
          ) : (
            <div className="card verdict">
              <div className="verdict-head">
                <span className={'icon-box ' + v.tone}><Icon name={v.icon} size={20} /></span>
                <div className="verdict-text">
                  <div className="verdict-label">{byRule ? '규칙 처리기 판단' : 'AI 판단'}</div>
                  <div className="verdict-title">{v.title}</div>
                  {v.next && <div className="verdict-next">{v.next}</div>}
                  <div className="verdict-tags">
                    <span className={'tag ' + v.tone}>{result.judgment}</span>
                    <span className="tag gray">{result.category}</span>
                  </div>
                </div>
              </div>

              {(result.fallback_reason || result.attention?.length > 0 || result.guard_notes.length > 0) && (
                <div className="banners">
                  {result.fallback_reason && (
                    <div className="banner gray"><Icon name="alert" size={16} /><div><b>AI 연결이 안 돼서 규칙 처리기로 판단했어요</b>결과가 덜 정확할 수 있어요. 잠시 뒤 「다시 분석」을 눌러 보세요.</div></div>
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
                    <label className="compose-label" htmlFor="reply"><Icon name="send" size={14} />고객에게 보낼 답변 · 고칠 수 있어요</label>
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
              <Icon name={decision.status === '반려' ? 'alert' : 'check'} size={18} />
              <span className="grow">
                {decision.status} · {fmtLocal(decision.at)}
                {decision.payout_requests.length ? ` · 재지급 ${decision.payout_requests.length}건 승인` : ''}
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
            <div className="side-h"><Icon name="lookup" size={16} />확인한 근거</div>
            <p className="note">AI가 확인하면 근거와 함께 처리될 일이 여기에 나와요.</p>
          </div>
        ) : (
          <>
            <div className="side-sec">
              <div className="side-h"><Icon name="lookup" size={16} />확인한 근거</div>
              <ul className="evidence">
                {result.evidence.map((e, i) => <li key={i}><Icon name="check" size={16} />{e}</li>)}
              </ul>
            </div>

            {ev && (
              <div className="side-sec">
                <div className="side-h"><Icon name="gift" size={16} />이벤트</div>
                <div className="ev-name">{ev.name}</div>
                <div className="note">보상 {ev.reward} · {ev.condition.text}</div>
              </div>
            )}

            {policyReasons.length > 0 && (
              <div className="side-sec">
                <div className="side-h"><Icon name="alert" size={16} />정책 규칙(코드){result.policy.handoff_team ? ` · ${ro(result.policy.handoff_team)} 이관` : ''}</div>
                <ul className="plain">{policyReasons.map((t, i) => <li key={i}>{t}</li>)}</ul>
              </div>
            )}

            {(result.payout_requests.length > 0 || result.escalations.length > 0) && (
              <div className="side-sec">
                <div className="side-h"><Icon name="handoff" size={16} />승인하면 함께 처리돼요</div>
                {result.payout_requests.map((r) => (
                  <div key={r.request_id} className="task">
                    <div className="task-top">
                      <span className="task-kind">재지급 요청서</span>
                      <span className={'tag ' + (decision ? (decision.status === '반려' ? 'red' : 'green') : 'blue')}>{decision ? (decision.status === '반려' ? '반려됨' : '승인됨') : '승인 대기'}</span>
                    </div>
                    <div className="task-main">{r.item} → {q.nickname} ({r.user_id})</div>
                    <div className="note">{r.reason} · {r.request_id}</div>
                  </div>
                ))}
                {result.escalations.map((t) => (
                  <div key={t.ticket_id} className="task">
                    <div className="task-top">
                      <span className="task-kind">이관 티켓</span>
                      <span className="tag gray">{t.team}</span>
                    </div>
                    <div className="task-main">{t.summary}</div>
                  </div>
                ))}
              </div>
            )}

            <details className="side-sec trace-box">
              <summary className="side-h"><Icon name="clock" size={16} />처리 과정 보기 · 조회 {tools}회 · {sec(result.elapsed_ms)}</summary>
              <div className="note" style={{ marginTop: 6 }}>{result.engine}{result.cached ? ' · 같은 문의의 이전 결과' : ''}</div>
              <div className="trace">
                {result.trace.map((t, i) => (
                  <div key={i} className={'step ' + t.type}>
                    {t.type === 'tool' ? (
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

function shortInput(input = {}) {
  return Object.entries(input)
    .map(([k, v]) => `${k}=${String(v).slice(0, 40)}`)
    .join(', ');
}

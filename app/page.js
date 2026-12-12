'use client';

import { useEffect, useMemo, useState } from 'react';

const LS_RESULTS = 'ensapia.results.v1';
const LS_DECISIONS = 'ensapia.decisions.v1';

const load = (k) => {
  try { return JSON.parse(localStorage.getItem(k) || '{}'); } catch { return {}; }
};
const save = (k, v) => {
  try { localStorage.setItem(k, JSON.stringify(v)); } catch {}
};

const jClass = (j = '') => {
  if (j.startsWith('지급 완료')) return 'j-지급완료';
  return 'j-' + j.replace(/\s/g, '');
};

const statusOf = (id, results, decisions) => {
  if (decisions[id]) return decisions[id].status === '반려' ? '반려' : '완료';
  if (results[id]) return '검토';
  return '대기';
};
const STATUS_LABEL = { 대기: '대기', 검토: '검토 필요', 완료: '처리 완료', 반려: '반려' };

const fmtTime = (iso) => (iso ? iso.slice(5, 16).replace('T', ' ').replace('-', '/') : '');
// 운영자가 처리한 시각은 브라우저(한국) 시간으로 보여 줌. toISOString()은 UTC라서 그대로 자르면 9시간 어긋나요.
const fmtLocal = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  const p = (n) => String(n).padStart(2, '0');
  return `${p(d.getMonth() + 1)}/${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
};

export default function Dashboard() {
  const [data, setData] = useState(null);
  const [results, setResults] = useState({});
  const [decisions, setDecisions] = useState({});
  const [sel, setSel] = useState(null);
  const [tab, setTab] = useState('todo');
  const [busy, setBusy] = useState({});
  const [errors, setErrors] = useState({});
  const [mode, setMode] = useState('auto');
  const [showNew, setShowNew] = useState(false);
  const [extra, setExtra] = useState([]); // 직접 입력한 문의

  useEffect(() => {
    fetch('/api/data').then((r) => r.json()).then(setData);
    setResults(load(LS_RESULTS));
    setDecisions(load(LS_DECISIONS));
  }, []);

  const all = useMemo(() => (data ? [...extra, ...data.inquiries] : []), [data, extra]);
  const counts = useMemo(() => {
    const c = { 대기: 0, 검토: 0, 완료: 0, 반려: 0 };
    all.forEach((q) => c[statusOf(q.inquiry_id, results, decisions)]++);
    return c;
  }, [all, results, decisions]);

  const shown = all.filter((q) => {
    const s = statusOf(q.inquiry_id, results, decisions);
    return tab === 'todo' ? s === '대기' || s === '검토' : s === '완료' || s === '반려';
  });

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
    const todo = all.filter((q) => !results[q.inquiry_id]);
    const queue = [...todo];
    const worker = async () => {
      while (queue.length) await run(queue.shift());
    };
    await Promise.all([worker(), worker(), worker()]);
  }

  function decide(id, status, reply, note) {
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
    setDecisions((x) => {
      const n = { ...x, [id]: d };
      save(LS_DECISIONS, n);
      return n;
    });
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
  }

  if (!data) return <div className="empty">불러오는 중…</div>;
  const selQ = all.find((q) => q.inquiry_id === sel);
  const isRule = data.engine.provider === 'rule';

  return (
    <>
      <div className="topbar">
        <h1>보상 미지급 문의 처리</h1>
        <span className="sub">운영자 화면 · 기준 시각 {fmtTime(data.now)}</span>
        <span className={'engine' + (isRule ? ' rule' : '')}>
          {isRule ? '규칙 처리기 (LLM 키 없음)' : `에이전트: ${data.engine.provider === 'claude' ? 'Claude' : 'Gemini'} · ${data.engine.model}`}
        </span>
        <span className="spacer" />
        <nav>
          <a href="/">문의 처리</a>
          <a href="/eval">테스트 결과</a>
        </nav>
      </div>

      <div className="stats">
        <div className="stat"><b>{counts.대기}</b><span>대기</span></div>
        <div className="stat"><b>{counts.검토}</b><span>검토 필요</span></div>
        <div className="stat"><b>{counts.완료}</b><span>처리 완료</span></div>
        <div className="stat"><b>{counts.반려}</b><span>반려</span></div>
        <div className="stat"><b>{avgMs === null ? '-' : avgMs >= 1000 ? `${(avgMs / 1000).toFixed(1)}초` : `${avgMs}ms`}</b><span>건당 에이전트 처리 시간</span></div>
        <div className="stat">
          <span>실행 방식</span>
          <select value={mode} onChange={(e) => setMode(e.target.value)} style={{ display: 'block', marginTop: 4 }}>
            <option value="auto">자동 ({isRule ? '규칙' : 'LLM'})</option>
            <option value="rule">규칙 처리기만</option>
            {!isRule && <option value="llm">LLM 에이전트만</option>}
          </select>
        </div>
      </div>

      <div className="layout">
        <div className="panel">
          <div className="panel-head">
            <div className="tabs">
              <button className={tab === 'todo' ? 'on' : ''} onClick={() => setTab('todo')}>처리할 문의 {counts.대기 + counts.검토}</button>{' '}
              <button className={tab === 'done' ? 'on' : ''} onClick={() => setTab('done')}>처리 기록 {counts.완료 + counts.반려}</button>
            </div>
            <span className="spacer" style={{ flex: 1 }} />
            <button className="btn small" onClick={() => setShowNew((v) => !v)}>+ 새 문의</button>
            <button className="btn small primary" onClick={runAll} disabled={!counts.대기}>대기 문의 전체 분석</button>
          </div>
          {showNew && (
            <NewInquiry
              users={data.users}
              onAdd={(q) => {
                setExtra((x) => [q, ...x]);
                setSel(q.inquiry_id);
                setShowNew(false);
                setTab('todo');
                run(q);
              }}
            />
          )}
          <div className="list">
            {shown.length === 0 && <div className="empty">{tab === 'todo' ? '처리할 문의가 없어요.' : '아직 처리한 문의가 없어요.'}</div>}
            {shown.map((q) => {
              const s = statusOf(q.inquiry_id, results, decisions);
              const r = results[q.inquiry_id];
              return (
                <div key={q.inquiry_id} className={'item' + (sel === q.inquiry_id ? ' sel' : '')} onClick={() => {
                  setSel(q.inquiry_id);
                  // 좁은 화면에서는 상세가 목록 아래에 있어서 바로 내려 줌
                  if (window.innerWidth <= 860) setTimeout(() => document.getElementById('detail')?.scrollIntoView({ behavior: 'smooth' }), 0);
                }}>
                  <div className="row1">
                    <b style={{ color: '#333' }}>{q.inquiry_id}</b>
                    <span>{q.nickname}</span>
                    <span>{fmtTime(q.created_at)}</span>
                    <span style={{ flex: 1 }} />
                    {busy[q.inquiry_id] && <span className="badge">분석 중…</span>}
                    {r?.attention?.length > 0 && <span className="badge b-반려" title={r.attention.join('\n')}>주의</span>}
                    {r && <span className={'badge ' + jClass(r.judgment)}>{r.judgment === '이관' ? `${r.category} 이관` : r.judgment}</span>}
                    <span className={'badge b-' + s}>{STATUS_LABEL[s]}</span>
                  </div>
                  <div className="text">{q.text}</div>
                </div>
              );
            })}
          </div>
          <div className="note" style={{ padding: '8px 12px' }}>
            처리 기록은 이 브라우저에만 저장돼요. <button className="btn small" onClick={resetAll}>기록 초기화</button>
          </div>
        </div>

        <div className="panel" id="detail">
          {!selQ ? (
            <div className="empty">
              왼쪽에서 문의를 고르면 에이전트가 조회한 내용과 판단 근거가 여기에 나와요.<br />
              「대기 문의 전체 분석」을 누르면 쌓인 문의를 한 번에 분석해요.
            </div>
          ) : (
            <Detail
              key={selQ.inquiry_id}
              q={selQ}
              result={results[selQ.inquiry_id]}
              decision={decisions[selQ.inquiry_id]}
              busy={!!busy[selQ.inquiry_id]}
              onRun={() => run(selQ)}
              onDecide={(status, reply, note) => decide(selQ.inquiry_id, status, reply, note)}
              onUndo={() => undo(selQ.inquiry_id)}
              events={data.events}
              error={errors[selQ.inquiry_id]}
            />
          )}
        </div>
      </div>
    </>
  );
}

function NewInquiry({ users, onAdd }) {
  const [uid, setUid] = useState(users[0]?.user_id);
  const [text, setText] = useState('');
  return (
    <div className="newform">
      <div className="note">테스트용 유저를 고르고 문의를 직접 적어 보세요. 유저마다 이벤트 진행도·지급 기록이 달라요.</div>
      <select value={uid} onChange={(e) => setUid(e.target.value)}>
        {users.map((u) => (
          <option key={u.user_id} value={u.user_id}>{u.nickname} ({u.user_id}){u.status !== '정상' ? ` · ${u.status}` : ''}</option>
        ))}
      </select>
      <textarea placeholder="예) 출석 다 했는데 머리띠가 안 들어왔어요" value={text} onChange={(e) => setText(e.target.value)} maxLength={500} />
      <div>
        <button
          className="btn primary small"
          disabled={!text.trim()}
          onClick={() => {
            const u = users.find((x) => x.user_id === uid);
            onAdd({ inquiry_id: `NEW-${Date.now().toString().slice(-5)}`, user_id: uid, nickname: u.nickname, text: text.trim(), created_at: new Date().toISOString(), custom: true });
          }}
        >
          문의 넣고 분석
        </button>
      </div>
    </div>
  );
}

function Detail({ q, result, decision, busy, onRun, onDecide, onUndo, events, error }) {
  const [reply, setReply] = useState(decision?.reply ?? result?.reply_draft ?? '');
  const [rejectNote, setRejectNote] = useState('');
  useEffect(() => {
    setReply(decision?.reply ?? result?.reply_draft ?? '');
  }, [result, decision]);

  const ev = result && events.find((e) => e.event_id === result.event_id);
  const edited = result && reply !== (result.reply_draft || '');
  const tools = result ? result.trace.filter((t) => t.type === 'tool').length : 0;

  return (
    <div className="detail">
      <div className="meta">{q.inquiry_id} · {q.nickname} ({q.user_id}) · {fmtTime(q.created_at)}</div>
      <div className="quote">{q.text}</div>

      <div className="actions">
        <button className="btn primary" onClick={onRun} disabled={busy || !!decision}>
          {busy ? '에이전트가 조회하는 중…' : result ? '다시 분석' : '에이전트로 분석'}
        </button>
        {result && (
          <span className="note">
            {result.engine} · tool {tools}회 · {result.elapsed_ms >= 1000 ? `${(result.elapsed_ms / 1000).toFixed(1)}초` : `${result.elapsed_ms}ms`}
            {result.fallback_reason ? ' · LLM 실패로 규칙 처리기 사용' : ''}
            {result.cached ? ' · 같은 문의의 이전 결과' : ''}
          </span>
        )}
      </div>
      {error && <div className="err">{error}</div>}

      {result && (
        <>
          <h3>판단 결과</h3>
          <div className="box">
            <div className="kv">
              <div>분류</div><div><span className="badge">{result.category}</span></div>
              <div>판단</div><div><span className={'badge ' + jClass(result.judgment)}>{result.judgment}</span></div>
              {ev && (<><div>이벤트</div><div>{ev.name} · 보상 {ev.reward} · 조건 {ev.condition.text}</div></>)}
            </div>
            <ul>
              {result.evidence.map((e, i) => <li key={i}>{e}</li>)}
            </ul>
          </div>

          {result.attention?.length > 0 && (
            <div className="box guard">
              <b>운영자 확인 필요</b>
              <ul>{result.attention.map((t, i) => <li key={i}>{t}</li>)}</ul>
            </div>
          )}

          {(result.policy.reasons.length > 0 || result.guard_notes.length > 0) && (
            <>
              <h3>정책 확인 (코드 규칙)</h3>
              {result.guard_notes.length > 0 && (
                <div className="box guard">
                  <b>모델 출력이 정책 가드에 걸려 수정됐어요</b>
                  <ul>{result.guard_notes.map((t, i) => <li key={i}>{t}</li>)}</ul>
                </div>
              )}
              <div className="box warn">
                {result.policy.handoff_team && <div><b>이관 대상:</b> {result.policy.handoff_team}</div>}
                <ul>{result.policy.reasons.map((t, i) => <li key={i}>{t}</li>)}</ul>
              </div>
            </>
          )}

          {(result.payout_requests.length > 0 || result.escalations.length > 0) && <h3>에이전트가 만든 초안</h3>}
          {result.payout_requests.map((r) => (
            <div key={r.request_id} className="box req">
              <b>재지급 요청서</b> <span className="badge">{decision ? (decision.status === '반려' ? '반려됨' : '승인됨') : '운영자 승인 대기'}</span>
              <div className="kv" style={{ marginTop: 6 }}>
                <div>요청 ID</div><div>{r.request_id}</div>
                <div>대상</div><div>{q.nickname} ({r.user_id})</div>
                <div>아이템</div><div>{r.item}</div>
                <div>사유</div><div>{r.reason}</div>
              </div>
            </div>
          ))}
          {result.escalations.map((t) => (
            <div key={t.ticket_id} className="box">
              <b>이관 티켓</b> <span className="badge">{t.team}</span>
              <div style={{ marginTop: 6 }}>{t.summary}</div>
            </div>
          ))}

          <h3>답변 초안 {result.policy.auto_reply_allowed ? '(수정할 수 있어요)' : ''}</h3>
          {result.policy.auto_reply_allowed ? (
            <textarea className="reply" value={reply} onChange={(e) => setReply(e.target.value)} disabled={!!decision} />
          ) : (
            <div className="box guard">계정·개인정보 문의라 자동 답변을 만들지 않아요. 보안 담당자가 본인 확인 후 직접 답변해요.</div>
          )}

          {!decision ? (
            <div className="actions">
              <button className="btn ok" onClick={() => onDecide(edited ? '수정 후 승인' : '승인', reply)}>
                {edited ? '수정한 내용으로 승인' : result.payout_requests.length ? '답변 발송 + 재지급 승인' : result.policy.auto_reply_allowed ? '답변 발송 승인' : '이관 확인'}
              </button>
              <input placeholder="반려 사유 (선택)" value={rejectNote} onChange={(e) => setRejectNote(e.target.value)} style={{ padding: 5, border: '1px solid #d6d8dc', borderRadius: 4 }} />
              <button className="btn danger" onClick={() => onDecide('반려', reply, rejectNote)}>반려</button>
            </div>
          ) : (
            <div className="actions">
              <span className="done-note">
                {decision.status} · {fmtLocal(decision.at)}
                {decision.payout_requests.length ? ` · 재지급 ${decision.payout_requests.length}건 승인` : ''}
                {decision.note ? ` · 사유: ${decision.note}` : ''}
              </span>
              <button className="btn small" onClick={onUndo}>되돌리기</button>
            </div>
          )}

          <h3>처리 과정 (tool 호출 순서)</h3>
          <div className="trace">
            {result.trace.map((t, i) => (
              <div key={i} className={'step ' + t.type}>
                {t.type === 'tool' ? (
                  <details>
                    <summary><code>{t.name}</code> <span className="note">{shortInput(t.input)}</span></summary>
                    <pre>{JSON.stringify(t.output, null, 2)}</pre>
                  </details>
                ) : t.type === 'guard' || t.type === 'attention' ? (
                  <span style={{ color: '#b91c1c' }}>{t.text}</span>
                ) : (
                  <span className="note">{t.text}</span>
                )}
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function shortInput(input = {}) {
  return Object.entries(input)
    .map(([k, v]) => `${k}=${String(v).slice(0, 40)}`)
    .join(', ');
}

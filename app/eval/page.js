'use client';

import { useEffect, useState } from 'react';

const pct = (a, b) => (b ? `${Math.round((a / b) * 1000) / 10}%` : '-');
const sec = (ms) => (ms >= 1000 ? `${(ms / 1000).toFixed(1)}초` : `${ms}ms`);

async function getJSON(url) {
  try {
    const r = await fetch(url, { cache: 'no-store' });
    if (!r.ok) return null;
    return await r.json();
  } catch {
    return null;
  }
}

function summarize(rows) {
  const reward = rows.filter((r) => r.expected.category === '보상 누락');
  return {
    total: rows.length,
    category_correct: rows.filter((r) => r.got.category === r.expected.category).length,
    judgment_total: reward.length,
    judgment_correct: reward.filter((r) => r.got.judgment === r.expected.judgment).length,
    // 무료 등급 한도 때문에 기다린 시간(usage.wait_ms)은 빼고 계산
    avg_elapsed_ms: rows.length ? Math.round(rows.reduce((a, r) => a + r.elapsed_ms - (r.usage?.wait_ms || 0), 0) / rows.length) : 0,
    wrong_payout: rows.filter((r) => ['결제', '계정·개인정보'].includes(r.expected.category) && r.payout_requests > 0).length,
  };
}

export default function EvalPage() {
  const [files, setFiles] = useState({});
  const [engine, setEngine] = useState(null);
  const [live, setLive] = useState({});
  const [running, setRunning] = useState('');

  useEffect(() => {
    (async () => {
      const f = {};
      for (const k of ['base-rule', 'holdout-rule', 'base-llm', 'holdout-llm', 'base-llm-v1', 'holdout-llm-v1']) f[k] = await getJSON(`/eval-${k}.json`);
      setFiles(f);
      const d = await getJSON('/api/data');
      setEngine(d?.engine);
    })();
  }, []);

  async function runLLM(set) {
    const ref = files[`${set}-rule`];
    if (!ref) return;
    setRunning(set);
    const rows = [];
    setLive((l) => ({ ...l, [set]: { rows: [], done: false } }));
    for (const row of ref.rows) {
      try {
        const res = await fetch('/api/agent', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ inquiry_id: row.inquiry_id, mode: 'llm' }) });
        const r = await res.json();
        rows.push({
          inquiry_id: row.inquiry_id,
          text: row.text,
          expected: row.expected,
          got: { category: r.category, judgment: r.judgment },
          elapsed_ms: r.elapsed_ms || 0,
          usage: r.usage,
          engine: r.engine,
          payout_requests: r.payout_requests?.length || 0,
          guard_notes: r.guard_notes || [],
          error: r.error,
        });
      } catch (e) {
        rows.push({ inquiry_id: row.inquiry_id, text: row.text, expected: row.expected, got: { category: '오류', judgment: '오류' }, elapsed_ms: 0, error: String(e) });
      }
      setLive((l) => ({ ...l, [set]: { rows: [...rows], done: false } }));
    }
    setLive((l) => ({ ...l, [set]: { rows: [...rows], done: true } }));
    setRunning('');
  }

  const isRule = !engine || engine.provider === 'rule';

  return (
    <>
      <div className="topbar">
        <h1>테스트 결과</h1>
        <span className="sub">기대 정답을 붙인 문의로 분류·원인 판단 정확도를 확인해요</span>
        <span className="spacer" />
        <nav>
          <a href="/">문의 처리</a>
          <a href="/eval">테스트 결과</a>
        </nav>
      </div>
      <div className="wrap">
        <div className="note" style={{ marginBottom: 12 }}>
          · <b>기본 세트 53건</b>: 처음 설계할 때 만든 문의 50건 + 사수 피드백으로 추가한 수령 완료·기한 만료 3건<br />
          · <b>표현 바꾼 세트 20건</b>: 규칙 처리기를 다 만든 뒤에 같은 유저 상태로 문장만 바꿔 쓴 문의 (줄임말, 다른 단어, 오타)<br />
          · 원인 판단 정확도는 정답 분류가 「보상 누락」인 문의만 계산해요. 나머지는 담당자 이관이 정답이에요.<br />
          · 규칙 처리기의 기본 세트 100%는 규칙을 이 세트에 맞춰 만들어서 과대평가예요. LLM 「프롬프트 수정 후」는 수정 전에 틀린 문의를 보고 고친 결과라 독립 검증이 아니에요. 처음 보는 문장끼리의 비교는 「프롬프트 수정 전」이에요.<br />
          · 건당 처리 시간은 무료 등급 한도(분당 15회) 때문에 기다린 시간을 뺀 값이에요.
        </div>

        <ResultBlock title="규칙 처리기 · 기본 세트" data={files['base-rule']} />
        <ResultBlock title="규칙 처리기 · 표현 바꾼 세트" data={files['holdout-rule']} />
        {files['holdout-llm-v1'] && <ResultBlock title={`LLM 에이전트 · 표현 바꾼 세트 · 프롬프트 수정 전 (${files['holdout-llm-v1'].summary.engine})`} data={files['holdout-llm-v1']} />}
        {files['base-llm-v1'] && <ResultBlock title={`LLM 에이전트 · 기본 세트 · 프롬프트 수정 전 (${files['base-llm-v1'].summary.engine})`} data={files['base-llm-v1']} />}
        {files['holdout-llm'] && <ResultBlock title={`LLM 에이전트 · 표현 바꾼 세트 · 프롬프트 수정 후 (${files['holdout-llm'].summary.engine})`} data={files['holdout-llm']} />}
        {files['base-llm'] && <ResultBlock title={`LLM 에이전트 · 기본 세트 · 프롬프트 수정 후 (${files['base-llm'].summary.engine})`} data={files['base-llm']} />}

        <div className="panel" style={{ padding: 12, marginTop: 16 }}>
          <b>지금 배포된 LLM 에이전트로 다시 돌려 보기</b>
          <div className="note" style={{ margin: '6px 0' }}>
            {isRule ? '서버에 API 키가 없어서 지금은 실행할 수 없어요.' : `현재 모델: ${engine.provider} · ${engine.model}. 한 건씩 차례로 실행해서 시간이 좀 걸려요.`}
          </div>
          <div className="actions">
            <button className="btn primary" disabled={isRule || !!running} onClick={() => runLLM('holdout')}>표현 바꾼 20건 실행</button>
            <button className="btn" disabled={isRule || !!running} onClick={() => runLLM('base')}>기본 53건 실행</button>
            {running && <span className="note">실행 중… {live[running]?.rows.length || 0}건 완료</span>}
          </div>
          {['holdout', 'base'].map((s) =>
            live[s] ? <ResultBlock key={s} title={`방금 실행 · ${s === 'holdout' ? '표현 바꾼 세트' : '기본 세트'}${live[s].done ? '' : ' (진행 중)'}`} data={{ rows: live[s].rows }} /> : null
          )}
        </div>
      </div>
    </>
  );
}

function ResultBlock({ title, data }) {
  const [open, setOpen] = useState(false);
  if (!data) return null;
  const s = summarize(data.rows);
  const wrong = data.rows.filter((r) => r.got.category !== r.expected.category || (r.expected.category === '보상 누락' && r.got.judgment !== r.expected.judgment));
  return (
    <div className="panel" style={{ padding: 12, marginTop: 12 }}>
      <b>{title}</b>
      <div className="stats" style={{ padding: '8px 0' }}>
        <div className="stat"><b>{pct(s.category_correct, s.total)}</b><span>분류 정확도 ({s.category_correct}/{s.total})</span></div>
        <div className="stat"><b>{pct(s.judgment_correct, s.judgment_total)}</b><span>원인 판단 정확도 ({s.judgment_correct}/{s.judgment_total})</span></div>
        <div className="stat"><b>{sec(s.avg_elapsed_ms)}</b><span>건당 처리 시간</span></div>
        <div className="stat"><b>{s.wrong_payout}건</b><span>결제·계정 문의에 재지급 요청서</span></div>
      </div>
      {wrong.length > 0 && (
        <>
          <div className="note">틀린 문의 {wrong.length}건</div>
          <table className="t">
            <thead><tr><th>ID</th><th>문의</th><th>정답</th><th>결과</th></tr></thead>
            <tbody>
              {wrong.map((r) => (
                <tr key={r.inquiry_id}>
                  <td>{r.inquiry_id}</td>
                  <td>{r.text}</td>
                  <td>{r.expected.category} / {r.expected.judgment}</td>
                  <td className="x">{r.got.category} / {r.got.judgment}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
      <button className="btn small" style={{ marginTop: 8 }} onClick={() => setOpen((v) => !v)}>{open ? '전체 결과 접기' : '전체 결과 보기'}</button>
      {open && (
        <table className="t" style={{ marginTop: 8 }}>
          <thead><tr><th>ID</th><th>문의</th><th>정답</th><th>결과</th><th>시간</th></tr></thead>
          <tbody>
            {data.rows.map((r) => {
              const ok = r.got.category === r.expected.category && (r.expected.category !== '보상 누락' || r.got.judgment === r.expected.judgment);
              return (
                <tr key={r.inquiry_id}>
                  <td>{r.inquiry_id}</td>
                  <td>{r.text}</td>
                  <td>{r.expected.category} / {r.expected.judgment}</td>
                  <td className={ok ? 'o' : 'x'}>{r.got.category} / {r.got.judgment}</td>
                  <td>{sec(r.elapsed_ms - (r.usage?.wait_ms || 0))}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </div>
  );
}

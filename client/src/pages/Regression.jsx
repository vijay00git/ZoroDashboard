import { useCallback, useEffect, useMemo, useState } from 'react';
import { Laptop, Server, Play, Terminal, Search, X, CheckCircle2, XCircle, Activity, Layers, Gauge, RefreshCw, Copy, AlertTriangle } from 'lucide-react';
import { useToast } from '../contexts/ToastContext';
import { showConfirm, showPrompt } from '../utils/Alerts';
import CopyCommandsModal from './cypress-runner/CopyCommandsModal';
import LivePanel from './regression/LivePanel';
import { CATS, JENKINS_CAT, latestLocalByCase, latestJenkinsByCase, caseTrends, runItems, normaliseRuns, specName, ago } from './regression/helpers';
import './cypress-runner/CypressRunner.css';
import './regression/Regression.css';

const PREF_KEY = 'regression_prefs';
const loadPrefs = () => { try { return JSON.parse(localStorage.getItem(PREF_KEY)) || {}; } catch { return {}; } };
const RESULT_FILTERS = [
  { key: 'all', label: 'Any result' },
  { key: 'failed', label: 'Failed' },
  { key: 'passed', label: 'Passed' },
  { key: 'never', label: 'Never run' },
];
const PAGE = 200;
// Always offered; anything extra the Jenkins job's ENVIRONMENT choice lists is added after these.
const BASE_ENVS = ['qa', 'staging', 'prod'];
const ENV_NOTE = {
  staging: 'Runs will hit Staging. Devices, accounts and other test data in loadFormData.json are set up for QA, so some cases may fail for data reasons.',
  prod: 'Runs will hit Production. Specs create and delete devices, groups and content, so only run cases you know are safe there.',
};

// Last few runs of a case, oldest → newest; square = Jenkins, circle = local.
const Trend = ({ runs }) => {
  if (!runs || !runs.length) return <span className="rg-res rg-res-none">—</span>;
  // Ambiguous build failures don't count either way.
  const known = runs.filter((r) => r.status === 'passed' || r.status === 'failed');
  const fails = known.filter((r) => r.status === 'failed').length;
  const flaky = fails > 0 && fails < known.length && known.length >= 3;
  return (
    <span className="rg-trend" title={`${runs.length} recent run${runs.length === 1 ? '' : 's'}${flaky ? ' · mixed results' : ''}`}>
      {runs.map((r, i) => (
        <span key={i} className={`rg-tick rg-tick-${r.status} rg-tick-${r.source}${i === runs.length - 1 ? ' latest' : ''}`} title={`${r.source === 'local' ? 'Local' : 'Jenkins'} · ${r.status === 'buildfail' ? 'build failed (case result unknown)' : r.status} · ${ago(r.at)}`} />
      ))}
      {flaky && <span className="rg-flaky">flaky?</span>}
    </span>
  );
};

const ResultPill = ({ r }) => {
  if (!r) return <span className="rg-res rg-res-none">—</span>;
  return (
    <span className={`rg-res rg-res-${r.status}`} title={r.status === 'buildfail' ? `Build failed; it ran several cases, so this case's own result is unknown · ${ago(r.at)}` : `${r.status} · ${ago(r.at)}`}>
      {r.status === 'passed' ? <CheckCircle2 size={12} /> : (r.status === 'failed' || r.status === 'buildfail') ? <XCircle size={12} /> : null}
      {r.status === 'buildfail' ? 'Build fail' : r.status}
    </span>
  );
};

const Regression = () => {
  const { showToast } = useToast();
  const [prefs] = useState(loadPrefs);
  const [target, setTarget] = useState(prefs.target || 'local');
  const [environment, setEnvironment] = useState(prefs.environment || '');
  const [trRunId, setTrRunId] = useState(prefs.trRunId || '');
  const [browser, setBrowser] = useState(prefs.browser || 'electron');
  const [headed, setHeaded] = useState(!!prefs.headed);
  const [environments, setEnvironments] = useState([]);

  const [data, setData] = useState({ rows: [], e2eRoot: '' });
  const [loading, setLoading] = useState(true);
  const [local, setLocal] = useState({ queue: [], active: null, history: [] });
  const [jenkins, setJenkins] = useState({ queue: [], running: [], history: [] });

  const [query, setQuery] = useState('');
  const [cat, setCat] = useState('all');
  const [result, setResult] = useState('all');
  const [grp, setGrp] = useState('all');
  const [selected, setSelected] = useState(() => new Set());
  const [more, setMore] = useState({ sig: '', n: 0 });
  const [sourceFilter, setSourceFilter] = useState('all');
  const [cmdModal, setCmdModal] = useState(null);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    try { localStorage.setItem(PREF_KEY, JSON.stringify({ target, environment, trRunId, browser, headed })); } catch { /* storage off */ }
  }, [target, environment, trRunId, browser, headed]);

  const loadCases = useCallback(() => {
    fetch('/api/testcases/data', { cache: 'no-store' })
      .then((r) => r.json().then((body) => ({ ok: r.ok, body })))
      .then(({ ok, body }) => {
        if (!ok) { showToast(`Couldn't load cases: ${body.error || 'unknown error'}`, 'error'); return; }
        setData(body);
      })
      .catch((e) => showToast(e.message, 'error'))
      .finally(() => setLoading(false));
  }, [showToast]);

  const pollRuns = useCallback(() => {
    fetch('/api/cypress/state', { cache: 'no-store' }).then((r) => r.json()).then((b) => { setLocal(b); setNow(Date.now()); }).catch(() => {});
    fetch('/api/testcases/job-queue', { cache: 'no-store' }).then((r) => r.json()).then(setJenkins).catch(() => {});
  }, []);

  useEffect(() => {
    loadCases();
    pollRuns();
    fetch('/api/testcases/jenkins-jobs', { cache: 'no-store' })
      .then((r) => r.json())
      .then((j) => {
        setEnvironments(j.environments || []);
        setEnvironment((prev) => prev || j.defaultEnvironment || 'qa');
      })
      .catch(() => setEnvironment((prev) => prev || 'qa'));
    const t = setInterval(pollRuns, 3000);
    return () => clearInterval(t);
  }, [loadCases, pollRuns]);

  const localByCase = useMemo(() => latestLocalByCase(local.history), [local.history]);
  const jenkinsByCase = useMemo(() => latestJenkinsByCase(jenkins.history), [jenkins.history]);
  const trends = useMemo(() => caseTrends(local.history, jenkins.history), [local.history, jenkins.history]);
  const resultsFor = target === 'local' ? localByCase : jenkinsByCase;
  const feed = useMemo(() => normaliseRuns(local, jenkins), [local, jenkins]);

  // A case running right now (either source) gets a live marker in the list.
  const runningSpecs = useMemo(() => new Set(feed.active.map((r) => r.spec)), [feed.active]);
  const queuedSpecs = useMemo(() => new Set(feed.queued.map((r) => r.spec)), [feed.queued]);

  const groups = useMemo(() => [...new Set(data.rows.map((r) => r.grp).filter(Boolean))].sort(), [data.rows]);
  const catCounts = useMemo(() => {
    const c = { all: data.rows.length };
    CATS.forEach((k) => { c[k] = data.rows.filter((r) => r.cat === k).length; });
    return c;
  }, [data.rows]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return data.rows.filter((r) => {
      if (cat !== 'all' && r.cat !== cat) return false;
      if (grp !== 'all' && r.grp !== grp) return false;
      if (result !== 'all') {
        const res = resultsFor[r.id];
        const st = res && res.status === 'buildfail' ? 'failed' : res && res.status;
        if (result === 'never' ? res : st !== result) return false;
      }
      if (q && !(`${r.id} ${r.title} ${r.path} ${r.grp}`.toLowerCase().includes(q))) return false;
      return true;
    });
  }, [data.rows, query, cat, grp, result, resultsFor]);

  // Paging resets whenever the filters change.
  const filterSig = `${query}|${cat}|${grp}|${result}`;
  const limit = PAGE + (more.sig === filterSig ? more.n : 0);

  const rowKey = (r) => `${r.id}|${r.path}`;
  const selectable = (r) => !r.commented;
  const selectedRows = useMemo(() => data.rows.filter((r) => selected.has(rowKey(r))), [data.rows, selected]);
  const items = useMemo(() => runItems(selectedRows.filter(selectable)), [selectedRows]);

  const toggle = (r) => setSelected((prev) => {
    const next = new Set(prev);
    const k = rowKey(r);
    if (next.has(k)) next.delete(k); else next.add(k);
    return next;
  });
  const visibleSelectable = filtered.filter(selectable);
  const allVisibleSelected = visibleSelectable.length > 0 && visibleSelectable.every((r) => selected.has(rowKey(r)));
  const toggleAllVisible = () => setSelected((prev) => {
    const next = new Set(prev);
    if (allVisibleSelected) visibleSelectable.forEach((r) => next.delete(rowKey(r)));
    else visibleSelectable.forEach((r) => next.add(rowKey(r)));
    return next;
  });

  // ── Stats: today across both sources ──
  const stats = useMemo(() => {
    const since = now - 24 * 3600 * 1000;
    const recent = feed.done.filter((d) => (d.at || 0) >= since);
    const pass = recent.filter((d) => d.status === 'passed').length;
    const fail = recent.filter((d) => d.status === 'failed').length;
    return { runs: recent.length, rate: pass + fail ? Math.round((pass / (pass + fail)) * 100) : null, fail };
  }, [feed.done, now]);

  // ── Actions ──
  const post = (url, body) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) })
    .then((r) => r.json().then((b) => { if (!r.ok) throw new Error(b.error || r.statusText); return b; }));

  const run = async () => {
    if (!items.length) return;
    const caseCount = items.reduce((n, it) => n + it.cases.length, 0);
    const where = target === 'local' ? 'this machine' : 'Jenkins';
    const summary = `${caseCount} case${caseCount === 1 ? '' : 's'} in ${items.length} spec${items.length === 1 ? '' : 's'} on ${where} against ${environment.toUpperCase()}${trRunId ? `, results to TestRail run ${trRunId}` : ''}`;
    if (environment === 'prod') {
      // Production needs the environment typed out, not just a click.
      const typed = await showPrompt(`PRODUCTION run: ${summary}. Type "prod" to confirm.`, '');
      if (String(typed || '').trim().toLowerCase() !== 'prod') return;
    } else if (!(await showConfirm(`Run ${summary}?`))) return;
    setBusy(true);
    try {
      if (target === 'local') {
        await post('/api/cypress/queue', { items, browser, headed, environment, testrailRunId: trRunId.trim() });
      } else {
        await post('/api/testcases/queue-jobs', { items: items.map((it) => ({ path: it.path, category: JENKINS_CAT[it.cat], cases: it.cases })), environment, runId: trRunId.trim() });
      }
      showToast(`Queued ${items.length} spec${items.length === 1 ? '' : 's'} on ${target === 'local' ? 'Local' : 'Jenkins'} (${environment})`, 'success');
      setSelected(new Set());
      pollRuns();
    } catch (e) {
      showToast(`Run failed: ${e.message}`, 'error');
    } finally {
      setBusy(false);
    }
  };

  const copyCommands = () => {
    if (!items.length) return;
    post('/api/cypress/commands', { items: items.map((it) => ({ path: it.path, cases: it.cases })), environment })
      .then(setCmdModal)
      .catch((e) => showToast(e.message, 'error'));
  };

  const stopRun = async (r) => {
    if (!(await showConfirm(`Stop ${specName(r.spec)}${r.source === 'jenkins' ? ' on Jenkins' : ''}?`))) return;
    const p = r.source === 'local' ? post('/api/cypress/kill', { runId: r.id }) : post('/api/testcases/cancel-job', { id: r.id });
    p.then(() => { showToast('Stopping…', 'success'); pollRuns(); }).catch((e) => showToast(e.message, 'error'));
  };
  const dequeue = (r) => {
    const p = r.source === 'local' ? post('/api/cypress/dequeue', { id: r.id }) : post('/api/testcases/cancel-job', { id: r.id });
    p.then(pollRuns).catch((e) => showToast(e.message, 'error'));
  };
  const stopAll = async () => {
    if (!(await showConfirm(`Stop every running and queued ${sourceFilter === 'all' ? 'local and Jenkins' : sourceFilter} run?`))) return;
    const calls = [];
    if (sourceFilter !== 'jenkins') calls.push(post('/api/cypress/stop-all'));
    if (sourceFilter !== 'local') calls.push(post('/api/testcases/cancel-all'));
    Promise.allSettled(calls).then(() => { showToast('Stopping all', 'success'); pollRuns(); });
  };

  const envOptions = [...new Set([...BASE_ENVS, ...environments])];
  const selCases = items.reduce((n, it) => n + it.cases.length, 0);
  const shown = filtered.slice(0, limit);

  return (
    <div className="rg-page">
      {/* ── Hero / run target ── */}
      <header className="rg-hero">
        <div className="rg-hero-title">
          <h1>Regression</h1>
          <p>{data.rows.length} cases · {new Set(data.rows.map((r) => r.path)).size} specs · run locally or on Jenkins</p>
        </div>
        <div className="rg-target">
          <div className="rg-switch" role="tablist" aria-label="Run on">
            <button type="button" role="tab" aria-selected={target === 'local'} className={target === 'local' ? 'on' : ''} onClick={() => setTarget('local')}>
              <Laptop size={14} /> Local
            </button>
            <button type="button" role="tab" aria-selected={target === 'jenkins'} className={target === 'jenkins' ? 'on' : ''} onClick={() => setTarget('jenkins')}>
              <Server size={14} /> Jenkins
            </button>
            <span className={`rg-switch-thumb ${target}`} />
          </div>
          <div className="rg-field">
            <span>Environment</span>
            <div className="rg-env" role="radiogroup" aria-label="Environment">
              {envOptions.map((e) => (
                <button key={e} type="button" role="radio" aria-checked={environment === e}
                  className={`rg-env-${e} ${environment === e ? 'on' : ''}`} onClick={() => setEnvironment(e)}>
                  {e}
                </button>
              ))}
            </div>
          </div>
          <label className="rg-field">
            <span>TestRail run</span>
            <input className="rg-input narrow" value={trRunId} onChange={(e) => setTrRunId(e.target.value.replace(/\D/g, ''))} placeholder="none" inputMode="numeric" />
          </label>
          {target === 'local' && (
            <>
              <label className="rg-field">
                <span>Browser</span>
                <select className="rg-select" value={browser} onChange={(e) => setBrowser(e.target.value)}>
                  <option value="electron">Electron</option>
                  <option value="chrome">Chrome</option>
                </select>
              </label>
              <label className="rg-check">
                <input type="checkbox" checked={headed} onChange={(e) => setHeaded(e.target.checked)} /> Headed
              </label>
            </>
          )}
        </div>
      </header>

      {ENV_NOTE[environment] && (
        <div className={`rg-env-note rg-env-note-${environment}`} role="status">
          <AlertTriangle size={15} />
          <span>
            {ENV_NOTE[environment]}
            {environment === 'prod' && target === 'local' && ' config.prod.json has no login, so a local run uses the login from cypress.env.json.'}
          </span>
        </div>
      )}

      {/* ── KPI strip ── */}
      <section className="rg-kpis">
        <div className="rg-kpi"><Layers size={16} /><div><b>{data.rows.length}</b><span>Cases tracked</span></div></div>
        <div className="rg-kpi live"><Activity size={16} /><div><b>{feed.active.length}</b><span>Running now</span></div></div>
        <div className="rg-kpi"><RefreshCw size={16} /><div><b>{feed.queued.length}</b><span>Queued</span></div></div>
        <div className={`rg-kpi ${stats.rate !== null && stats.rate < 80 ? 'warn' : 'ok'}`}>
          <Gauge size={16} />
          <div><b>{stats.rate === null ? '—' : `${stats.rate}%`}</b><span>Spec pass rate · 24h ({stats.runs} runs)</span></div>
        </div>
      </section>

      <div className="rg-main">
        {/* ── Case list ── */}
        <section className="rg-cases">
          <div className="rg-toolbar">
            <div className="rg-search">
              <Search size={14} />
              <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search case ID, title, spec…" />
              {query && <button type="button" onClick={() => setQuery('')} aria-label="Clear search"><X size={13} /></button>}
            </div>
            <div className="rg-pills">
              {['all', ...CATS].map((k) => (
                <button key={k} type="button" className={cat === k ? 'on' : ''} onClick={() => setCat(k)}>
                  {k === 'all' ? 'All' : k} <span>{catCounts[k] || 0}</span>
                </button>
              ))}
            </div>
            <select className="rg-select" value={result} onChange={(e) => setResult(e.target.value)} title={`Last ${target === 'local' ? 'local' : 'Jenkins'} result`}>
              {RESULT_FILTERS.map((f) => <option key={f.key} value={f.key}>{f.label} ({target === 'local' ? 'local' : 'Jenkins'})</option>)}
            </select>
            <select className="rg-select" value={grp} onChange={(e) => setGrp(e.target.value)}>
              <option value="all">All modules</option>
              {groups.map((g) => <option key={g} value={g}>{g}</option>)}
            </select>
          </div>

          <div className="rg-table-wrap">
            <table className="rg-table">
              <thead>
                <tr>
                  <th className="rg-col-check"><input type="checkbox" checked={allVisibleSelected} onChange={toggleAllVisible} aria-label="Select all shown" /></th>
                  <th>Case</th>
                  <th className="rg-col-spec">Spec</th>
                  <th className="rg-col-res">Local</th>
                  <th className="rg-col-res">Jenkins</th>
                  <th className="rg-col-trend">Trend</th>
                </tr>
              </thead>
              <tbody>
                {loading && <tr><td colSpan={6} className="rg-empty-row">Loading cases…</td></tr>}
                {!loading && filtered.length === 0 && <tr><td colSpan={6} className="rg-empty-row">No cases match these filters.</td></tr>}
                {shown.map((r) => {
                  const k = rowKey(r);
                  const isSel = selected.has(k);
                  const live = runningSpecs.has(r.path) ? 'running' : queuedSpecs.has(r.path) ? 'queued' : null;
                  return (
                    <tr key={k} className={`${isSel ? 'sel' : ''} ${r.commented ? 'dim' : ''}`} onClick={() => selectable(r) && toggle(r)}>
                      <td className="rg-col-check" onClick={(e) => e.stopPropagation()}>
                        <input type="checkbox" disabled={!selectable(r)} checked={isSel} onChange={() => toggle(r)} aria-label={`Select ${r.id}`} />
                      </td>
                      <td>
                        <div className="rg-case">
                          <span className="rg-case-id">{r.id}</span>
                          <span className={`rg-cat rg-cat-${r.cat}`}>{r.cat}</span>
                          {live && <span className={`rg-live rg-live-${live}`}>{live}</span>}
                          {r.commented && <span className="rg-flag">commented out</span>}
                        </div>
                        <div className="rg-case-title" title={r.title}>{r.title}</div>
                      </td>
                      <td>
                        <div className="rg-spec" title={r.path}>{specName(r.path)}</div>
                        <div className="rg-muted small">{r.grp}</div>
                      </td>
                      <td className="rg-col-res"><ResultPill r={localByCase[r.id]} /></td>
                      <td className="rg-col-res">
                        {jenkinsByCase[r.id]?.url
                          ? <a href={jenkinsByCase[r.id].url} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}><ResultPill r={jenkinsByCase[r.id]} /></a>
                          : <ResultPill r={jenkinsByCase[r.id]} />}
                      </td>
                      <td className="rg-col-trend"><Trend runs={trends[r.id]} /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {filtered.length > limit && (
              <button type="button" className="rg-btn ghost full" onClick={() => setMore({ sig: filterSig, n: limit })}>
                Show more ({filtered.length - limit} left)
              </button>
            )}
          </div>

          {/* ── Selection action bar ── */}
          <div className={`rg-actionbar ${selected.size ? 'show' : ''}`}>
            <div className="rg-actionbar-info">
              <b>{selCases}</b> case{selCases === 1 ? '' : 's'} · <b>{items.length}</b> spec{items.length === 1 ? '' : 's'}
              <button type="button" className="rg-link" onClick={() => setSelected(new Set())}>Clear</button>
            </div>
            <div className="rg-actionbar-btns">
              <button type="button" className="rg-btn ghost" onClick={() => { navigator.clipboard.writeText(selectedRows.map((r) => r.id).join(', ')).then(() => showToast('Copied IDs', 'success')).catch(() => {}); }}>
                <Copy size={14} /> IDs
              </button>
              <button type="button" className="rg-btn ghost" onClick={copyCommands} disabled={!items.length}>
                <Terminal size={14} /> Command
              </button>
              <button type="button" className={`rg-btn primary ${target}`} onClick={run} disabled={!items.length || busy}>
                <Play size={14} /> Run on {target === 'local' ? 'Local' : 'Jenkins'} · {environment}
              </button>
            </div>
          </div>
        </section>

        <LivePanel now={now} feed={feed} onStop={stopRun} onDequeue={dequeue} onStopAll={stopAll} sourceFilter={sourceFilter} setSourceFilter={setSourceFilter} />
      </div>

      {cmdModal && <CopyCommandsModal data={cmdModal} onClose={() => setCmdModal(null)} />}
    </div>
  );
};

export default Regression;

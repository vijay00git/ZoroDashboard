import { useCallback, useEffect, useMemo, useState } from 'react';
import { Laptop, Server, Play, Terminal, Search, X, Activity, Layers, Gauge, RefreshCw, Copy, AlertTriangle, Bookmark, BookmarkPlus, Zap, CalendarRange } from 'lucide-react';
import { useToast } from '../contexts/ToastContext';
import { showConfirm, showPrompt } from '../utils/Alerts';
import CopyCommandsModal from './cypress-runner/CopyCommandsModal';
import LivePanel from './regression/LivePanel';
import CaseTable from './regression/CaseTable';
import CaseDrawer from './regression/CaseDrawer';
import RunDetails from './regression/RunDetails';
import RunPreview from './regression/RunPreview';
import {
  CATS, JENKINS_CAT, QUICK_FILTERS, latestLocalByCase, latestJenkinsByCase, caseTrends, runItems,
  normaliseRuns, avgDurations, caseRuns, specName,
  DATE_PRESETS, rangeBounds, rangeLabel, historyInRange, toDayInput,
} from './regression/helpers';
import './cypress-runner/CypressRunner.css';
import './regression/Regression.css';

const PREF_KEY = 'regression_prefs';
const VIEWS_KEY = 'regression_views';
const loadJson = (k, fallback) => { try { return JSON.parse(localStorage.getItem(k)) || fallback; } catch { return fallback; } };
const saveJson = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage off */ } };

const RESULT_FILTERS = [
  { key: 'all', label: 'Any result' },
  { key: 'run', label: 'Run (all but untested)' },
  { key: 'failed', label: 'Failed' },
  { key: 'passed', label: 'Passed' },
  { key: 'never', label: 'Never run' },
];
const GROUP_BY = [
  { key: 'none', label: 'No grouping' },
  { key: 'module', label: 'Group by module' },
  { key: 'spec', label: 'Group by spec' },
];
// Always offered; anything extra the Jenkins job's ENVIRONMENT choice lists is added after these.
const BASE_ENVS = ['qa', 'staging', 'prod'];
const ENV_NOTE = {
  staging: 'Runs will hit Staging. Devices, accounts and other test data in loadFormData.json are set up for QA, so some cases may fail for data reasons.',
  prod: 'Runs will hit Production. Specs create and delete devices, groups and content, so only run cases you know are safe there.',
};

const Regression = () => {
  const { showToast } = useToast();
  const [prefs] = useState(() => loadJson(PREF_KEY, {}));
  const [target, setTarget] = useState(prefs.target || 'local');
  const [environment, setEnvironment] = useState(prefs.environment || '');
  const [trRunId, setTrRunId] = useState(prefs.trRunId || '');
  const [browser, setBrowser] = useState(prefs.browser || 'electron');
  const [headed, setHeaded] = useState(!!prefs.headed);
  const [groupBy, setGroupBy] = useState(prefs.groupBy || 'none');
  const [environments, setEnvironments] = useState([]);
  const [jobs, setJobs] = useState({});
  const [testrailUrl, setTestrailUrl] = useState(null);
  const [jiraUrl, setJiraUrl] = useState('');
  const [bugLinks, setBugLinks] = useState({ local: {}, jenkins: {} });

  const [data, setData] = useState({ rows: [], e2eRoot: '' });
  const [loading, setLoading] = useState(true);
  const [local, setLocal] = useState({ queue: [], active: null, history: [] });
  const [jenkins, setJenkins] = useState({ queue: [], running: [], history: [] });

  const [query, setQuery] = useState('');
  const [cat, setCat] = useState('all');
  const [result, setResult] = useState('all');
  const [grp, setGrp] = useState('all');
  const [quick, setQuick] = useState(() => new Set());
  const [range, setRange] = useState({ preset: 'all', from: '', to: '' });
  const [views, setViews] = useState(() => loadJson(VIEWS_KEY, []));
  const [selected, setSelected] = useState(() => new Set());
  const [sourceFilter, setSourceFilter] = useState('all');
  const [cmdModal, setCmdModal] = useState(null);
  const [preview, setPreview] = useState(null);
  const [drawerRow, setDrawerRow] = useState(null);
  const [detail, setDetail] = useState(null); // { run, live }
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => { saveJson(PREF_KEY, { target, environment, trRunId, browser, headed, groupBy }); }, [target, environment, trRunId, browser, headed, groupBy]);
  useEffect(() => { saveJson(VIEWS_KEY, views); }, [views]);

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
        setJobs(j.jobs || {});
        setTestrailUrl(j.testrailUrl || null);
        setEnvironment((prev) => prev || j.defaultEnvironment || 'qa');
      })
      .catch(() => setEnvironment((prev) => prev || 'qa'));
    fetch('/api/test-runs/settings').then((r) => r.json()).then((s) => setJiraUrl(s.jiraUrl || '')).catch(() => {});
    Promise.all([
      fetch('/api/testcases/bug-links', { cache: 'no-store' }).then((r) => r.json()).catch(() => ({})),
      fetch('/api/testcases/jenkins-bug-links', { cache: 'no-store' }).then((r) => r.json()).catch(() => ({})),
    ]).then(([l, j]) => setBugLinks({ local: l || {}, jenkins: j || {} }));
    const t = setInterval(pollRuns, 3000);
    return () => clearInterval(t);
  }, [loadCases, pollRuns]);

  // Results, trends and the Recent list only count runs that finished inside the chosen dates;
  // time estimates still use all history.
  const bounds = useMemo(() => rangeBounds(range, now), [range, now]);
  const localHist = useMemo(() => historyInRange(local.history, bounds), [local.history, bounds]);
  const jenkinsHist = useMemo(() => historyInRange(jenkins.history, bounds), [jenkins.history, bounds]);
  const localByCase = useMemo(() => latestLocalByCase(localHist), [localHist]);
  const jenkinsByCase = useMemo(() => latestJenkinsByCase(jenkinsHist), [jenkinsHist]);
  const trends = useMemo(() => caseTrends(localHist, jenkinsHist), [localHist, jenkinsHist]);
  const avg = useMemo(() => avgDurations(local.history, jenkins.history), [local.history, jenkins.history]);
  const resultsFor = target === 'local' ? localByCase : jenkinsByCase;
  const feed = useMemo(() => normaliseRuns({ ...local, history: localHist }, { ...jenkins, history: jenkinsHist }), [local, jenkins, localHist, jenkinsHist]);
  const runningSpecs = useMemo(() => new Set(feed.active.map((r) => r.spec)), [feed.active]);
  const queuedSpecs = useMemo(() => new Set(feed.queued.map((r) => r.spec)), [feed.queued]);

  const groups = useMemo(() => [...new Set(data.rows.map((r) => r.grp).filter(Boolean))].sort(), [data.rows]);
  const catCounts = useMemo(() => {
    const c = { all: data.rows.length };
    CATS.forEach((k) => { c[k] = data.rows.filter((r) => r.cat === k).length; });
    return c;
  }, [data.rows]);

  const quickCtx = useMemo(() => ({ trends, local: localByCase, jenkins: jenkinsByCase, now }), [trends, localByCase, jenkinsByCase, now]);
  const quickCounts = useMemo(() => Object.fromEntries(QUICK_FILTERS.map((f) => [f.key, data.rows.filter((r) => f.test(r, quickCtx)).length])), [data.rows, quickCtx]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const quicks = QUICK_FILTERS.filter((f) => quick.has(f.key));
    return data.rows.filter((r) => {
      if (cat !== 'all' && r.cat !== cat) return false;
      if (grp !== 'all' && r.grp !== grp) return false;
      if (result !== 'all') {
        const res = resultsFor[r.id];
        const st = res && res.status === 'buildfail' ? 'failed' : res && res.status;
        if (result === 'run') { if (!res || st === 'untested') return false; } else if (result === 'never' ? res : st !== result) return false;
      }
      if (quicks.some((f) => !f.test(r, quickCtx))) return false;
      if (q && !(`${r.id} ${r.title} ${r.path} ${r.grp}`.toLowerCase().includes(q))) return false;
      return true;
    });
  }, [data.rows, query, cat, grp, result, resultsFor, quick, quickCtx]);

  // Counts for whatever the filters currently show: results on the chosen target, and categories.
  const summary = useMemo(() => {
    const s = { total: filtered.length, passed: 0, failed: 0, untested: 0, other: 0, never: 0, cats: {} };
    CATS.forEach((c) => { s.cats[c] = 0; });
    filtered.forEach((r) => {
      const st = resultsFor[r.id]?.status;
      if (!st) s.never += 1;
      else if (st === 'passed') s.passed += 1;
      else if (st === 'failed' || st === 'buildfail') s.failed += 1;
      else if (st === 'untested') s.untested += 1;
      else s.other += 1;
      if (r.cat in s.cats) s.cats[r.cat] += 1;
    });
    return s;
  }, [filtered, resultsFor]);
  const [showSummary, setShowSummary] = useState(() => { try { return localStorage.getItem('rg-summary') !== '0'; } catch { return true; } });
  const toggleSummary = () => setShowSummary((v) => { try { localStorage.setItem('rg-summary', v ? '0' : '1'); } catch { /* storage unavailable */ } return !v; });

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
  const setMany = (list, on) => setSelected((prev) => {
    const next = new Set(prev);
    list.forEach((r) => (on ? next.add(rowKey(r)) : next.delete(rowKey(r))));
    return next;
  });

  // ── Views ──
  const hasFilters = query || cat !== 'all' || grp !== 'all' || result !== 'all' || quick.size > 0 || range.preset !== 'all';
  const clearFilters = () => { setQuery(''); setCat('all'); setGrp('all'); setResult('all'); setQuick(new Set()); setRange({ preset: 'all', from: '', to: '' }); };
  const pickPreset = (preset) => setRange((r) => {
    if (preset !== 'custom') return { ...r, preset };
    // Start a custom range from the last 7 days so both ends are filled in.
    return { preset, from: r.from || toDayInput(now - 6 * 86400000), to: r.to || toDayInput(now) };
  });
  const toggleQuick = (k) => setQuick((prev) => { const n = new Set(prev); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  const saveView = async () => {
    const name = String((await showPrompt('Name this view', '')) || '').trim();
    if (!name) return;
    setViews((v) => [...v.filter((x) => x.name !== name), { name, query, cat, grp, result, quick: [...quick], range }]);
    showToast(`Saved view "${name}"`, 'success');
  };
  const applyView = (v) => { setQuery(v.query || ''); setCat(v.cat || 'all'); setGrp(v.grp || 'all'); setResult(v.result || 'all'); setQuick(new Set(v.quick || [])); setRange(v.range || { preset: 'all', from: '', to: '' }); };
  const removeView = (name) => setViews((v) => v.filter((x) => x.name !== name));

  // ── Stats ──
  const stats = useMemo(() => {
    const since = now - 24 * 3600 * 1000;
    const recent = bounds ? feed.done : feed.done.filter((d) => (d.at || 0) >= since);
    const pass = recent.filter((d) => d.status === 'passed').length;
    const fail = recent.filter((d) => d.status === 'failed').length;
    return { runs: recent.length, rate: pass + fail ? Math.round((pass / (pass + fail)) * 100) : null };
  }, [feed.done, now, bounds]);

  // ── Actions ──
  const post = (url, body) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) })
    .then((r) => r.json().then((b) => { if (!r.ok) throw new Error(b.error || r.statusText); return b; }));

  const confirmRun = async () => {
    if (!preview || !preview.length) return;
    setBusy(true);
    try {
      if (target === 'local') {
        await post('/api/cypress/queue', { items: preview, browser, headed, environment, testrailRunId: trRunId.trim() });
      } else {
        await post('/api/testcases/queue-jobs', { items: preview.map((it) => ({ path: it.path, category: JENKINS_CAT[it.cat], cases: it.cases })), environment, runId: trRunId.trim() });
      }
      showToast(`Queued ${preview.length} spec${preview.length === 1 ? '' : 's'} on ${target === 'local' ? 'Local' : 'Jenkins'} (${environment})`, 'success');
      if (preview === items) setSelected(new Set());
      setPreview(null);
      pollRuns();
    } catch (e) {
      showToast(`Run failed: ${e.message}`, 'error');
    } finally {
      setBusy(false);
    }
  };

  const copyCommandsFor = (list) => {
    if (!list.length) return;
    post('/api/cypress/commands', { items: list.map((it) => ({ path: it.path, cases: it.cases })), environment })
      .then(setCmdModal)
      .catch((e) => showToast(e.message, 'error'));
  };
  const copyText = (t, label) => navigator.clipboard.writeText(t).then(() => showToast(label || 'Copied', 'success')).catch(() => {});

  // Rebuilds run items for a finished run so it can be queued again.
  const rerun = (run) => {
    const raw = run.raw || {};
    const path = run.spec;
    const ids = run.source === 'local' ? Object.keys(raw.caseResults || {}).map((c) => `C${c}`) : (raw.cases || []);
    const row = data.rows.find((r) => r.path === path);
    if (!row) { showToast('That spec is no longer in the manifest', 'error'); return; }
    setDetail(null);
    setPreview([{ path, cat: row.cat, cases: ids.length ? ids : data.rows.filter((r) => r.path === path && selectable(r)).map((r) => r.id) }]);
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
  const selByCat = CATS.map((c) => [c, selectedRows.filter((r) => r.cat === c && selectable(r)).length]).filter(([, n]) => n > 0);
  const e2eLocal = target === 'local' && selByCat.some(([c]) => c === 'E2E');
  const drawerBugs = drawerRow ? [
    bugLinks.local[drawerRow.id] && { source: 'Local note', bugId: bugLinks.local[drawerRow.id].bugId },
    bugLinks.jenkins[drawerRow.id] && { source: 'Jenkins note', bugId: bugLinks.jenkins[drawerRow.id].bugId },
  ].filter(Boolean) : [];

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
          <div><b>{stats.rate === null ? '—' : `${stats.rate}%`}</b><span>Spec pass rate · {bounds ? rangeLabel(range) : '24h'} ({stats.runs} runs)</span></div>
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
              {RESULT_FILTERS.map((f) => <option key={f.key} value={f.key}>{bounds && f.key === 'never' ? 'Not run in range' : bounds && f.key === 'run' ? 'Run in range (all but untested)' : f.label} ({target === 'local' ? 'local' : 'Jenkins'})</option>)}
            </select>
            <select className="rg-select" value={grp} onChange={(e) => setGrp(e.target.value)}>
              <option value="all">All modules</option>
              {groups.map((g) => <option key={g} value={g}>{g}</option>)}
            </select>
            <select className="rg-select" value={groupBy} onChange={(e) => setGroupBy(e.target.value)} aria-label="Grouping">
              {GROUP_BY.map((g) => <option key={g.key} value={g.key}>{g.label}</option>)}
            </select>
            <div className={`rg-dates ${range.preset !== 'all' ? 'on' : ''}`} title="Only count results from runs that finished in these dates">
              <CalendarRange size={14} />
              <select className="rg-select" value={range.preset} onChange={(e) => pickPreset(e.target.value)} aria-label="Results date range">
                {DATE_PRESETS.map((p) => <option key={p.key} value={p.key}>{p.key === 'all' ? 'Results: all time' : p.label}</option>)}
              </select>
              {range.preset === 'custom' && (
                <>
                  <input type="date" className="rg-input" value={range.from} max={range.to || toDayInput(now)}
                    onChange={(e) => setRange((r) => ({ ...r, from: e.target.value }))} aria-label="From date" />
                  <span className="rg-muted small">to</span>
                  <input type="date" className="rg-input" value={range.to} min={range.from || undefined} max={toDayInput(now)}
                    onChange={(e) => setRange((r) => ({ ...r, to: e.target.value }))} aria-label="To date" />
                </>
              )}
            </div>
          </div>

          <div className="rg-chips">
            <Zap size={13} className="rg-muted" />
            {QUICK_FILTERS.map((f) => (
              <button key={f.key} type="button" className={`rg-chip ${quick.has(f.key) ? 'on' : ''}`} onClick={() => toggleQuick(f.key)}>
                {f.label} <span>{quickCounts[f.key]}</span>
              </button>
            ))}
            {views.length > 0 && <span className="rg-chip-sep" />}
            {views.map((v) => (
              <span key={v.name} className="rg-chip rg-chip-view">
                <button type="button" onClick={() => applyView(v)} title="Apply this saved view"><Bookmark size={11} /> {v.name}</button>
                <button type="button" onClick={() => removeView(v.name)} aria-label={`Delete view ${v.name}`}><X size={11} /></button>
              </span>
            ))}
            <span className="rg-chips-right">
              {bounds && <span className="rg-range-note"><CalendarRange size={11} /> Results from {rangeLabel(range)} · {localHist.length + jenkinsHist.length} runs</span>}
              <span className="rg-muted small">{filtered.length} shown</span>
              <button type="button" className={`rg-chip ${showSummary ? 'on' : ''}`} onClick={toggleSummary} aria-pressed={showSummary}>Summary</button>
              {hasFilters && <button type="button" className="rg-link" onClick={clearFilters}>Clear filters</button>}
              <button type="button" className="rg-chip" disabled={!hasFilters} onClick={saveView}><BookmarkPlus size={11} /> Save view</button>
            </span>
          </div>

          {showSummary && (
            <div className="rg-summary" aria-label="Summary of shown cases">
              <div className="rg-sum-item total"><b>{summary.total}</b><span>Total</span></div>
              <span className="rg-sum-sep" />
              {[
                ['passed', 'Passed', 'passed'],
                ['failed', 'Failed', 'failed'],
                ['untested', 'Untested', null],
                ['never', bounds ? 'Not run in range' : 'Never run', 'never'],
              ].map(([k, label, filterKey]) => (
                <button key={k} type="button" className={`rg-sum-item rg-sum-${k}`} disabled={!filterKey || !summary[k]}
                  onClick={() => filterKey && setResult(result === filterKey ? 'all' : filterKey)}
                  title={filterKey ? `Show only ${label.toLowerCase()} (${target === 'local' ? 'local' : 'Jenkins'})` : undefined}>
                  <b>{summary[k]}</b><span>{label}</span>
                </button>
              ))}
              {summary.other > 0 && <div className="rg-sum-item"><b>{summary.other}</b><span>Blocked / retest</span></div>}
              <span className="rg-sum-sep" />
              {CATS.map((c) => (
                <button key={c} type="button" className={`rg-sum-item rg-sum-cat ${cat === c ? 'on' : ''}`} disabled={!summary.cats[c] && cat !== c}
                  onClick={() => setCat(cat === c ? 'all' : c)} title={`Show only ${c}`}>
                  <b>{summary.cats[c]}</b><span className={`rg-cat rg-cat-${c}`}>{c}</span>
                </button>
              ))}
              {summary.total > 0 && (
                <div className="rg-sum-bar" title={`${summary.passed} passed · ${summary.failed} failed · ${summary.total - summary.passed - summary.failed} other`}>
                  <i style={{ width: `${(summary.passed / summary.total) * 100}%` }} />
                  <em style={{ width: `${(summary.failed / summary.total) * 100}%` }} />
                </div>
              )}
            </div>
          )}

          <CaseTable
            rows={filtered} loading={loading} groupBy={groupBy} selected={selected} rowKey={rowKey} selectable={selectable}
            onToggle={toggle} onSetMany={setMany} onOpen={setDrawerRow}
            localByCase={localByCase} jenkinsByCase={jenkinsByCase} trends={trends} resultsFor={resultsFor}
            runningSpecs={runningSpecs} queuedSpecs={queuedSpecs}
          />

          {/* ── Selection action bar ── */}
          <div className={`rg-actionbar ${selected.size ? 'show' : ''}`}>
            <div className="rg-actionbar-info">
              <span><b>{selCases}</b> case{selCases === 1 ? '' : 's'} · <b>{items.length}</b> spec{items.length === 1 ? '' : 's'}</span>
              {selByCat.map(([c, n]) => <span key={c} className={`rg-cat rg-cat-${c}`}>{c} {n}</span>)}
              {e2eLocal && <span className="rg-warn-inline" title="E2E cases need a connected device and a running Appium server on this machine"><AlertTriangle size={12} /> needs device</span>}
              <button type="button" className="rg-link" onClick={() => setSelected(new Set())}>Clear</button>
            </div>
            <div className="rg-actionbar-btns">
              <button type="button" className="rg-btn ghost" onClick={() => copyText(selectedRows.map((r) => r.id).join(', '), 'Copied IDs')}>
                <Copy size={14} /> IDs
              </button>
              <button type="button" className="rg-btn ghost" onClick={() => copyCommandsFor(items)} disabled={!items.length}>
                <Terminal size={14} /> Command
              </button>
              <button type="button" className={`rg-btn primary ${target}`} onClick={() => setPreview(items)} disabled={!items.length || busy}>
                <Play size={14} /> Run on {target === 'local' ? 'Local' : 'Jenkins'} · {environment}
              </button>
            </div>
          </div>
        </section>

        <LivePanel
          now={now} avg={avg} feed={feed} onStop={stopRun} onDequeue={dequeue} onStopAll={stopAll}
          onOpenRun={(run, live) => setDetail({ run, live })} sourceFilter={sourceFilter} setSourceFilter={setSourceFilter}
        />
      </div>

      {drawerRow && (
        <CaseDrawer
          row={drawerRow} runs={caseRuns(drawerRow.id, feed.done)} localRes={localByCase[drawerRow.id]} jenkinsRes={jenkinsByCase[drawerRow.id]}
          testrailUrl={testrailUrl} jiraUrl={jiraUrl} bugs={drawerBugs} target={target}
          onClose={() => setDrawerRow(null)}
          onRun={(r) => setPreview(runItems([r]))}
          onCopyCommand={(r) => copyCommandsFor(runItems([r]))}
          onOpenRun={(run) => setDetail({ run, live: false })}
          onCopy={(t) => copyText(t)}
        />
      )}
      {detail && <RunDetails run={detail.run} live={detail.live} onClose={() => setDetail(null)} onRerun={rerun} />}
      {preview && (
        <RunPreview
          items={preview} target={target} environment={environment} trRunId={trRunId} browser={browser} headed={headed}
          jobs={jobs} avg={avg} busy={busy} onConfirm={confirmRun} onClose={() => setPreview(null)}
        />
      )}
      {cmdModal && <CopyCommandsModal data={cmdModal} onClose={() => setCmdModal(null)} />}
    </div>
  );
};

export default Regression;

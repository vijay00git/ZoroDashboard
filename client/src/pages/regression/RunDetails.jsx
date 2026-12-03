import { useEffect, useMemo, useState } from 'react';
import { X, Laptop, Server, ExternalLink, FileText, ImageOff, Download, RotateCcw, ScrollText, Images, Package, LayoutList } from 'lucide-react';
import ModalPortal from '../testcase-dashboard/ModalPortal';
import Lightbox from '../cypress-runner/Lightbox';
import LogViewer from '../cypress-runner/LogViewer';
import { ago, dur, specName } from './helpers';

const IMG = /\.(png|jpe?g|gif|webp)$/i;
const proxy = (url) => `/api/testcases/artifact-proxy?url=${encodeURIComponent(url)}`;
const LOCAL_STATUS = { 1: 'passed', 5: 'failed', 2: 'blocked', 4: 'retest', 3: 'untested' };
// eslint-disable-next-line no-control-regex
const stripAnsi = (t) => String(t || '').replace(/\x1b\[[0-9;]*m/g, '');
const LOG_TAIL = 400000;

// Log tab; mounted only while shown, so it starts fresh for each run.
const LogPane = ({ run, live, isLocal, raw, runLogArtifact }) => {
  const [log, setLog] = useState('');
  const [logState, setLogState] = useState('loading'); // loading | ready | error

  // Local: the run's own log (polled while live). Jenkins: the archived cypress log, else the console.
  useEffect(() => {
    let stop = false;
    let cursor = 0;
    let timer = null;
    const fail = () => { if (!stop) setLogState('error'); };
    const loadLocal = () => {
      fetch(`/api/cypress/logs/${run.id}?cursor=${cursor}`, { cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : Promise.reject(new Error('No log found'))))
        .then((b) => {
          if (stop) return;
          cursor = b.cursor;
          setLog((t) => (t + stripAnsi(b.log)).slice(-LOG_TAIL));
          setLogState('ready');
          if (!b.done) timer = setTimeout(loadLocal, 2000);
        })
        .catch(fail);
    };
    const loadJenkins = () => {
      const src = runLogArtifact ? runLogArtifact.url : (raw.buildUrl ? `${raw.buildUrl.replace(/\/?$/, '/')}consoleText` : null);
      (src ? fetch(proxy(src), { cache: 'no-store' }) : Promise.reject(new Error('No build')))
        .then((r) => (r.ok ? r.text() : Promise.reject(new Error(r.statusText))))
        .then((t) => { if (!stop) { setLog(stripAnsi(t).slice(-LOG_TAIL)); setLogState('ready'); } })
        .catch(fail);
    };
    if (isLocal) loadLocal(); else loadJenkins();
    return () => { stop = true; clearTimeout(timer); };
  }, [run.id, isLocal, raw.buildUrl, runLogArtifact]);

  const downloadLog = () => {
    const blob = new Blob([log], { type: 'text/plain' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${specName(run.spec).replace(/[/\\]/g, '_')}-${run.id}.log`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <div className="rg-log-tab">
      <div className="rg-log-tools">
        <span className="rg-muted small">
          {isLocal ? 'Cypress output' : (runLogArtifact ? 'cypress-run.log (archived)' : 'Jenkins console')}
          {log.length >= LOG_TAIL ? ' · last 400 KB' : ''}
        </span>
        <button type="button" className="rg-btn ghost" disabled={!log} onClick={downloadLog}><Download size={13} /> Download</button>
      </div>
      {logState === 'loading' && !log && <div className="rg-empty">Loading log…</div>}
      {logState === 'error' && <div className="rg-empty">No log available for this run.</div>}
      {(logState === 'ready' || log) && <LogViewer text={log} live={live} />}
    </div>
  );
};

// One details view for any run, local or Jenkins: overview, log, screenshots, artifacts.
const RunDetails = ({ run, live, onClose, onRerun }) => {
  const isLocal = run.source === 'local';
  const raw = useMemo(() => run.raw || {}, [run.raw]);
  const [tab, setTab] = useState('overview');
  const [lightbox, setLightbox] = useState(null);
  const [broken, setBroken] = useState(() => new Set());

  const screenshots = useMemo(() => (isLocal
    ? (raw.screenshots || []).map((s) => ({ name: s.name, url: s.url }))
    : (raw.artifacts || []).filter((a) => IMG.test(a.name)).map((a) => ({ name: a.name, url: proxy(a.url) }))), [isLocal, raw]);
  const artifacts = useMemo(() => (isLocal ? [] : (raw.artifacts || []).filter((a) => !IMG.test(a.name))), [isLocal, raw]);
  const runLogArtifact = artifacts.find((a) => /cypress-run\.log$/.test(a.name));

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape' && !lightbox) onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose, lightbox]);

  const caseResults = isLocal
    ? Object.entries(raw.caseResults || {}).map(([id, sid]) => ({ id: `C${id}`, status: LOCAL_STATUS[sid] || 'untested' }))
    : (raw.cases || []).map((id) => ({ id, status: null }));
  const stats = isLocal ? raw.stats : (raw.testStats ? { tests: raw.testStats.tests, passing: raw.testStats.passes, failing: raw.testStats.failures, pending: raw.testStats.pending } : null);
  const status = live ? 'running' : run.status;
  const tabs = [
    { key: 'overview', label: 'Overview', icon: LayoutList },
    { key: 'log', label: 'Log', icon: ScrollText },
    { key: 'shots', label: `Screenshots${screenshots.length ? ` (${screenshots.length})` : ''}`, icon: Images },
    ...(!isLocal ? [{ key: 'artifacts', label: `Artifacts${artifacts.length ? ` (${artifacts.length})` : ''}`, icon: Package }] : []),
  ];

  return (
    <>
      <ModalPortal>
        <div className="rg-overlay" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
          <div className="rg-modal rg-details" role="dialog" aria-modal="true" aria-label="Run details">
            <header className="rg-details-head">
              <div className="rg-details-title">
                <span className={`rg-status-chip rg-chip-${status}`}>{status}</span>
                <span className={`rg-src rg-src-${run.source}`}>{isLocal ? <Laptop size={11} /> : <Server size={11} />}{isLocal ? 'Local' : 'Jenkins'}</span>
                <h3 title={run.spec}>{specName(run.spec)}</h3>
              </div>
              <div className="rg-details-actions">
                {!isLocal && raw.buildUrl && (
                  <a className="rg-btn ghost" href={raw.buildUrl} target="_blank" rel="noreferrer"><ExternalLink size={13} /> Build #{raw.buildNumber}</a>
                )}
                {onRerun && !live && (
                  <button type="button" className="rg-btn ghost" onClick={() => onRerun(run)}><RotateCcw size={13} /> Rerun</button>
                )}
                <button type="button" className="rg-icon-btn" onClick={onClose} aria-label="Close"><X size={16} /></button>
              </div>
            </header>
            <div className="rg-details-path">{run.spec}</div>

            <nav className="rg-details-tabs">
              {tabs.map((t) => (
                <button key={t.key} type="button" className={tab === t.key ? 'on' : ''} onClick={() => setTab(t.key)}>
                  <t.icon size={13} /> {t.label}
                </button>
              ))}
            </nav>

            <div className="rg-details-body">
              {tab === 'overview' && (
                <div className="rg-ov">
                  <div className="rg-ov-grid">
                    <div><span>Environment</span><b>{run.env || '—'}</b></div>
                    <div><span>Started</span><b>{run.startedAt ? new Date(run.startedAt).toLocaleString() : '—'}</b></div>
                    <div><span>Duration</span><b>{live ? 'running…' : dur(run.duration) || '—'}</b></div>
                    <div><span>{isLocal ? 'Browser' : 'Job'}</span><b>{isLocal ? (raw.browser || 'electron') + (raw.headed ? ' · headed' : '') : (raw.jobName || '—')}</b></div>
                    <div><span>TestRail run</span><b>{raw.testrailRunId || raw.runId || '—'}{raw.testrailSync && raw.testrailSync.posted ? ` · ${raw.testrailSync.posted} posted` : ''}</b></div>
                    <div><span>Finished</span><b>{run.at && !live ? ago(run.at) : '—'}</b></div>
                  </div>
                  {stats && (
                    <div className="rg-ov-stats">
                      <div className="rg-ov-stat"><b>{stats.tests}</b><span>tests</span></div>
                      <div className="rg-ov-stat ok"><b>{stats.passing}</b><span>passed</span></div>
                      <div className="rg-ov-stat bad"><b>{stats.failing}</b><span>failed</span></div>
                      <div className="rg-ov-stat"><b>{stats.pending || 0}</b><span>pending</span></div>
                      {stats.tests > 0 && (
                        <div className="rg-ov-bar"><i style={{ width: `${(stats.passing / stats.tests) * 100}%` }} /><em style={{ width: `${(stats.failing / stats.tests) * 100}%` }} /></div>
                      )}
                    </div>
                  )}
                  {raw.error && <div className="rg-ov-error">{raw.error}</div>}
                  {raw.testrailSync && raw.testrailSync.error && <div className="rg-ov-error">TestRail: {raw.testrailSync.error}</div>}
                  <div className="rg-sub" style={{ padding: '1rem 0 0.4rem' }}>Cases ({caseResults.length})</div>
                  {caseResults.length === 0 && <div className="rg-muted">No case results recorded.</div>}
                  <div className="rg-ov-cases">
                    {caseResults.map((c) => (
                      <span key={c.id} className={`rg-res rg-res-${c.status || 'untested'}`}>{c.id}{c.status ? ` · ${c.status}` : ''}</span>
                    ))}
                  </div>
                  {!isLocal && <div className="rg-muted small" style={{ marginTop: '0.5rem' }}>Jenkins reports the build result only; see the log for each case.</div>}
                </div>
              )}

              {tab === 'log' && <LogPane run={run} live={live} isLocal={isLocal} raw={raw} runLogArtifact={runLogArtifact} />}

              {tab === 'shots' && (
                screenshots.length === 0
                  ? <div className="rg-empty"><ImageOff size={22} /><div>No screenshots for this run</div><div className="rg-muted">Cypress only saves them when a test fails.</div></div>
                  : (
                    <div className="rg-shots">
                      {screenshots.map((s, i) => (
                        <button key={s.url} type="button" className="rg-shot" onClick={() => setLightbox({ images: screenshots, startIndex: i })} title={s.name}>
                          {broken.has(s.url)
                            ? <span className="rg-shot-broken"><ImageOff size={18} /></span>
                            : <img src={s.url} alt={s.name} loading="lazy" onError={() => setBroken((b) => new Set(b).add(s.url))} />}
                          <span>{s.name.split('/').pop()}</span>
                        </button>
                      ))}
                    </div>
                  )
              )}

              {tab === 'artifacts' && (
                artifacts.length === 0
                  ? <div className="rg-empty"><Package size={22} /><div>No artifacts archived</div></div>
                  : (
                    <div className="rg-artifacts">
                      {artifacts.map((a) => (
                        <a key={a.url} href={proxy(a.url)} target="_blank" rel="noreferrer" className="rg-artifact">
                          <FileText size={14} />
                          <span className="rg-artifact-name">{a.name}</span>
                          <span className="rg-muted small">{a.time ? ago(a.time) : ''}</span>
                          <ExternalLink size={12} />
                        </a>
                      ))}
                    </div>
                  )
              )}
            </div>
          </div>
        </div>
      </ModalPortal>
      {lightbox && <Lightbox images={lightbox.images} startIndex={lightbox.startIndex} onClose={() => setLightbox(null)} />}
    </>
  );
};

export default RunDetails;

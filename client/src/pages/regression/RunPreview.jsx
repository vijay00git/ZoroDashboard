import { useState } from 'react';
import { Play, X, Laptop, Server, AlertTriangle, Clock } from 'lucide-react';
import ModalPortal from '../testcase-dashboard/ModalPortal';
import { JENKINS_CAT, dur, estimateFor, specName } from './helpers';

// Shows exactly what will run, where, and roughly how long, before anything is queued.
const RunPreview = ({ items, target, environment, trRunId, browser, headed, jobs, avg, busy, onConfirm, onClose }) => {
  const [typed, setTyped] = useState('');
  const isLocal = target === 'local';
  const rows = items.map((it) => ({ ...it, est: estimateFor(avg, target, it.path) }));
  const caseCount = rows.reduce((n, r) => n + r.cases.length, 0);
  const total = rows.reduce((n, r) => n + r.est, 0);

  // Local runs one spec at a time; Jenkins runs each category across its job pool in parallel.
  let wall = total;
  const pools = {};
  if (!isLocal) {
    rows.forEach((r) => {
      const cat = JENKINS_CAT[r.cat];
      pools[cat] = pools[cat] || { jobs: (jobs && jobs[cat]) || [], ms: 0, specs: 0 };
      pools[cat].ms += r.est;
      pools[cat].specs += 1;
    });
    wall = Math.max(0, ...Object.values(pools).map((p) => p.ms / Math.max(1, Math.min(p.jobs.length, p.specs))));
  }
  const e2eLocal = isLocal && rows.some((r) => r.cat === 'E2E');
  const noJobs = !isLocal && Object.entries(pools).filter(([, p]) => p.jobs.length === 0).map(([c]) => c);
  const isProd = environment === 'prod';
  const canRun = !busy && (!isProd || typed.trim().toLowerCase() === 'prod') && !(noJobs && noJobs.length);

  return (
    <ModalPortal>
      <div className="rg-overlay" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
        <div className="rg-modal rg-preview" role="dialog" aria-modal="true" aria-label="Run preview">
          <header className="rg-details-head">
            <div className="rg-details-title">
              <span className={`rg-src rg-src-${target}`}>{isLocal ? <Laptop size={11} /> : <Server size={11} />}{isLocal ? 'Local' : 'Jenkins'}</span>
              <h3>Run {caseCount} case{caseCount === 1 ? '' : 's'} in {rows.length} spec{rows.length === 1 ? '' : 's'}</h3>
            </div>
            <button type="button" className="rg-icon-btn" onClick={onClose} aria-label="Close"><X size={16} /></button>
          </header>

          <div className="rg-preview-meta">
            <div><span>Environment</span><b className={`rg-env-text rg-env-text-${environment}`}>{environment}</b></div>
            <div><span>TestRail run</span><b>{trRunId || 'none'}</b></div>
            {isLocal && <div><span>Browser</span><b>{browser}{headed ? ' · headed' : ''}</b></div>}
            <div><span>Estimated time</span><b><Clock size={12} /> ~{dur(wall)}</b></div>
          </div>

          {e2eLocal && (
            <div className="rg-env-note rg-env-note-staging"><AlertTriangle size={15} /><span>E2E cases need a connected device and a running Appium server on this machine.</span></div>
          )}
          {noJobs && noJobs.length > 0 && (
            <div className="rg-env-note rg-env-note-prod"><AlertTriangle size={15} /><span>No Jenkins job is configured for {noJobs.join(', ')}. Add one in Settings → Integrations.</span></div>
          )}

          <div className="rg-preview-list">
            <table className="rg-mini-table">
              <thead><tr><th>Spec</th><th>Cases</th><th>{isLocal ? 'Order' : 'Job pool'}</th><th>Est.</th></tr></thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={r.path}>
                    <td title={r.path}><span className={`rg-cat rg-cat-${r.cat}`}>{r.cat}</span> {specName(r.path)}</td>
                    <td className="rg-mono" title={r.cases.join(', ')}>{r.cases.length}</td>
                    <td className="rg-muted small">{isLocal ? `#${i + 1}` : `${(pools[JENKINS_CAT[r.cat]]?.jobs || []).length} job(s), first free`}</td>
                    <td className="rg-mono">{dur(r.est)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="rg-muted small">Estimates use the last 5 runs of each spec, or the average spec time when a spec has never run.</div>

          {isProd && (
            <label className="rg-prod-confirm">
              <AlertTriangle size={15} /> This runs against <b>PRODUCTION</b>. Type <code>prod</code> to confirm:
              <input className="rg-input narrow" value={typed} onChange={(e) => setTyped(e.target.value)} autoFocus />
            </label>
          )}

          <div className="rg-preview-actions">
            <button type="button" className="rg-btn ghost" onClick={onClose}>Cancel</button>
            <button type="button" className={`rg-btn primary ${target}`} disabled={!canRun} onClick={onConfirm}>
              <Play size={14} /> {busy ? 'Queuing…' : `Run on ${isLocal ? 'Local' : 'Jenkins'} · ${environment}`}
            </button>
          </div>
        </div>
      </div>
    </ModalPortal>
  );
};

export default RunPreview;

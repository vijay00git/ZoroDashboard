import { useEffect } from 'react';
import { X, ExternalLink, Play, Terminal, Copy, Bug, Laptop, Server, FileCode } from 'lucide-react';
import ModalPortal from '../testcase-dashboard/ModalPortal';
import { ago, dur, specName } from './helpers';

const isJiraKey = (s) => /^[A-Z][A-Z0-9]+-\d+$/.test(String(s || '').trim());

// Everything about one case: where it lives, its links, and every run that included it.
const CaseDrawer = ({ row, runs, localRes, jenkinsRes, testrailUrl, jiraUrl, bugs, target, onClose, onRun, onCopyCommand, onOpenRun, onCopy }) => {
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  const trLink = testrailUrl ? `${testrailUrl.replace(/\/+$/, '')}/index.php?/cases/view/${row.id.replace(/^C/i, '')}` : null;
  const passes = runs.filter((r) => r.caseStatus === 'passed').length;
  const fails = runs.filter((r) => r.caseStatus === 'failed').length;

  return (
    <ModalPortal>
      <div className="rg-drawer-overlay" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
        <aside className="rg-drawer" role="dialog" aria-modal="true" aria-label={`Case ${row.id}`}>
          <header className="rg-drawer-head">
            <div>
              <div className="rg-case">
                <span className="rg-case-id">{row.id}</span>
                <span className={`rg-cat rg-cat-${row.cat}`}>{row.cat}</span>
                {row.commented && <span className="rg-flag">commented out</span>}
              </div>
              <h3>{row.title}</h3>
              <div className="rg-muted small">{row.grp}</div>
            </div>
            <button type="button" className="rg-icon-btn" onClick={onClose} aria-label="Close"><X size={16} /></button>
          </header>

          <div className="rg-drawer-actions">
            <button type="button" className={`rg-btn primary ${target}`} disabled={row.commented} onClick={() => onRun(row)}>
              <Play size={13} /> Run on {target === 'local' ? 'Local' : 'Jenkins'}
            </button>
            <button type="button" className="rg-btn ghost" disabled={row.commented} onClick={() => onCopyCommand(row)}><Terminal size={13} /> Command</button>
            <button type="button" className="rg-btn ghost" onClick={() => onCopy(row.id)}><Copy size={13} /> ID</button>
            {trLink && <a className="rg-btn ghost" href={trLink} target="_blank" rel="noreferrer"><ExternalLink size={13} /> TestRail</a>}
          </div>

          <section className="rg-drawer-sec">
            <div className="rg-sub">Spec</div>
            {[row.path, ...(row.otherPaths || [])].map((p) => (
              <div key={p} className="rg-drawer-path" title={p}>
                <FileCode size={13} /> <span>{p}</span>
                <button type="button" className="rg-icon-btn" onClick={() => onCopy(p)} aria-label="Copy path"><Copy size={12} /></button>
              </div>
            ))}
          </section>

          <section className="rg-drawer-sec rg-drawer-latest">
            <div><span className="rg-src rg-src-local"><Laptop size={11} /> Local</span><b className={`rg-st-${localRes?.status}`}>{localRes ? `${localRes.status} · ${ago(localRes.at)}` : 'never run'}</b></div>
            <div><span className="rg-src rg-src-jenkins"><Server size={11} /> Jenkins</span><b className={`rg-st-${jenkinsRes?.status}`}>{jenkinsRes ? `${jenkinsRes.status === 'buildfail' ? 'build failed' : jenkinsRes.status} · ${ago(jenkinsRes.at)}` : 'never run'}</b></div>
          </section>

          {bugs.length > 0 && (
            <section className="rg-drawer-sec">
              <div className="rg-sub">Notes &amp; bugs</div>
              {bugs.map((b) => (
                <div key={b.source} className="rg-drawer-bug">
                  <Bug size={13} />
                  <span className="rg-muted small">{b.source}</span>
                  {isJiraKey(b.bugId) && jiraUrl
                    ? <a href={`${jiraUrl.replace(/\/+$/, '')}/browse/${b.bugId.trim()}`} target="_blank" rel="noreferrer">{b.bugId}</a>
                    : <span>{b.bugId}</span>}
                </div>
              ))}
            </section>
          )}

          <section className="rg-drawer-sec rg-drawer-history">
            <div className="rg-sub">Run history ({runs.length}){runs.length > 0 && <span className="rg-muted"> · {passes} passed · {fails} failed</span>}</div>
            {runs.length === 0 && <div className="rg-muted small">This case hasn't run yet.</div>}
            {runs.map((r) => (
              <button key={r.key} type="button" className="rg-hist" onClick={() => onOpenRun(r)}>
                <span className={`rg-dot rg-dot-${r.caseStatus}`} />
                <span className={`rg-src rg-src-${r.source}`}>{r.source === 'local' ? 'Local' : 'Jenkins'}</span>
                <span className={`rg-status-txt rg-st-${r.caseStatus}`} title={r.caseStatus === 'buildfail' ? 'The build failed; it ran several cases, so this case\'s own result is unknown' : undefined}>{r.caseStatus === 'buildfail' ? 'build failed' : r.caseStatus}</span>
                <span className="rg-muted small">{r.env}</span>
                <span className="rg-hist-spec" title={r.spec}>{specName(r.spec)}</span>
                <span className="rg-muted small">{dur(r.duration)}</span>
                <span className="rg-muted small">{ago(r.at)}</span>
              </button>
            ))}
          </section>
        </aside>
      </div>
    </ModalPortal>
  );
};

export default CaseDrawer;

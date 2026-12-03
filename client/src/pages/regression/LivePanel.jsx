import { useEffect, useRef, useState } from 'react';
import { Laptop, Server, Square, X, ExternalLink, ChevronDown, ChevronRight, Activity, History, Clock } from 'lucide-react';
import { ago, dur, specName } from './helpers';

const SourceBadge = ({ source }) => (
  <span className={`rg-src rg-src-${source}`}>
    {source === 'local' ? <Laptop size={11} /> : <Server size={11} />}
    {source === 'local' ? 'Local' : 'Jenkins'}
  </span>
);

const StatusDot = ({ status }) => <span className={`rg-dot rg-dot-${status}`} title={status} />;

// Tails the active local run's log so progress is visible without leaving the page.
const LogTail = ({ runId }) => {
  const [text, setText] = useState('');
  const cursor = useRef(0);
  const box = useRef(null);
  // Mounted once per run (rows are keyed by run id), so the cursor starts at 0.
  useEffect(() => {
    let stop = false;
    const tick = () => {
      fetch(`/api/cypress/logs/${runId}?cursor=${cursor.current}`, { cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : null))
        .then((b) => {
          if (stop || !b) return;
          cursor.current = b.cursor;
          if (b.log) setText((t) => (t + b.log).slice(-20000));
        })
        .catch(() => {});
    };
    tick();
    const t = setInterval(tick, 2000);
    return () => { stop = true; clearInterval(t); };
  }, [runId]);
  useEffect(() => { if (box.current) box.current.scrollTop = box.current.scrollHeight; }, [text]);
  // eslint-disable-next-line no-control-regex
  return <pre ref={box} className="rg-log">{text.replace(/\x1b\[[0-9;]*m/g, '') || 'Waiting for output…'}</pre>;
};

const ActiveRow = ({ run, onStop, now }) => {
  const [open, setOpen] = useState(run.source === 'local');
  return (
    <div className="rg-run rg-run-active">
      <div className="rg-run-main">
        <span className="rg-pulse" />
        <div className="rg-run-body">
          <div className="rg-run-title" title={run.spec}>{specName(run.spec)}</div>
          <div className="rg-run-meta">
            <SourceBadge source={run.source} />
            <span>{run.status === 'waiting' ? 'waiting on Jenkins' : 'running'}</span>
            <span><Clock size={11} /> {dur(Math.max(0, now - (run.startedAt || now)))}</span>
            {run.job && <span className="rg-muted">{run.job}</span>}
          </div>
        </div>
        {run.url && <a className="rg-icon-btn" href={run.url} target="_blank" rel="noreferrer" title="Open in Jenkins"><ExternalLink size={14} /></a>}
        {run.source === 'local' && (
          <button type="button" className="rg-icon-btn" onClick={() => setOpen((o) => !o)} title="Toggle log">
            {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          </button>
        )}
        <button type="button" className="rg-icon-btn danger" onClick={() => onStop(run)} title="Stop"><Square size={13} /></button>
      </div>
      {open && run.source === 'local' && <LogTail runId={run.id} />}
    </div>
  );
};

const LivePanel = ({ now, feed, onStop, onDequeue, onStopAll, sourceFilter, setSourceFilter }) => {
  const [tab, setTab] = useState('live');
  const keep = (r) => sourceFilter === 'all' || r.source === sourceFilter;
  const active = feed.active.filter(keep);
  const queued = feed.queued.filter(keep);
  const done = feed.done.filter(keep).slice(0, 60);
  const liveCount = active.length + queued.length;

  return (
    <aside className="rg-panel">
      <div className="rg-panel-head">
        <div className="rg-tabs">
          <button type="button" className={tab === 'live' ? 'on' : ''} onClick={() => setTab('live')}>
            <Activity size={13} /> Live {liveCount > 0 && <span className="rg-count">{liveCount}</span>}
          </button>
          <button type="button" className={tab === 'recent' ? 'on' : ''} onClick={() => setTab('recent')}>
            <History size={13} /> Recent
          </button>
        </div>
        <select className="rg-select small" value={sourceFilter} onChange={(e) => setSourceFilter(e.target.value)} aria-label="Source">
          <option value="all">All sources</option>
          <option value="local">Local</option>
          <option value="jenkins">Jenkins</option>
        </select>
      </div>

      {tab === 'live' && (
        <div className="rg-panel-body">
          {liveCount === 0 && (
            <div className="rg-empty">
              <Activity size={22} />
              <div>Nothing running</div>
              <div className="rg-muted">Select cases and press Run.</div>
            </div>
          )}
          {active.length > 0 && <div className="rg-sub">Running</div>}
          {active.map((r) => <ActiveRow key={r.key} run={r} onStop={onStop} now={now} />)}
          {queued.length > 0 && (
            <div className="rg-sub">
              Queued <span className="rg-muted">({queued.length})</span>
            </div>
          )}
          {queued.map((r) => (
            <div key={r.key} className="rg-run">
              <div className="rg-run-main">
                <StatusDot status="queued" />
                <div className="rg-run-body">
                  <div className="rg-run-title" title={r.spec}>{specName(r.spec)}</div>
                  <div className="rg-run-meta"><SourceBadge source={r.source} /><span>queued {ago(r.startedAt)}</span></div>
                </div>
                <button type="button" className="rg-icon-btn" onClick={() => onDequeue(r)} title="Remove from queue"><X size={14} /></button>
              </div>
            </div>
          ))}
          {liveCount > 0 && (
            <button type="button" className="rg-btn ghost danger full" onClick={onStopAll}>
              <Square size={13} /> Stop everything{sourceFilter !== 'all' ? ` (${sourceFilter})` : ''}
            </button>
          )}
        </div>
      )}

      {tab === 'recent' && (
        <div className="rg-panel-body">
          {done.length === 0 && <div className="rg-empty"><History size={22} /><div>No runs yet</div></div>}
          {done.map((r) => (
            <div key={r.key} className="rg-run">
              <div className="rg-run-main">
                <StatusDot status={r.status} />
                <div className="rg-run-body">
                  <div className="rg-run-title" title={r.spec}>{specName(r.spec)}</div>
                  <div className="rg-run-meta">
                    <SourceBadge source={r.source} />
                    <span className={`rg-status-txt rg-st-${r.status}`}>{r.status}</span>
                    {r.stats && <span>{r.stats.passing}/{r.stats.tests} passed</span>}
                    {r.duration ? <span>{dur(r.duration)}</span> : null}
                    <span className="rg-muted">{ago(r.at)}</span>
                  </div>
                  {r.cases && r.cases.length > 0 && <div className="rg-run-cases">{r.cases.slice(0, 6).join(' · ')}{r.cases.length > 6 ? ` +${r.cases.length - 6}` : ''}</div>}
                </div>
                {r.url && <a className="rg-icon-btn" href={r.url} target="_blank" rel="noreferrer" title="Open build"><ExternalLink size={14} /></a>}
              </div>
            </div>
          ))}
        </div>
      )}
    </aside>
  );
};

export default LivePanel;

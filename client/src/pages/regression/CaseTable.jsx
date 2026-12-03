import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, XCircle, ChevronDown, ChevronRight } from 'lucide-react';
import { ago, specName, isFlaky } from './helpers';

const ROW_H = 60;
const HEAD_H = 40;
const OVERSCAN = 8;

export const ResultPill = ({ r }) => {
  if (!r) return <span className="rg-res rg-res-none">—</span>;
  const failedish = r.status === 'failed' || r.status === 'buildfail';
  return (
    <span className={`rg-res rg-res-${r.status}`} title={r.status === 'buildfail' ? `Build failed; it ran several cases, so this case's own result is unknown · ${ago(r.at)}` : `${r.status} · ${ago(r.at)}`}>
      {r.status === 'passed' ? <CheckCircle2 size={12} /> : failedish ? <XCircle size={12} /> : null}
      {r.status === 'buildfail' ? 'Build fail' : r.status}
    </span>
  );
};

// Last few runs of a case, oldest → newest; square = Jenkins, circle = local.
const Trend = ({ runs }) => {
  if (!runs || !runs.length) return <span className="rg-res rg-res-none">—</span>;
  const flaky = isFlaky(runs);
  return (
    <span className="rg-trend">
      {runs.map((r, i) => (
        <span key={i} className={`rg-tick rg-tick-${r.status} rg-tick-${r.source}${i === runs.length - 1 ? ' latest' : ''}`}
          title={`${r.source === 'local' ? 'Local' : 'Jenkins'} · ${r.status === 'buildfail' ? 'build failed (case result unknown)' : r.status} · ${ago(r.at)}`} />
      ))}
      {flaky && <span className="rg-flaky">flaky?</span>}
    </span>
  );
};

const groupKey = (r, by) => (by === 'spec' ? r.path : r.grp || 'Other');
const groupLabel = (key, by) => (by === 'spec' ? specName(key) : key);

// Windowed case table: only the rows in view are rendered, so all cases scroll smoothly.
const CaseTable = ({ rows, loading, groupBy, selected, rowKey, selectable, onToggle, onSetMany, onOpen, localByCase, jenkinsByCase, trends, resultsFor, runningSpecs, queuedSpecs }) => {
  const wrap = useRef(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewH, setViewH] = useState(600);
  const [collapsed, setCollapsed] = useState(() => new Set());

  useLayoutEffect(() => {
    const el = wrap.current;
    if (!el) return undefined;
    const ro = new ResizeObserver(() => setViewH(el.clientHeight));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Back to the top whenever the visible set changes shape.
  useEffect(() => { if (wrap.current) wrap.current.scrollTop = 0; }, [groupBy, rows.length]);

  const items = useMemo(() => {
    if (groupBy === 'none') return rows.map((r) => ({ type: 'row', row: r }));
    const groups = new Map();
    rows.forEach((r) => {
      const k = groupKey(r, groupBy);
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(r);
    });
    const out = [];
    [...groups.entries()].sort((a, b) => groupLabel(a[0], groupBy).localeCompare(groupLabel(b[0], groupBy))).forEach(([k, list]) => {
      out.push({ type: 'group', key: k, rows: list });
      if (!collapsed.has(k)) list.forEach((r) => out.push({ type: 'row', row: r }));
    });
    return out;
  }, [rows, groupBy, collapsed]);

  const offsets = useMemo(() => {
    const o = new Array(items.length + 1);
    o[0] = 0;
    items.forEach((it, i) => { o[i + 1] = o[i] + (it.type === 'group' ? HEAD_H : ROW_H); });
    return o;
  }, [items]);
  const totalH = offsets[items.length];

  // Binary search for the first item under the scroll position.
  let lo = 0;
  let hi = items.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (offsets[mid + 1] <= scrollTop) lo = mid + 1; else hi = mid; }
  const start = Math.max(0, lo - OVERSCAN);
  let end = lo;
  while (end < items.length && offsets[end] < scrollTop + viewH) end++;
  end = Math.min(items.length, end + OVERSCAN);
  const topPad = offsets[start];
  const bottomPad = totalH - offsets[end];

  const allSel = rows.filter(selectable);
  const allChecked = allSel.length > 0 && allSel.every((r) => selected.has(rowKey(r)));

  const toggleGroup = (k) => setCollapsed((prev) => { const n = new Set(prev); if (n.has(k)) n.delete(k); else n.add(k); return n; });

  return (
    <div className="rg-table-wrap" ref={wrap} onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}>
      <table className="rg-table">
        <thead>
          <tr>
            <th className="rg-col-check"><input type="checkbox" checked={allChecked} onChange={() => onSetMany(allSel, !allChecked)} aria-label="Select all shown" /></th>
            <th>Case</th>
            <th className="rg-col-spec">Spec</th>
            <th className="rg-col-res">Local</th>
            <th className="rg-col-res">Jenkins</th>
            <th className="rg-col-trend">Trend</th>
          </tr>
        </thead>
        <tbody>
          {loading && <tr><td colSpan={6} className="rg-empty-row">Loading cases…</td></tr>}
          {!loading && rows.length === 0 && <tr><td colSpan={6} className="rg-empty-row">No cases match these filters.</td></tr>}
          {topPad > 0 && <tr aria-hidden="true" style={{ height: topPad }}><td colSpan={6} className="rg-pad" /></tr>}
          {items.slice(start, end).map((it) => {
            if (it.type === 'group') {
              const sel = it.rows.filter(selectable);
              const n = sel.filter((r) => selected.has(rowKey(r))).length;
              const pass = it.rows.filter((r) => resultsFor[r.id]?.status === 'passed').length;
              const fail = it.rows.filter((r) => ['failed', 'buildfail'].includes(resultsFor[r.id]?.status)).length;
              const open = !collapsed.has(it.key);
              return (
                <tr key={`g:${it.key}`} className="rg-group" onClick={() => toggleGroup(it.key)}>
                  <td className="rg-col-check" onClick={(e) => e.stopPropagation()}>
                    <input type="checkbox" checked={sel.length > 0 && n === sel.length}
                      ref={(el) => { if (el) el.indeterminate = n > 0 && n < sel.length; }}
                      onChange={() => onSetMany(sel, n !== sel.length)} aria-label={`Select group ${it.key}`} />
                  </td>
                  <td colSpan={5}>
                    <div className="rg-group-row">
                      {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                      <span className="rg-group-name" title={it.key}>{groupLabel(it.key, groupBy)}</span>
                      <span className="rg-group-count">{it.rows.length}</span>
                      {n > 0 && <span className="rg-group-sel">{n} selected</span>}
                      <span className="rg-group-stats">
                        {pass > 0 && <span className="rg-st-passed">{pass} passed</span>}
                        {fail > 0 && <span className="rg-st-failed">{fail} failed</span>}
                      </span>
                    </div>
                  </td>
                </tr>
              );
            }
            const r = it.row;
            const k = rowKey(r);
            const isSel = selected.has(k);
            const live = runningSpecs.has(r.path) ? 'running' : queuedSpecs.has(r.path) ? 'queued' : null;
            const jr = jenkinsByCase[r.id];
            return (
              <tr key={k} className={`rg-row ${isSel ? 'sel' : ''} ${r.commented ? 'dim' : ''}`} onClick={() => onOpen(r)}>
                <td className="rg-col-check" onClick={(e) => e.stopPropagation()}>
                  <input type="checkbox" disabled={!selectable(r)} checked={isSel} onChange={() => onToggle(r)} aria-label={`Select ${r.id}`} />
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
                  <div className="rg-muted small rg-ellipsis">{r.grp}</div>
                </td>
                <td className="rg-col-res"><ResultPill r={localByCase[r.id]} /></td>
                <td className="rg-col-res">
                  {jr?.url
                    ? <a href={jr.url} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}><ResultPill r={jr} /></a>
                    : <ResultPill r={jr} />}
                </td>
                <td className="rg-col-trend"><Trend runs={trends[r.id]} /></td>
              </tr>
            );
          })}
          {bottomPad > 0 && <tr aria-hidden="true" style={{ height: bottomPad }}><td colSpan={6} className="rg-pad" /></tr>}
        </tbody>
      </table>
    </div>
  );
};

export default CaseTable;

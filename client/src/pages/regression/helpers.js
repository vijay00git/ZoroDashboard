// Shared shaping for the Regression page: one case list, two run targets.

export const CATS = ['Offline', 'Online', 'E2E'];
export const JENKINS_CAT = { Offline: 'OFFLINE', Online: 'ONLINE', E2E: 'E2E' };

const LOCAL_STATUS = { 1: 'passed', 5: 'failed', 2: 'blocked', 4: 'retest', 3: 'untested' };
const JENKINS_STATUS = { SUCCESS: 'passed', FAILURE: 'failed', UNSTABLE: 'failed', ABORTED: 'aborted' };

export const numId = (id) => String(id).replace(/^C/i, '');

// Jenkins only reports the build result. A failed build with several cases
// doesn't say which one failed, so those cases get 'buildfail', not 'failed'.
const jenkinsCaseStatus = (h) => {
  const status = JENKINS_STATUS[String(h.status || '').toUpperCase()];
  return status === 'failed' && (h.cases || []).length > 1 ? 'buildfail' : status;
};

// Latest result per case id from each source: { C123: { status, at } }.
export function latestLocalByCase(history) {
  const out = {};
  (history || []).forEach((h) => {
    const at = h.completedAt || h.startedAt || 0;
    Object.entries(h.caseResults || {}).forEach(([id, sid]) => {
      const key = `C${id}`;
      if (!out[key] || out[key].at < at) out[key] = { status: LOCAL_STATUS[sid] || 'untested', at };
    });
  });
  return out;
}

export function latestJenkinsByCase(history) {
  const out = {};
  (history || []).forEach((h) => {
    const at = h.completedAt || h.startedAt || 0;
    const status = jenkinsCaseStatus(h);
    if (!status) return;
    (h.cases || []).forEach((id) => {
      if (!out[id] || out[id].at < at) out[id] = { status, at, url: h.buildUrl };
    });
  });
  return out;
}

// Groups selected case rows into one run item per spec.
export function runItems(rows) {
  const byPath = new Map();
  rows.forEach((r) => {
    if (!byPath.has(r.path)) byPath.set(r.path, { path: r.path, cat: r.cat, cases: [] });
    const it = byPath.get(r.path);
    if (!it.cases.includes(r.id)) it.cases.push(r.id);
  });
  return [...byPath.values()];
}

export const specName = (p) => {
  const parts = String(p || '').split('/');
  return parts.slice(-2).join('/');
};

export function ago(ts) {
  if (!ts) return '';
  const s = Math.round((Date.now() - ts) / 1000);
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  if (s < 86400) return `${Math.round(s / 3600)}h ago`;
  return `${Math.round(s / 86400)}d ago`;
}

export function dur(ms) {
  if (!ms && ms !== 0) return '';
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  return m < 60 ? `${m}m ${s % 60}s` : `${Math.floor(m / 60)}h ${m % 60}m`;
}

// Normalises local + Jenkins run records into one feed for the live panel.
export function normaliseRuns(local, jenkins) {
  const active = [];
  const queued = [];
  const done = [];
  if (local.active) {
    active.push({ key: local.active.id, source: 'local', id: local.active.id, spec: local.active.specPath, status: 'running', startedAt: local.active.startedAt, env: local.active.environment, raw: local.active });
  }
  (local.queue || []).forEach((q) => queued.push({ key: q.id, source: 'local', id: q.id, spec: q.path, status: 'queued', startedAt: q.queuedAt, env: q.environment }));
  (jenkins.running || []).forEach((r) => active.push({ key: r.id, source: 'jenkins', id: r.id, spec: r.path, status: r.status === 'building' ? 'running' : 'waiting', startedAt: r.startedAt || r.queuedAt, env: r.environment, job: r.jobName, url: r.buildUrl || r.jobUrl, cases: r.cases, raw: r }));
  (jenkins.queue || []).forEach((q) => queued.push({ key: q.id, source: 'jenkins', id: q.id, spec: q.path, status: 'queued', startedAt: q.queuedAt, env: q.environment, cases: q.cases }));
  (local.history || []).forEach((h) => done.push({
    key: h.id, source: 'local', id: h.id, spec: h.specPath, status: h.status, startedAt: h.startedAt, at: h.completedAt || h.startedAt,
    duration: h.duration, env: h.environment, stats: h.stats, cases: Object.keys(h.caseResults || {}).map((c) => `C${c}`), raw: h,
  }));
  (jenkins.history || []).forEach((h) => done.push({
    key: h.id, source: 'jenkins', id: h.id, spec: h.path, status: JENKINS_STATUS[String(h.status || '').toUpperCase()] || String(h.status || '').toLowerCase(),
    startedAt: h.startedAt, at: h.completedAt || h.startedAt, duration: h.duration, env: h.environment, url: h.buildUrl, job: h.jobName,
    build: h.buildNumber, cases: h.cases || [], raw: h,
  }));
  done.sort((a, b) => (b.at || 0) - (a.at || 0));
  return { active, queued, done };
}

// Last `n` results per case across both sources, oldest first: { C123: [{ status, at, source, url }] }.
export function caseTrends(localHistory, jenkinsHistory, n = 8) {
  const out = {};
  const push = (id, entry) => { (out[id] = out[id] || []).push(entry); };
  (localHistory || []).forEach((h) => {
    const at = h.completedAt || h.startedAt || 0;
    Object.entries(h.caseResults || {}).forEach(([id, sid]) => push(`C${id}`, { status: LOCAL_STATUS[sid] || 'untested', at, source: 'local' }));
  });
  (jenkinsHistory || []).forEach((h) => {
    const status = jenkinsCaseStatus(h);
    if (!status) return;
    const at = h.completedAt || h.startedAt || 0;
    (h.cases || []).forEach((id) => push(id, { status, at, source: 'jenkins', url: h.buildUrl }));
  });
  Object.keys(out).forEach((id) => { out[id] = out[id].sort((a, b) => a.at - b.at).slice(-n); });
  return out;
}

// Average finished duration per spec and source, from the last 5 completed runs.
export function avgDurations(localHistory, jenkinsHistory) {
  const acc = { local: {}, jenkins: {} };
  const add = (src, path, ms) => {
    if (!path || !ms || ms < 1000) return;
    const list = (acc[src][path] = acc[src][path] || []);
    if (list.length < 5) list.push(ms);
  };
  // Histories are newest-first, so the first 5 seen are the most recent.
  (localHistory || []).forEach((h) => { if (h.completedAt) add('local', h.specPath, h.duration); });
  [...(jenkinsHistory || [])].reverse().forEach((h) => { if (h.completedAt) add('jenkins', h.path, h.duration); });
  const avg = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v.reduce((a, b) => a + b, 0) / v.length]));
  const all = (o) => { const v = Object.values(o).flat(); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : 5 * 60000; };
  return { local: avg(acc.local), jenkins: avg(acc.jenkins), fallback: { local: all(acc.local), jenkins: all(acc.jenkins) } };
}

export const estimateFor = (avg, source, path) => avg[source][path] || avg[source === 'local' ? 'jenkins' : 'local'][path] || avg.fallback[source];

// Every finished run that included this case, newest first, with the case's own result.
export function caseRuns(id, feedDone) {
  return feedDone.filter((r) => (r.cases || []).includes(id)).map((r) => {
    let caseStatus = r.status;
    if (r.source === 'local') caseStatus = LOCAL_STATUS[(r.raw?.caseResults || {})[numId(id)]] || r.status;
    else if (r.status === 'failed' && (r.cases || []).length > 1) caseStatus = 'buildfail';
    return { ...r, caseStatus };
  });
}

// Counts passing/failing tests in a live Cypress spec-reporter log.
export function liveCounts(log) {
  // eslint-disable-next-line no-control-regex
  const clean = String(log || '').replace(/\x1b\[[0-9;]*m/g, '');
  const passed = (clean.match(/^\s+[✓√]/gm) || []).length;
  const failed = (clean.match(/^\s+\d+\) /gm) || []).length;
  return { passed, failed };
}

const DAY = 24 * 3600 * 1000;

// Flaky = the result flips at least twice (e.g. pass → fail → pass). A single
// fail-then-fixed change isn't flaky. Ambiguous build failures are ignored.
export function isFlaky(trend) {
  const t = (trend || []).filter((x) => x.status === 'passed' || x.status === 'failed');
  let flips = 0;
  for (let i = 1; i < t.length; i++) if (t[i].status !== t[i - 1].status) flips++;
  return flips >= 2;
}
// Quick filters; each gets the case row, latest results and trend list.
export const QUICK_FILTERS = [
  { key: 'flaky', label: 'Flaky', test: (r, ctx) => isFlaky(ctx.trends[r.id]) },
  { key: 'jenkinsOnly', label: 'Failing on Jenkins only', test: (r, ctx) => {
    const j = ctx.jenkins[r.id]; const l = ctx.local[r.id];
    return j && (j.status === 'failed' || j.status === 'buildfail') && l && l.status === 'passed';
  } },
  { key: 'localOnly', label: 'Failing locally only', test: (r, ctx) => {
    const j = ctx.jenkins[r.id]; const l = ctx.local[r.id];
    return l && l.status === 'failed' && j && j.status === 'passed';
  } },
  { key: 'stale', label: 'Not run in 7 days', test: (r, ctx) => {
    const last = Math.max(ctx.local[r.id]?.at || 0, ctx.jenkins[r.id]?.at || 0);
    return ctx.now - last > 7 * DAY;
  } },
];

// ── Date range ──
export const DATE_PRESETS = [
  { key: 'all', label: 'All time' },
  { key: 'today', label: 'Today' },
  { key: '7d', label: 'Last 7 days' },
  { key: '30d', label: 'Last 30 days' },
  { key: 'custom', label: 'Custom range…' },
];

const dayStart = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
const parseDay = (s) => { const [y, m, d] = String(s || '').split('-').map(Number); return y && m && d ? new Date(y, m - 1, d) : null; };
export const toDayInput = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

// { from, to } in ms (both inclusive), or null for "all time". Custom ends are whole days.
export function rangeBounds(range, now) {
  if (!range || range.preset === 'all') return null;
  const today = dayStart(new Date(now));
  if (range.preset === 'today') return { from: today, to: Infinity };
  if (range.preset === '7d') return { from: today - 6 * 86400000, to: Infinity };
  if (range.preset === '30d') return { from: today - 29 * 86400000, to: Infinity };
  const f = parseDay(range.from);
  const t = parseDay(range.to);
  if (!f && !t) return null;
  return { from: f ? f.getTime() : 0, to: t ? dayStart(t) + 86400000 - 1 : Infinity };
}

export const rangeLabel = (range) => {
  if (!range || range.preset === 'all') return '';
  if (range.preset !== 'custom') return DATE_PRESETS.find((p) => p.key === range.preset)?.label || '';
  const fmt = (s) => { const d = parseDay(s); return d ? d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '…'; };
  return `${fmt(range.from)} – ${fmt(range.to)}`;
};

// Finished runs whose end time falls inside the range.
export const historyInRange = (history, bounds) => (!bounds ? history || [] : (history || []).filter((h) => {
  const at = h.completedAt || h.startedAt || 0;
  return at >= bounds.from && at <= bounds.to;
}));

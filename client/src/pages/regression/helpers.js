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
    active.push({ key: local.active.id, source: 'local', id: local.active.id, spec: local.active.specPath, status: 'running', startedAt: local.active.startedAt, env: local.active.environment });
  }
  (local.queue || []).forEach((q) => queued.push({ key: q.id, source: 'local', id: q.id, spec: q.path, status: 'queued', startedAt: q.queuedAt, env: q.environment }));
  (jenkins.running || []).forEach((r) => active.push({ key: r.id, source: 'jenkins', id: r.id, spec: r.path, status: r.status === 'building' ? 'running' : 'waiting', startedAt: r.startedAt || r.queuedAt, env: r.environment, job: r.jobName, url: r.buildUrl || r.jobUrl, cases: r.cases }));
  (jenkins.queue || []).forEach((q) => queued.push({ key: q.id, source: 'jenkins', id: q.id, spec: q.path, status: 'queued', startedAt: q.queuedAt, env: q.environment, cases: q.cases }));
  (local.history || []).forEach((h) => done.push({
    key: h.id, source: 'local', id: h.id, spec: h.specPath, status: h.status, startedAt: h.startedAt, at: h.completedAt || h.startedAt,
    duration: h.duration, env: h.environment, stats: h.stats, cases: Object.keys(h.caseResults || {}).map((c) => `C${c}`),
  }));
  (jenkins.history || []).forEach((h) => done.push({
    key: h.id, source: 'jenkins', id: h.id, spec: h.path, status: JENKINS_STATUS[String(h.status || '').toUpperCase()] || String(h.status || '').toLowerCase(),
    startedAt: h.startedAt, at: h.completedAt || h.startedAt, duration: h.duration, env: h.environment, url: h.buildUrl, job: h.jobName,
    build: h.buildNumber, cases: h.cases || [],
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

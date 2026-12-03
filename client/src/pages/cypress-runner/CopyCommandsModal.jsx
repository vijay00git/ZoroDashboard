import { useState } from 'react';
import { Terminal, Copy, Check } from 'lucide-react';
import ModalPortal from '../testcase-dashboard/ModalPortal';

// Ready-to-paste commands for the selected cases (built server-side so the
// grepTags match a real run, incl. dependencies and each spec's setup tags).
const CopyBlock = ({ label, text }) => {
  const [copied, setCopied] = useState(false);
  const copy = () => {
    navigator.clipboard.writeText(text).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    }).catch(() => {});
  };
  return (
    <div className="cyr-cmd-block">
      <div className="cyr-cmd-head">
        <span>{label}</span>
        <button type="button" className="cyr-btn small" onClick={copy}>
          {copied ? <><Check size={12} /> Copied</> : <><Copy size={12} /> Copy</>}
        </button>
      </div>
      <pre className="cyr-cmd-text">{text}</pre>
    </div>
  );
};

const CopyCommandsModal = ({ data, onClose }) => (
  <ModalPortal>
    <div className="cyr-modal-overlay" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="cyr-modal cyr-cmd-modal" role="dialog" aria-modal="true">
        <h3><Terminal size={15} /> Commands for selected cases ({data.environment})</h3>
        <CopyBlock label="Working directory" text={`cd "${data.cwd}"`} />
        <CopyBlock label="grepTags" text={data.grepTags} />
        <CopyBlock label="Specs" text={data.specs.join(',')} />
        <CopyBlock label="Tags only (all specs, grepFilterSpecs)" text={data.tagsOnly} />
        <CopyBlock label={`Tags + specs (${data.specs.length} spec${data.specs.length === 1 ? '' : 's'}, one run)`} text={data.combined} />
        {data.perSpec.length > 1 && data.perSpec.map((p) => (
          <CopyBlock key={p.spec} label={`${p.spec} — ${p.cases.join(', ')}`} text={p.command} />
        ))}
        <div className="cyr-modal-actions">
          <button type="button" className="cyr-btn" onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  </ModalPortal>
);

export default CopyCommandsModal;

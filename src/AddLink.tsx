import { useState, type FormEvent } from 'react';
import { Dialog } from './Dialog';
import { Link, LoaderCircle } from './icons';

/** Adds a paper from a web link. `onAdd` resolves to an error message, or to nothing once the paper is in the project. */
export function AddLink({ project, onAdd, onClose }: { project: string; onAdd: (url: string) => Promise<string>; onClose: () => void }) {
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || !url.trim()) return;
    setBusy(true);
    setError('');
    const problem = await onAdd(url.trim());
    if (problem) {
      setError(problem);
      setBusy(false);
    } else {
      onClose();
    }
  }

  return <Dialog title="Add a paper from a link" subtitle={'Paste an arXiv link, a link to a PDF, or the paper’s web page. The PDF is downloaded into ' + project + '.'} onClose={onClose}>
    <form className="form" onSubmit={submit}>
      <label>Link
        <input autoFocus type="url" inputMode="url" required maxLength={2000} value={url} placeholder="https://arxiv.org/abs/1706.03762" aria-describedby={error ? 'link-error' : undefined} aria-invalid={Boolean(error)}
          onChange={event => { setUrl(event.target.value); setError(''); }} />
      </label>
      {error && <p className="form-error" id="link-error" role="alert">{error}</p>}
      <div className="modal-actions">
        <button className="button" type="button" onClick={onClose}>Cancel</button>
        <button className="button primary" type="submit" disabled={busy || !url.trim()}>{busy ? <LoaderCircle className="spin" /> : <Link />} {busy ? 'Downloading…' : 'Add paper'}</button>
      </div>
    </form>
  </Dialog>;
}

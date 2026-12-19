import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ArrowUpRight, Bookmark, Check, LoaderCircle, Search } from './icons';
import { Dialog } from './Dialog';
import type { Reference } from './types';

type Found = Omit<Reference, 'projectId'>;

export function Discover({ onClose, saved, onToggle }: { onClose: () => void; saved: Reference[]; onToggle: (reference: Found) => void }) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Found[]>([]);
  const [tab, setTab] = useState<'search' | 'saved'>('search');
  const [status, setStatus] = useState('');
  const [loading, setLoading] = useState(false);
  const searchRequest = useRef<AbortController | null>(null);
  useEffect(() => () => searchRequest.current?.abort(), []);

  async function search(event: FormEvent) {
    event.preventDefault();
    searchRequest.current?.abort();
    const controller = new AbortController();
    searchRequest.current = controller;
    setTab('search');
    setLoading(true);
    setStatus('');
    setResults([]);
    try {
      const response = await fetch('/api/references?q=' + encodeURIComponent(query.trim()), { signal: controller.signal });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      if (controller.signal.aborted) return;
      setResults(data.results);
      if (!data.results.length) setStatus('No matching references found.');
    } catch (error) {
      if (!controller.signal.aborted) setStatus(error instanceof Error ? error.message : 'Search failed.');
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }

  const visible: Found[] = tab === 'search' ? results : saved;
  return <Dialog title="Find references" subtitle="Search Crossref by title, topic or DOI. Saved references stay with this project; add a reference’s PDF to discuss its full text." onClose={onClose} wide>
    <form className="modal-search" onSubmit={search}>
      <Search />
      <input autoFocus aria-label="Search Crossref" value={query} maxLength={200} onChange={event => setQuery(event.target.value)} placeholder="e.g. attention temperature" />
      <button className="button primary" disabled={query.trim().length < 3 || loading}>Search</button>
    </form>
    <div className="modal-tabs">
      <button className={tab === 'search' ? 'selected' : ''} onClick={() => setTab('search')}>Search results</button>
      <button className={tab === 'saved' ? 'selected' : ''} onClick={() => setTab('saved')}>Saved ({saved.length})</button>
    </div>
    <div className="reference-results" aria-live="polite">
      {tab === 'search' && loading && <p><LoaderCircle className="spin" /> Searching Crossref…</p>}
      {tab === 'search' && status && <p>{status}</p>}
      {!visible.length && !status && !loading && <p>{tab === 'saved' ? 'Your saved references will appear here.' : 'Search for a paper or a topic to get started.'}</p>}
      {visible.map(item => {
        const exists = saved.some(ref => ref.doi === item.doi);
        return <article key={item.doi} className="reference-result">
          <div><a href={item.url} target="_blank" rel="noreferrer">{item.title} <ArrowUpRight /></a>
            <p>{[item.author, item.year, item.venue].filter(Boolean).join(' · ')}</p>
            <small>{item.doi}</small>
          </div>
          <button className={exists ? 'button primary small' : 'button small'} onClick={() => onToggle(item)}>{exists ? <Check /> : <Bookmark />}{exists ? 'Saved' : 'Save'}</button>
        </article>;
      })}
    </div>
  </Dialog>;
}

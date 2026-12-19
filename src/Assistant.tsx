import { useEffect, useRef, useState, type FormEvent, type RefObject } from 'react';
import { ArrowDownRight, ArrowUp, BookOpen, Brain, Check, ChevronRight, CircleHelp, Cloud, Copy, FileText, HardDrive, Highlighter, History, Layers, LoaderCircle, NotePencil, PanelRight, Paperclip, Plus, Quote, RotateCcw, ScanLine, Sparkles, Stop, Trash, Underline, Wand, X } from './icons';
import { Answer } from './markdown';
import { ago } from './Dashboard';
import { paperMemory, projectMemory } from './library';
import type { Conversation, Evidence, Exchange, Library, Memory, ModelStatus, Note, Paper, Project, Scope, Selection } from './types';

export interface PageAttachment {
  paperId: string;
  page: number;
  data: string;
}

export type AssistantTab = 'chat' | 'memory';

interface Props {
  library: Library;
  project: Project;
  paper?: Paper;
  scope: Scope;
  setScope: (scope: Scope) => void;
  tab: AssistantTab;
  setTab: (tab: AssistantTab) => void;
  exchanges: Exchange[];
  selection: Selection | null;
  clearSelection: () => void;
  attachment: PageAttachment | null;
  attach: () => void;
  clearAttachment: () => void;
  onCite: (item: Evidence) => void;
  activeCitation: Evidence | null;
  model: ModelStatus;
  memoryReady: boolean;
  busy: boolean;
  /** The question being answered, with as much of the answer as has arrived. */
  pending: { question: string; answer: string; thinking: boolean; evidence: Evidence[]; selection?: Selection } | null;
  error: string;
  submit: (question: string) => Promise<boolean>;
  stop: () => void;
  retry: (exchange: Exchange) => void;
  notify: (message: string) => void;
  newChat: () => void;
  earlier: Conversation[];
  reopenChat: (id: string) => void;
  deleteChat: (id: string) => void;
  depth: 'brief' | 'detailed';
  setDepth: (depth: 'brief' | 'detailed') => void;
  autoMemory: boolean;
  setAutoMemory: (on: boolean) => void;
  reset: () => void;
  remember: (exchange: Exchange) => void;
  remembering: string;
  addMemory: (text: string) => void;
  deleteMemory: (memory: Memory) => void;
  deleteNote: (note: Note) => void;
  openNote: (note: Note) => void;
  openPage: (paperId: string, page: number) => void;
  openPaper: (paperId: string) => void;
  summarize: () => void;
  summarizing: boolean;
  openSettings: () => void;
  onClose: () => void;
  composer: RefObject<HTMLTextAreaElement | null>;
}

const paperStarters = [
  { label: 'Explain this section', icon: ScanLine, prompt: 'Explain the current section in plain language. Define unfamiliar terms and walk me through any equations or figures.' },
  { label: 'Limitations', icon: CircleHelp, prompt: 'What assumptions and limitations of the method matter most? Cite the passages that support your answer.' },
  { label: 'Quiz me', icon: Sparkles, prompt: 'Ask me one question that checks whether I understand the method on this page. Wait for my answer before giving feedback.' },
];
const highlightStarter = { label: 'My highlights', icon: Highlighter, prompt: 'Look at what I have highlighted. What do the highlights have in common, and what should I take away from them?' };
const projectStarters = [
  { label: 'Compare the papers', icon: Layers, prompt: 'Compare the papers in this project. Where do they agree, where do they differ, and which paper supports each point?' },
  { label: 'Common limitations', icon: CircleHelp, prompt: 'What limitations or open questions come up across the papers in this project? Cite the passages that support your answer.' },
  { label: 'Reading order', icon: BookOpen, prompt: 'In what order should I read the papers in this project, and what should I look for in each one?' },
];

export function Assistant(props: Props) {
  const { paper, project, scope, tab, library } = props;
  const projectPapers = library.papers.filter(item => item.projectId === project.id);
  const wide = scope === 'project' || !paper;

  return <aside className="aside" aria-label="Assistant">
    <div className="aside-inner">
      <header className="aside-head">
        <div className="segmented" role="tablist" aria-label="Assistant view">
          <button type="button" role="tab" aria-selected={tab === 'chat'} onClick={() => props.setTab('chat')}><Sparkles weight={tab === 'chat' ? 'fill' : 'regular'} /> Chat</button>
          <button type="button" role="tab" aria-selected={tab === 'memory'} onClick={() => props.setTab('memory')}><Brain weight={tab === 'memory' ? 'fill' : 'regular'} /> Memory</button>
        </div>
        <span className="aside-spacer" />
        {tab === 'chat' && <>
          <EarlierChats {...props} />
          <button className="icon-button" type="button" title="New chat" aria-label="New chat" disabled={!props.exchanges.length || props.busy} onClick={props.newChat}><NotePencil /></button>
        </>}
        <button className="icon-button" type="button" title="Hide assistant (⌘J)" aria-label="Hide assistant" onClick={props.onClose}><PanelRight /></button>
      </header>
      {paper
        ? <div className="scope-bar" role="group" aria-label="Scope">
            <button type="button" aria-pressed={scope === 'paper'} onClick={() => props.setScope('paper')}><FileText /> This paper</button>
            <button type="button" aria-pressed={scope === 'project'} onClick={() => props.setScope('project')}><Layers /> Whole project <small>{projectPapers.length}</small></button>
          </div>
        : <div className="scope-note"><Layers /> Across all {projectPapers.length === 1 ? '1 paper' : projectPapers.length + ' papers'} in {project.name}</div>}
      {tab === 'chat'
        ? <Chat {...props} wide={wide} key={(wide ? 'project:' + project.id : paper!.id)} />
        : <MemoryPanel {...props} wide={wide} />}
    </div>
  </aside>;
}

/** The chats held earlier in this paper or project. Any of them can be reopened. */
function EarlierChats({ earlier, exchanges, busy, reopenChat, deleteChat, reset }: Props) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false); };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [open]);
  return <div className="menu" ref={root} onKeyDown={event => { if (event.key === 'Escape' && open) { event.stopPropagation(); setOpen(false); } }}>
    <button className="icon-button" type="button" title="Earlier chats" aria-label="Earlier chats" aria-haspopup="true" aria-expanded={open} onClick={() => setOpen(value => !value)}><History /></button>
    {open && <div className="menu-list chat-list">
      <strong>Earlier chats</strong>
      {earlier.map(conversation => <div key={conversation.id} className="chat-row">
        <button type="button" disabled={busy} onClick={() => { setOpen(false); reopenChat(conversation.id); }}>
          <span>{conversation.exchanges[0]?.question}</span>
          <small>{conversation.exchanges.length === 1 ? '1 question' : conversation.exchanges.length + ' questions'} · {ago(conversation.endedAt)}</small>
        </button>
        <button type="button" className="icon-button" aria-label="Delete this earlier chat" title="Delete" onClick={() => deleteChat(conversation.id)}><Trash /></button>
      </div>)}
      {!earlier.length && <p>Start a new chat and the current one is kept here.</p>}
      {exchanges.length > 0 && <button type="button" className="chat-list-foot" disabled={busy} onClick={() => { setOpen(false); reset(); }}><Trash /> Delete the open chat</button>}
    </div>}
  </div>;
}

function Chat(props: Props & { wide: boolean }) {
  const { exchanges, paper, selection, attachment, model, busy, pending, error, composer, wide } = props;
  const [question, setQuestion] = useState('');
  const history = useRef<HTMLDivElement>(null);
  const pinToEnd = useRef(true);
  const marked = props.library.notes.some(note => wide ? props.library.papers.some(item => item.id === note.paperId && item.projectId === props.project.id) : note.paperId === paper?.id);
  // Once something is highlighted, offer to work from the highlights.
  const starters = [...(wide ? projectStarters : paperStarters).slice(0, marked ? 2 : 3), ...(marked ? [highlightStarter] : [])];

  // What the assistant will be told about the reader in this scope.
  const inScope = (id?: string) => wide ? props.library.papers.some(item => item.id === id && item.projectId === props.project.id) : id === paper?.id;
  const highlightCount = props.library.notes.filter(note => inScope(note.paperId)).length;
  const memoryCount = props.library.memories.filter(memory => memory.projectId === props.project.id && (wide || !memory.paperId || memory.paperId === paper?.id)).length;

  useEffect(() => {
    if (pinToEnd.current) history.current?.scrollTo({ top: history.current.scrollHeight, behavior: 'instant' });
  }, [exchanges, pending, error]);

  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text.replace(/\s*\[S\d+\]/g, ''));
      props.notify('Answer copied.');
    } catch {
      props.notify('The browser blocked copying.');
    }
  }

  function usePrompt(prompt: string) {
    setQuestion(prompt);
    composer.current?.focus();
  }

  async function send(event: FormEvent) {
    event.preventDefault();
    const value = question.trim() || (selection ? 'Explain this selection in plain language and show how it fits into the paper.' : attachment ? 'Explain the content of this page, including any important figures or equations.' : '');
    if (!value || busy) return;
    setQuestion('');
    pinToEnd.current = true;
    const success = await props.submit(value);
    if (!success) setQuestion(current => current || value);
  }

  return <>
    <div ref={history} className="chat-history" onScroll={event => {
      const { scrollTop, scrollHeight, clientHeight } = event.currentTarget;
      pinToEnd.current = scrollHeight - scrollTop - clientHeight < 55;
    }} aria-live="polite">
      {!exchanges.length && !pending && <div className="chat-empty">
        <h3>{wide ? 'Ask across the whole project' : 'Read with a question in mind'}</h3>
        <p>{wide ? 'Answers draw on every paper in this project and cite the page they came from.' : 'Select a passage in the PDF, or ask about a concept, figure or result.'}</p>
        <div className="chat-starters">
          {starters.map(({ label, icon: Icon, prompt }) => <button key={label} type="button" onClick={() => usePrompt(prompt)}><Icon /><span>{label}</span><ArrowDownRight /></button>)}
        </div>
      </div>}
      {exchanges.map((exchange, index) => {
        const last = index === exchanges.length - 1;
        const citedIds = new Set([...exchange.answer.matchAll(/\[(S\d+)\]/g)].map(match => match[1]));
        const listed = exchange.evidence.filter(item => citedIds.has(item.id));
        const saving = props.remembering === exchange.id;
        return <article key={exchange.id} className="exchange">
          <div className="question">
            {exchange.selection && <div className="question-context"><Quote /> {exchange.selection.text}</div>}
            {exchange.question}
          </div>
          <div className="answer">
            <div className="answer-heading"><span className="answer-mark">{exchange.mode === 'passages' ? <BookOpen weight="fill" /> : <Sparkles weight="fill" />}</span> {exchange.mode === 'passages' ? 'Matching passages' : 'Researcher'} {exchange.mode === 'example' && <span className="tag">Example</span>}</div>
            <div className="answer-copy"><Answer body={exchange.answer} evidence={exchange.evidence} onCite={props.onCite} /></div>
            {listed.length > 0 && <div className="sources">
              <div className="sources-heading"><Quote /> Sources</div>
              {listed.map(item => <button key={item.id} type="button" aria-pressed={props.activeCitation === item} className="source" title={item.quote} onClick={() => props.onCite(item)}>
                <span className="chip">{item.id}</span>
                <span className="source-title">{!wide && item.paperId === paper?.id ? item.quote.slice(0, 70) : item.title}</span>
                <span className="source-page">p. {item.page} <ArrowDownRight /></span>
              </button>)}
            </div>}
            {exchange.stopped && <p className="answer-note">Stopped before the answer was finished.</p>}
            {exchange.kept && <p className="answer-note" title="Saved to memory automatically. Delete it from the Memory tab."><Brain /> <span>Remembered: {exchange.kept}</span></p>}
            <div className="answer-actions">
              <button type="button" className="ghost" disabled={exchange.remembered || saving} onClick={() => props.remember(exchange)}>
                {saving ? <LoaderCircle className="spin" /> : exchange.remembered ? <Check weight="bold" /> : <Brain />} {saving ? 'Saving…' : exchange.remembered ? 'In memory' : 'Remember'}
              </button>
              <button type="button" className="ghost" title="Copy the answer" onClick={() => void copy(exchange.answer)}><Copy /> Copy</button>
              {last && exchange.mode === 'model' && <button type="button" className="ghost" title="Ask this question again" disabled={busy} onClick={() => props.retry(exchange)}><RotateCcw /> Retry</button>}
              {Boolean(exchange.recalled?.length || exchange.highlights) && <details className="recalled">
                <summary><ChevronRight /> Used {[exchange.recalled?.length ? (exchange.recalled.length === 1 ? '1 memory' : exchange.recalled.length + ' memories') : '', exchange.highlights ? (exchange.highlights === 1 ? '1 highlight' : exchange.highlights + ' highlights') : ''].filter(Boolean).join(' and ')}</summary>
                <ul>
                  {exchange.recalled?.map((text, position) => <li key={position}>{text}</li>)}
                  {exchange.highlights ? <li>{exchange.highlights === 1 ? 'Your highlight' : 'Your ' + exchange.highlights + ' highlights'} from {wide ? 'this project' : 'this paper'}.</li> : null}
                </ul>
              </details>}
            </div>
          </div>
        </article>;
      })}
      {pending && <article className="exchange">
        <div className="question">
          {pending.selection && <div className="question-context"><Quote /> {pending.selection.text}</div>}
          {pending.question}
        </div>
        {pending.answer
          ? <div className="answer">
              <div className="answer-heading"><span className="answer-mark"><Sparkles weight="fill" /></span> Researcher</div>
              <div className="answer-copy writing"><Answer body={pending.answer} evidence={pending.evidence} onCite={props.onCite} /></div>
            </div>
          : <div className="pending"><LoaderCircle className="spin" /> {!model.ready ? 'Finding passages…' : pending.thinking ? 'Thinking…' : wide ? 'Reading across the project…' : 'Reading the paper…'}</div>}
      </article>}
      {error && <div className="error-card" role="alert">{error}</div>}
    </div>
    <div className="compose">
      {exchanges.length > 0 && !busy && <div className="starter-row" aria-label="Suggested questions">
        {starters.map(({ label, icon: Icon, prompt }) => <button key={label} type="button" onClick={() => usePrompt(prompt)}><Icon />{label}</button>)}
      </div>}
      <form className="composer" onSubmit={send}>
        {selection && <div className="composer-context"><Quote /><span>{selection.text}</span><button type="button" aria-label="Remove selection" onClick={props.clearSelection}><X /></button></div>}
        {attachment && <div className="composer-context"><Paperclip /><span>Page {attachment.page} image attached</span><button type="button" aria-label="Remove page image" onClick={props.clearAttachment}><X /></button></div>}
        <textarea ref={composer} aria-label="Question" rows={2} maxLength={4000} placeholder={!model.ready ? 'Search for a passage…' : wide ? 'Ask across this project…' : 'Ask about this paper…'} value={question}
          onChange={event => setQuestion(event.target.value)} onKeyDown={event => {
            if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              event.currentTarget.form?.requestSubmit();
            }
          }} />
        <div className="composer-actions">
          {paper
            ? <button className="ghost" type="button" title={model.ready ? 'Attach the visible PDF page for figure or equation questions' : 'A vision-capable model is required to attach a page'} disabled={!model.ready || busy} onClick={props.attach}><Paperclip /> Attach page</button>
            : <span />}
          <span className="aside-spacer" />
          {model.ready && <div className="depth" role="group" aria-label="Answer length">
            <button type="button" aria-pressed={props.depth === 'brief'} title="Short answers: the point in a few sentences" onClick={() => props.setDepth('brief')}>Brief</button>
            <button type="button" aria-pressed={props.depth === 'detailed'} title="Longer answers with the reasoning" onClick={() => props.setDepth('detailed')}>Detailed</button>
          </div>}
          {pending && model.ready
            ? <button className="send" type="button" aria-label="Stop answering" title="Stop" onClick={props.stop}><Stop weight="fill" /></button>
            : <button className="send" type="submit" disabled={busy || !(question.trim() || selection || attachment)} aria-label={model.ready ? 'Send question' : 'Find passages'} title={model.ready ? 'Send question' : 'Find passages'}>{busy ? <LoaderCircle className="spin" /> : <ArrowUp weight="bold" />}</button>}
        </div>
      </form>
      <div className="compose-foot">
        <button type="button" onClick={props.openSettings}><span className={model.ready ? 'dot on' : 'dot'} />{model.ready ? model.provider + ' · ' + model.model : 'Passage search · Connect a model'}</button>
        {model.ready && highlightCount + memoryCount > 0
          ? <button type="button" title="What the assistant knows about your reading here. Open Memory to see it." onClick={() => props.setTab('memory')}><Brain />{[highlightCount ? (highlightCount === 1 ? '1 highlight' : highlightCount + ' highlights') : '', memoryCount ? (memoryCount === 1 ? '1 memory' : memoryCount + ' memories') : ''].filter(Boolean).join(' · ')}</button>
          : <span>↵ Send</span>}
      </div>
    </div>
  </>;
}

const origins: Record<Memory['origin'], string> = { manual: 'Added by you', chat: 'From chat', summary: 'Summary' };

function MemoryItem({ memory, onDelete, onPage }: { memory: Memory; onDelete: () => void; onPage?: () => void }) {
  return <article className="memory-item">
    <p>{memory.text}</p>
    <footer>
      <span>{origins[memory.origin]}</span>
      {memory.page && onPage && <button type="button" className="page-link" onClick={onPage}>p. {memory.page}</button>}
      <time>{ago(memory.createdAt)}</time>
      <button type="button" className="icon-button" aria-label="Delete memory" title="Delete memory" onClick={onDelete}><Trash /></button>
    </footer>
  </article>;
}

function NoteItem({ note, onOpen, onDelete }: { note: Note; onOpen: () => void; onDelete: () => void }) {
  return <article className="memory-item">
    <blockquote>{note.text}</blockquote>
    {note.comment && <p>{note.comment}</p>}
    <footer>
      <span>{note.style === 'underline' ? <Underline /> : <Highlighter />} {note.style === 'underline' ? 'Underline' : 'Highlight'}</span>
      <button type="button" className="page-link" onClick={onOpen}>p. {note.page}</button>
      <time>{ago(note.createdAt)}</time>
      <button type="button" className="icon-button" aria-label="Delete highlight" title="Delete highlight" onClick={onDelete}><Trash /></button>
    </footer>
  </article>;
}

function MemoryPanel(props: Props & { wide: boolean }) {
  const { library, project, paper, wide, model, memoryReady } = props;
  const [draft, setDraft] = useState('');

  function add(event: FormEvent) {
    event.preventDefault();
    const text = draft.trim();
    if (!text) return;
    props.addMemory(text);
    setDraft('');
  }

  const own = !wide && paper ? paperMemory(library, paper.id) : undefined;
  const shared = wide ? projectMemory(library, project.id) : undefined;

  return <>
    <div className="memory-scroll">
      <div className="memory-intro">
        <h3>{wide ? 'Project memory' : 'Paper memory'}</h3>
        <p>{wide
          ? 'What you have learned across this project. It includes the memory of every paper inside it.'
          : 'Insights and highlights saved from this paper. They are removed if the paper is deleted.'}</p>
      </div>
      <form className="memory-add" onSubmit={add}>
        <textarea value={draft} rows={2} maxLength={1200} aria-label={wide ? 'Add to project memory' : 'Add to paper memory'} placeholder={wide ? 'Remember something about this project…' : 'Remember something about this paper…'}
          onChange={event => setDraft(event.target.value)} onKeyDown={event => {
            if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); event.currentTarget.form?.requestSubmit(); }
          }} />
        <div>
          {!wide && paper && <button type="button" className="ghost" disabled={!model.ready || props.summarizing} title={model.ready ? 'Save the key points of this paper to its memory' : 'Connect a model to summarise a paper'} onClick={props.summarize}>
            {props.summarizing ? <LoaderCircle className="spin" /> : <Wand />} {props.summarizing ? 'Summarising…' : 'Summarise paper'}
          </button>}
          <span className="aside-spacer" />
          <button type="submit" className="button primary small" disabled={!draft.trim()}><Plus /> Add</button>
        </div>
      </form>

      <label className="switch-row">
        <input type="checkbox" checked={props.autoMemory} onChange={event => props.setAutoMemory(event.target.checked)} />
        <span>Remember from chat automatically<small>After each answer, the assistant saves one takeaway here.</small></span>
      </label>

      {own && <>
        {own.memories.map(memory => <MemoryItem key={memory.id} memory={memory} onDelete={() => props.deleteMemory(memory)} onPage={() => props.openPage(paper!.id, memory.page!)} />)}
        {own.notes.map(note => <NoteItem key={note.id} note={note} onOpen={() => props.openNote(note)} onDelete={() => props.deleteNote(note)} />)}
        {!own.memories.length && !own.notes.length && <p className="memory-empty">Nothing saved yet. Use <strong>Remember</strong> under an answer, highlight a passage, or add a line above.</p>}
      </>}

      {shared && <>
        <h4 className="memory-heading">Shared across the project <small>{shared.shared.length}</small></h4>
        {shared.shared.map(memory => <MemoryItem key={memory.id} memory={memory} onDelete={() => props.deleteMemory(memory)} />)}
        {!shared.shared.length && <p className="memory-empty">Nothing saved at project level yet.</p>}
        <h4 className="memory-heading">From each paper <small>{shared.papers.length}</small></h4>
        {shared.papers.map(({ paper: item, memories, notes }) => {
          const count = memories.length + notes.length;
          return <details key={item.id} className="memory-paper" open={count > 0 && shared.papers.length <= 4}>
            <summary><ChevronRight /><span>{item.title}</span><small>{count}</small></summary>
            {memories.map(memory => <MemoryItem key={memory.id} memory={memory} onDelete={() => props.deleteMemory(memory)} onPage={() => props.openPage(item.id, memory.page!)} />)}
            {notes.map(note => <NoteItem key={note.id} note={note} onOpen={() => props.openNote(note)} onDelete={() => props.deleteNote(note)} />)}
            {!count && <p className="memory-empty">No memory for this paper yet.</p>}
            {item.id !== paper?.id && <button type="button" className="ghost" onClick={() => props.openPaper(item.id)}><FileText /> Open paper</button>}
          </details>;
        })}
        {!shared.papers.length && <p className="memory-empty">Add papers to this project to build its memory.</p>}
      </>}
    </div>
    <div className="memory-foot">
      <button type="button" onClick={props.openSettings}>{memoryReady ? <Cloud /> : <HardDrive />}{memoryReady ? 'Synced with Supermemory' : 'Stored on this device · Connect Supermemory'}</button>
    </div>
  </>;
}

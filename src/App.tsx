import { Fragment, useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { ArrowUpRight, ChevronLeft, ChevronRight, PanelLeft, Quote, Sparkles, Trash, Upload, X } from './icons';
import { PdfReader, capturePage, readPaper } from './PdfReader';
import { AddLink } from './AddLink';
import { Assistant, type AssistantTab, type PageAttachment } from './Assistant';
import { Dashboard } from './Dashboard';
import { Dialog } from './Dialog';
import { Discover } from './Discover';
import { Menu } from './Menu';
import { Palette } from './Palette';
import { ProjectView } from './ProjectView';
import { Sidebar } from './Sidebar';
import { recall, retrieve } from './evidence';
import { addMemory, addNote, addPapers, addProject, deleteChat, editProject, emptyLibrary, memoryCount, pendingSync, projectMemory, removeMemory, removeNote, removePaper, removeProject, reopenChat, startChat } from './library';
import { useRoute } from './route';
import { loadLibrary, saveLibrary } from './storage';
import { projectThread, type Conversation, type Evidence, type Exchange, type Forget, type Library, type ModelStatus, type Note, type Paper, type Project, type Route, type Scope, type Selection } from './types';

const noModel: ModelStatus = { ready: false, provider: '', model: '' };
const noExchanges: Exchange[] = [];
const noConversations: Conversation[] = [];
type OpenDialog =
  | { kind: 'project-new' } | { kind: 'project-edit'; project: Project } | { kind: 'project-delete'; project: Project }
  | { kind: 'paper-delete'; paper: Paper } | { kind: 'highlight'; selection: Selection }
  | { kind: 'reset' } | { kind: 'settings' } | { kind: 'discover' } | { kind: 'palette' } | { kind: 'link' } | null;

const narrow = () => window.innerWidth < 900;
const count = (value: number, word: string) => value + ' ' + word + (value === 1 ? '' : 's');

function readSetting(key: string) {
  try { return localStorage.getItem(key); } catch { return null; }
}

/** A preference remembered in this browser. */
function useSetting<T extends string>(key: string, initial: () => T): [T, (value: T) => void] {
  const [value, setValue] = useState<T>(() => (readSetting(key) as T | null) ?? initial());
  const store = useCallback((next: T) => {
    setValue(next);
    try { localStorage.setItem(key, next); } catch { /* The preference lasts for this visit only. */ }
  }, [key]);
  return [value, store];
}

async function post<T>(url: string, body: unknown): Promise<T> {
  const response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'The request failed.');
  return data as T;
}

type AnswerEvent = { type: 'start'; recalled: string[] } | { type: 'thinking' } | { type: 'text'; text: string } | { type: 'done'; memory?: string } | { type: 'error'; error: string };

/** Asks the model and reports the answer as it is written. Resolves with the memory note once the answer is complete. */
async function streamAnswer(body: unknown, signal: AbortSignal, onEvent: (event: AnswerEvent) => void): Promise<string | undefined> {
  const response = await fetch('/api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal });
  if (!response.ok || !response.body) throw new Error((await response.json().catch(() => ({}))).error || 'The request failed.');
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += value;
    for (let end = buffer.indexOf('\n'); end >= 0; end = buffer.indexOf('\n')) {
      const line = buffer.slice(0, end).trim();
      buffer = buffer.slice(end + 1);
      if (!line) continue;
      const event = JSON.parse(line) as AnswerEvent;
      if (event.type === 'error') throw new Error(event.error);
      if (event.type === 'done') return event.memory;
      onEvent(event);
    }
  }
  throw new Error('The answer was cut off. Try again.');
}

const plainText = (markdown: string) => markdown.replace(/\[S\d+\]/g, '').replace(/[*_`>#]/g, '').replace(/\s+/g, ' ').trim();

export default function App() {
  const [route, navigate] = useRoute();
  const [library, setLibrary] = useState<Library>(emptyLibrary);
  const [loaded, setLoaded] = useState(false);
  const libraryRef = useRef(library);
  const [model, setModel] = useState(noModel);
  const [memoryReady, setMemoryReady] = useState(false);
  const [syncError, setSyncError] = useState('');
  const [nav, setNav] = useSetting<'open' | 'closed'>('researcher-nav', () => narrow() ? 'closed' : 'open');
  const [aside, setAside] = useSetting<'open' | 'closed'>('researcher-assistant', () => window.innerWidth < 1100 ? 'closed' : 'open');
  const [theme, setTheme] = useSetting<'light' | 'dark'>('researcher-theme', () => window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  const [scope, setScope] = useState<Scope>('paper');
  const [tab, setTab] = useState<AssistantTab>('chat');
  const [selection, setSelection] = useState<Selection | null>(null);
  const [attachment, setAttachment] = useState<PageAttachment | null>(null);
  const [citation, setCitation] = useState<Evidence | null>(null);
  const [dialog, setDialog] = useState<OpenDialog>(null);
  const [working, setWorking] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [notice, setNotice] = useState('');
  const [chatError, setChatError] = useState<{ threadId: string; message: string } | null>(null);
  const [pending, setPending] = useState<{ threadId: string; question: string; answer: string; thinking: boolean; evidence: Evidence[]; selection?: Selection } | null>(null);
  const [depth, setDepth] = useSetting<'brief' | 'detailed'>('researcher-depth', () => 'brief');
  const [autoMemory, setAutoMemory] = useSetting<'on' | 'off'>('researcher-auto-memory', () => 'on');
  const stopper = useRef<AbortController | null>(null);
  const [remembering, setRemembering] = useState('');
  const [summarizing, setSummarizing] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const composer = useRef<HTMLTextAreaElement>(null);
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const dragDepth = useRef(0);
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const syncing = useRef(false);
  const retry = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [retryTick, setRetryTick] = useState(0);

  const paper = route.view === 'paper' ? library.papers.find(item => item.id === route.paperId) : undefined;
  const project = library.projects.find(item => item.id === (route.view === 'project' ? route.projectId : paper?.projectId));
  const projectPapers = project ? library.papers.filter(item => item.projectId === project.id) : [];
  const wide = !paper || scope === 'project';
  const threadId = !project ? '' : wide ? projectThread(project.id) : paper!.id;
  const page = paper ? library.progress[paper.id] ?? 1 : 1;
  const exchanges = library.chats[threadId] ?? noExchanges;
  const missing = loaded && ((route.view === 'paper' && !paper) || (route.view === 'project' && !project));

  useEffect(() => { document.documentElement.dataset.theme = theme; }, [theme]);
  useEffect(() => { if (missing) navigate({ view: 'home' }, true); }, [missing, navigate]);

  useEffect(() => {
    let mounted = true;
    loadLibrary().then(saved => {
      if (!mounted || !saved) return;
      libraryRef.current = saved;
      setLibrary(saved);
    }).catch(() => {
      if (mounted) setNotice('Browser storage is unavailable. Changes may not survive a reload.');
    }).finally(() => {
      if (mounted) setLoaded(true);
    });
    return () => { mounted = false; };
  }, []);

  const flash = useCallback((message: string) => {
    if (noticeTimer.current) clearTimeout(noticeTimer.current);
    setNotice(message);
    noticeTimer.current = setTimeout(() => setNotice(''), 5200);
  }, []);

  const update = useCallback(async (change: (current: Library) => Library, durable = false) => {
    const next = change(libraryRef.current);
    libraryRef.current = next;
    if (!durable) setLibrary(next);
    try {
      await saveLibrary(next);
      return true;
    } catch {
      flash('Could not save changes to browser storage.');
      return false;
    } finally {
      if (durable && libraryRef.current === next) setLibrary(next);
    }
  }, [flash]);

  const refreshStatus = useCallback(async () => {
    const read = async <T,>(url: string, fallback: T) => {
      try {
        const response = await fetch(url);
        return response.ok ? await response.json() as T : fallback;
      } catch {
        return fallback;
      }
    };
    const [nextModel, memory] = await Promise.all([read('/api/model', noModel), read('/api/memory', { ready: false })]);
    setModel(nextModel);
    setMemoryReady(memory.ready);
  }, []);
  useEffect(() => {
    void refreshStatus();
    window.addEventListener('focus', refreshStatus);
    return () => window.removeEventListener('focus', refreshStatus);
  }, [refreshStatus]);

  // Copies new papers, highlights and memories to Supermemory, and removes there what was deleted here.
  const syncMemory = useCallback(async () => {
    if (syncing.current || !memoryReady || !loaded) return;
    syncing.current = true;
    try {
      const queued = libraryRef.current.forget;
      if (queued.length) {
        const { remaining } = await post<{ remaining: Forget[] }>('/api/memory/forget', { items: queued });
        await update(current => ({ ...current, forget: [...remaining, ...current.forget.filter(item => !queued.includes(item))] }));
      }
      for (const item of pendingSync(libraryRef.current)) {
        const { stored } = await post<{ stored: string[] }>('/api/memory/remember', { projectId: item.projectId, items: [item] });
        if (stored.length) await update(current => ({ ...current, synced: [...new Set([...current.synced, ...stored])], spaces: [...new Set([...(current.spaces ?? []), item.projectId])] }));
      }
      setSyncError('');
    } catch (error) {
      setSyncError(error instanceof Error ? error.message : 'Supermemory could not be reached.');
    } finally {
      syncing.current = false;
      // Supermemory cannot delete a document it is still processing, so anything left over is tried again shortly.
      if (retry.current) clearTimeout(retry.current);
      if (libraryRef.current.forget.length) retry.current = setTimeout(() => setRetryTick(value => value + 1), 20000);
    }
  }, [memoryReady, loaded, update]);
  useEffect(() => {
    const timer = setTimeout(() => void syncMemory(), 1200);
    return () => clearTimeout(timer);
  }, [syncMemory, retryTick, library.papers.length, library.memories.length, library.notes.length, library.forget.length]);

  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      const command = event.metaKey || event.ctrlKey;
      const key = event.key.toLowerCase();
      const typing = event.target instanceof HTMLElement && (event.target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(event.target.tagName));
      const plain = !command && !event.altKey && !typing;
      if (command && key === 'k') {
        event.preventDefault();
        setDialog(current => current?.kind === 'palette' ? null : { kind: 'palette' });
      } else if (document.querySelector('dialog[open]')) {
        return;
      } else if ((command && key === 'b') || (plain && key === '[')) {
        event.preventDefault();
        setNav(readSetting('researcher-nav') === 'closed' ? 'open' : 'closed');
      } else if ((command && key === 'j') || (plain && key === ']')) {
        event.preventDefault();
        setAside(readSetting('researcher-assistant') === 'closed' ? 'open' : 'closed');
      }
    };
    window.addEventListener('keydown', shortcut);
    return () => {
      window.removeEventListener('keydown', shortcut);
      if (noticeTimer.current) clearTimeout(noticeTimer.current);
      if (retry.current) clearTimeout(retry.current);
    };
  }, [setNav, setAside]);

  // Opening a paper clears what belonged to the previous one and records it for "Continue reading".
  const paperId = paper?.id;
  useEffect(() => {
    setSelection(null);
    setAttachment(null);
    setChatError(null);
    setCitation(current => current && current.paperId === paperId ? current : null);
    if (paperId && loaded) void update(current => ({ ...current, papers: current.papers.map(item => item.id === paperId ? { ...item, openedAt: Date.now() } : item) }));
  }, [paperId, loaded, update]);

  function go(next: Route) {
    if (next.view === 'paper') setScope('paper');
    if (narrow()) setNav('closed');
    setDialog(null);
    navigate(next);
  }

  function goToCitation(item: Evidence) {
    if (!library.papers.some(entry => entry.id === item.paperId)) {
      flash('That paper is no longer in this project.');
      return;
    }
    setCitation(item);
    void update(current => ({ ...current, progress: { ...current.progress, [item.paperId]: item.page } }));
    // Following a citation from the project conversation keeps that conversation open beside the paper.
    if (item.paperId !== paper?.id) {
      if (wide) setScope('project');
      navigate({ view: 'paper', paperId: item.paperId });
    }
    if (narrow()) setAside('closed');
  }

  function openPage(id: string, target: number) {
    void update(current => ({ ...current, progress: { ...current.progress, [id]: target } }));
    if (id !== paper?.id) navigate({ view: 'paper', paperId: id });
    if (narrow()) setAside('closed');
  }

  function openSettings() {
    void refreshStatus();
    setDialog({ kind: 'settings' });
  }

  function openAssistant(next: AssistantTab) {
    setTab(next);
    setAside('open');
  }

  async function importFiles(files: File[]) {
    if (!loaded || working || !files.length) return;
    if (!project) {
      flash('Open a project to add PDFs to it.');
      return;
    }
    setWorking(true);
    const imported: Paper[] = [];
    const errors: string[] = [];
    for (const file of files) {
      try {
        imported.push(await readPaper(file, project.id));
      } catch (error) {
        errors.push(file.name + ' · ' + (error instanceof Error && ['Choose a PDF file.', 'PDFs must be under 80 MB.'].includes(error.message) ? error.message : 'Could not read this PDF. It may be damaged or password-protected.'));
      }
    }
    const stored = imported.length ? await update(current => addPapers(current, imported), true) : true;
    if (stored) flash(errors.length ? errors.join(' ') : imported.length === 1 ? 'PDF added to ' + project.name + '.' : imported.length + ' PDFs added to ' + project.name + '.');
    setWorking(false);
  }

  // Downloads the PDF behind a link through the local server (a browser cannot fetch other sites directly) and adds it to the open project.
  async function addLink(url: string) {
    if (!project) return 'Open a project to add a paper to it.';
    try {
      const response = await fetch('/api/paper-from-link', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url }) });
      if (!response.ok) return String((await response.json().catch(() => ({}))).error || 'Could not add that link.');
      const meta = JSON.parse(decodeURIComponent(response.headers.get('X-Paper-Meta') ?? '%7B%7D')) as { source?: string; name?: string; title?: string; author?: string; year?: string };
      const read = await readPaper(new File([await response.blob()], meta.name || 'paper.pdf', { type: 'application/pdf' }), project.id);
      const added: Paper = { ...read, title: meta.title || read.title, author: meta.author || read.author, year: meta.year || read.year, source: meta.source };
      if (!await update(current => addPapers(current, [added]), true)) return 'Could not save the paper to browser storage.';
      flash('“' + added.title + '” added to ' + project.name + '.');
      return '';
    } catch (error) {
      return error instanceof Error && error.message === 'PDFs must be under 80 MB.' ? error.message : 'The PDF behind that link could not be read. It may be damaged or password-protected.';
    }
  }

  const onCanvas = useCallback((node: HTMLCanvasElement | null) => { canvas.current = node; }, []);

  function attachPage() {
    if (!paper) return;
    if (!canvas.current || !canvas.current.width) {
      flash('Wait for the PDF page to render before attaching it.');
      return;
    }
    const data = capturePage(canvas.current);
    if (data) setAttachment({ paperId: paper.id, page, data });
  }

  async function submit(question: string, picked: Selection | null = selection) {
    if (pending || !project) return false;
    const thread = threadId;
    const papers = wide ? projectPapers : [paper!];
    if (!papers.length) {
      setChatError({ threadId: thread, message: 'Add a PDF to this project before asking about it.' });
      return false;
    }
    const target = wide ? undefined : paper!.id;
    const history = (libraryRef.current.chats[thread] ?? []).slice(-6);
    const followup = /^(why|how|what|which) (is|does|did|about|would|do) (that|it|this|they|those)\b|^(why|how so|go on|continue|say more)[?.! ]*$/i.test(question);
    // What the reader highlighted in the papers being discussed, most recent first.
    const titles = new Map(papers.map(item => [item.id, item.title]));
    const marked = library.notes.filter(note => titles.has(note.paperId));
    let evidence = retrieve(question + (followup && history.length ? ' ' + history.at(-1)?.question : ''), papers, paper?.id ?? '', page, picked ?? undefined);
    // A question about the highlights themselves is answered from them, so they lead the evidence and can be cited.
    if (marked.length && /\b(highlight|underlin|marked|annotat)\w*|\bmy notes?\b/i.test(question)) {
      const lead = marked.slice(0, 8).map(note => ({ paperId: note.paperId, title: titles.get(note.paperId)!, page: note.page, quote: note.text }));
      const rest = evidence.filter(item => !lead.some(row => row.paperId === item.paperId && row.page === item.page && row.quote === item.quote));
      evidence = [...lead, ...rest].slice(0, 12).map((row, index) => ({ ...row, id: 'S' + (index + 1) }));
    }
    let image;
    if (attachment && model.ready) {
      const src = library.papers.find(item => item.id === attachment.paperId);
      const id = 'S' + (evidence.length + 1);
      if (src) {
        evidence.push({ id, title: src.title, paperId: src.id, page: attachment.page, quote: 'Attached image of PDF page ' + attachment.page + '.' });
        image = { id, data: attachment.data };
      }
    }
    if (!evidence.length) {
      setChatError({ threadId: thread, message: 'These PDFs have no selectable text. Open a paper and attach the page with a vision-capable model to discuss it.' });
      return false;
    }
    // A paper conversation recalls that paper's memory plus what is shared across the project; a project conversation recalls everything.
    const shared = projectMemory(library, project.id);
    const own = wide ? shared.papers : shared.papers.filter(entry => entry.paper.id === paper!.id);
    const remembered = recall(question, [
      ...own.flatMap(entry => [...entry.memories.map(memory => memory.text), ...entry.notes.map(note => note.comment ? note.text + ' — ' + note.comment : note.text)]),
      ...shared.shared.map(memory => memory.text),
    ]);

    setChatError(null);
    setPending({ threadId: thread, question, answer: '', thinking: false, evidence, selection: picked ?? undefined });
    const controller = new AbortController();
    stopper.current = controller;
    let answer = '';
    let recalled: string[] | undefined;
    let kept: string | undefined;
    let stopped = false;
    try {
      const mode = model.ready ? 'model' : 'passages';
      if (model.ready) {
        try {
          kept = await streamAnswer({
            question, evidence, image, scopedTitles: papers.slice(0, 60).map(item => item.title),
            history: history.map(exchange => ({ question: exchange.question, answer: exchange.answer.slice(0, 2500) })),
            memories: remembered,
            highlights: marked.slice(0, 24).map(note => ({ title: titles.get(note.paperId)!, page: note.page, text: note.text.slice(0, 500), note: note.comment.slice(0, 300) || undefined, style: note.style ?? 'highlight' })),
            memoryScope: { projectId: project.id, paperId: target },
            depth, remember: autoMemory === 'on',
          }, controller.signal, event => {
            if (event.type === 'start') recalled = event.recalled;
            if (event.type === 'thinking') setPending(current => current && { ...current, thinking: true });
            if (event.type === 'text') {
              answer += event.text;
              const written = answer;
              setPending(current => current && { ...current, answer: written });
            }
          });
        } catch (error) {
          if (!controller.signal.aborted) throw error;
          // Stopped by the reader: keep what was written so far, or nothing if the answer had not started.
          stopped = true;
          if (!answer.trim()) return false;
        }
      } else {
        const firstByPaper = [...new Set(evidence.map(item => item.paperId))].flatMap(id => evidence.find(item => item.paperId === id) ?? []);
        const excerpts = [...new Set([...firstByPaper, ...evidence.slice(0, 3)])].slice(0, 6);
        answer = 'Relevant excerpts from ' + (wide ? 'this project' : 'this paper') + ':\n\n' + excerpts.map(item => '> ' + item.quote.replace(/\r?\n/g, ' ').replace(/^(\d+)([.)])/, '$1\\$2') + ' [' + item.id + ']').join('\n\n');
      }
      answer = answer.trim();
      const exchange: Exchange = {
        id: crypto.randomUUID(), question, answer, evidence, mode, selection: picked ?? undefined, recalled, at: Date.now(),
        highlights: mode === 'model' && marked.length ? Math.min(24, marked.length) : undefined,
        kept, remembered: kept ? true : undefined, stopped: stopped || undefined,
      };
      const cited = evidence.find(item => answer.includes('[' + item.id + ']'));
      await update(current => {
        const next = { ...current, chats: { ...current.chats, [thread]: [...(current.chats[thread] ?? []), exchange] } };
        // The assistant's own takeaway goes to the paper's memory from a paper chat, and to the project memory otherwise.
        return kept ? addMemory(next, { projectId: project.id, paperId: target, text: kept, origin: 'chat', page: target && cited?.paperId === target ? cited.page : undefined }) : next;
      }, true);
      setSelection(current => current === picked ? null : current);
      setAttachment(current => current === attachment ? null : current);
      return true;
    } catch (error) {
      setChatError({ threadId: thread, message: error instanceof Error ? error.message : 'Could not finish the answer.' });
      return false;
    } finally {
      stopper.current = null;
      setPending(null);
    }
  }

  // Asks the same question again in place of the answer that was given.
  async function askAgain(exchange: Exchange) {
    if (pending) return;
    const thread = threadId;
    await update(current => {
      const stale = exchange.kept ? current.memories.find(memory => memory.origin === 'chat' && memory.text === exchange.kept) : undefined;
      const next = { ...current, chats: { ...current.chats, [thread]: (current.chats[thread] ?? []).filter(item => item.id !== exchange.id) } };
      return stale ? removeMemory(next, stale.id) : next;
    });
    void submit(exchange.question, exchange.selection ?? null);
  }

  function newChat() {
    if (pending) return;
    void update(current => startChat(current, threadId));
    setChatError(null);
    window.setTimeout(() => composer.current?.focus(), 0);
  }

  // Saves the takeaway of an answer: to the paper's memory from a paper conversation, to the project memory otherwise.
  async function remember(exchange: Exchange) {
    if (!project || remembering) return;
    const thread = threadId;
    const target = wide ? undefined : paper!.id;
    setRemembering(exchange.id);
    let texts: string[] = [];
    if (model.ready && exchange.mode !== 'passages') {
      try {
        texts = (await post<{ items: string[] }>('/api/memory/distill', { kind: 'exchange', question: exchange.question, answer: exchange.answer.slice(0, 6000) })).items;
      } catch { /* Fall back to saving the answer itself. */ }
    }
    const cited = exchange.evidence.find(item => exchange.answer.includes('[' + item.id + ']'));
    if (!texts.length) {
      const body = exchange.mode === 'passages' && cited ? cited.quote : plainText(exchange.answer);
      texts = [body.length > 280 ? body.slice(0, 277).replace(/\s+\S*$/, '') + '…' : body];
    }
    const pageOf = target && cited?.paperId === target ? cited.page : undefined;
    await update(current => {
      let next = current;
      for (const text of [...texts].reverse()) next = addMemory(next, { projectId: project.id, paperId: target, text, origin: 'chat', page: pageOf });
      return { ...next, chats: { ...next.chats, [thread]: (next.chats[thread] ?? []).map(item => item.id === exchange.id ? { ...item, remembered: true } : item) } };
    }, true);
    setRemembering('');
    flash(target ? 'Saved to this paper’s memory.' : 'Saved to the project memory.');
  }

  async function summarize() {
    if (!paper || !project || summarizing) return;
    setSummarizing(true);
    try {
      const passages: string[] = [];
      let size = 0;
      for (const passage of paper.pages.flatMap(sheet => sheet.passages)) {
        if (size + passage.length > 36000 || passages.length >= 120) break;
        passages.push(passage);
        size += passage.length;
      }
      const { items } = await post<{ items: string[] }>('/api/memory/distill', { kind: 'paper', title: paper.title, passages });
      await update(current => [...items].reverse().reduce((next, text) => addMemory(next, { projectId: project.id, paperId: paper.id, text, origin: 'summary' }), current), true);
      flash(items.length === 1 ? '1 key point saved to this paper’s memory.' : items.length + ' key points saved to this paper’s memory.');
    } catch (error) {
      flash(error instanceof Error ? error.message : 'Could not summarise this paper.');
    } finally {
      setSummarizing(false);
    }
  }

  function saveMemory(text: string) {
    if (!project) return;
    void update(current => addMemory(current, { projectId: project.id, paperId: wide ? undefined : paper!.id, text, origin: 'manual' }));
  }

  async function saveProject(event: FormEvent<HTMLFormElement>, editing?: Project) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const name = String(form.get('name') ?? '').trim();
    const description = String(form.get('description') ?? '').trim();
    if (!name) return;
    if (editing) {
      setDialog(null);
      await update(current => editProject(current, editing.id, name, description));
      return;
    }
    const created = addProject(libraryRef.current, name, description);
    const stored = await update(() => created.library, true);
    if (stored) go({ view: 'project', projectId: created.project.id });
  }

  async function deleteProject(target: Project) {
    setDialog(null);
    if (project?.id === target.id) navigate({ view: 'home' });
    if (await update(current => removeProject(current, target.id), true)) flash('Deleted “' + target.name + '” and its memory.');
  }

  async function deletePaper(target: Paper) {
    setDialog(null);
    if (paper?.id === target.id) navigate({ view: 'project', projectId: target.projectId });
    if (await update(current => removePaper(current, target.id), true)) flash('Deleted the paper and its memory.');
  }

  async function saveHighlight(event: FormEvent<HTMLFormElement>, target: Selection) {
    event.preventDefault();
    const comment = String(new FormData(event.currentTarget).get('note') ?? '').trim();
    setDialog(null);
    if (await update(current => addNote(current, { ...target, comment, style: 'highlight' }), true)) flash('Highlight saved to this paper’s memory.');
  }

  const openNote = (note: Note) => {
    const source = library.papers.find(item => item.id === note.paperId);
    if (source) goToCitation({ id: 'note-' + note.id, paperId: source.id, title: source.title, page: note.page, quote: note.text });
  };

  const position = paper ? projectPapers.findIndex(item => item.id === paper.id) : -1;
  const waiting = pendingSync(library).length;
  const showAside = Boolean(project) && aside === 'open';
  const crumbs = [
    { label: 'Dashboard', route: { view: 'home' } as Route },
    ...(project ? [{ label: project.name, route: { view: 'project', projectId: project.id } as Route }] : []),
    ...(paper ? [{ label: paper.title, route: { view: 'paper', paperId: paper.id } as Route }] : []),
  ];

  return <div className="app" data-nav={nav} data-aside={showAside ? 'open' : 'closed'} onDragEnter={event => {
    if (!event.dataTransfer.types.includes('Files')) return;
    event.preventDefault(); dragDepth.current++; setDragging(true);
  }} onDragOver={event => { if (dragging) event.preventDefault(); }} onDragLeave={() => {
    if (dragDepth.current > 0) dragDepth.current--;
    if (!dragDepth.current) setDragging(false);
  }} onDrop={event => {
    if (!event.dataTransfer.files.length) return;
    event.preventDefault(); dragDepth.current = 0; setDragging(false);
    void importFiles(Array.from(event.dataTransfer.files));
  }}>
    <input className="file-input" type="file" accept=".pdf,application/pdf" multiple ref={input} onChange={event => {
      void importFiles(Array.from(event.currentTarget.files ?? []));
      event.currentTarget.value = '';
    }} />
    {nav === 'open' && <button className="scrim nav-scrim" aria-label="Hide sidebar" onClick={() => setNav('closed')} />}
    <Sidebar library={library} route={route} activeProject={project?.id} dark={theme === 'dark'} navigate={go}
      onNewProject={() => setDialog({ kind: 'project-new' })} onSearch={() => setDialog({ kind: 'palette' })} onSettings={openSettings}
      onToggleTheme={() => setTheme(theme === 'dark' ? 'light' : 'dark')} onCollapse={() => setNav('closed')} />

    <main className="stage">
      <header className="topbar">
        {nav === 'closed' && <button className="icon-button" type="button" aria-label="Show sidebar" title="Show sidebar (⌘B)" onClick={() => setNav('open')}><PanelLeft /></button>}
        <nav className="crumbs" aria-label="Breadcrumb">
          {crumbs.map((crumb, index) => <Fragment key={index}>
            {index > 0 && <ChevronRight aria-hidden="true" />}
            {index === crumbs.length - 1 ? <strong aria-current="page" title={crumb.label}>{crumb.label}</strong> : <button type="button" onClick={() => go(crumb.route)}>{crumb.label}</button>}
          </Fragment>)}
        </nav>
        {paper && projectPapers.length > 1 && <div className="stepper" aria-label="Papers in this project">
          <button className="icon-button" type="button" aria-label="Previous paper" title="Previous paper" disabled={position <= 0} onClick={() => go({ view: 'paper', paperId: projectPapers[position - 1].id })}><ChevronLeft /></button>
          <span>{position + 1} / {projectPapers.length}</span>
          <button className="icon-button" type="button" aria-label="Next paper" title="Next paper" disabled={position >= projectPapers.length - 1} onClick={() => go({ view: 'paper', paperId: projectPapers[position + 1].id })}><ChevronRight /></button>
        </div>}
        {paper && <Menu label="Paper actions" items={[
          ...(paper.source ? [{ label: 'Open original link', icon: ArrowUpRight, onSelect: () => { window.open(paper.source, '_blank', 'noopener'); } }] : []),
          { label: 'Delete paper', icon: Trash, danger: true, onSelect: () => setDialog({ kind: 'paper-delete', paper }) },
        ]} />}
        {project && !showAside && <button className="button small" type="button" title="Show assistant (⌘J)" onClick={() => setAside('open')}><Sparkles /> Assistant</button>}
      </header>

      {route.view === 'home' && <Dashboard library={library} navigate={go} onNewProject={() => setDialog({ kind: 'project-new' })}
        onEditProject={target => setDialog({ kind: 'project-edit', project: target })} onDeleteProject={target => setDialog({ kind: 'project-delete', project: target })} />}
      {route.view === 'project' && project && <ProjectView key={project.id} library={library} project={project} importing={working} navigate={go}
        onAddPapers={() => input.current?.click()} onAddLink={() => setDialog({ kind: 'link' })} onFindReferences={() => setDialog({ kind: 'discover' })}
        onRemoveReference={reference => void update(current => ({ ...current, references: current.references.filter(item => !(item.doi === reference.doi && item.projectId === reference.projectId)) }))}
        onEdit={() => setDialog({ kind: 'project-edit', project })} onDelete={() => setDialog({ kind: 'project-delete', project })}
        onDeletePaper={target => setDialog({ kind: 'paper-delete', paper: target })} onOpenMemory={() => openAssistant('memory')} />}
      {paper && <div className="reader-wrap">
        {citation && <div className="citation-banner">
          <Quote /><div><strong>{citation.id.startsWith('note-') ? 'Highlight' : 'Source ' + citation.id} · Page {citation.page}</strong><p>{citation.quote}</p></div>
          <button className="icon-button" aria-label="Dismiss source excerpt" onClick={() => setCitation(null)}><X /></button>
        </div>}
        <PdfReader key={paper.id} paper={paper} page={page} setPage={value => {
          setCitation(null);
          if (value !== page) void update(current => ({ ...current, progress: { ...current.progress, [paper.id]: value } }));
        }} notes={library.notes} cited={citation} onCanvas={onCanvas} notify={flash} onAsk={value => {
          setSelection(value); openAssistant('chat'); window.setTimeout(() => composer.current?.focus(), 0);
        }} onExplain={value => {
          setSelection(value); openAssistant('chat');
          void submit('Explain this selection in plain language and show how it fits into the paper.', value);
        }} onAnnotate={(value, style) => void update(current => addNote(current, { ...value, comment: '', style }))}
          onNote={value => setDialog({ kind: 'highlight', selection: value })} onOpenHighlights={() => { setScope('paper'); openAssistant('memory'); }} />
      </div>}
    </main>

    {showAside && <button className="scrim aside-scrim" aria-label="Hide assistant" onClick={() => setAside('closed')} />}
    {project && <Assistant library={library} project={project} paper={paper} scope={scope} setScope={setScope} tab={tab} setTab={setTab}
      exchanges={exchanges} selection={selection} clearSelection={() => setSelection(null)} attachment={attachment} attach={attachPage} clearAttachment={() => setAttachment(null)}
      onCite={goToCitation} activeCitation={citation} model={model} memoryReady={memoryReady} busy={Boolean(pending) || !loaded}
      pending={pending?.threadId === threadId ? pending : null} error={chatError?.threadId === threadId ? chatError.message : ''} submit={question => submit(question)}
      stop={() => stopper.current?.abort()} retry={exchange => void askAgain(exchange)} notify={flash}
      newChat={newChat} earlier={library.archive?.[threadId] ?? noConversations} reopenChat={id => { if (!pending) { void update(current => reopenChat(current, threadId, id)); setChatError(null); } }}
      deleteChat={id => void update(current => deleteChat(current, threadId, id))}
      depth={depth} setDepth={setDepth} autoMemory={autoMemory === 'on'} setAutoMemory={on => setAutoMemory(on ? 'on' : 'off')}
      reset={() => setDialog({ kind: 'reset' })} remember={exchange => void remember(exchange)} remembering={remembering}
      addMemory={saveMemory} deleteMemory={memory => void update(current => removeMemory(current, memory.id))} deleteNote={note => void update(current => removeNote(current, note.id))}
      openNote={openNote} openPage={openPage} openPaper={id => go({ view: 'paper', paperId: id })} summarize={() => void summarize()} summarizing={summarizing}
      openSettings={openSettings} onClose={() => setAside('closed')} composer={composer} />}

    {notice && <div className="toast" role="status">{notice}<button aria-label="Dismiss notice" onClick={() => setNotice('')}><X /></button></div>}
    {dragging && <div className="drop-screen"><div><Upload /><strong>{project ? 'Drop PDFs to add them to ' + project.name : 'Open a project to add PDFs'}</strong><span>Up to 80 MB per PDF</span></div></div>}

    {dialog?.kind === 'palette' && <Palette library={library} onClose={() => setDialog(null)} onOpen={go} />}
    {(dialog?.kind === 'project-new' || dialog?.kind === 'project-edit') && <Dialog title={dialog.kind === 'project-new' ? 'New project' : 'Rename project'}
      subtitle={dialog.kind === 'project-new' ? 'A project groups related papers and keeps one memory across all of them.' : undefined} onClose={() => setDialog(null)}>
      <form className="form" onSubmit={event => void saveProject(event, dialog.kind === 'project-edit' ? dialog.project : undefined)}>
        <label>Name <input name="name" autoFocus required maxLength={80} defaultValue={dialog.kind === 'project-edit' ? dialog.project.name : ''} placeholder="e.g. Efficient attention" /></label>
        <label>Description <span>Optional</span><textarea name="description" rows={3} maxLength={300} defaultValue={dialog.kind === 'project-edit' ? dialog.project.description : ''} placeholder="What question are these papers helping you answer?" /></label>
        <div className="modal-actions">
          <button className="button" type="button" onClick={() => setDialog(null)}>Cancel</button>
          <button className="button primary" type="submit">{dialog.kind === 'project-new' ? 'Create project' : 'Save'}</button>
        </div>
      </form>
    </Dialog>}
    {dialog?.kind === 'project-delete' && <Dialog title={'Delete “' + dialog.project.name + '”?'} onClose={() => setDialog(null)}
      subtitle={'This deletes ' + count(library.papers.filter(item => item.projectId === dialog.project.id).length, 'paper') + ', their conversations and highlights, and the whole project memory (' + count(memoryCount(library, { projectId: dialog.project.id }), 'item') + '). This can’t be undone.'}>
      <div className="modal-actions">
        <button className="button" onClick={() => setDialog(null)}>Cancel</button>
        <button className="button danger" onClick={() => void deleteProject(dialog.project)}>Delete project</button>
      </div>
    </Dialog>}
    {dialog?.kind === 'link' && project && <AddLink project={project.name} onAdd={addLink} onClose={() => setDialog(null)} />}
    {dialog?.kind === 'paper-delete' && <Dialog title="Delete this paper?" onClose={() => setDialog(null)}
      subtitle={'“' + dialog.paper.title + '” will be removed with its conversation and its paper memory (' + count(memoryCount(library, { paperId: dialog.paper.id }), 'item') + '). The rest of the project memory is kept. This can’t be undone.'}>
      <div className="modal-actions">
        <button className="button" onClick={() => setDialog(null)}>Cancel</button>
        <button className="button danger" onClick={() => void deletePaper(dialog.paper)}>Delete paper</button>
      </div>
    </Dialog>}
    {dialog?.kind === 'highlight' && <Dialog title="Highlight with a note" subtitle={'Page ' + dialog.selection.page + ' · saved to this paper’s memory'} onClose={() => setDialog(null)}>
      <blockquote>{dialog.selection.text}</blockquote>
      <form className="form" onSubmit={event => void saveHighlight(event, dialog.selection)}>
        <label>Your note<textarea autoFocus name="note" rows={3} placeholder="Why does this passage matter?" maxLength={3000} /></label>
        <div className="modal-actions"><button className="button primary" type="submit">Save highlight</button></div>
      </form>
    </Dialog>}
    {dialog?.kind === 'reset' && <Dialog title="Delete this chat?" subtitle="This removes the questions and answers in the chat that is open. What was saved to memory is kept." onClose={() => setDialog(null)}>
      <div className="modal-actions">
        <button className="button" onClick={() => setDialog(null)}>Cancel</button>
        <button className="button primary" onClick={() => {
          void update(current => ({ ...current, chats: { ...current.chats, [threadId]: [] } }));
          setChatError(null); setDialog(null);
        }}>Delete chat</button>
      </div>
    </Dialog>}
    {dialog?.kind === 'discover' && project && <Discover onClose={() => setDialog(null)} saved={library.references.filter(item => item.projectId === project.id)} onToggle={item => {
      void update(current => ({ ...current, references: current.references.some(reference => reference.doi === item.doi && reference.projectId === project.id)
        ? current.references.filter(reference => !(reference.doi === item.doi && reference.projectId === project.id)) : [{ ...item, projectId: project.id }, ...current.references] }));
    }} />}
    {dialog?.kind === 'settings' && <Dialog title="Settings" subtitle="Keys live in .env.local on this computer and are read by the local server." onClose={() => setDialog(null)}>
      <section className="setting">
        <h3>Model</h3>
        <div className="setting-status"><span className={model.ready ? 'dot on' : 'dot'} />{model.ready ? model.provider + ' · ' + model.model : 'Not connected · answers quote matching passages'}</div>
        <p>Set <code>AI_PROVIDER</code> and <code>AI_API_KEY</code> (OpenAI, Anthropic, Gemini, OpenRouter, Mistral or Ollama). Questions send the retrieved excerpts, recent turns, recalled memory and any page image you attach.</p>
      </section>
      <section className="setting">
        <h3>Memory</h3>
        <div className="setting-status"><span className={memoryReady ? 'dot on' : 'dot'} />{!memoryReady ? 'Stored on this device only' : syncError ? 'Supermemory connected · last sync failed' : waiting ? 'Supermemory connected · ' + count(waiting, 'item') + ' waiting to sync' : 'Supermemory connected · everything synced'}</div>
        {memoryReady && syncError && <p className="setting-error">{syncError}</p>}
        <p>Set <code>SUPERMEMORY_API_KEY</code> to keep memory in Supermemory as well. Each project becomes one space holding its papers, highlights and saved insights, so one memory spans every paper. Deleting a paper or a project deletes its content there too.</p>
      </section>
      <div className="modal-actions">
        {memoryReady && (waiting > 0 || syncError) && <button className="button" onClick={() => void syncMemory()}>Sync now</button>}
        <button className="button primary" onClick={() => void refreshStatus()}>Check configuration</button>
      </div>
    </Dialog>}
  </div>;
}

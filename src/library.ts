import { projectThread, type Conversation, type Library, type Memory, type Note, type Paper, type Project } from './types';

/** Pure updates to the library. Each returns a new library and leaves the argument untouched. */

export const emptyLibrary: Library = { version: 2, projects: [], papers: [], chats: {}, notes: [], memories: [], references: [], progress: {}, synced: [], forget: [] };

/** Ids of the documents that mirror a paper, note or memory in Supermemory. */
export const syncKey = {
  paper: (id: string) => 'paper_' + id,
  note: (id: string) => 'note_' + id,
  memory: (id: string) => 'memory_' + id,
};

function forgetDocuments(library: Library, projectId: string, keys: string[]): Pick<Library, 'synced' | 'forget'> {
  const ids = keys.filter(key => library.synced.includes(key));
  return {
    synced: library.synced.filter(key => !keys.includes(key)),
    forget: ids.length ? [...library.forget, { kind: 'documents', projectId, ids }] : library.forget,
  };
}

export function addProject(library: Library, name: string, description: string): { library: Library; project: Project } {
  const now = Date.now();
  const project: Project = { id: crypto.randomUUID(), name, description, createdAt: now, updatedAt: now };
  return { library: { ...library, projects: [project, ...library.projects] }, project };
}

export function editProject(library: Library, id: string, name: string, description: string): Library {
  return { ...library, projects: library.projects.map(project => project.id === id ? { ...project, name, description, updatedAt: Date.now() } : project) };
}

export function touchProject(library: Library, id: string): Library {
  return { ...library, projects: library.projects.map(project => project.id === id ? { ...project, updatedAt: Date.now() } : project) };
}

export function addPapers(library: Library, papers: Paper[]): Library {
  if (!papers.length) return library;
  return touchProject({ ...library, papers: [...papers, ...library.papers] }, papers[0].projectId);
}

/** Removes a paper with everything that belongs to it: its discussion, notes, reading position and paper memory. */
export function removePaper(library: Library, id: string): Library {
  const paper = library.papers.find(item => item.id === id);
  if (!paper) return library;
  const notes = library.notes.filter(note => note.paperId === id);
  const memories = library.memories.filter(memory => memory.paperId === id);
  const keys = [syncKey.paper(id), ...notes.map(note => syncKey.note(note.id)), ...memories.map(memory => syncKey.memory(memory.id))];
  const { [id]: _chat, ...chats } = library.chats;
  const { [id]: _page, ...progress } = library.progress;
  const { [id]: _earlier, ...archive } = library.archive ?? {};
  return touchProject({
    ...library,
    archive,
    papers: library.papers.filter(item => item.id !== id),
    notes: library.notes.filter(note => note.paperId !== id),
    memories: library.memories.filter(memory => memory.paperId !== id),
    chats, progress,
    ...forgetDocuments(library, paper.projectId, keys),
  }, paper.projectId);
}

/** Removes a project, every paper in it, and the project memory. */
export function removeProject(library: Library, id: string): Library {
  const papers = library.papers.filter(paper => paper.projectId === id);
  const keys = [
    ...papers.map(paper => syncKey.paper(paper.id)),
    ...library.memories.filter(memory => memory.projectId === id).map(memory => syncKey.memory(memory.id)),
    ...library.notes.filter(note => papers.some(paper => paper.id === note.paperId)).map(note => syncKey.note(note.id)),
  ];
  const stored = keys.some(key => library.synced.includes(key)) || Boolean(library.spaces?.includes(id));
  const gone = new Set(papers.map(paper => paper.id));
  const { [projectThread(id)]: _chat, ...chats } = library.chats;
  return {
    ...library,
    projects: library.projects.filter(project => project.id !== id),
    papers: library.papers.filter(paper => paper.projectId !== id),
    notes: library.notes.filter(note => !gone.has(note.paperId)),
    memories: library.memories.filter(memory => memory.projectId !== id),
    references: library.references.filter(reference => reference.projectId !== id),
    chats: Object.fromEntries(Object.entries(chats).filter(([thread]) => !gone.has(thread))),
    archive: Object.fromEntries(Object.entries(library.archive ?? {}).filter(([thread]) => thread !== projectThread(id) && !gone.has(thread))),
    progress: Object.fromEntries(Object.entries(library.progress).filter(([paper]) => !gone.has(paper))),
    synced: library.synced.filter(key => !keys.includes(key)),
    spaces: library.spaces?.filter(space => space !== id),
    // One project-wide deletion replaces anything still queued for the same project.
    forget: stored || library.forget.some(item => item.projectId === id) ? [...library.forget.filter(item => item.projectId !== id), { kind: 'project', projectId: id }] : library.forget,
  };
}

export function addMemory(library: Library, memory: Omit<Memory, 'id' | 'createdAt'>): Library {
  return touchProject({ ...library, memories: [{ ...memory, id: crypto.randomUUID(), createdAt: Date.now() }, ...library.memories] }, memory.projectId);
}

export function removeMemory(library: Library, id: string): Library {
  const memory = library.memories.find(item => item.id === id);
  if (!memory) return library;
  return { ...library, memories: library.memories.filter(item => item.id !== id), ...forgetDocuments(library, memory.projectId, [syncKey.memory(id)]) };
}

export function addNote(library: Library, note: Omit<Note, 'id' | 'createdAt'>): Library {
  return { ...library, notes: [{ ...note, id: crypto.randomUUID(), createdAt: Date.now() }, ...library.notes] };
}

export function removeNote(library: Library, id: string): Library {
  const note = library.notes.find(item => item.id === id);
  const paper = note && library.papers.find(item => item.id === note.paperId);
  if (!note || !paper) return library;
  return { ...library, notes: library.notes.filter(item => item.id !== id), ...forgetDocuments(library, paper.projectId, [syncKey.note(id)]) };
}

/** Everything remembered about one paper, newest first. */
export function paperMemory(library: Library, paperId: string) {
  return {
    memories: library.memories.filter(memory => memory.paperId === paperId),
    notes: library.notes.filter(note => note.paperId === paperId),
  };
}

/** The project memory: project-level entries plus a reference to each paper's own memory. */
export function projectMemory(library: Library, projectId: string) {
  const papers = library.papers.filter(paper => paper.projectId === projectId);
  return {
    shared: library.memories.filter(memory => memory.projectId === projectId && !memory.paperId),
    papers: papers.map(paper => ({ paper, ...paperMemory(library, paper.id) })),
  };
}

export function memoryCount(library: Library, scope: { projectId: string } | { paperId: string }) {
  if ('paperId' in scope) {
    return library.memories.filter(memory => memory.paperId === scope.paperId).length + library.notes.filter(note => note.paperId === scope.paperId).length;
  }
  const papers = new Set(library.papers.filter(paper => paper.projectId === scope.projectId).map(paper => paper.id));
  return library.memories.filter(memory => memory.projectId === scope.projectId).length + library.notes.filter(note => papers.has(note.paperId)).length;
}

export interface SyncItem {
  id: string;
  projectId: string;
  paperId?: string;
  kind: 'paper' | 'note' | 'memory';
  title: string;
  text: string;
}

/** What still has to be copied to Supermemory. */
export function pendingSync(library: Library): SyncItem[] {
  const done = new Set(library.synced);
  const live = new Set(library.projects.map(project => project.id));
  const papers = new Map(library.papers.filter(paper => live.has(paper.projectId)).map(paper => [paper.id, paper]));
  const items: SyncItem[] = [];
  for (const paper of papers.values()) {
    const text = paper.pages.flatMap(sheet => sheet.passages).join('\n\n').slice(0, 400000);
    if (text.trim()) items.push({ id: syncKey.paper(paper.id), projectId: paper.projectId, paperId: paper.id, kind: 'paper', title: paper.title, text });
  }
  for (const note of library.notes) {
    const paper = papers.get(note.paperId);
    if (paper) items.push({ id: syncKey.note(note.id), projectId: paper.projectId, paperId: paper.id, kind: 'note', title: paper.title, text: 'Highlight from “' + paper.title + '”, page ' + note.page + ': ' + note.text + (note.comment ? '\nReader’s note: ' + note.comment : '') });
  }
  for (const memory of library.memories) {
    if (!live.has(memory.projectId)) continue;
    const paper = memory.paperId ? papers.get(memory.paperId) : undefined;
    items.push({ id: syncKey.memory(memory.id), projectId: memory.projectId, paperId: memory.paperId, kind: 'memory', title: paper?.title ?? 'Project memory', text: (paper ? 'About “' + paper.title + '”: ' : '') + memory.text });
  }
  return items.filter(item => !done.has(item.id));
}

/** Files the open conversation of a thread under its earlier ones, if it has anything in it. */
function shelve(library: Library, thread: string): Record<string, Conversation[]> {
  const open = library.chats[thread] ?? [];
  const earlier = library.archive?.[thread] ?? [];
  if (!open.length) return { ...library.archive, [thread]: earlier };
  const now = Date.now();
  const conversation: Conversation = { id: crypto.randomUUID(), startedAt: open[0].at ?? now, endedAt: open.at(-1)?.at ?? now, exchanges: open };
  return { ...library.archive, [thread]: [conversation, ...earlier] };
}

/** Starts an empty conversation. The current one stays available under earlier chats. */
export function startChat(library: Library, thread: string): Library {
  return { ...library, archive: shelve(library, thread), chats: { ...library.chats, [thread]: [] } };
}

/** Reopens an earlier conversation, shelving the one that was open. */
export function reopenChat(library: Library, thread: string, id: string): Library {
  const chosen = library.archive?.[thread]?.find(conversation => conversation.id === id);
  if (!chosen) return library;
  const archive = shelve(library, thread);
  return { ...library, archive: { ...archive, [thread]: archive[thread].filter(conversation => conversation.id !== id) }, chats: { ...library.chats, [thread]: chosen.exchanges } };
}

export function deleteChat(library: Library, thread: string, id: string): Library {
  return { ...library, archive: { ...library.archive, [thread]: (library.archive?.[thread] ?? []).filter(conversation => conversation.id !== id) } };
}

import { readEnv } from './models';

/**
 * Supermemory keeps one namespace per project, so a single memory spans every paper in it.
 * Each paper, highlight and saved insight is one document in that namespace, tagged with the
 * paper it belongs to, which is what lets one paper's memory be searched or deleted on its own.
 */

type Forget = { kind: 'project'; projectId: string } | { kind: 'documents'; projectId: string; ids: string[] };
interface Item { id: string; paperId?: string; kind: 'paper' | 'note' | 'memory'; title: string; text: string }
interface Config { ready: boolean; apiKey: string; baseURL: string }

export async function memoryConfig(): Promise<Config> {
  const env = await readEnv();
  const apiKey = (env.SUPERMEMORY_API_KEY ?? '').trim();
  return { ready: Boolean(apiKey), apiKey, baseURL: (env.SUPERMEMORY_BASE_URL?.trim() || 'https://api.supermemory.ai').replace(/\/+$/, '') };
}

const namespace = (projectId: string) => 'researcher_' + projectId;
/** Marks entries that belong to the project as a whole rather than to one paper. */
const shared = 'project';

async function call(config: Config, method: string, path: string, body?: unknown, timeout = 20000) {
  return fetch(config.baseURL + path, {
    method,
    headers: { Authorization: 'Bearer ' + config.apiKey, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(timeout),
  });
}

function failure(status: number) {
  return new Error(status === 401 || status === 403 ? 'Supermemory rejected the API key. Check SUPERMEMORY_API_KEY in .env.local.'
    : status === 402 ? 'Supermemory is out of credits, so new memory is staying on this device.'
    : status === 429 ? 'Supermemory is rate limiting requests. Syncing will resume later.'
    : 'Supermemory returned an error (' + status + '). Syncing will resume later.');
}

/** Stores items in the project's namespace and returns the ids that were accepted. */
export async function remember(projectId: string, items: Item[]): Promise<string[]> {
  const config = await memoryConfig();
  if (!config.ready) return [];
  const stored: string[] = [];
  for (const item of items) {
    const response = await call(config, 'POST', '/ns/' + namespace(projectId) + '/document', {
      id: item.id,
      content: item.text,
      metadata: { paper: item.paperId ?? shared, kind: item.kind, title: item.title.slice(0, 200) },
      // Paper text only needs to be searchable. Highlights and saved insights also feed Supermemory's extracted memories.
      taskType: item.kind === 'paper' ? 'superrag' : 'memory',
    }, 60000);
    if (!response.ok) throw failure(response.status);
    stored.push(item.id);
  }
  return stored;
}

/** Deletes what the reader removed. Anything Supermemory could not delete yet (it is still processing) is returned to try again later. */
export async function forget(items: Forget[]): Promise<Forget[]> {
  const config = await memoryConfig();
  if (!config.ready) return items;
  const remaining: Forget[] = [];
  for (const item of items) {
    const space = '/ns/' + namespace(item.projectId);
    if (item.kind === 'project') {
      const response = await call(config, 'DELETE', space);
      if (response.ok || response.status === 404) continue;
      // Deleting a namespace needs an admin key. With a narrower key, empty it document by document instead.
      if (response.status !== 403 || !await emptyNamespace(config, space)) remaining.push(item);
      continue;
    }
    const left = await deleteDocuments(config, space, item.ids);
    if (left.length) remaining.push({ ...item, ids: left });
  }
  return remaining;
}

async function deleteDocuments(config: Config, space: string, ids: string[]): Promise<string[]> {
  const left: string[] = [];
  for (let start = 0; start < ids.length; start += 100) {
    const batch = ids.slice(start, start + 100);
    const response = await call(config, 'DELETE', space + '/document', { ids: batch });
    if (response.status === 404) continue;
    if (!response.ok) throw failure(response.status);
    const data = await response.json() as { errors?: { id: string; error: string }[] };
    // A document that is already gone is done; one that is still being processed has to wait.
    left.push(...(data.errors ?? []).filter(entry => !/not found|does not exist/i.test(entry.error)).map(entry => entry.id));
  }
  return left;
}

async function emptyNamespace(config: Config, space: string) {
  for (let round = 0; round < 50; round++) {
    const response = await call(config, 'POST', space + '/list/documents?limit=100', {});
    if (response.status === 404) return true;
    if (!response.ok) return false;
    const data = await response.json() as { documents?: { id: string }[] };
    const ids = (data.documents ?? []).map(document => document.id);
    if (!ids.length) return true;
    if ((await deleteDocuments(config, space, ids)).length) return false;
  }
  return false;
}

/** Semantic recall for a question: across the whole project, or one paper plus what is shared across the project. Never fails a chat request. */
export async function search(projectId: string, query: string, paperId?: string): Promise<string[]> {
  const config = await memoryConfig();
  if (!config.ready) return [];
  try {
    const response = await call(config, 'POST', '/ns/' + namespace(projectId) + '/search', {
      query: query.slice(0, 1000),
      searchMode: 'hybrid',
      limit: 6,
      threshold: 0.5,
      ...(paperId ? { filter: { operator: 'or', operands: [{ field: 'paper', operator: 'eq', value: paperId }, { field: 'paper', operator: 'eq', value: shared }] } } : {}),
    }, 8000);
    if (!response.ok) {
      if (response.status !== 404) console.warn('Supermemory search failed', { status: response.status });
      return [];
    }
    const data = await response.json() as { results?: { memory?: string; chunk?: string }[] };
    return (data.results ?? []).flatMap(result => {
      const text = (result.memory || result.chunk || '').replace(/\s+/g, ' ').trim();
      return text ? [text.length > 600 ? text.slice(0, 597) + '…' : text] : [];
    });
  } catch (error) {
    console.warn('Supermemory search failed', { name: error instanceof Error ? error.name : 'Unknown error' });
    return [];
  }
}

import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';

/** A problem with the link itself, worded for the reader. */
export class LinkError extends Error {}

export interface LinkedPaper {
  data: Buffer;
  meta: { source: string; name: string; title?: string; author?: string; year?: string };
}

const pdfLimit = 80 * 1024 * 1024;
const pageLimit = 3 * 1024 * 1024;

function isPrivate(address: string): boolean {
  if (isIP(address) === 4) {
    const [a, b] = address.split('.').map(Number);
    return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
  }
  const lower = address.toLowerCase();
  if (lower.startsWith('::ffff:')) return !lower.includes('.') || isPrivate(lower.slice(7));
  return lower === '::' || lower === '::1' || /^f[cd]/.test(lower) || /^fe[89ab]/.test(lower);
}

/** The server fetches whatever link it is given, so it refuses addresses on this computer or the local network. */
async function assertPublic(url: URL) {
  if (!['http:', 'https:'].includes(url.protocol)) throw new LinkError('Enter a web link that starts with https://');
  const host = url.hostname.replace(/^\[|\]$/g, '');
  const addresses = isIP(host) ? [host] : (await lookup(host, { all: true }).catch(() => [])).map(entry => entry.address);
  if (!addresses.length) throw new LinkError('That address could not be found. Check the link.');
  if (addresses.some(isPrivate)) throw new LinkError('Links to this computer or the local network are not allowed.');
}

async function get(start: URL, accept: string, signal: AbortSignal) {
  let url = start;
  for (let hop = 0; hop < 6; hop++) {
    await assertPublic(url);
    const response = await fetch(url, { redirect: 'manual', signal, headers: { Accept: accept, 'User-Agent': 'Researcher/0.1 (local reading app)' } });
    const location = response.status >= 300 && response.status < 400 ? response.headers.get('location') : null;
    if (!location) return { response, url };
    await response.body?.cancel();
    url = new URL(location, url);
  }
  throw new LinkError('That link redirects too many times.');
}

async function read(response: Response, limit: number, tooLarge: string) {
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of response.body ?? []) {
    size += chunk.length;
    if (size > limit) throw new LinkError(tooLarge);
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

const entities: Record<string, string> = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', nbsp: ' ' };
const decode = (text: string) => text.replace(/&(#x?[0-9a-f]+|\w+);/gi, (whole, code: string) =>
  code[0] === '#' ? String.fromCodePoint(Number.parseInt(code.slice(code[1].toLowerCase() === 'x' ? 2 : 1), code[1].toLowerCase() === 'x' ? 16 : 10) || 32) : entities[code.toLowerCase()] ?? whole);

/** Reads the citation_* meta tags that arXiv, OpenReview and most publishers put on a paper's page. */
function citation(html: string) {
  const found = new Map<string, string[]>();
  // Attribute values may be quoted either way or, on some sites, not quoted at all.
  const attribute = (tag: string, name: string) => {
    const match = new RegExp('\\b' + name + '\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\'|([^\\s"\'>]+))', 'i').exec(tag);
    return match ? decode(match[1] ?? match[2] ?? match[3]).trim() : undefined;
  };
  for (const [tag] of html.matchAll(/<meta\b[^>]*>/gi)) {
    const name = attribute(tag, 'name')?.toLowerCase();
    const content = attribute(tag, 'content');
    if (name?.startsWith('citation_') && content) found.set(name, [...(found.get(name) ?? []), content]);
  }
  const first = (name: string) => found.get(name)?.[0];
  // arXiv writes names as "Last, First".
  const authors = (found.get('citation_author') ?? []).map(name => /^([^,]+),\s*([^,]+)$/.exec(name)?.slice(1).reverse().join(' ') ?? name);
  return {
    pdf: first('citation_pdf_url'),
    title: first('citation_title')?.slice(0, 400),
    author: (authors.slice(0, 3).join(', ') + (authors.length > 3 ? ' et al.' : '')).slice(0, 200) || undefined,
    year: /\d{4}/.exec(first('citation_publication_date') ?? first('citation_date') ?? first('citation_online_date') ?? '')?.[0],
  };
}

/** Downloads the PDF behind a link. Accepts a direct PDF link, an arXiv link in any form, or a paper's web page that names its PDF. */
export async function paperFromLink(input: string): Promise<LinkedPaper> {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    throw new LinkError('Enter a full web link, for example https://arxiv.org/abs/1706.03762');
  }
  const signal = AbortSignal.timeout(60000);
  const meta: LinkedPaper['meta'] = { source: url.href, name: 'paper.pdf' };
  const describe = (details: ReturnType<typeof citation>) => {
    meta.title ??= details.title;
    meta.author ??= details.author;
    meta.year ??= details.year;
  };

  let target = url;
  const arxiv = /^(?:www\.)?arxiv\.org$/i.test(url.hostname) ? /^\/(?:abs|pdf|html)\/(.+?)(?:\.pdf)?\/?$/.exec(url.pathname)?.[1] : undefined;
  if (arxiv) {
    // The abstract page carries the title and authors, which arXiv PDFs often lack.
    target = new URL('https://arxiv.org/pdf/' + arxiv);
    try {
      const page = await get(new URL('https://arxiv.org/abs/' + arxiv), 'text/html', signal);
      if (page.response.ok) describe(citation((await read(page.response, pageLimit, '')).toString('utf8')));
    } catch { /* The paper can still be added without its details. */ }
  }

  let result = await get(target, 'application/pdf,text/html;q=0.8', signal);
  const failed = (status: number) => new LinkError(status === 401 || status === 403 ? 'That site refused the download. The paper may need a login or a subscription.' : status === 404 ? 'Nothing was found at that link.' : 'That site answered with an error (' + status + ').');
  if (!result.response.ok) throw failed(result.response.status);
  if (/html/i.test(result.response.headers.get('content-type') ?? '')) {
    const details = citation((await read(result.response, pageLimit, 'That page is too large to read.')).toString('utf8'));
    describe(details);
    if (!details.pdf) throw new LinkError('That page does not point to a PDF. Paste the link to the PDF itself.');
    result = await get(new URL(details.pdf, result.url), 'application/pdf', signal);
    if (!result.response.ok) throw failed(result.response.status);
  }
  const data = await read(result.response, pdfLimit, 'That PDF is larger than 80 MB.');
  if (data.subarray(0, 1024).indexOf('%PDF-') < 0) throw new LinkError('That link did not return a PDF. The paper may need a login or a subscription.');
  const last = decodeURIComponent(result.url.pathname.split('/').filter(Boolean).at(-1) ?? 'paper').replace(/[^\w.\- ]+/g, '_').slice(0, 120);
  meta.name = /\.pdf$/i.test(last) ? last : last + '.pdf';
  return { data, meta };
}

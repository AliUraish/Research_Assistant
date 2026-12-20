import type { Evidence, Paper, Selection } from './types';

const stop = new Set('a an the and or of in to is are be by for with this that it on as at from was were does do did how what which why who where when can would could should me explain paper authors tell about their they then these those'.split(' '));

function words(text: string) {
  return (text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter(word => word.length > 1 && !stop.has(word));
}

export function retrieve(question: string, papers: Paper[], current: string, page: number, selection?: Selection): Evidence[] {
  const query = new Set(words(question + ' ' + (selection?.text ?? '')));
  const rows = papers.flatMap(paper => paper.pages.flatMap(sheet => sheet.passages.map(quote => ({
    paperId: paper.id, title: paper.title, page: sheet.number, quote,
  }))));
  const pageScore = (row: typeof rows[number]) => row.paperId === current && row.page === page ? 1.1 : 0;
  const frequency = new Map([...query].map(word => [word, 0]));
  const records = rows.map(row => {
    const terms = new Set(words(row.quote));
    for (const term of query) if (terms.has(term)) frequency.set(term, (frequency.get(term) ?? 0) + 1);
    return { row, terms };
  });
  const ranked = records.map(({ row, terms }) => {
    let relevance = 0;
    for (const term of query) {
      const matches = terms.has(term) || (term.length > 4 && (terms.has(term + 's') || terms.has(term.replace(/s$/, ''))));
      if (matches) relevance += 1 + Math.log((rows.length + 1) / ((frequency.get(term) ?? 0) + 1));
    }
    return { row, relevance, score: relevance + pageScore(row) };
  }).sort((a, b) => b.score - a.score);

  const evidence: Omit<Evidence, 'id'>[] = [];
  if (selection?.text.trim()) {
    const paper = papers.find(item => item.id === selection.paperId);
    if (paper) evidence.push({ paperId: paper.id, title: paper.title, page: selection.page, quote: selection.text.slice(0, 1600) });
  }
  const add = (row: Omit<Evidence, 'id'>) => {
    if (evidence.length < 12 && !evidence.some(item => item.paperId === row.paperId && item.page === row.page && item.quote === row.quote)) evidence.push(row);
  };
  if (papers.length > 1) {
    // Across a project, lead with the best passage from each of the most relevant papers so one long paper cannot crowd out the rest.
    const seen = new Set(evidence.map(entry => entry.paperId));
    for (const item of ranked) {
      if (seen.size >= 8) break;
      if (seen.has(item.row.paperId)) continue;
      seen.add(item.row.paperId);
      add(item.row);
    }
  }
  if (/\b(this|current|visible) (section|page|figure|table|equation)\b/i.test(question)) {
    for (const item of ranked.filter(({ row }) => pageScore(row) > 0).slice(0, 2)) add(item.row);
  }
  for (const item of ranked) add(item.row);
  return evidence.map((row, index) => ({ ...row, id: 'S' + (index + 1) }));
}

export function splitPassages(lines: string[]) {
  const passages: string[] = [];
  let pending = '';
  for (const line of lines) {
    if (!line.trim()) continue;
    if (pending.length + line.length > 740 && pending.trim()) {
      passages.push(pending.trim());
      pending = '';
    }
    if (line.length > 740) {
      passages.push(...(line.match(/.{1,700}(?:\s|$)|.{1,700}/gu) ?? [line]).map(part => part.trim()));
    } else {
      pending += ' ' + line.trim();
    }
  }
  if (pending.trim()) passages.push(pending.trim());
  return passages;
}

/** Picks the saved memories most relevant to a question. A few recent ones are always included so answers stay consistent with what was saved. */
export function recall(question: string, memories: string[], limit = 6): string[] {
  const query = new Set(words(question));
  const scored = memories.map((text, index) => {
    const terms = new Set(words(text));
    let score = 0;
    for (const term of query) if (terms.has(term)) score++;
    return { text, index, score };
  });
  const matched = scored.filter(item => item.score > 0).sort((a, b) => b.score - a.score || a.index - b.index).slice(0, limit);
  const recent = scored.filter(item => !matched.includes(item)).slice(0, Math.max(0, Math.min(3, limit - matched.length)));
  return [...matched, ...recent].map(item => item.text.length > 600 ? item.text.slice(0, 597) + '…' : item.text);
}

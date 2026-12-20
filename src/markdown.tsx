import Markdown from 'react-markdown';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import 'katex/dist/katex.min.css';
import type { Evidence } from './types';

export function Answer({ body, evidence, onCite }: { body: string; evidence: Evidence[]; onCite: (evidence: Evidence) => void }) {
  const byId = new Map(evidence.map(item => [item.id, item]));
  const markdown = body.replace(/\[(S\d+)\](?!\()/g, (_full, id: string) => byId.has(id) ? '[' + id + '](#evidence-' + id + ')' : '');
  return <Markdown remarkPlugins={[remarkMath]} rehypePlugins={[rehypeKatex]} components={{
    a: ({ href, children }) => {
      const item = href?.startsWith('#evidence-') ? byId.get(href.slice(10)) : undefined;
      return item
        ? <button className="inline-citation" type="button" title={item.title + ' · page ' + item.page} aria-label={'Open source ' + item.id + ' on page ' + item.page} onClick={() => onCite(item)}>{children}</button>
        : <span>{children}</span>;
    },
    img: () => null,
  }}>{markdown}</Markdown>;
}

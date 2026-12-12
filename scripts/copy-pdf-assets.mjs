import { cp, mkdir } from 'node:fs/promises';

await mkdir('public/pdf', { recursive: true });
await Promise.all(['cmaps', 'standard_fonts', 'wasm'].map(directory =>
  cp('node_modules/pdfjs-dist/' + directory, 'public/pdf/' + directory, { recursive: true })
));

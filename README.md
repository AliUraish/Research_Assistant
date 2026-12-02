# Researcher

Researcher is a local app for reading research papers. Group papers into projects, read each PDF beside an assistant, and keep a memory of what you learn: one memory per paper, and one per project that spans every paper in it.

## Run locally

Requires Node.js 22.13 or newer.

```sh
npm install
npm run dev
```

Open [http://127.0.0.1:4317](http://127.0.0.1:4317) and create your first project.

Run `npm run build` for a production bundle and `npm start` to serve it.

## How it is organised

- **Dashboard** lists your projects, the papers you were last reading, and what you most recently saved to memory.
- **Project** lists its papers and saved references. Add papers by choosing or dropping PDFs, or with **Add link**: paste an arXiv link, a direct PDF link, or a paper's web page and the PDF is downloaded for you. The assistant answers across every paper in the project.
- **Paper** opens the PDF. Step through a project's papers with the arrows in the top bar.

The sidebar and the assistant both collapse: `⌘B` or `[` for the sidebar, `⌘J` or `]` for the assistant. `⌘K` jumps to any project or paper. The moon/sun button switches between light and dark.

## Reading tools

Select text in a PDF to **Ask** about it, have it **Explained**, **highlight** or **underline** it, attach a **note**, or **copy** it. Turn on the **marker** in the toolbar to highlight just by selecting. **Find in paper** (`⌘F`) searches the whole PDF and steps between pages with matches.

The assistant is told what you highlighted, so you can ask it to work from your highlights.

## Chat

- Answers are written out as they arrive, and **Stop** ends one early. **Retry** asks the last question again, and **Copy** copies an answer.
- Answers are short by default (**Brief**: the point in a few sentences). Switch to **Detailed** next to the send button for the reasoning.
- Each question is sent with the retrieved passages, the recent turns of the conversation, your highlights and the most relevant memories. The line under the composer shows how many highlights and memories are in play.
- **New chat** starts a clean conversation. The previous one stays under **Earlier chats**, where it can be reopened or deleted. Each paper has its own chats, and so does each project.
- After each answer the assistant saves one takeaway to memory, shown as "Remembered: …" under the answer, so a new chat still knows what earlier ones established. Turn this off in the Memory tab.

## Memory

- **Paper memory** holds that paper's highlights, the insights you save with **Remember** under an answer, key points from **Summarise paper**, and anything you type in. It is deleted with the paper.
- **Project memory** holds project-level notes plus the memory of every paper in the project.

When you ask a question, the most relevant memories are sent along with the retrieved passages, so answers build on what you already saved.

### Supermemory (optional)

Set `SUPERMEMORY_API_KEY` in `.env.local` to keep memory in [Supermemory](https://supermemory.ai) as well. Each project becomes one namespace (`researcher_<project id>`) containing its papers' text, highlights and saved insights, each tagged with the paper it belongs to. Questions then also recall semantically similar passages and memories from that namespace. Deleting a paper deletes its documents there; deleting a project deletes the namespace.

## Connect a model

1. Copy `.env.example` to `.env.local` (a plain `.env` is read too; `.env.local` wins).
2. Set `AI_PROVIDER` to `openai`, `anthropic`, `gemini`, `openrouter`, `mistral`, or `ollama`, and `AI_API_KEY` for a hosted provider. Ollama uses a local model and needs no key.
3. Optionally set `AI_MODEL`. For Ollama, `AI_BASE_URL` overrides the default local endpoint.
4. Open **Settings → Check configuration**. The local server reads the file on demand.

Without a model, the assistant quotes the passages that best match your question. With one, it sends the question, retrieved passages, recent turns, your highlights, recalled memory, and any page image you attach. Keys stay on the local server.

## Where your data lives

PDFs, conversations, highlights, memory and saved references are stored in IndexedDB in your browser profile. Use the same browser and URL to return to your library. Text search needs selectable text; for a scanned page, attach the page image to a question with a vision-capable model.

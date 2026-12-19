import { ArrowRight, Brain, FileText, FolderPlus, Pencil, Plus, Trash } from './icons';
import type { Memory } from './types';
import { Menu } from './Menu';
import { memoryCount } from './library';
import type { Library, Project, Route } from './types';

interface Props {
  library: Library;
  navigate: (route: Route) => void;
  onNewProject: () => void;
  onEditProject: (project: Project) => void;
  onDeleteProject: (project: Project) => void;
}

export const plural = (count: number, word: string) => count + ' ' + word + (count === 1 ? '' : word.endsWith('y') ? '' : 's');
const papersLabel = (count: number) => count + (count === 1 ? ' paper' : ' papers');
const memoriesLabel = (count: number) => count + (count === 1 ? ' memory' : ' memories');

export function ago(time: number) {
  const minutes = Math.round((Date.now() - time) / 60000);
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return minutes + ' min ago';
  if (minutes < 60 * 24) return Math.round(minutes / 60) + ' h ago';
  if (minutes < 60 * 24 * 7) return Math.round(minutes / 1440) + ' d ago';
  return new Date(time).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

export function Dashboard({ library, navigate, onNewProject, onEditProject, onDeleteProject }: Props) {
  const recent = library.papers.filter(paper => paper.openedAt).sort((a, b) => (b.openedAt ?? 0) - (a.openedAt ?? 0)).slice(0, 3);
  const projectName = new Map(library.projects.map(project => [project.id, project.name]));
  const totalMemories = library.memories.length + library.notes.length;
  const latest = [...library.memories].sort((a, b) => b.createdAt - a.createdAt).slice(0, 4);
  const paperTitle = new Map(library.papers.map(paper => [paper.id, paper.title]));
  const origin = (memory: Memory) => (memory.paperId ? paperTitle.get(memory.paperId) + ' · ' : 'Project memory · ') + projectName.get(memory.projectId);

  return <div className="page">
    <header className="page-head">
      <div>
        <h1>Dashboard</h1>
        <p>{plural(library.projects.length, 'project')} · {papersLabel(library.papers.length)} · {memoriesLabel(totalMemories)}</p>
      </div>
      <button className="button primary" type="button" onClick={onNewProject}><Plus /> New project</button>
    </header>

    {recent.length > 0 && <section className="block" aria-labelledby="continue-heading">
      <h2 id="continue-heading" className="block-title">Continue reading</h2>
      <div className="recent-grid">
        {recent.map(paper => {
          const page = library.progress[paper.id] ?? 1;
          return <button key={paper.id} type="button" className="recent-card" onClick={() => navigate({ view: 'paper', paperId: paper.id })}>
            <span className="recent-icon"><FileText weight="duotone" /></span>
            <span className="recent-text"><strong>{paper.title}</strong><small>{projectName.get(paper.projectId)}</small></span>
            <span className="recent-progress" aria-label={'Page ' + page + ' of ' + paper.pages.length}>
              <span className="progress"><span style={{ width: Math.round(page / paper.pages.length * 100) + '%' }} /></span>
              <small>{page} / {paper.pages.length}</small>
            </span>
          </button>;
        })}
      </div>
    </section>}

    <section className="block" aria-labelledby="projects-heading">
      <h2 id="projects-heading" className="block-title">Projects</h2>
      {library.projects.length === 0
        ? <div className="empty">
            <span className="empty-mark"><FolderPlus weight="duotone" /></span>
            <h3>Create your first project</h3>
            <p>A project keeps related papers together, with one memory shared across all of them.</p>
            <button className="button primary" type="button" onClick={onNewProject}><Plus /> New project</button>
          </div>
        : <div className="project-grid">
            {library.projects.map(project => {
              const papers = library.papers.filter(paper => paper.projectId === project.id);
              return <article key={project.id} className="project-card">
                <div className="project-card-top">
                  <span className="project-initial" aria-hidden="true">{project.name.trim().charAt(0).toUpperCase() || 'P'}</span>
                  <Menu label={'Actions for ' + project.name} items={[
                    { label: 'Rename', icon: Pencil, onSelect: () => onEditProject(project) },
                    { label: 'Delete project', icon: Trash, danger: true, onSelect: () => onDeleteProject(project) },
                  ]} />
                </div>
                <h3><button type="button" className="card-link" onClick={() => navigate({ view: 'project', projectId: project.id })}>{project.name}</button></h3>
                <p className="project-description">{project.description || 'No description yet.'}</p>
                <ul className="project-papers">
                  {papers.slice(0, 3).map(paper => <li key={paper.id}><FileText /><span>{paper.title}</span></li>)}
                  {papers.length > 3 && <li className="more">+ {papers.length - 3} more</li>}
                  {!papers.length && <li className="more">No papers yet</li>}
                </ul>
                <footer>
                  <span><FileText /> {papersLabel(papers.length)}</span>
                  <span><Brain /> {memoriesLabel(memoryCount(library, { projectId: project.id }))}</span>
                  <time>{ago(project.updatedAt)}</time>
                </footer>
              </article>;
            })}
            <button type="button" className="project-new" onClick={onNewProject}><Plus /><strong>New project</strong><span>Group papers around one question <ArrowRight /></span></button>
          </div>}
    </section>

    {latest.length > 0 && <section className="block" aria-labelledby="memory-heading">
      <h2 id="memory-heading" className="block-title">Recently remembered</h2>
      <div className="memory-feed">
        {latest.map(memory => <button key={memory.id} type="button" className="feed-row" onClick={() => navigate(memory.paperId ? { view: 'paper', paperId: memory.paperId } : { view: 'project', projectId: memory.projectId })}>
          <Brain /><span>{memory.text}</span><small>{origin(memory)}</small><time>{ago(memory.createdAt)}</time>
        </button>)}
      </div>
    </section>}
  </div>;
}

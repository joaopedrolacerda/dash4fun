import { useRef, useState } from 'react';
import { CardDragHandle } from './CardDragHandle';
import { reorderCards } from './DashboardLayout';
import {
  Check,
  Copy,
  FilePlus2,
  LayoutDashboard,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  DASHBOARD_TEMPLATES,
  type DashboardCategory,
  type DashboardRecord,
} from './DashboardsStore';

const CATEGORY_FILTERS: ('Todos' | DashboardCategory)[] = [
  'Todos',
  'Negócios',
  'Produto & SaaS',
  'Financeiro',
  'Operações & SRE',
  'Analytics',
];

interface DashboardsListViewProps {
  dashboards: DashboardRecord[];
  onReorder: (next: DashboardRecord[]) => void;
  onOpenDashboard: (id: string) => void;
  onCreateFromTemplate: (templateId: string, name?: string) => void;
  onDuplicateDashboard: (id: string) => void;
  onRenameDashboard: (id: string, name: string) => void;
  onDeleteDashboard: (id: string) => void;
  onOpenChatbotCreateDash: () => void;
}

function formatUpdatedAt(iso: string): string {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleDateString('pt-BR', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

export function DashboardsListView({
  dashboards,
  onReorder,
  onOpenDashboard,
  onCreateFromTemplate,
  onDuplicateDashboard,
  onRenameDashboard,
  onDeleteDashboard,
  onOpenChatbotCreateDash,
}: DashboardsListViewProps) {
  const [dropTarget, setDropTarget] = useState<number | null>(null);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'Todos' | DashboardCategory>('Todos');

  const dialog = useRef<HTMLDialogElement>(null);
  const [selected, setSelected] = useState<(typeof DASHBOARD_TEMPLATES)[number]>();
  const [newName, setNewName] = useState('');

  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const query = search.trim().toLocaleLowerCase('pt-BR');
  const filtered = dashboards.filter((dash) =>
    [dash.name, dash.description].some((value) => value?.toLocaleLowerCase('pt-BR').includes(query)),
  );
  const templates = DASHBOARD_TEMPLATES.filter((tpl) =>
    tpl.id !== 'blank' && (categoryFilter === 'Todos' || tpl.category === categoryFilter),
  );

  const chooseTemplate = (id: string) => {
    setSelected(DASHBOARD_TEMPLATES.find((tpl) => tpl.id === id));
    setNewName('');
    dialog.current?.showModal();
  };

  const commitRename = (id: string) => {
    const clean = renameDraft.trim();
    if (clean) {
      onRenameDashboard(id, clean);
    }
    setRenamingId(null);
    setRenameDraft('');
  };

  return (
    <div className="dash-list-view">
      <div className="dash-list-header">
        <h1>Meus dashboards</h1>
        <div className="dash-list-header-actions">
          {(dashboards.length > 1 || search) && (
            <label className="search-input-wrap">
              <Search size={14} />
              <input type="search" value={search} onChange={(e) => setSearch(e.target.value)}
                aria-label="Buscar nos meus dashboards" placeholder="Buscar dashboard" />
            </label>
          )}
          <button className="btn btn-primary" onClick={() => chooseTemplate('blank')}>
            <Plus size={15} /> Criar em branco
          </button>
          <button className="btn btn-secondary" onClick={onOpenChatbotCreateDash}>
            <Sparkles size={15} /> Criar pelo chat
          </button>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="panel empty-card">
          {search.trim()
            ? `Nenhum dashboard encontrado para "${search}".`
            : 'Você ainda não tem dashboards. Crie em branco ou escolha um modelo abaixo.'}
        </div>
      ) : (
        <div className="dash-list-grid">
          {filtered.map((dash, index) => {
            const move = (to: number) => {
              const next = reorderCards(dashboards, index, to);
              if (next !== dashboards) onReorder(next);
            };
            const apiCount = dash.widgets.filter(
              (w) =>
                Boolean(w.routeId) ||
                w.source?.kind === 'route' ||
                w.source?.kind === 'http' ||
                w.source?.kind === 'mongodb',
            ).length;
            const isRenaming = renamingId === dash.id;
            const isConfirmingDelete = confirmDeleteId === dash.id;

            return (
              <article
                key={dash.id}
                data-card-index={index}
                className={`panel dash-summary-card ${dropTarget === index ? 'dash-card-drop-target' : ''}`}
              >
                <div className="dash-summary-head">
                  {!query && dashboards.length > 1 && (
                    <CardDragHandle
                      title={dash.name}
                      index={index}
                      onTarget={setDropTarget}
                      onDrop={move}
                      onMove={(direction) => move(index + (direction === 'up' ? -1 : 1))}
                    />
                  )}
                  <button className="saved-dashboard" onClick={() => onOpenDashboard(dash.id)}
                    disabled={isRenaming || isConfirmingDelete} title={dash.description}>
                    <span className="dash-summary-icon"><LayoutDashboard size={17} /></span>
                    <span>
                      <strong>{dash.name}</strong>
                      <small title={apiCount + ' gráficos via API ou banco de dados'}>
                        {dash.widgets.length} {dash.widgets.length === 1 ? 'gráfico' : 'gráficos'}
                        {' · '}{formatUpdatedAt(dash.updatedAt)}
                      </small>
                    </span>
                  </button>
                  <div
                    className="dash-summary-actions"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      className="icon-btn"
                      title="Renomear"
                      onClick={() => {
                        setRenamingId(dash.id);
                        setRenameDraft(dash.name);
                        setConfirmDeleteId(null);
                      }}
                    >
                      <Pencil size={13} />
                    </button>
                    <button
                      type="button"
                      className="icon-btn"
                      title="Duplicar"
                      onClick={() => onDuplicateDashboard(dash.id)}
                    >
                      <Copy size={13} />
                    </button>
                    <button
                      type="button"
                      className="icon-btn"
                      title="Excluir"
                      onClick={() => {
                        setConfirmDeleteId(isConfirmingDelete ? null : dash.id);
                        setRenamingId(null);
                      }}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>

                {isRenaming && (
                  <div
                    className="dash-rename-row"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <input
                      value={renameDraft}
                      onChange={(e) => setRenameDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') commitRename(dash.id);
                        if (e.key === 'Escape') setRenamingId(null);
                      }}
                      autoFocus
                    />
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => commitRename(dash.id)}
                    >
                      <Check size={13} />
                    </button>
                  </div>
                )}

                {isConfirmingDelete && (
                  <div
                    className="dash-delete-confirm"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <span>Excluir este painel com {dash.widgets.length} gráfico(s)?</span>
                    <div className="dash-delete-confirm-btns">
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => setConfirmDeleteId(null)}
                      >
                        Cancelar
                      </button>
                      <button
                        type="button"
                        className="btn btn-danger btn-sm"
                        onClick={() => {
                          setConfirmDeleteId(null);
                          onDeleteDashboard(dash.id);
                        }}
                      >
                        Excluir
                      </button>
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      <section className="dash-templates-section">
        <div className="dash-templates-head">
          <h2>Criar com um modelo</h2>
          <select aria-label="Categoria dos modelos" value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value as typeof categoryFilter)}>
            {CATEGORY_FILTERS.map((cat) => (
              <option key={cat} value={cat}>{cat === 'Todos' ? 'Todas as categorias' : cat}</option>
            ))}
          </select>
        </div>
        <div className="dash-templates-grid">
          {templates.map((tpl) => (
            <button key={tpl.id} className="dash-template-card" onClick={() => chooseTemplate(tpl.id)}>
              <FilePlus2 size={17} />
              {tpl.name}
            </button>
          ))}
        </div>
      </section>

      <dialog ref={dialog} className="dashboard-dialog" aria-labelledby="create-title">
        <form onSubmit={(event) => {
          event.preventDefault();
          if (!selected) return;
          dialog.current?.close();
          onCreateFromTemplate(selected.id, newName.trim() || undefined);
        }}>
          <h2 id="create-title">Novo dashboard</h2>
          {selected && selected.id !== 'blank' && (
            <div>
              <strong>{selected.name}</strong>
              <p className="muted">{selected.description}</p>
              <div className="tpl-tags-row">
                {selected.chartTags.map((tag) => <span className="tpl-tag-pill" key={tag}>{tag}</span>)}
              </div>
            </div>
          )}
          <label>Nome do dashboard (opcional)
            <input autoFocus value={newName} onChange={(e) => setNewName(e.target.value)}
              placeholder={selected?.id === 'blank' ? 'Novo Dashboard' : selected?.name} />
          </label>
          <div className="dash-list-header-actions">
            <button type="button" className="btn btn-secondary" onClick={() => dialog.current?.close()}>
              Cancelar
            </button>
            <button className="btn btn-primary" type="submit">Criar dashboard</button>
          </div>
        </form>
      </dialog>
    </div>
  );
}

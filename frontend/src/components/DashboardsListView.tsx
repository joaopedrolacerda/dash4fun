import { useState } from 'react';
import {
  Check,
  Copy,
  FolderOpen,
  LayoutDashboard,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  DASHBOARD_TEMPLATES,
  type DashboardRecord,
} from './DashboardsStore';

interface DashboardsListViewProps {
  dashboards: DashboardRecord[];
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
  onOpenDashboard,
  onCreateFromTemplate,
  onDuplicateDashboard,
  onRenameDashboard,
  onDeleteDashboard,
  onOpenChatbotCreateDash,
}: DashboardsListViewProps) {
  const [search, setSearch] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newTemplateId, setNewTemplateId] = useState('comercial');

  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const filtered = search.trim()
    ? dashboards.filter(
        (d) =>
          d.name.toLowerCase().includes(search.toLowerCase()) ||
          (d.description?.toLowerCase().includes(search.toLowerCase()) ?? false),
      )
    : dashboards;

  const handleQuickCreate = () => {
    onCreateFromTemplate(newTemplateId, newName.trim() || undefined);
    setNewName('');
    setNewTemplateId('comercial');
    setCreateOpen(false);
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
        <div>
          <h1>Meus Dashboards</h1>
          <p className="muted">
            Abra um painel existente, comece de um template pronto ou peça para o{' '}
            <button
              type="button"
              className="inline-link-btn"
              onClick={onOpenChatbotCreateDash}
            >
              Assistente montar um pra você
            </button>
            .
          </p>
        </div>

        <div className="dash-list-header-actions">
          {dashboards.length >= 4 && (
            <label className="search-input-wrap">
              <Search size={14} />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar dashboard..."
              />
            </label>
          )}
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={onOpenChatbotCreateDash}
          >
            <Sparkles size={14} /> Criar pelo Chat
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => setCreateOpen((v) => !v)}
          >
            {createOpen ? <X size={15} /> : <Plus size={15} />}
            {createOpen ? 'Fechar' : 'Novo Dashboard'}
          </button>
        </div>
      </div>

      {createOpen && (
        <div className="panel dash-quick-create">
          <div className="dash-quick-create-row">
            <input
              className="dash-quick-create-input"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleQuickCreate()}
              placeholder="Nome do novo dashboard (ex: Comercial Q1)"
              autoFocus
            />
            <button type="button" className="btn btn-primary" onClick={handleQuickCreate}>
              <Plus size={15} /> Criar e abrir
            </button>
          </div>
          <div className="dash-tpl-pill-row">
            <span className="muted">Template:</span>
            {DASHBOARD_TEMPLATES.map((tpl) => (
              <button
                key={tpl.id}
                type="button"
                className={`tpl-chip ${newTemplateId === tpl.id ? 'tpl-chip-active' : ''}`}
                onClick={() => setNewTemplateId(tpl.id)}
              >
                {tpl.name} <span className="muted">({tpl.badge})</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {filtered.length === 0 ? (
        <div className="panel empty-card">
          {search.trim()
            ? `Nenhum dashboard encontrado para "${search}".`
            : 'Você ainda não tem dashboards. Clique em "Novo Dashboard" ou escolha um template abaixo.'}
        </div>
      ) : (
        <div className="dash-list-grid">
          {filtered.map((dash) => {
            const apiCount = dash.widgets.filter(
              (w) => Boolean(w.routeId) || w.source?.kind === 'route',
            ).length;
            const manualCount = dash.widgets.length - apiCount;
            const isRenaming = renamingId === dash.id;
            const isConfirmingDelete = confirmDeleteId === dash.id;

            return (
              <article
                key={dash.id}
                className="panel dash-summary-card"
                onClick={() => {
                  if (!isRenaming && !isConfirmingDelete) onOpenDashboard(dash.id);
                }}
              >
                <div className="dash-summary-head">
                  <div className="dash-summary-icon">
                    <LayoutDashboard size={17} />
                  </div>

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
                        if (dash.widgets.length === 0) {
                          onDeleteDashboard(dash.id);
                        } else {
                          setConfirmDeleteId(isConfirmingDelete ? null : dash.id);
                          setRenamingId(null);
                        }
                      }}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>

                {isRenaming ? (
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
                ) : (
                  <h3 className="dash-summary-title">{dash.name}</h3>
                )}

                {dash.description && (
                  <p className="dash-summary-desc">{dash.description}</p>
                )}

                {isConfirmingDelete ? (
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
                ) : (
                  <>
                    <div className="dash-summary-badges">
                      <span className="badge badge-subtle">
                        {dash.widgets.length}{' '}
                        {dash.widgets.length === 1 ? 'gráfico' : 'gráficos'}
                      </span>
                      {apiCount > 0 && (
                        <span className="badge source-badge source-badge-route">
                          {apiCount} API
                        </span>
                      )}
                      {manualCount > 0 && (
                        <span className="badge source-badge source-badge-text">
                          {manualCount} manual
                        </span>
                      )}
                    </div>

                    <div className="dash-summary-footer">
                      <span className="muted">
                        Atualizado {formatUpdatedAt(dash.updatedAt)}
                      </span>
                      <span className="dash-open-cue">
                        <FolderOpen size={13} /> Abrir
                      </span>
                    </div>
                  </>
                )}
              </article>
            );
          })}
        </div>
      )}

      <section className="dash-templates-section">
        <div className="dash-templates-head">
          <h2>Começar de um template</h2>
          <span className="muted">1 clique para criar e abrir no canvas</span>
        </div>
        <div className="dash-templates-grid">
          {DASHBOARD_TEMPLATES.map((tpl) => (
            <button
              key={tpl.id}
              type="button"
              className="dash-template-card"
              onClick={() => onCreateFromTemplate(tpl.id)}
            >
              <div className="dash-template-card-head">
                <strong>{tpl.name}</strong>
                <span className="badge badge-subtle">{tpl.badge}</span>
              </div>
              <p>{tpl.description}</p>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}

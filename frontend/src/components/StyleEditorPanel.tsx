import { useEffect, useState } from 'react';
import { ArrowLeftRight, Plus, RotateCcw, Save, Trash2, X } from 'lucide-react';
import type { NumberFormatMode, StyleOverride, ThemeTokens } from '../api/types';
import {
  BUILTIN_STYLE_PRESETS,
  loadCustomStylePresets,
  saveCustomStylePresets,
  type StylePreset,
} from './StylePresetsStore';

type StyleSubTab = 'presets' | 'text' | 'geometry' | 'highlights';

interface PalettePreset {
  id: string;
  label: string;
  colors: string[];
}

const PALETTE_PRESETS: PalettePreset[] = [
  {
    id: 'default',
    label: 'Padrão',
    colors: ['#2563EB', '#10B981', '#F59E0B', '#EF4444', '#8B5CF6', '#06B6D4'],
  },
  {
    id: 'neon',
    label: 'Neon Cyber',
    colors: ['#38BDF8', '#22D3EE', '#A855F7', '#F43F5E', '#34D399', '#FACC15'],
  },
  {
    id: 'ocean',
    label: 'Ocean',
    colors: ['#0369A1', '#0284C7', '#0EA5E9', '#14B8A6', '#2DD4BF', '#67E8F9'],
  },
  {
    id: 'sunset',
    label: 'Sunset',
    colors: ['#F97316', '#FB7185', '#EC4899', '#F59E0B', '#8B5CF6', '#EF4444'],
  },
  {
    id: 'emerald',
    label: 'Emerald',
    colors: ['#059669', '#10B981', '#34D399', '#6EE7B7', '#0D9488', '#84CC16'],
  },
  {
    id: 'pastel',
    label: 'Pastel',
    colors: ['#93C5FD', '#86EFAC', '#FDE68A', '#FCA5A5', '#C4B5FD', '#F9A8D4'],
  },
  {
    id: 'mono',
    label: 'Mono',
    colors: ['#F8FAFC', '#CBD5E1', '#94A3B8', '#64748B', '#475569', '#334155'],
  },
];

const FONT_OPTIONS = [
  { label: 'Inter / Sans', value: 'Inter, system-ui, -apple-system, sans-serif' },
  { label: 'Georgia / Serif', value: 'Georgia, Cambria, Times New Roman, serif' },
  { label: 'JetBrains / Mono', value: 'JetBrains Mono, Cascadia Code, Consolas, monospace' },
  { label: 'Segoe / System', value: 'Segoe UI, Roboto, Arial, sans-serif' },
];

const POINTER_OPTIONS: { label: string; value: 'needle' | 'triangle' | 'none' }[] = [
  { label: 'Agulha moderna', value: 'needle' },
  { label: 'Seta na borda', value: 'triangle' },
  { label: 'Sem ponteiro', value: 'none' },
];

const NUMBER_FORMAT_MODES: { label: string; value: NumberFormatMode }[] = [
  { label: 'Auto', value: 'auto' },
  { label: 'R$ (BRL)', value: 'brl' },
  { label: 'US$ (USD)', value: 'usd' },
  { label: '€ (EUR)', value: 'eur' },
  { label: 'Percentual (%)', value: 'percent' },
  { label: 'Compacto (k/M)', value: 'compact' },
  { label: 'Decimal', value: 'decimal' },
];

function toHexColor(value: string | undefined, fallback: string): string {
  if (!value) return fallback;
  const trimmed = value.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) return trimmed.toUpperCase();
  if (/^#[0-9a-fA-F]{3}$/.test(trimmed)) {
    const r = trimmed[1];
    const g = trimmed[2];
    const b = trimmed[3];
    return `#${r}${r}${g}${g}${b}${b}`.toUpperCase();
  }
  return fallback;
}

function normalizeTypedHex(raw: string): string | null {
  const clean = raw.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{6}$/.test(clean)) {
    return `#${clean.toUpperCase()}`;
  }
  if (/^[0-9a-fA-F]{3}$/.test(clean)) {
    return `#${clean[0]}${clean[0]}${clean[1]}${clean[1]}${clean[2]}${clean[2]}`.toUpperCase();
  }
  return null;
}

interface HexColorInputProps {
  value: string;
  disabled?: boolean;
  onChange: (hex: string) => void;
  ariaLabel?: string;
}

function HexColorInput({ value, disabled, onChange, ariaLabel }: HexColorInputProps) {
  const [draft, setDraft] = useState(value);

  useEffect(() => {
    setDraft(value);
  }, [value]);

  const handleChange = (raw: string) => {
    setDraft(raw);
    const norm = normalizeTypedHex(raw);
    if (norm) onChange(norm);
  };

  const handleBlur = () => {
    const norm = normalizeTypedHex(draft);
    if (norm) {
      setDraft(norm);
      onChange(norm);
    } else {
      setDraft(value);
    }
  };

  return (
    <input
      type="text"
      className="hex-input"
      value={draft}
      disabled={disabled}
      maxLength={7}
      spellCheck={false}
      aria-label={ariaLabel}
      placeholder="#38BDF8"
      onChange={(e) => handleChange(e.target.value)}
      onBlur={handleBlur}
    />
  );
}

export function hasCustomStyle(style?: StyleOverride): boolean {
  if (!style) return false;
  return Boolean(
    style.background ||
      style.text_color ||
      style.muted_text_color ||
      style.grid_line_color ||
      style.axis_line_color ||
      style.font_family ||
      style.gauge_pointer ||
      (style.palette && style.palette.length > 0) ||
      style.subtitle ||
      style.title_align ||
      style.title_size !== undefined ||
      style.font_size !== undefined ||
      style.show_data_labels !== undefined ||
      style.data_label_position ||
      style.legend_position ||
      style.number_format ||
      style.bar_radius !== undefined ||
      style.bar_width !== undefined ||
      style.gradient !== undefined ||
      style.line_width !== undefined ||
      style.line_style ||
      style.smooth !== undefined ||
      style.show_symbols !== undefined ||
      style.area_opacity !== undefined ||
      style.donut_inner_radius !== undefined ||
      style.pie_pad_angle !== undefined ||
      style.pie_border_radius !== undefined ||
      style.shadow !== undefined ||
      style.grid_style ||
      style.animation !== undefined ||
      style.reference_line ||
      style.mark_avg !== undefined ||
      style.mark_minmax !== undefined ||
      (style.highlight_items && Object.keys(style.highlight_items).length > 0) ||
      style.mute_others !== undefined,
  );
}

interface StyleEditorPanelProps {
  style: StyleOverride;
  resolvedTheme?: ThemeTokens;
  itemLabels?: string[];
  chartType?: string;
  onChange: (next: StyleOverride) => void;
  onReset: () => void;
}

export function StyleEditorPanel({
  style,
  resolvedTheme,
  itemLabels = [],
  chartType,
  onChange,
  onReset,
}: StyleEditorPanelProps) {
  const [subTab, setSubTab] = useState<StyleSubTab>('presets');
  const [customPresets, setCustomPresets] = useState<StylePreset[]>(() =>
    loadCustomStylePresets(),
  );
  const [presetName, setPresetName] = useState('');
  const [refDraft, setRefDraft] = useState(
    style.reference_line ? String(style.reference_line.value) : '',
  );

  useEffect(() => {
    setRefDraft(style.reference_line ? String(style.reference_line.value) : '');
  }, [style.reference_line?.value]);

  const activePalette =
    style.palette && style.palette.length > 0
      ? style.palette
      : resolvedTheme?.palette ?? PALETTE_PRESETS[0].colors;

  const updateColor = (idx: number, hex: string) => {
    const next = [...activePalette];
    next[idx] = hex.toUpperCase();
    onChange({ ...style, palette: next });
  };

  const addColor = () => {
    const extras = ['#EC4899', '#F97316', '#14B8A6', '#84CC16', '#6366F1', '#EAB308'];
    const pick = extras[activePalette.length % extras.length];
    onChange({ ...style, palette: [...activePalette, pick] });
  };

  const removeColor = (idx: number) => {
    if (activePalette.length <= 1) return;
    onChange({ ...style, palette: activePalette.filter((_, i) => i !== idx) });
  };

  const reversePalette = () => {
    onChange({ ...style, palette: [...activePalette].reverse() });
  };

  const handleSavePreset = () => {
    const name = presetName.trim();
    if (!name || !hasCustomStyle(style)) return;
    const created: StylePreset = {
      id: `custom-${Date.now()}`,
      name,
      description: 'Preset personalizado salvo neste navegador.',
      style: structuredClone(style),
    };
    const next = [created, ...customPresets];
    setCustomPresets(next);
    saveCustomStylePresets(next);
    setPresetName('');
  };

  const handleDeletePreset = (id: string) => {
    const next = customPresets.filter((p) => p.id !== id);
    setCustomPresets(next);
    saveCustomStylePresets(next);
  };

  const applyPreset = (preset: StylePreset) => {
    onChange({
      ...structuredClone(preset.style),
      subtitle: style.subtitle,
      reference_line: style.reference_line,
      highlight_items: style.highlight_items,
      mute_others: style.mute_others,
    });
  };

  const bgValue = style.background ?? resolvedTheme?.background ?? '#0B1120';
  const isTransparent = bgValue.toLowerCase() === 'transparent';
  const bgHex = toHexColor(bgValue, '#0B1120');
  const textHex = toHexColor(style.text_color ?? resolvedTheme?.text_color, '#F1F5F9');
  const mutedHex = toHexColor(
    style.muted_text_color ?? resolvedTheme?.muted_text_color,
    '#94A3B8',
  );
  const gridHex = toHexColor(
    style.grid_line_color ?? resolvedTheme?.grid_line_color,
    '#1E293B',
  );

  const allPresets = [...customPresets, ...BUILTIN_STYLE_PRESETS];
  const nf = style.number_format ?? { mode: 'auto' as NumberFormatMode };
  const highlights = style.highlight_items ?? {};

  const isPieLike =
    chartType === 'pie' ||
    chartType === 'donut' ||
    chartType === 'semi-donut' ||
    chartType === 'rose';
  const isGaugeLike = chartType === 'gauge' || chartType === 'progress-ring';

  const setItemHighlight = (label: string, color: string) => {
    onChange({
      ...style,
      highlight_items: { ...highlights, [label]: color.toUpperCase() },
    });
  };

  const clearItemHighlight = (label: string) => {
    const next = { ...highlights };
    delete next[label];
    onChange({
      ...style,
      highlight_items: Object.keys(next).length > 0 ? next : undefined,
    });
  };

  return (
    <div className="style-panel">
      <div className="style-subtab-bar">
        <div className="segmented style-segmented">
          <button
            type="button"
            className={`seg-btn ${subTab === 'presets' ? 'seg-btn-active' : ''}`}
            onClick={() => setSubTab('presets')}
          >
            Presets &amp; Cores
          </button>
          <button
            type="button"
            className={`seg-btn ${subTab === 'text' ? 'seg-btn-active' : ''}`}
            onClick={() => setSubTab('text')}
          >
            Texto &amp; Números
          </button>
          <button
            type="button"
            className={`seg-btn ${subTab === 'geometry' ? 'seg-btn-active' : ''}`}
            onClick={() => setSubTab('geometry')}
          >
            Forma &amp; Efeitos
          </button>
          <button
            type="button"
            className={`seg-btn ${subTab === 'highlights' ? 'seg-btn-active' : ''}`}
            onClick={() => setSubTab('highlights')}
          >
            Destaques
          </button>
        </div>
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          onClick={onReset}
          disabled={!hasCustomStyle(style)}
        >
          <RotateCcw size={12} /> Resetar
        </button>
      </div>

      {subTab === 'presets' && (
        <>
          <div className="style-section">
            <span className="style-section-title">Presets de estilo completo (1 clique)</span>
            <div className="style-preset-grid">
              {allPresets.map((preset) => (
                <div key={preset.id} className="style-preset-card">
                  <button
                    type="button"
                    className="style-preset-apply"
                    onClick={() => applyPreset(preset)}
                    title={preset.description}
                  >
                    <span className="preset-dots">
                      {(preset.style.palette ?? ['#38BDF8', '#34D399', '#FBBF24'])
                        .slice(0, 4)
                        .map((c, i) => (
                          <span key={`${preset.id}-${i}`} style={{ background: c }} />
                        ))}
                    </span>
                    <strong>{preset.name}</strong>
                    <span className="style-preset-desc">{preset.description}</span>
                  </button>
                  {!preset.builtin && (
                    <button
                      type="button"
                      className="swatch-remove style-preset-del"
                      onClick={() => handleDeletePreset(preset.id)}
                      title="Excluir preset salvo"
                    >
                      <Trash2 size={12} />
                    </button>
                  )}
                </div>
              ))}
            </div>

            <div className="style-save-row">
              <input
                className="qve-title-input"
                value={presetName}
                onChange={(e) => setPresetName(e.target.value)}
                placeholder="Nome para salvar o estilo atual..."
              />
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={handleSavePreset}
                disabled={!presetName.trim() || !hasCustomStyle(style)}
              >
                <Save size={12} /> Salvar
              </button>
            </div>
          </div>

          <div className="style-section">
            <span className="style-section-title">Paletas de cores</span>
            <div className="palette-presets">
              {PALETTE_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  className="preset-btn"
                  onClick={() => onChange({ ...style, palette: [...preset.colors] })}
                >
                  <span className="preset-dots">
                    {preset.colors.slice(0, 4).map((c) => (
                      <span key={c} style={{ background: c }} />
                    ))}
                  </span>
                  <span>{preset.label}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="style-section">
            <div className="style-section-head">
              <span className="style-section-title">Cores das séries / fatias (hex)</span>
              <div className="style-inline-btns">
                <button type="button" className="btn btn-ghost btn-sm" onClick={reversePalette}>
                  <ArrowLeftRight size={12} /> Inverter
                </button>
                <button type="button" className="btn btn-secondary btn-sm" onClick={addColor}>
                  <Plus size={12} /> Cor
                </button>
              </div>
            </div>
            <div className="swatch-grid">
              {activePalette.map((color, idx) => {
                const hex = toHexColor(color, '#38BDF8');
                return (
                  <div key={idx} className="swatch-item">
                    <input
                      type="color"
                      value={hex}
                      onChange={(e) => updateColor(idx, e.target.value)}
                      aria-label={`Cor ${idx + 1}`}
                    />
                    <HexColorInput
                      value={hex}
                      ariaLabel={`Hex cor ${idx + 1}`}
                      onChange={(nextHex) => updateColor(idx, nextHex)}
                    />
                    {activePalette.length > 1 && (
                      <button
                        type="button"
                        className="swatch-remove"
                        onClick={() => removeColor(idx)}
                        title="Remover cor"
                      >
                        <X size={11} />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          <div className="style-section">
            <span className="style-section-title">Superfície &amp; Fonte</span>
            <div className="color-fields-grid">
              <div className="color-field">
                <label>Fundo</label>
                <div className="color-field-row">
                  <input
                    type="color"
                    value={bgHex}
                    onChange={(e) =>
                      onChange({ ...style, background: e.target.value.toUpperCase() })
                    }
                    disabled={isTransparent}
                  />
                  {!isTransparent && (
                    <HexColorInput
                      value={bgHex}
                      ariaLabel="Hex do fundo"
                      onChange={(nextHex) => onChange({ ...style, background: nextHex })}
                    />
                  )}
                  <button
                    type="button"
                    className={`tpl-chip ${isTransparent ? 'tpl-chip-active' : ''}`}
                    onClick={() =>
                      onChange({
                        ...style,
                        background: isTransparent ? '#0B1120' : 'transparent',
                      })
                    }
                  >
                    Transp.
                  </button>
                </div>
              </div>

              <div className="color-field">
                <label>Texto / Título</label>
                <div className="color-field-row">
                  <input
                    type="color"
                    value={textHex}
                    onChange={(e) =>
                      onChange({ ...style, text_color: e.target.value.toUpperCase() })
                    }
                  />
                  <HexColorInput
                    value={textHex}
                    ariaLabel="Hex do texto"
                    onChange={(nextHex) => onChange({ ...style, text_color: nextHex })}
                  />
                </div>
              </div>

              <div className="color-field">
                <label>Rótulos / Eixos</label>
                <div className="color-field-row">
                  <input
                    type="color"
                    value={mutedHex}
                    onChange={(e) =>
                      onChange({ ...style, muted_text_color: e.target.value.toUpperCase() })
                    }
                  />
                  <HexColorInput
                    value={mutedHex}
                    ariaLabel="Hex dos rótulos"
                    onChange={(nextHex) => onChange({ ...style, muted_text_color: nextHex })}
                  />
                </div>
              </div>

              <div className="color-field">
                <label>Linhas de grade</label>
                <div className="color-field-row">
                  <input
                    type="color"
                    value={gridHex}
                    onChange={(e) =>
                      onChange({ ...style, grid_line_color: e.target.value.toUpperCase() })
                    }
                  />
                  <HexColorInput
                    value={gridHex}
                    ariaLabel="Hex das linhas de grade"
                    onChange={(nextHex) => onChange({ ...style, grid_line_color: nextHex })}
                  />
                </div>
              </div>

              <label className="field field-wide">
                <span>Família de fonte</span>
                <select
                  value={style.font_family ?? resolvedTheme?.font_family ?? FONT_OPTIONS[0].value}
                  onChange={(e) => onChange({ ...style, font_family: e.target.value })}
                >
                  {FONT_OPTIONS.map((f) => (
                    <option key={f.label} value={f.value}>
                      {f.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </div>
        </>
      )}

      {subTab === 'text' && (
        <div className="style-section">
          <span className="style-section-title">Título &amp; Tipografia</span>
          <div className="color-fields-grid">
            <label className="field field-wide">
              <span>Subtítulo</span>
              <input
                value={style.subtitle ?? ''}
                onChange={(e) =>
                  onChange({ ...style, subtitle: e.target.value || undefined })
                }
                placeholder="Ex: Dados consolidados de 2026"
              />
            </label>

            <label className="field">
              <span>Alinhamento do título</span>
              <select
                value={style.title_align ?? 'center'}
                onChange={(e) =>
                  onChange({
                    ...style,
                    title_align: e.target.value as 'left' | 'center' | 'right',
                  })
                }
              >
                <option value="left">Esquerda</option>
                <option value="center">Centro</option>
                <option value="right">Direita</option>
              </select>
            </label>

            <label className="field">
              <span>Tamanho título ({style.title_size ?? 16}px)</span>
              <input
                type="range"
                className="style-range"
                min={12}
                max={28}
                value={style.title_size ?? 16}
                onChange={(e) => onChange({ ...style, title_size: Number(e.target.value) })}
              />
            </label>

            <label className="field field-wide">
              <span>Tamanho fonte dos eixos ({style.font_size ?? 12}px)</span>
              <input
                type="range"
                className="style-range"
                min={9}
                max={18}
                value={style.font_size ?? 12}
                onChange={(e) => onChange({ ...style, font_size: Number(e.target.value) })}
              />
            </label>
          </div>

          <span className="style-section-title step-section-divider">Rótulos &amp; Legenda</span>
          <div className="style-toggle-row">
            <label className="style-toggle">
              <input
                type="checkbox"
                checked={Boolean(style.show_data_labels)}
                onChange={(e) =>
                  onChange({ ...style, show_data_labels: e.target.checked })
                }
              />
              Mostrar valores no gráfico
            </label>
          </div>

          <div className="color-fields-grid">
            <label className="field">
              <span>Posição dos rótulos</span>
              <select
                value={style.data_label_position ?? 'top'}
                onChange={(e) =>
                  onChange({
                    ...style,
                    data_label_position: e.target.value as StyleOverride['data_label_position'],
                  })
                }
              >
                <option value="top">Topo / Direita</option>
                <option value="inside">Dentro</option>
                <option value="outside">Fora</option>
                <option value="bottom">Base</option>
              </select>
            </label>

            <label className="field">
              <span>Posição da legenda</span>
              <select
                value={style.legend_position ?? 'bottom'}
                onChange={(e) =>
                  onChange({
                    ...style,
                    legend_position: e.target.value as StyleOverride['legend_position'],
                  })
                }
              >
                <option value="bottom">Rodapé</option>
                <option value="top">Topo</option>
                <option value="left">Esquerda</option>
                <option value="right">Direita</option>
                <option value="none">Oculta</option>
              </select>
            </label>
          </div>

          <span className="style-section-title step-section-divider">Formatação numérica</span>
          <div className="color-fields-grid">
            <label className="field">
              <span>Formato</span>
              <select
                value={nf.mode}
                onChange={(e) => {
                  const mode = e.target.value as NumberFormatMode;
                  onChange({
                    ...style,
                    number_format: { ...nf, mode, locale: nf.locale ?? 'pt-BR' },
                  });
                }}
              >
                {NUMBER_FORMAT_MODES.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="field">
              <span>Casas decimais</span>
              <select
                value={nf.decimals === undefined ? '' : String(nf.decimals)}
                onChange={(e) =>
                  onChange({
                    ...style,
                    number_format: {
                      ...nf,
                      mode: nf.mode || 'auto',
                      decimals: e.target.value === '' ? undefined : Number(e.target.value),
                    },
                  })
                }
              >
                <option value="">Automático</option>
                <option value="0">0</option>
                <option value="1">1</option>
                <option value="2">2</option>
                <option value="3">3</option>
                <option value="4">4</option>
              </select>
            </label>

            <label className="field">
              <span>Prefixo</span>
              <input
                value={nf.prefix ?? ''}
                placeholder="Ex: ~ "
                onChange={(e) =>
                  onChange({
                    ...style,
                    number_format: {
                      ...nf,
                      mode: nf.mode || 'auto',
                      prefix: e.target.value || undefined,
                    },
                  })
                }
              />
            </label>

            <label className="field">
              <span>Sufixo</span>
              <input
                value={nf.suffix ?? ''}
                placeholder="Ex:  unid."
                onChange={(e) =>
                  onChange({
                    ...style,
                    number_format: {
                      ...nf,
                      mode: nf.mode || 'auto',
                      suffix: e.target.value || undefined,
                    },
                  })
                }
              />
            </label>
          </div>
        </div>
      )}

      {subTab === 'geometry' && (
        <div className="style-section">
          <span className="style-section-title">Efeitos globais</span>
          <div className="style-toggle-row">
            <label className="style-toggle">
              <input
                type="checkbox"
                checked={Boolean(style.gradient)}
                onChange={(e) => onChange({ ...style, gradient: e.target.checked })}
              />
              Gradiente
            </label>
            <label className="style-toggle">
              <input
                type="checkbox"
                checked={Boolean(style.shadow)}
                onChange={(e) => onChange({ ...style, shadow: e.target.checked })}
              />
              Sombra / Glow
            </label>
            <label className="style-toggle">
              <input
                type="checkbox"
                checked={style.animation !== false}
                onChange={(e) => onChange({ ...style, animation: e.target.checked })}
              />
              Animação
            </label>
          </div>

          <div className="color-fields-grid">
            <label className="field">
              <span>Estilo da grade</span>
              <select
                value={style.grid_style ?? 'solid'}
                onChange={(e) =>
                  onChange({
                    ...style,
                    grid_style: e.target.value as StyleOverride['grid_style'],
                  })
                }
              >
                <option value="solid">Sólida</option>
                <option value="dashed">Tracejada</option>
                <option value="dotted">Pontilhada</option>
                <option value="none">Oculta</option>
              </select>
            </label>

            {(isGaugeLike || !chartType) && (
              <label className="field">
                <span>Ponteiro (Velocímetro)</span>
                <select
                  value={style.gauge_pointer ?? resolvedTheme?.gauge_pointer ?? 'needle'}
                  onChange={(e) =>
                    onChange({
                      ...style,
                      gauge_pointer: e.target.value as 'needle' | 'triangle' | 'none',
                    })
                  }
                >
                  {POINTER_OPTIONS.map((p) => (
                    <option key={p.value} value={p.value}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>

          <span className="style-section-title step-section-divider">Barras</span>
          <div className="color-fields-grid">
            <label className="field">
              <span>Cantos arredondados ({style.bar_radius ?? 0}px)</span>
              <input
                type="range"
                className="style-range"
                min={0}
                max={24}
                value={style.bar_radius ?? 0}
                onChange={(e) => onChange({ ...style, bar_radius: Number(e.target.value) })}
              />
            </label>

            <label className="field">
              <span>Largura máxima ({style.bar_width ?? 42}px)</span>
              <input
                type="range"
                className="style-range"
                min={10}
                max={90}
                value={style.bar_width ?? 42}
                onChange={(e) => onChange({ ...style, bar_width: Number(e.target.value) })}
              />
            </label>
          </div>

          <span className="style-section-title step-section-divider">Linhas &amp; Área</span>
          <div className="color-fields-grid">
            <label className="field">
              <span>Espessura ({style.line_width ?? 2}px)</span>
              <input
                type="range"
                className="style-range"
                min={1}
                max={8}
                value={style.line_width ?? 2}
                onChange={(e) => onChange({ ...style, line_width: Number(e.target.value) })}
              />
            </label>

            <label className="field">
              <span>Estilo da linha</span>
              <select
                value={style.line_style ?? 'solid'}
                onChange={(e) =>
                  onChange({
                    ...style,
                    line_style: e.target.value as 'solid' | 'dashed' | 'dotted',
                  })
                }
              >
                <option value="solid">Sólida</option>
                <option value="dashed">Tracejada</option>
                <option value="dotted">Pontilhada</option>
              </select>
            </label>

            <label className="field field-wide">
              <span>
                Opacidade da área ({Math.round((style.area_opacity ?? 0) * 100)}%)
              </span>
              <input
                type="range"
                className="style-range"
                min={0}
                max={100}
                value={Math.round((style.area_opacity ?? 0) * 100)}
                onChange={(e) => {
                  const pct = Number(e.target.value);
                  onChange({
                    ...style,
                    area_opacity: pct === 0 ? undefined : Number((pct / 100).toFixed(2)),
                  });
                }}
              />
            </label>
          </div>
          <div className="style-toggle-row">
            <label className="style-toggle">
              <input
                type="checkbox"
                checked={Boolean(style.smooth)}
                onChange={(e) => onChange({ ...style, smooth: e.target.checked })}
              />
              Curva suave (smooth)
            </label>
            <label className="style-toggle">
              <input
                type="checkbox"
                checked={style.show_symbols !== false}
                onChange={(e) => onChange({ ...style, show_symbols: e.target.checked })}
              />
              Mostrar pontos
            </label>
          </div>

          {(isPieLike || !chartType) && (
            <>
              <span className="style-section-title step-section-divider">Pizza / Rosca</span>
              <div className="color-fields-grid">
                <label className="field">
                  <span>Furo interno ({style.donut_inner_radius ?? 44}%)</span>
                  <input
                    type="range"
                    className="style-range"
                    min={0}
                    max={75}
                    value={style.donut_inner_radius ?? 44}
                    onChange={(e) =>
                      onChange({ ...style, donut_inner_radius: Number(e.target.value) })
                    }
                  />
                </label>

                <label className="field">
                  <span>Espaço fatias ({style.pie_pad_angle ?? 0}°)</span>
                  <input
                    type="range"
                    className="style-range"
                    min={0}
                    max={10}
                    value={style.pie_pad_angle ?? 0}
                    onChange={(e) =>
                      onChange({ ...style, pie_pad_angle: Number(e.target.value) })
                    }
                  />
                </label>

                <label className="field field-wide">
                  <span>Cantos fatias ({style.pie_border_radius ?? 6}px)</span>
                  <input
                    type="range"
                    className="style-range"
                    min={0}
                    max={20}
                    value={style.pie_border_radius ?? 6}
                    onChange={(e) =>
                      onChange({ ...style, pie_border_radius: Number(e.target.value) })
                    }
                  />
                </label>
              </div>
            </>
          )}
        </div>
      )}

      {subTab === 'highlights' && (
        <div className="style-section">
          <span className="style-section-title">Marcações automáticas</span>
          <div className="style-toggle-row">
            <label className="style-toggle">
              <input
                type="checkbox"
                checked={Boolean(style.mark_avg)}
                onChange={(e) => onChange({ ...style, mark_avg: e.target.checked })}
              />
              Linha de média
            </label>
            <label className="style-toggle">
              <input
                type="checkbox"
                checked={Boolean(style.mark_minmax)}
                onChange={(e) => onChange({ ...style, mark_minmax: e.target.checked })}
              />
              Marcadores Máx / Mín
            </label>
          </div>

          <span className="style-section-title step-section-divider">
            Linha de meta / referência
          </span>
          <div className="color-fields-grid">
            <label className="field">
              <span>Valor da meta</span>
              <input
                type="number"
                value={refDraft}
                placeholder="Ex: 50"
                onChange={(e) => {
                  const raw = e.target.value;
                  setRefDraft(raw);
                  if (!raw.trim()) {
                    onChange({ ...style, reference_line: undefined });
                    return;
                  }
                  const num = Number(raw);
                  if (Number.isFinite(num)) {
                    onChange({
                      ...style,
                      reference_line: {
                        value: num,
                        label: style.reference_line?.label,
                        color: style.reference_line?.color ?? '#EF4444',
                      },
                    });
                  }
                }}
              />
            </label>

            <label className="field">
              <span>Rótulo</span>
              <input
                value={style.reference_line?.label ?? ''}
                disabled={!style.reference_line}
                placeholder="Ex: Meta"
                onChange={(e) => {
                  if (!style.reference_line) return;
                  onChange({
                    ...style,
                    reference_line: {
                      ...style.reference_line,
                      label: e.target.value || undefined,
                    },
                  });
                }}
              />
            </label>

            <div className="color-field field-wide">
              <label>Cor da linha de meta</label>
              <div className="color-field-row">
                <input
                  type="color"
                  disabled={!style.reference_line}
                  value={toHexColor(style.reference_line?.color, '#EF4444')}
                  onChange={(e) => {
                    if (!style.reference_line) return;
                    onChange({
                      ...style,
                      reference_line: {
                        ...style.reference_line,
                        color: e.target.value.toUpperCase(),
                      },
                    });
                  }}
                />
                <HexColorInput
                  disabled={!style.reference_line}
                  value={toHexColor(style.reference_line?.color, '#EF4444')}
                  ariaLabel="Hex da linha de meta"
                  onChange={(hex) => {
                    if (!style.reference_line) return;
                    onChange({
                      ...style,
                      reference_line: { ...style.reference_line, color: hex },
                    });
                  }}
                />
                {style.reference_line && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => onChange({ ...style, reference_line: undefined })}
                  >
                    <X size={12} /> Remover
                  </button>
                )}
              </div>
            </div>
          </div>

          <span className="style-section-title step-section-divider">
            Destaque por item
          </span>
          <div className="style-toggle-row">
            <label className="style-toggle">
              <input
                type="checkbox"
                checked={Boolean(style.mute_others)}
                onChange={(e) => onChange({ ...style, mute_others: e.target.checked })}
              />
              Esmaecer demais itens não destacados
            </label>
          </div>

          {itemLabels.length === 0 ? (
            <p className="muted">
              Disponível para gráficos de série (barras, linhas, pizza, rosca, funil).
            </p>
          ) : (
            <div className="highlight-list">
              {itemLabels.map((lbl, idx) => {
                const picked = highlights[lbl];
                const previewHex = toHexColor(
                  picked ?? activePalette[idx % activePalette.length],
                  '#10B981',
                );
                return (
                  <div key={lbl} className="highlight-row">
                    <span className="highlight-label" title={lbl}>
                      {lbl}
                    </span>
                    <div className="color-field-row">
                      <input
                        type="color"
                        value={previewHex}
                        onChange={(e) => setItemHighlight(lbl, e.target.value)}
                        aria-label={`Cor destaque ${lbl}`}
                      />
                      <HexColorInput
                        value={previewHex}
                        ariaLabel={`Hex destaque ${lbl}`}
                        onChange={(hex) => setItemHighlight(lbl, hex)}
                      />
                      {picked ? (
                        <button
                          type="button"
                          className="swatch-remove"
                          onClick={() => clearItemHighlight(lbl)}
                          title="Remover destaque"
                        >
                          <X size={12} />
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => setItemHighlight(lbl, '#10B981')}
                        >
                          Destacar
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

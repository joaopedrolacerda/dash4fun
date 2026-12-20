import type { StyleOverride } from '../api/types';

export interface StylePreset {
  id: string;
  name: string;
  description: string;
  builtin?: boolean;
  style: StyleOverride;
}

const PRESETS_STORAGE_KEY = 't2c_style_presets_v1';

export const BUILTIN_STYLE_PRESETS: StylePreset[] = [
  {
    id: 'executivo-clean',
    name: 'Executivo Clean',
    description: 'Azul sóbrio, cantos suaves, grade tracejada e valores visíveis.',
    builtin: true,
    style: {
      background: '#0F172A',
      text_color: '#F1F5F9',
      muted_text_color: '#94A3B8',
      grid_line_color: '#1E293B',
      palette: ['#2563EB', '#0EA5E9', '#14B8A6', '#64748B', '#F59E0B', '#38BDF8'],
      font_family: 'Inter, system-ui, -apple-system, sans-serif',
      title_align: 'left',
      show_data_labels: true,
      legend_position: 'bottom',
      bar_radius: 8,
      gradient: true,
      grid_style: 'dashed',
      shadow: false,
      smooth: true,
      line_width: 3,
      pie_border_radius: 6,
      pie_pad_angle: 2,
    },
  },
  {
    id: 'glass-neon',
    name: 'Glass Neon',
    description: 'Fundo profundo com gradiente vibrante, brilho sutil e curvas suaves.',
    builtin: true,
    style: {
      background: '#070B14',
      text_color: '#F8FAFC',
      muted_text_color: '#94A3B8',
      grid_line_color: '#1E293B',
      palette: ['#38BDF8', '#A855F7', '#22D3EE', '#F43F5E', '#34D399', '#FACC15'],
      font_family: 'Inter, system-ui, -apple-system, sans-serif',
      title_align: 'center',
      show_data_labels: true,
      legend_position: 'top',
      bar_radius: 12,
      gradient: true,
      shadow: true,
      grid_style: 'dotted',
      smooth: true,
      line_width: 3,
      area_opacity: 0.35,
      pie_border_radius: 8,
      pie_pad_angle: 3,
    },
  },
  {
    id: 'minimal-editorial',
    name: 'Minimal Editorial',
    description: 'Tipografia serifada clara, sem grade, visual limpo de relatório.',
    builtin: true,
    style: {
      background: '#FFFFFF',
      text_color: '#111827',
      muted_text_color: '#6B7280',
      grid_line_color: '#E5E7EB',
      palette: ['#111827', '#2563EB', '#6B7280', '#9CA3AF', '#D97706', '#374151'],
      font_family: 'Georgia, Cambria, Times New Roman, serif',
      title_align: 'left',
      show_data_labels: true,
      legend_position: 'bottom',
      bar_radius: 2,
      gradient: false,
      shadow: false,
      grid_style: 'none',
      smooth: false,
      line_width: 2,
    },
  },
  {
    id: 'apresentacao-claro',
    name: 'Apresentação Claro',
    description: 'Fundo claro para slides, títulos maiores e destaque de leitura.',
    builtin: true,
    style: {
      background: '#F8FAFC',
      text_color: '#0F172A',
      muted_text_color: '#475569',
      grid_line_color: '#CBD5E1',
      palette: ['#0284C7', '#10B981', '#F97316', '#8B5CF6', '#EC4899', '#EAB308'],
      font_family: 'Segoe UI, Roboto, Arial, sans-serif',
      title_align: 'center',
      title_size: 20,
      font_size: 13,
      show_data_labels: true,
      legend_position: 'bottom',
      bar_radius: 10,
      gradient: true,
      shadow: true,
      grid_style: 'dashed',
      smooth: true,
      line_width: 3,
      pie_border_radius: 6,
      pie_pad_angle: 2,
    },
  },
  {
    id: 'alto-contraste',
    name: 'Alto Contraste',
    description: 'Preto absoluto com cores de alto contraste e rótulos reforçados.',
    builtin: true,
    style: {
      background: '#000000',
      text_color: '#FFFFFF',
      muted_text_color: '#E2E8F0',
      grid_line_color: '#334155',
      palette: ['#FACC15', '#38BDF8', '#4ADE80', '#FB7185', '#FFFFFF', '#FB923C'],
      font_family: 'JetBrains Mono, Cascadia Code, Consolas, monospace',
      title_align: 'left',
      title_size: 18,
      font_size: 12,
      show_data_labels: true,
      legend_position: 'top',
      bar_radius: 0,
      gradient: false,
      shadow: false,
      grid_style: 'solid',
      smooth: false,
      line_width: 3,
      show_symbols: true,
    },
  },
];

export function loadCustomStylePresets(): StylePreset[] {
  try {
    const raw = localStorage.getItem(PRESETS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (p): p is StylePreset =>
        Boolean(p) &&
        typeof p === 'object' &&
        typeof (p as StylePreset).id === 'string' &&
        typeof (p as StylePreset).name === 'string' &&
        Boolean((p as StylePreset).style),
    );
  } catch {
    return [];
  }
}

export function saveCustomStylePresets(presets: StylePreset[]): void {
  try {
    localStorage.setItem(PRESETS_STORAGE_KEY, JSON.stringify(presets));
  } catch {
    // ignore storage quota errors
  }
}

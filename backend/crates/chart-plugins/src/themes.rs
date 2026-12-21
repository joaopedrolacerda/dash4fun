use chart_core::{ThemePlugin, ThemeTokens};

pub struct StaticTheme {
    id: &'static str,
    name: &'static str,
    tokens: ThemeTokens,
}

impl ThemePlugin for StaticTheme {
    fn id(&self) -> &str {
        self.id
    }

    fn name(&self) -> &str {
        self.name
    }

    fn tokens(&self) -> &ThemeTokens {
        &self.tokens
    }
}

pub fn builtin_themes() -> Vec<StaticTheme> {
    vec![
        StaticTheme {
            id: "default",
            name: "Padrão (Vibrant Clean)",
            tokens: ThemeTokens {
                background: "#FFFFFF".into(),
                text_color: "#1E293B".into(),
                muted_text_color: "#64748B".into(),
                grid_line_color: "#E2E8F0".into(),
                axis_line_color: "#CBD5E1".into(),
                tooltip_background: "#0F172A".into(),
                tooltip_border: "#334155".into(),
                palette: vec![
                    "#2563EB".into(),
                    "#10B981".into(),
                    "#F59E0B".into(),
                    "#EF4444".into(),
                    "#8B5CF6".into(),
                    "#06B6D4".into(),
                    "#EC4899".into(),
                    "#84CC16".into(),
                ],
                font_family: "Inter, system-ui, -apple-system, sans-serif".into(),
                gauge_pointer: None,
            },
        },
        StaticTheme {
            id: "corporate",
            name: "Corporativo (Executive Blue)",
            tokens: ThemeTokens {
                background: "#F8FAFC".into(),
                text_color: "#0F172A".into(),
                muted_text_color: "#475569".into(),
                grid_line_color: "#E2E8F0".into(),
                axis_line_color: "#94A3B8".into(),
                tooltip_background: "#0F172A".into(),
                tooltip_border: "#1E3A8A".into(),
                palette: vec![
                    "#1E3A8A".into(),
                    "#0284C7".into(),
                    "#0F766E".into(),
                    "#475569".into(),
                    "#D97706".into(),
                    "#334155".into(),
                    "#64748B".into(),
                ],
                font_family: "Inter, Segoe UI, Arial, sans-serif".into(),
                gauge_pointer: None,
            },
        },
        StaticTheme {
            id: "dark",
            name: "Dark Studio",
            tokens: ThemeTokens {
                background: "#0B1120".into(),
                text_color: "#F1F5F9".into(),
                muted_text_color: "#94A3B8".into(),
                grid_line_color: "#1E293B".into(),
                axis_line_color: "#334155".into(),
                tooltip_background: "#1E293B".into(),
                tooltip_border: "#475569".into(),
                palette: vec![
                    "#38BDF8".into(),
                    "#34D399".into(),
                    "#FBBF24".into(),
                    "#FB7185".into(),
                    "#A78BFA".into(),
                    "#22D3EE".into(),
                    "#F472B6".into(),
                    "#A3E635".into(),
                ],
                font_family: "Inter, system-ui, -apple-system, sans-serif".into(),
                gauge_pointer: None,
            },
        },
        StaticTheme {
            id: "minimal-print",
            name: "Minimal Print (P&B Editorial)",
            tokens: ThemeTokens {
                background: "#FFFFFF".into(),
                text_color: "#111827".into(),
                muted_text_color: "#6B7280".into(),
                grid_line_color: "#E5E7EB".into(),
                axis_line_color: "#111827".into(),
                tooltip_background: "#111827".into(),
                tooltip_border: "#374151".into(),
                palette: vec![
                    "#111827".into(),
                    "#4B5563".into(),
                    "#6B7280".into(),
                    "#9CA3AF".into(),
                    "#2563EB".into(),
                    "#D1D5DB".into(),
                ],
                font_family: "Georgia, Cambria, Times New Roman, serif".into(),
                gauge_pointer: None,
            },
        },
        StaticTheme {
            id: "dracula",
            name: "Dracula",
            tokens: ThemeTokens {
                background: "#282A36".into(),
                text_color: "#F8F8F2".into(),
                muted_text_color: "#A6B2D6".into(),
                grid_line_color: "#44475A".into(),
                axis_line_color: "#6272A4".into(),
                tooltip_background: "#21222C".into(),
                tooltip_border: "#6272A4".into(),
                palette: vec![
                    "#BD93F9".into(),
                    "#50FA7B".into(),
                    "#FF79C6".into(),
                    "#8BE9FD".into(),
                    "#FFB86C".into(),
                    "#F1FA8C".into(),
                    "#FF5555".into(),
                    "#6272A4".into(),
                ],
                font_family: "Inter, system-ui, -apple-system, sans-serif".into(),
                gauge_pointer: None,
            },
        },
    ]
}

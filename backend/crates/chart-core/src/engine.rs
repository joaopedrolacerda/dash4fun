use std::collections::HashMap;

use crate::error::CoreError;
use crate::inference::recommend_charts;
use crate::lexer::prepare_context;
use crate::parsers::{builtin_parsers, run_pipeline};
use crate::shapes::CanonicalData;
use crate::spec::{
    ChartBuildInput, ChartMetadata, ChartSpec, GenerateOptions, ParseDiagnostics, StyleOverride,
    ThemeTokens,
};
use crate::traits::{ChartPlugin, ParserPlugin, ThemePlugin};
use crate::transform::{
    aggregate_top_n, apply_transform_steps, downsample_series, sort_series,
};

/// Limite padrão de pontos por série antes de acionar LTTB automaticamente.
pub const DEFAULT_MAX_POINTS: usize = 2000;

/// Motor central plugável: gerencia registros de parsers, gráficos e temas.
pub struct ChartEngine {
    parsers: Vec<Box<dyn ParserPlugin>>,
    charts: Vec<Box<dyn ChartPlugin>>,
    chart_index: HashMap<String, usize>,
    themes: Vec<Box<dyn ThemePlugin>>,
    theme_index: HashMap<String, usize>,
    default_theme_id: String,
}

impl Default for ChartEngine {
    fn default() -> Self {
        Self::new()
    }
}

impl ChartEngine {
    /// Cria um motor vazio com os 7 parsers determinísticos oficiais já registrados.
    pub fn new() -> Self {
        Self {
            parsers: builtin_parsers(),
            charts: Vec::new(),
            chart_index: HashMap::new(),
            themes: Vec::new(),
            theme_index: HashMap::new(),
            default_theme_id: "default".to_string(),
        }
    }

    /// Registra ou substitui um `ParserPlugin`.
    pub fn use_parser(&mut self, parser: impl ParserPlugin + 'static) -> &mut Self {
        self.parsers.retain(|p| p.id() != parser.id());
        self.parsers.push(Box::new(parser));
        self
    }

    /// Registra ou substitui um `ChartPlugin`.
    pub fn use_chart(&mut self, chart: impl ChartPlugin + 'static) -> &mut Self {
        let id = chart.id().to_string();
        if let Some(&idx) = self.chart_index.get(&id) {
            self.charts[idx] = Box::new(chart);
        } else {
            let idx = self.charts.len();
            self.charts.push(Box::new(chart));
            self.chart_index.insert(id, idx);
        }
        self
    }

    /// Registra ou substitui um `ThemePlugin`.
    pub fn use_theme(&mut self, theme: impl ThemePlugin + 'static) -> &mut Self {
        let id = theme.id().to_string();
        if let Some(&idx) = self.theme_index.get(&id) {
            self.themes[idx] = Box::new(theme);
        } else {
            let idx = self.themes.len();
            self.themes.push(Box::new(theme));
            self.theme_index.insert(id, idx);
        }
        self
    }

    pub fn set_default_theme(&mut self, theme_id: impl Into<String>) -> &mut Self {
        self.default_theme_id = theme_id.into();
        self
    }

    pub fn list_charts(&self) -> Vec<&ChartMetadata> {
        self.charts.iter().map(|c| c.meta()).collect()
    }

    pub fn list_themes(&self) -> Vec<(&str, &str)> {
        self.themes.iter().map(|t| (t.id(), t.name())).collect()
    }

    pub fn list_parsers(&self) -> Vec<&str> {
        self.parsers.iter().map(|p| p.id()).collect()
    }

    /// Pipeline completo: Texto → Lexer → ParserPipeline → Transformações (LTTB/Top-N) → Inferência → `ChartSpec`.
    pub fn generate_from_text(
        &self,
        text: &str,
        options: &GenerateOptions,
    ) -> Result<ChartSpec, CoreError> {
        let ctx = prepare_context(text);
        let parsed = run_pipeline(&self.parsers, &ctx).ok_or(CoreError::ParseFailed)?;

        let merged_style = merge_style_overrides(ctx.style_hint.as_ref(), options.style.as_ref());
        let mut merged_transforms = ctx.transform_hints;
        merged_transforms.extend(options.transforms.clone());
        let effective_options = GenerateOptions {
            auto_compatible: options.auto_compatible,
            chart_type: options.chart_type.clone().or(ctx.chart_hint),
            theme: options.theme.clone().or(ctx.theme_hint),
            title: options.title.clone().or(parsed.title).or(ctx.title),
            unit: options.unit.clone().or(ctx.unit_hint),
            max_points: options.max_points.or(ctx.max_points_hint),
            top_n: options.top_n.or(ctx.top_n_hint),
            sort_order: options.sort_order.or(ctx.sort_hint),
            style: merged_style,
            transforms: merged_transforms,
        };

        self.build_spec(
            parsed.data,
            &parsed.parser_id,
            parsed.warnings,
            parsed.tokens,
            &effective_options,
        )
    }

    /// Interpreta múltiplos blocos separados por linhas `---` para montar um dashboard inteiro.
    pub fn generate_dashboard_from_text(
        &self,
        text: &str,
        options: &GenerateOptions,
    ) -> Result<Vec<ChartSpec>, CoreError> {
        let mut specs = Vec::new();
        let mut current = Vec::new();

        for raw_line in text.lines() {
            if raw_line.trim() == "---" {
                let block = current.join("\n");
                current.clear();
                if !block.trim().is_empty() {
                    specs.push(self.generate_from_text(&block, options)?);
                }
            } else {
                current.push(raw_line);
            }
        }

        let tail = current.join("\n");
        if !tail.trim().is_empty() {
            specs.push(self.generate_from_text(&tail, options)?);
        }

        if specs.is_empty() {
            return Err(CoreError::ParseFailed);
        }

        Ok(specs)
    }

    /// Pipeline direto para conectores estruturados (GCP BigQuery, Cloud SQL, HTTP API, MCP).
    pub fn generate_from_data(
        &self,
        data: CanonicalData,
        source_id: &str,
        options: &GenerateOptions,
    ) -> Result<ChartSpec, CoreError> {
        self.build_spec(data, source_id, Vec::new(), Vec::new(), options)
    }

    fn build_spec(
        &self,
        mut data: CanonicalData,
        parser_id: &str,
        mut warnings: Vec<String>,
        tokens: Vec<crate::spec::TokenSpan>,
        options: &GenerateOptions,
    ) -> Result<ChartSpec, CoreError> {
        let original_points = data.point_count();
        let max_points = options.max_points.unwrap_or(DEFAULT_MAX_POINTS);
        let mut downsampled = false;
        let mut original_total = None;

        // Pipeline de Tratamento -> Ordenação -> Top-N opcional -> downsampling LTTB automático
        if let CanonicalData::Series(ref mut series_data) = data {
            if let Some(unit) = &options.unit {
                series_data.unit = Some(unit.clone());
            }
            if !options.transforms.is_empty() {
                *series_data = apply_transform_steps(series_data, &options.transforms);
            }
            if let Some(order) = options.sort_order {
                *series_data = sort_series(series_data, order);
            }
            if let Some(top_n) = options.top_n {
                if top_n > 0 && series_data.labels.len() > top_n {
                    *series_data = aggregate_top_n(series_data, top_n);
                }
            }
            if series_data.labels.len() > max_points {
                if let [measure] = series_data.series.as_slice() {
                    original_total = Some(measure.values.iter().flatten().sum());
                }
                let (reduced, did_downsample) = downsample_series(series_data, max_points);
                if did_downsample {
                    *series_data = reduced;
                    downsampled = true;
                    warnings.push(format!(
                        "Downsampling LTTB aplicado: {} pontos originais reduzidos para {}.",
                        original_points,
                        series_data.series.iter().map(|s| s.values.len()).sum::<usize>()
                    ));
                }
            }
        }

        let rendered_points = data.point_count();
        let recommendations =
            recommend_charts(&data, &self.charts, options.chart_type.as_deref());
        let compatible_charts: Vec<String> = recommendations
            .iter()
            .map(|r| r.chart_id.clone())
            .collect();

        // Seleciona o gráfico solicitado (validando compatibilidade) ou o melhor inferido
        let requested = options.chart_type.as_deref();
        if let Some(id) = requested {
            if !self.chart_index.contains_key(id) {
                return Err(CoreError::UnknownChartType(id.to_string()));
            }
        }
        let selected_id = match requested {
            Some(id) if compatible_charts.iter().any(|c| c == id) => id.to_string(),
            _ => {
                let best = compatible_charts.first()
                    .filter(|_| requested.is_none() || options.auto_compatible)
                    .ok_or_else(|| CoreError::IncompatibleChart {
                        chart_id: requested.unwrap_or("auto").to_string(),
                        shape: data.kind().as_str().to_string(),
                    })?;
                if let Some(id) = requested {
                    warnings.push(format!(
                        "O gráfico '{id}' é incompatível com estes dados. Selecionado '{best}'."
                    ));
                }
                best.clone()
            }
        };

        let chart_plugin = &self.charts[self.chart_index[&selected_id]];

        let theme_id = options
            .theme
            .as_deref()
            .unwrap_or(&self.default_theme_id);
        let theme_idx = self
            .theme_index
            .get(theme_id)
            .or_else(|| self.theme_index.get(&self.default_theme_id))
            .ok_or_else(|| CoreError::UnknownTheme(theme_id.to_string()))?;
        let base_theme = self.themes[*theme_idx].as_ref();
        let mut resolved_tokens = base_theme.tokens().clone();
        if let Some(style) = &options.style {
            style.apply_to(&mut resolved_tokens);
        }
        let merged_theme = MergedTheme {
            id: base_theme.id().to_string(),
            name: base_theme.name().to_string(),
            tokens: resolved_tokens.clone(),
        };

        let mut option = chart_plugin.build_option(
            &ChartBuildInput {
                title: options.title.as_deref(),
                data: &data,
                original_total,
            },
            &merged_theme,
        )?;

        if let Some(style) = &options.style {
            crate::style::apply_style_to_option(
                &mut option,
                style,
                &resolved_tokens,
                &data,
                &selected_id,
            );
        }

        Ok(ChartSpec {
            chart_type: selected_id,
            chart_name: chart_plugin.meta().name.clone(),
            theme: merged_theme.id,
            title: options.title.clone(),
            diagnostics: ParseDiagnostics {
                parser_id: parser_id.to_string(),
                detected_shape: data.kind(),
                detected_matrix_kind: data.matrix_kind(),
                original_points,
                rendered_points,
                downsampled,
                warnings,
                tokens,
            },
            data,
            option,
            recommendations,
            compatible_charts,
            resolved_theme: Some(resolved_tokens),
            applied_style: options.style.clone(),
        })
    }
}

struct MergedTheme {
    id: String,
    name: String,
    tokens: ThemeTokens,
}

impl ThemePlugin for MergedTheme {
    fn id(&self) -> &str {
        &self.id
    }

    fn name(&self) -> &str {
        &self.name
    }

    fn tokens(&self) -> &ThemeTokens {
        &self.tokens
    }
}

fn merge_style_overrides(
    base: Option<&StyleOverride>,
    override_style: Option<&StyleOverride>,
) -> Option<StyleOverride> {
    match (base, override_style) {
        (None, None) => None,
        (Some(b), None) => Some(b.clone()),
        (None, Some(o)) => Some(o.clone()),
        (Some(b), Some(o)) => {
            let merged_highlights = match (&b.highlight_items, &o.highlight_items) {
                (None, None) => None,
                (Some(bm), None) => Some(bm.clone()),
                (None, Some(om)) => Some(om.clone()),
                (Some(bm), Some(om)) => {
                    let mut m = bm.clone();
                    for (k, v) in om {
                        m.insert(k.clone(), v.clone());
                    }
                    Some(m)
                }
            };
            Some(StyleOverride {
                background: o.background.clone().or_else(|| b.background.clone()),
                text_color: o.text_color.clone().or_else(|| b.text_color.clone()),
                muted_text_color: o.muted_text_color.clone().or_else(|| b.muted_text_color.clone()),
                grid_line_color: o.grid_line_color.clone().or_else(|| b.grid_line_color.clone()),
                axis_line_color: o.axis_line_color.clone().or_else(|| b.axis_line_color.clone()),
                palette: o.palette.clone().or_else(|| b.palette.clone()),
                font_family: o.font_family.clone().or_else(|| b.font_family.clone()),
                gauge_pointer: o.gauge_pointer.clone().or_else(|| b.gauge_pointer.clone()),
                subtitle: o.subtitle.clone().or_else(|| b.subtitle.clone()),
                title_align: o.title_align.clone().or_else(|| b.title_align.clone()),
                title_size: o.title_size.or(b.title_size),
                font_size: o.font_size.or(b.font_size),
                show_data_labels: o.show_data_labels.or(b.show_data_labels),
                data_label_position: o.data_label_position.clone().or_else(|| b.data_label_position.clone()),
                legend_position: o.legend_position.clone().or_else(|| b.legend_position.clone()),
                number_format: o.number_format.clone().or_else(|| b.number_format.clone()),
                bar_radius: o.bar_radius.or(b.bar_radius),
                bar_width: o.bar_width.or(b.bar_width),
                gradient: o.gradient.or(b.gradient),
                line_width: o.line_width.or(b.line_width),
                line_style: o.line_style.clone().or_else(|| b.line_style.clone()),
                smooth: o.smooth.or(b.smooth),
                show_symbols: o.show_symbols.or(b.show_symbols),
                area_opacity: o.area_opacity.or(b.area_opacity),
                donut_inner_radius: o.donut_inner_radius.or(b.donut_inner_radius),
                pie_pad_angle: o.pie_pad_angle.or(b.pie_pad_angle),
                pie_border_radius: o.pie_border_radius.or(b.pie_border_radius),
                shadow: o.shadow.or(b.shadow),
                grid_style: o.grid_style.clone().or_else(|| b.grid_style.clone()),
                animation: o.animation.or(b.animation),
                reference_line: o.reference_line.clone().or_else(|| b.reference_line.clone()),
                mark_avg: o.mark_avg.or(b.mark_avg),
                mark_minmax: o.mark_minmax.or(b.mark_minmax),
                highlight_items: merged_highlights,
                mute_others: o.mute_others.or(b.mute_others),
            })
        }
    }
}

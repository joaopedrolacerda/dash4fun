use std::collections::HashMap;

use serde_json::{json, Map, Value};

use crate::shapes::CanonicalData;
use crate::spec::{NumberFormatConfig, StyleOverride, ThemeTokens};

/// Converte hex `#RGB` ou `#RRGGBB` para `(r, g, b)`.
pub fn parse_hex(hex: &str) -> Option<(u8, u8, u8)> {
    let clean = hex.trim().strip_prefix('#').unwrap_or(hex.trim());
    match clean.len() {
        3 => {
            let mut chars = clean.chars();
            let r = u8::from_str_radix(&chars.next()?.to_string().repeat(2), 16).ok()?;
            let g = u8::from_str_radix(&chars.next()?.to_string().repeat(2), 16).ok()?;
            let b = u8::from_str_radix(&chars.next()?.to_string().repeat(2), 16).ok()?;
            Some((r, g, b))
        }
        6 => {
            let r = u8::from_str_radix(&clean[0..2], 16).ok()?;
            let g = u8::from_str_radix(&clean[2..4], 16).ok()?;
            let b = u8::from_str_radix(&clean[4..6], 16).ok()?;
            Some((r, g, b))
        }
        _ => None,
    }
}

/// Ajusta brilho de uma cor hex (`factor` > 1.0 clareia, < 1.0 escurece).
pub fn adjust_hex_brightness(hex: &str, factor: f64) -> String {
    match parse_hex(hex) {
        Some((r, g, b)) => {
            let adj = |c: u8| -> u8 {
                let v = (c as f64 * factor).round().clamp(0.0, 255.0);
                v as u8
            };
            format!("#{:02X}{:02X}{:02X}", adj(r), adj(g), adj(b))
        }
        None => hex.to_string(),
    }
}

/// Converte uma cor hex para `rgba(r,g,b,alpha)`.
pub fn hex_to_rgba(hex: &str, alpha: f64) -> String {
    let a = alpha.clamp(0.0, 1.0);
    match parse_hex(hex) {
        Some((r, g, b)) => format!("rgba({r},{g},{b},{a:.2})"),
        None => hex.to_string(),
    }
}

fn is_dark_bg(bg: &str) -> bool {
    if bg.eq_ignore_ascii_case("transparent") {
        return true;
    }
    match parse_hex(bg) {
        Some((r, g, b)) => (0.299 * r as f64 + 0.587 * g as f64 + 0.114 * b as f64) < 140.0,
        None => false,
    }
}

/// Constrói um objeto `linear` gradient compatível com Apache ECharts.
pub fn build_linear_gradient(base_hex: &str, horizontal: bool) -> Value {
    let lighter = adjust_hex_brightness(base_hex, 1.25);
    let darker = adjust_hex_brightness(base_hex, 0.72);
    let (start, end, x2, y2) = if horizontal {
        (darker, lighter, 1, 0)
    } else {
        (lighter, darker, 0, 1)
    };
    json!({
        "type": "linear",
        "x": 0,
        "y": 0,
        "x2": x2,
        "y2": y2,
        "colorStops": [
            { "offset": 0, "color": start },
            { "offset": 1, "color": end }
        ]
    })
}

fn build_area_gradient(base_hex: &str, opacity: f64) -> Value {
    let top_alpha = opacity.clamp(0.0, 1.0);
    let bottom_alpha = (top_alpha * 0.08).clamp(0.0, 1.0);
    json!({
        "type": "linear",
        "x": 0,
        "y": 0,
        "x2": 0,
        "y2": 1,
        "colorStops": [
            { "offset": 0, "color": hex_to_rgba(base_hex, top_alpha) },
            { "offset": 1, "color": hex_to_rgba(base_hex, bottom_alpha) }
        ]
    })
}

fn palette_at(tokens: &ThemeTokens, idx: usize) -> &str {
    if tokens.palette.is_empty() {
        "#38BDF8"
    } else {
        tokens.palette[idx % tokens.palette.len()].as_str()
    }
}

fn ensure_object(val: &mut Value) -> &mut Map<String, Value> {
    if !val.is_object() {
        *val = json!({});
    }
    val.as_object_mut().expect("object guaranteed")
}

fn for_each_axis_mut(option: &mut Value, key: &str, mut f: impl FnMut(&mut Map<String, Value>)) {
    if let Some(axis) = option.get_mut(key) {
        match axis {
            Value::Object(map) => f(map),
            Value::Array(items) => {
                for item in items {
                    if let Value::Object(map) = item {
                        f(map);
                    }
                }
            }
            _ => {}
        }
    }
}

fn format_pattern(nf: &NumberFormatConfig) -> Option<String> {
    let mode = nf.mode.trim().to_ascii_lowercase();
    if mode.is_empty() || mode == "auto" {
        if nf.prefix.is_some() || nf.suffix.is_some() {
            let p = nf.prefix.as_deref().unwrap_or("");
            let s = nf.suffix.as_deref().unwrap_or("");
            return Some(format!("{p}{{value}}{s}"));
        }
        return None;
    }
    let prefix = nf.prefix.as_deref().unwrap_or("");
    let suffix = nf.suffix.as_deref().unwrap_or("");
    let pattern = match mode.as_str() {
        "brl" => format!("R$ {prefix}{{value}}{suffix}"),
        "usd" => format!("US$ {prefix}{{value}}{suffix}"),
        "eur" => format!("€ {prefix}{{value}}{suffix}"),
        "percent" => format!("{prefix}{{value}}%{suffix}"),
        _ => format!("{prefix}{{value}}{suffix}"),
    };
    Some(pattern)
}

/// Pós-processador determinístico que aplica `StyleOverride` sobre um `option` do Apache ECharts.
pub fn apply_style_to_option(
    option: &mut Value,
    style: &StyleOverride,
    tokens: &ThemeTokens,
    data: &CanonicalData,
    chart_id: &str,
) {
    let is_horizontal = chart_id == "bar-horizontal";
    let is_waterfall = chart_id == "waterfall";
    let is_bullet = chart_id == "bullet";
    let is_pareto = chart_id == "pareto";

    // 1. Animação
    if let Some(anim) = style.animation {
        if !anim {
            option["animation"] = json!(false);
        } else {
            option["animation"] = json!(true);
        }
    }

    // 2. Tamanho global de fonte
    if let Some(fs) = style.font_size {
        let clamped = fs.clamp(9, 24);
        let ts = ensure_object(&mut option["textStyle"]);
        ts.insert("fontSize".to_string(), json!(clamped));
        for axis_key in ["xAxis", "yAxis"] {
            for_each_axis_mut(option, axis_key, |axis| {
                let lbl = axis.entry("axisLabel").or_insert_with(|| json!({}));
                let lbl_obj = ensure_object(lbl);
                lbl_obj.insert("fontSize".to_string(), json!(clamped));
            });
        }
    }

    // 3. Título & Subtítulo
    let has_subtitle = style
        .subtitle
        .as_deref()
        .map(|s| !s.trim().is_empty())
        .unwrap_or(false);
    let wants_title_touch = has_subtitle
        || style.title_align.is_some()
        || style.title_size.is_some();

    if wants_title_touch {
        let has_title_obj = option.get("title").map(|v| v.is_object()).unwrap_or(false);
        if has_title_obj || has_subtitle {
            let title_obj = ensure_object(&mut option["title"]);
            if let Some(align) = style.title_align.as_deref() {
                let norm = align.trim().to_ascii_lowercase();
                if matches!(norm.as_str(), "left" | "center" | "right") {
                    title_obj.insert("left".to_string(), json!(norm));
                }
            }
            if !title_obj.contains_key("top") {
                title_obj.insert("top".to_string(), json!(10));
            }
            if let Some(size) = style.title_size {
                let ts = title_obj.entry("textStyle").or_insert_with(|| json!({}));
                let ts_obj = ensure_object(ts);
                ts_obj.insert("color".to_string(), json!(tokens.text_color));
                ts_obj.insert("fontSize".to_string(), json!(size.clamp(11, 36)));
                ts_obj.entry("fontWeight").or_insert_with(|| json!(600));
            }
            if let Some(sub) = style.subtitle.as_deref() {
                let trimmed = sub.trim();
                if !trimmed.is_empty() {
                    title_obj.insert("subtext".to_string(), json!(trimmed));
                    let sub_size = style
                        .title_size
                        .map(|s| s.saturating_sub(4).clamp(10, 18))
                        .unwrap_or(12);
                    title_obj.insert(
                        "subtextStyle".to_string(),
                        json!({
                            "color": tokens.muted_text_color,
                            "fontSize": sub_size
                        }),
                    );
                }
            }
        }
    }

    // 4. Legenda + ajuste seguro de margens do grid
    let legend_pos = style
        .legend_position
        .as_deref()
        .map(|s| s.trim().to_ascii_lowercase());

    if let Some(pos) = legend_pos.as_deref() {
        if pos == "none" {
            if let Some(root) = option.as_object_mut() {
                root.remove("legend");
            }
        } else if matches!(pos, "top" | "bottom" | "left" | "right") {
            let legend = ensure_object(&mut option["legend"]);
            legend.remove("top");
            legend.remove("bottom");
            legend.remove("left");
            legend.remove("right");
            legend.insert("show".to_string(), json!(true));
            let ts = legend.entry("textStyle").or_insert_with(|| json!({}));
            ensure_object(ts).insert("color".to_string(), json!(tokens.muted_text_color));

            match pos {
                "top" => {
                    legend.insert("top".to_string(), json!(if has_subtitle { 54 } else { 36 }));
                    legend.insert("orient".to_string(), json!("horizontal"));
                }
                "bottom" => {
                    legend.insert("bottom".to_string(), json!(4));
                    legend.insert("orient".to_string(), json!("horizontal"));
                }
                "left" => {
                    legend.insert("left".to_string(), json!(6));
                    legend.insert("top".to_string(), json!("middle"));
                    legend.insert("orient".to_string(), json!("vertical"));
                }
                "right" => {
                    legend.insert("right".to_string(), json!(6));
                    legend.insert("top".to_string(), json!("middle"));
                    legend.insert("orient".to_string(), json!("vertical"));
                }
                _ => {}
            }
        }
    }

    if let Some(grid_obj) = option.get_mut("grid").and_then(|v| v.as_object_mut()) {
        let top_pct = match (has_subtitle, legend_pos.as_deref() == Some("top")) {
            (true, true) => Some("26%"),
            (true, false) => Some("21%"),
            (false, true) => Some("22%"),
            (false, false) => None,
        };
        if let Some(t) = top_pct {
            grid_obj.insert("top".to_string(), json!(t));
        }
        if legend_pos.as_deref() == Some("bottom") {
            grid_obj.insert("bottom".to_string(), json!("16%"));
        } else if legend_pos.as_deref() == Some("none") {
            grid_obj.insert("bottom".to_string(), json!("9%"));
        } else if legend_pos.as_deref() == Some("left") {
            grid_obj.insert("left".to_string(), json!("16%"));
        } else if legend_pos.as_deref() == Some("right") {
            grid_obj.insert("right".to_string(), json!("16%"));
        }
    }

    // 5. Estilo da grade (solid | dashed | dotted | none)
    if let Some(gs) = style.grid_style.as_deref() {
        let norm = gs.trim().to_ascii_lowercase();
        for axis_key in ["xAxis", "yAxis"] {
            for_each_axis_mut(option, axis_key, |axis| {
                if !axis.contains_key("splitLine") {
                    let is_val_axis = axis
                        .get("type")
                        .and_then(|v| v.as_str())
                        .map(|t| t == "value")
                        .unwrap_or(false);
                    if !is_val_axis {
                        return;
                    }
                }
                match norm.as_str() {
                    "none" => {
                        axis.insert("splitLine".to_string(), json!({ "show": false }));
                    }
                    "solid" | "dashed" | "dotted" => {
                        axis.insert(
                            "splitLine".to_string(),
                            json!({
                                "show": true,
                                "lineStyle": {
                                    "color": tokens.grid_line_color,
                                    "type": norm
                                }
                            }),
                        );
                    }
                    _ => {}
                }
            });
        }
    }

    // 6. Formatação numérica declarativa fallback para eixos `value`
    if let Some(nf) = &style.number_format {
        if let Some(pattern) = format_pattern(nf) {
            for axis_key in ["xAxis", "yAxis"] {
                for_each_axis_mut(option, axis_key, |axis| {
                    let is_val = axis
                        .get("type")
                        .and_then(|v| v.as_str())
                        .map(|t| t == "value")
                        .unwrap_or(false);
                    if is_val {
                        let lbl = axis.entry("axisLabel").or_insert_with(|| json!({}));
                        ensure_object(lbl).insert("formatter".to_string(), json!(pattern));
                    }
                });
            }
        }
    }

    // 7. Séries (geometria, rótulos, gradiente, sombra, marcações, destaques)
    let highlight_norm: HashMap<String, String> = style
        .highlight_items
        .as_ref()
        .map(|m| {
            m.iter()
                .filter(|(k, v)| !k.trim().is_empty() && !v.trim().is_empty())
                .map(|(k, v)| (k.trim().to_ascii_lowercase(), v.trim().to_string()))
                .collect()
        })
        .unwrap_or_default();
    let mute_others = style.mute_others.unwrap_or(false);
    let muted_color = if is_dark_bg(&tokens.background) {
        "#475569"
    } else {
        "#CBD5E1"
    };

    let series_labels: Option<&[String]> = match data {
        CanonicalData::Series(sd) => Some(&sd.labels),
        _ => None,
    };

    if let Some(series_arr) = option.get_mut("series").and_then(|v| v.as_array_mut()) {
        let mut applied_marks = false;
        let mut visible_idx = 0usize;

        for s_val in series_arr.iter_mut() {
            let Some(s_obj) = s_val.as_object_mut() else {
                continue;
            };
            if s_obj.get("silent").and_then(|v| v.as_bool()).unwrap_or(false) {
                continue;
            }
            let s_type = s_obj
                .get("type")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string();
            let base_color = palette_at(tokens, visible_idx).to_string();
            let current_visible = visible_idx;
            visible_idx += 1;

            // 7a. Rótulos de dados
            if let Some(show_lbl) = style.show_data_labels {
                if matches!(s_type.as_str(), "bar" | "line" | "scatter" | "pie" | "funnel") {
                    let lbl = s_obj.entry("label").or_insert_with(|| json!({}));
                    let lbl_obj = ensure_object(lbl);
                    lbl_obj.insert("show".to_string(), json!(show_lbl));
                    lbl_obj.insert("color".to_string(), json!(tokens.text_color));
                    if let Some(pos) = style.data_label_position.as_deref() {
                        let norm = pos.trim().to_ascii_lowercase();
                        let mapped = match (s_type.as_str(), is_horizontal, norm.as_str()) {
                            ("bar", true, "top") => "right",
                            ("pie", _, "top") => "outside",
                            ("funnel", _, "top") => "inside",
                            (_, _, "top" | "inside" | "outside" | "right" | "left" | "bottom") => {
                                norm.as_str()
                            }
                            _ => "top",
                        };
                        lbl_obj.insert("position".to_string(), json!(mapped));
                    } else if matches!(s_type.as_str(), "bar" | "line") && !lbl_obj.contains_key("position") {
                        lbl_obj.insert(
                            "position".to_string(),
                            json!(if is_horizontal { "right" } else { "top" }),
                        );
                    }
                }
            }

            // 7b. Barras (radius, width, gradient)
            if s_type == "bar" {
                if let Some(r) = style.bar_radius {
                    let clamped = r.min(40);
                    let radius = if is_horizontal {
                        json!([0, clamped, clamped, 0])
                    } else {
                        json!([clamped, clamped, 0, 0])
                    };
                    let item = s_obj.entry("itemStyle").or_insert_with(|| json!({}));
                    ensure_object(item).insert("borderRadius".to_string(), radius);
                }
                if let Some(bw) = style.bar_width {
                    s_obj.insert("barMaxWidth".to_string(), json!(bw.clamp(4, 120)));
                }
                if style.gradient.unwrap_or(false) && !is_waterfall {
                    let item = s_obj.entry("itemStyle").or_insert_with(|| json!({}));
                    ensure_object(item)
                        .insert("color".to_string(), build_linear_gradient(&base_color, is_horizontal));
                }
            }

            // 7c. Linhas & Área
            if s_type == "line" {
                if let Some(lw) = style.line_width {
                    let ls = s_obj.entry("lineStyle").or_insert_with(|| json!({}));
                    ensure_object(ls).insert("width".to_string(), json!(lw.clamp(1, 10)));
                }
                if let Some(lst) = style.line_style.as_deref() {
                    let norm = lst.trim().to_ascii_lowercase();
                    if matches!(norm.as_str(), "solid" | "dashed" | "dotted") {
                        let ls = s_obj.entry("lineStyle").or_insert_with(|| json!({}));
                        ensure_object(ls).insert("type".to_string(), json!(norm));
                    }
                }
                if let Some(sm) = style.smooth {
                    s_obj.insert("smooth".to_string(), json!(sm));
                }
                if let Some(sym) = style.show_symbols {
                    s_obj.insert("showSymbol".to_string(), json!(sym));
                }
                let has_area = s_obj.contains_key("areaStyle");
                if let Some(op) = style.area_opacity {
                    let clamped_op = op.clamp(0.0, 1.0);
                    if clamped_op > 0.0 {
                        let area = s_obj.entry("areaStyle").or_insert_with(|| json!({}));
                        let area_obj = ensure_object(area);
                        area_obj.insert("opacity".to_string(), json!(clamped_op));
                        if style.gradient.unwrap_or(false) {
                            area_obj.insert(
                                "color".to_string(),
                                build_area_gradient(&base_color, clamped_op),
                            );
                        }
                    } else if has_area {
                        s_obj.remove("areaStyle");
                    }
                } else if style.gradient.unwrap_or(false) && has_area {
                    let area = s_obj.entry("areaStyle").or_insert_with(|| json!({}));
                    let area_obj = ensure_object(area);
                    let cur_op = area_obj
                        .get("opacity")
                        .and_then(|v| v.as_f64())
                        .unwrap_or(0.32);
                    area_obj.insert("color".to_string(), build_area_gradient(&base_color, cur_op));
                }
            }

            // 7d. Pizza / Rosca / Meia-rosca / Rosa
            if s_type == "pie" {
                if let Some(inner) = style.donut_inner_radius {
                    let clamped = inner.min(82);
                    if clamped == 0 {
                        let outer = extract_outer_radius(s_obj.get("radius")).unwrap_or_else(|| "70%".to_string());
                        s_obj.insert("radius".to_string(), json!(outer));
                    } else {
                        let outer = extract_outer_radius(s_obj.get("radius")).unwrap_or_else(|| "72%".to_string());
                        s_obj.insert("radius".to_string(), json!([format!("{clamped}%"), outer]));
                    }
                }
                if let Some(pad) = style.pie_pad_angle {
                    s_obj.insert("padAngle".to_string(), json!(pad.min(12)));
                }
                if let Some(br) = style.pie_border_radius {
                    let item = s_obj.entry("itemStyle").or_insert_with(|| json!({}));
                    ensure_object(item).insert("borderRadius".to_string(), json!(br.min(24)));
                }
            }

            // 7e. Sombra / Glow
            if style.shadow.unwrap_or(false)
                && matches!(s_type.as_str(), "bar" | "line" | "pie" | "funnel" | "scatter")
            {
                let item = s_obj.entry("itemStyle").or_insert_with(|| json!({}));
                let item_obj = ensure_object(item);
                item_obj.insert("shadowBlur".to_string(), json!(14));
                item_obj.insert("shadowOffsetY".to_string(), json!(4));
                item_obj.insert("shadowColor".to_string(), json!("rgba(0,0,0,0.28)"));
                if s_type == "line" {
                    let ls = s_obj.entry("lineStyle").or_insert_with(|| json!({}));
                    let ls_obj = ensure_object(ls);
                    ls_obj.insert("shadowBlur".to_string(), json!(10));
                    ls_obj.insert("shadowOffsetY".to_string(), json!(3));
                    ls_obj.insert("shadowColor".to_string(), json!(hex_to_rgba(&base_color, 0.45)));
                }
            }

            // 7f. Marcações analíticas (média, máx/mín, linha de meta) na 1ª série cartesiana
            if !applied_marks
                && !is_waterfall
                && !is_bullet
                && matches!(s_type.as_str(), "bar" | "line")
            {
                let mut mark_line_data: Vec<Value> = Vec::new();
                if style.mark_avg.unwrap_or(false) {
                    mark_line_data.push(json!({
                        "type": "average",
                        "name": "Média",
                        "lineStyle": { "color": "#F59E0B", "type": "dashed", "width": 1.5 },
                        "label": { "color": tokens.text_color, "formatter": "Média: {c}" }
                    }));
                }
                if let Some(ref_cfg) = &style.reference_line {
                    let ref_color = ref_cfg
                        .color
                        .as_deref()
                        .filter(|c| !c.trim().is_empty())
                        .unwrap_or("#EF4444");
                    let ref_label = ref_cfg
                        .label
                        .as_deref()
                        .filter(|l| !l.trim().is_empty())
                        .map(|l| l.trim().to_string())
                        .unwrap_or_else(|| format!("Meta: {}", ref_cfg.value));
                    let mut item = json!({
                        "name": ref_label,
                        "lineStyle": { "color": ref_color, "type": "dashed", "width": 2 },
                        "label": {
                            "show": true,
                            "color": tokens.text_color,
                            "backgroundColor": ref_color,
                            "padding": [2, 6],
                            "borderRadius": 4,
                            "formatter": ref_label
                        }
                    });
                    if is_horizontal {
                        item["xAxis"] = json!(ref_cfg.value);
                    } else {
                        item["yAxis"] = json!(ref_cfg.value);
                    }
                    mark_line_data.push(item);
                }
                if !mark_line_data.is_empty() {
                    s_obj.insert(
                        "markLine".to_string(),
                        json!({
                            "silent": true,
                            "symbol": ["none", "none"],
                            "data": mark_line_data
                        }),
                    );
                }

                if style.mark_minmax.unwrap_or(false) {
                    s_obj.insert(
                        "markPoint".to_string(),
                        json!({
                            "data": [
                                { "type": "max", "name": "Máx" },
                                { "type": "min", "name": "Mín" }
                            ],
                            "label": { "color": "#FFFFFF" }
                        }),
                    );
                }
                applied_marks = true;
            }

            // 7g. Destaque de cor por item + esmaecer demais
            let allow_highlight = (!highlight_norm.is_empty() || mute_others)
                && !is_waterfall
                && !is_bullet
                && (!is_pareto || current_visible == 0);
            if allow_highlight {
                if let Some(data_arr) = s_obj.get_mut("data").and_then(|v| v.as_array_mut()) {
                    match s_type.as_str() {
                        "pie" | "funnel" => {
                            for item in data_arr.iter_mut() {
                                let Some(obj) = item.as_object_mut() else {
                                    continue;
                                };
                                let key = obj
                                    .get("name")
                                    .and_then(|v| v.as_str())
                                    .unwrap_or("")
                                    .trim()
                                    .to_ascii_lowercase();
                                if let Some(color) = highlight_norm.get(&key) {
                                    let ist = obj.entry("itemStyle").or_insert_with(|| json!({}));
                                    ensure_object(ist).insert("color".to_string(), json!(color));
                                } else if mute_others && !highlight_norm.is_empty() {
                                    let ist = obj.entry("itemStyle").or_insert_with(|| json!({}));
                                    ensure_object(ist).insert("color".to_string(), json!(muted_color));
                                }
                            }
                        }
                        "bar" | "line" if current_visible == 0 => {
                            if let Some(labels) = series_labels {
                                for (idx, item) in data_arr.iter_mut().enumerate() {
                                    let Some(lbl) = labels.get(idx) else {
                                        continue;
                                    };
                                    let key = lbl.trim().to_ascii_lowercase();
                                    let target_color = highlight_norm.get(&key).map(|s| s.as_str()).or_else(|| {
                                        if mute_others && !highlight_norm.is_empty() {
                                            Some(muted_color)
                                        } else {
                                            None
                                        }
                                    });
                                    if let Some(color) = target_color {
                                        if let Some(obj) = item.as_object_mut() {
                                            let ist = obj.entry("itemStyle").or_insert_with(|| json!({}));
                                            ensure_object(ist).insert("color".to_string(), json!(color));
                                        } else {
                                            let val = item.clone();
                                            *item = json!({
                                                "value": val,
                                                "itemStyle": { "color": color }
                                            });
                                        }
                                    }
                                }
                            }
                        }
                        _ => {}
                    }
                }
            }
        }
    }
}

fn extract_outer_radius(radius: Option<&Value>) -> Option<String> {
    match radius {
        Some(Value::String(s)) => Some(s.clone()),
        Some(Value::Array(arr)) => arr.last().and_then(|v| v.as_str()).map(|s| s.to_string()),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::shapes::{AxisKind, DataSeries, SeriesData};

    fn sample_tokens() -> ThemeTokens {
        ThemeTokens {
            background: "#0B1120".into(),
            text_color: "#F1F5F9".into(),
            muted_text_color: "#94A3B8".into(),
            grid_line_color: "#1E293B".into(),
            axis_line_color: "#334155".into(),
            tooltip_background: "#1E293B".into(),
            tooltip_border: "#475569".into(),
            palette: vec!["#38BDF8".into(), "#34D399".into()],
            font_family: "Inter, sans-serif".into(),
            gauge_pointer: None,
        }
    }

    fn sample_series() -> CanonicalData {
        CanonicalData::Series(SeriesData {
            labels: vec!["Ana".into(), "Bruno".into(), "Carla".into()],
            series: vec![DataSeries {
                name: "Vendas".into(),
                values: vec![Some(45.0), Some(62.0), Some(38.0)],
            }],
            unit: None,
            x_axis_kind: AxisKind::Category,
        })
    }

    #[test]
    fn bar_radius_gradient_and_labels() {
        let mut opt = json!({
            "xAxis": { "type": "category", "data": ["Ana", "Bruno", "Carla"] },
            "yAxis": { "type": "value" },
            "series": [{ "name": "Vendas", "type": "bar", "data": [45, 62, 38] }]
        });
        let style = StyleOverride {
            bar_radius: Some(10),
            gradient: Some(true),
            show_data_labels: Some(true),
            legend_position: Some("none".into()),
            ..Default::default()
        };
        apply_style_to_option(&mut opt, &style, &sample_tokens(), &sample_series(), "bar");

        assert_eq!(opt["series"][0]["itemStyle"]["borderRadius"], json!([10, 10, 0, 0]));
        assert_eq!(opt["series"][0]["itemStyle"]["color"]["type"], "linear");
        assert_eq!(opt["series"][0]["label"]["show"], true);
        assert!(opt.get("legend").is_none());
    }

    #[test]
    fn reference_line_switches_axis_for_horizontal_bar() {
        let style = StyleOverride {
            reference_line: Some(crate::spec::ReferenceLineConfig {
                value: 50.0,
                label: Some("Meta 50".into()),
                color: Some("#EF4444".into()),
            }),
            mark_avg: Some(true),
            mark_minmax: Some(true),
            ..Default::default()
        };

        let mut opt_v = json!({
            "xAxis": { "type": "category", "data": ["Ana", "Bruno"] },
            "yAxis": { "type": "value" },
            "series": [{ "name": "Vendas", "type": "bar", "data": [45, 62] }]
        });
        apply_style_to_option(&mut opt_v, &style, &sample_tokens(), &sample_series(), "bar");
        assert_eq!(opt_v["series"][0]["markLine"]["data"][1]["yAxis"], 50.0);
        assert_eq!(opt_v["series"][0]["markPoint"]["data"].as_array().unwrap().len(), 2);

        let mut opt_h = json!({
            "xAxis": { "type": "value" },
            "yAxis": { "type": "category", "data": ["Ana", "Bruno"] },
            "series": [{ "name": "Vendas", "type": "bar", "data": [45, 62] }]
        });
        apply_style_to_option(&mut opt_h, &style, &sample_tokens(), &sample_series(), "bar-horizontal");
        assert_eq!(opt_h["series"][0]["markLine"]["data"][1]["xAxis"], 50.0);
    }

    #[test]
    fn highlight_items_and_mute_others() {
        let mut hl = HashMap::new();
        hl.insert("bruno".into(), "#10B981".into());
        let style = StyleOverride {
            highlight_items: Some(hl),
            mute_others: Some(true),
            ..Default::default()
        };
        let mut opt = json!({
            "series": [{ "name": "Vendas", "type": "bar", "data": [45, 62, 38] }]
        });
        apply_style_to_option(&mut opt, &style, &sample_tokens(), &sample_series(), "bar");
        assert_eq!(opt["series"][0]["data"][1]["itemStyle"]["color"], "#10B981");
        assert_eq!(opt["series"][0]["data"][0]["itemStyle"]["color"], "#475569");
    }

    #[test]
    fn donut_inner_radius_and_pad_angle() {
        let mut opt = json!({
            "series": [{
                "name": "Share",
                "type": "pie",
                "radius": "68%",
                "data": [{ "name": "A", "value": 60 }, { "name": "B", "value": 40 }]
            }]
        });
        let style = StyleOverride {
            donut_inner_radius: Some(48),
            pie_pad_angle: Some(4),
            pie_border_radius: Some(8),
            ..Default::default()
        };
        apply_style_to_option(&mut opt, &style, &sample_tokens(), &sample_series(), "donut");
        assert_eq!(opt["series"][0]["radius"], json!(["48%", "68%"]));
        assert_eq!(opt["series"][0]["padAngle"], 4);
        assert_eq!(opt["series"][0]["itemStyle"]["borderRadius"], 8);
    }
}

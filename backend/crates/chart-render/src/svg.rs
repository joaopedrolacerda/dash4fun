use std::f64::consts::PI;

use chart_core::{
    CanonicalData, ChartSpec, CoreError, FlowData, HierarchyData, HierarchyNode, MatrixData,
    MetricData, SeriesData, ThemeTokens,
};

fn esc(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&apos;")
}

fn color_at(palette: &[String], idx: usize) -> &str {
    if palette.is_empty() {
        "#2563EB"
    } else {
        palette[idx % palette.len()].as_str()
    }
}

fn fmt_val(v: f64) -> String {
    if v.abs() >= 1_000_000.0 {
        format!("{:.1}M", v / 1_000_000.0)
    } else if v.abs() >= 1_000.0 {
        format!("{:.1}k", v / 1_000.0)
    } else if (v - v.round()).abs() < 1e-6 {
        format!("{:.0}", v)
    } else {
        format!("{:.1}", v)
    }
}

/// Renderiza qualquer `ChartSpec` (todos os 5 Data Shapes e 35 tipos) em SVG puro e autocontido.
pub fn render_spec_to_svg(
    spec: &ChartSpec,
    theme: &ThemeTokens,
    width: u32,
    height: u32,
) -> Result<String, CoreError> {
    let w = width.max(240) as f64;
    let h = height.max(180) as f64;

    let mut out = String::with_capacity(4096);
    out.push_str(&format!(
        r#"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" width="{w}" height="{h}" font-family="{}">"#,
        esc(&theme.font_family)
    ));
    out.push_str(&format!(
        r#"<rect width="{w}" height="{h}" rx="12" fill="{}"/>"#,
        esc(&theme.background)
    ));

    let top_pad = if let Some(title) = &spec.title {
        out.push_str(&format!(
            r#"<text x="{:.1}" y="30" text-anchor="middle" font-size="16" font-weight="600" fill="{}">{}</text>"#,
            w / 2.0,
            esc(&theme.text_color),
            esc(title)
        ));
        50.0
    } else {
        26.0
    };

    let chart_id = spec.chart_type.as_str();
    if chart_id == "big-number" {
        let series = &spec.option["series"][0];
        let value = series["detail"]["formatter"].as_str().unwrap_or("");
        let caption = series["data"][0]["name"].as_str().unwrap_or("");
        let size = (w * 1.35 / value.chars().count().max(1) as f64).min(h * 0.26).min(76.);
        let y = (top_pad + h) / 2.;
        out.push_str(&format!(
            r#"<g text-anchor="middle"><text x="50%" y="{y}" font-size="{size}" font-weight="700" fill="{}">{}</text><text x="50%" y="{}" font-size="14" fill="{}">{}</text></g></svg>"#,
            esc(&theme.text_color), esc(value), y + 32., esc(&theme.muted_text_color), esc(caption)
        ));
        return Ok(out);
    }

    match &spec.data {
        CanonicalData::Series(s) => match chart_id {
            "bar-horizontal" => draw_horizontal_bars(&mut out, s, theme, w, h, top_pad),
            "pie" | "donut" | "semi-donut" | "rose" => {
                draw_pie_like(&mut out, s, chart_id, theme, w, h, top_pad)
            }
            "funnel" => draw_funnel(&mut out, s, theme, w, h, top_pad),
            "radar" => draw_radar(&mut out, s, theme, w, h, top_pad),
            "line" | "spline" | "step-line" | "area" | "area-stacked" => {
                draw_lines(&mut out, s, chart_id, theme, w, h, top_pad)
            }
            "lollipop" => draw_lollipop(&mut out, s, theme, w, h, top_pad),
            "waterfall" => draw_waterfall(&mut out, s, theme, w, h, top_pad),
            "histogram" => {
                let vals: Vec<f64> = s.series[0].values.iter().flatten().copied().collect();
                let binned = chart_core::transform::compute_histogram_bins(&vals, None);
                draw_vertical_bars(&mut out, &binned, false, false, false, theme, w, h, top_pad)
            }
            "bar-stacked" => {
                draw_vertical_bars(&mut out, s, true, false, false, theme, w, h, top_pad)
            }
            "bar-stacked-100" => {
                draw_vertical_bars(&mut out, s, true, true, false, theme, w, h, top_pad)
            }
            "combo" | "pareto" => {
                draw_vertical_bars(&mut out, s, false, false, true, theme, w, h, top_pad)
            }
            _ => draw_vertical_bars(&mut out, s, false, false, false, theme, w, h, top_pad),
        },
        CanonicalData::Matrix(m) => draw_matrix(&mut out, m, chart_id, theme, w, h, top_pad),
        CanonicalData::Flow(f) => draw_flow(&mut out, f, theme, w, h, top_pad),
        CanonicalData::Hierarchy(hd) => draw_hierarchy(&mut out, hd, theme, w, h, top_pad),
        CanonicalData::Metric(md) => draw_metric(&mut out, md, chart_id, theme, w, h, top_pad),
    }

    out.push_str("</svg>");
    Ok(out)
}

#[allow(clippy::too_many_arguments)]
fn draw_vertical_bars(
    out: &mut String,
    s: &SeriesData,
    stacked: bool,
    percent_100: bool,
    overlay_line: bool,
    theme: &ThemeTokens,
    w: f64,
    h: f64,
    top_pad: f64,
) {
    let left = 56.0;
    let right = 24.0;
    let bottom = if s.series.len() > 1 { 56.0 } else { 38.0 };
    let plot_w = (w - left - right).max(40.0);
    let plot_h = (h - top_pad - bottom).max(40.0);
    let n = s.labels.len().max(1);
    let s_count = s.series.len().max(1);

    let max_val = if percent_100 {
        100.0
    } else if stacked {
        (0..n)
            .map(|i| {
                s.series
                    .iter()
                    .filter_map(|ds| ds.values.get(i).copied().flatten())
                    .map(|v| v.max(0.0))
                    .sum::<f64>()
            })
            .fold(0.0_f64, f64::max)
            .max(1.0)
    } else {
        s.series
            .iter()
            .flat_map(|ds| ds.values.iter().flatten())
            .copied()
            .fold(0.0_f64, f64::max)
            .max(1.0)
    };

    draw_grid(out, left, top_pad, plot_w, plot_h, max_val, percent_100, theme);

    let slot_w = plot_w / n as f64;
    let bar_group_w = slot_w * 0.68;

    for i in 0..n {
        let group_x = left + i as f64 * slot_w + (slot_w - bar_group_w) / 2.0;

        if stacked {
            let col_total: f64 = s
                .series
                .iter()
                .filter_map(|ds| ds.values.get(i).copied().flatten())
                .map(|v| v.max(0.0))
                .sum::<f64>()
                .max(1e-9);
            let mut acc_h = 0.0;
            for (si, ds) in s.series.iter().enumerate() {
                let raw = ds.values.get(i).copied().flatten().unwrap_or(0.0).max(0.0);
                let val = if percent_100 {
                    (raw / col_total) * 100.0
                } else {
                    raw
                };
                let bh = (val / max_val) * plot_h;
                let y = top_pad + plot_h - acc_h - bh;
                out.push_str(&format!(
                    r#"<rect x="{group_x:.1}" y="{y:.1}" width="{bar_group_w:.1}" height="{bh:.1}" rx="2" fill="{}"/>"#,
                    color_at(&theme.palette, si)
                ));
                acc_h += bh;
            }
        } else {
            let bar_count = if overlay_line && s_count > 1 { 1 } else { s_count };
            let bw = (bar_group_w / bar_count as f64).max(4.0);
            for (si, ds) in s.series.iter().take(bar_count).enumerate() {
                let val = ds.values.get(i).copied().flatten().unwrap_or(0.0).max(0.0);
                let bh = (val / max_val) * plot_h;
                let x = group_x + si as f64 * bw;
                let y = top_pad + plot_h - bh;
                out.push_str(&format!(
                    r#"<rect x="{x:.1}" y="{y:.1}" width="{:.1}" height="{bh:.1}" rx="3" fill="{}"/>"#,
                    (bw - 2.0).max(2.0),
                    color_at(&theme.palette, si)
                ));
            }
        }

        let lx = left + (i as f64 + 0.5) * slot_w;
        out.push_str(&format!(
            r#"<text x="{lx:.1}" y="{:.1}" text-anchor="middle" font-size="11" fill="{}">{}</text>"#,
            top_pad + plot_h + 18.0,
            esc(&theme.muted_text_color),
            esc(&s.labels[i])
        ));
    }

    if overlay_line && s_count > 1 {
        let mut d = String::new();
        for i in 0..n {
            let val = s.series[1]
                .values
                .get(i)
                .copied()
                .flatten()
                .unwrap_or(0.0)
                .max(0.0);
            let x = left + (i as f64 + 0.5) * slot_w;
            let y = top_pad + plot_h - (val / max_val) * plot_h;
            d.push_str(if i == 0 { "M" } else { " L" });
            d.push_str(&format!("{x:.1},{y:.1}"));
        }
        out.push_str(&format!(
            r#"<path d="{d}" fill="none" stroke="{}" stroke-width="2.5"/>"#,
            color_at(&theme.palette, 1)
        ));
    }

    if s.series.len() > 1 {
        let names: Vec<&str> = s.series.iter().map(|ds| ds.name.as_str()).collect();
        draw_legend(out, &names, w, h - 12.0, theme);
    }
}

fn draw_horizontal_bars(
    out: &mut String,
    s: &SeriesData,
    theme: &ThemeTokens,
    w: f64,
    h: f64,
    top_pad: f64,
) {
    let left = 110.0;
    let right = 42.0;
    let bottom = 28.0;
    let plot_w = (w - left - right).max(40.0);
    let plot_h = (h - top_pad - bottom).max(40.0);
    let n = s.labels.len().max(1);
    let first = &s.series[0];
    let max_val = first
        .values
        .iter()
        .flatten()
        .copied()
        .fold(0.0_f64, f64::max)
        .max(1.0);
    let row_h = plot_h / n as f64;
    let bh = (row_h * 0.62).clamp(6.0, 36.0);

    for i in 0..n {
        let val = first.values.get(i).copied().flatten().unwrap_or(0.0).max(0.0);
        let bw = (val / max_val) * plot_w;
        let y = top_pad + i as f64 * row_h + (row_h - bh) / 2.0;
        let cy = y + bh / 2.0 + 4.0;
        out.push_str(&format!(
            r#"<text x="{:.1}" y="{cy:.1}" text-anchor="end" font-size="11" fill="{}">{}</text>"#,
            left - 8.0,
            esc(&theme.muted_text_color),
            esc(&s.labels[i])
        ));
        out.push_str(&format!(
            r#"<rect x="{left:.1}" y="{y:.1}" width="{bw:.1}" height="{bh:.1}" rx="3" fill="{}"/>"#,
            color_at(&theme.palette, i)
        ));
        out.push_str(&format!(
            r#"<text x="{:.1}" y="{cy:.1}" font-size="11" fill="{}">{}</text>"#,
            left + bw + 6.0,
            esc(&theme.text_color),
            fmt_val(val)
        ));
    }
}

fn draw_lines(
    out: &mut String,
    s: &SeriesData,
    variant: &str,
    theme: &ThemeTokens,
    w: f64,
    h: f64,
    top_pad: f64,
) {
    let left = 56.0;
    let right = 24.0;
    let bottom = if s.series.len() > 1 { 56.0 } else { 38.0 };
    let plot_w = (w - left - right).max(40.0);
    let plot_h = (h - top_pad - bottom).max(40.0);
    let n = s.labels.len().max(1);
    let max_val = s
        .series
        .iter()
        .flat_map(|ds| ds.values.iter().flatten())
        .copied()
        .fold(0.0_f64, f64::max)
        .max(1.0);

    draw_grid(out, left, top_pad, plot_w, plot_h, max_val, false, theme);

    let step_x = if n > 1 { plot_w / (n - 1) as f64 } else { 0.0 };
    let is_area = variant == "area" || variant == "area-stacked";

    for (si, ds) in s.series.iter().enumerate() {
        let color = color_at(&theme.palette, si);
        let pts: Vec<(f64, f64)> = (0..n)
            .map(|i| {
                let v = ds.values.get(i).copied().flatten().unwrap_or(0.0);
                let x = if n > 1 { left + i as f64 * step_x } else { left + plot_w / 2.0 };
                let y = top_pad + plot_h - (v / max_val) * plot_h;
                (x, y)
            })
            .collect();

        let mut path = String::new();
        for (i, &(x, y)) in pts.iter().enumerate() {
            if i == 0 {
                path.push_str(&format!("M{x:.1},{y:.1}"));
            } else if variant == "step-line" {
                let mid = (pts[i - 1].0 + x) / 2.0;
                path.push_str(&format!(" L{mid:.1},{:.1} L{mid:.1},{y:.1} L{x:.1},{y:.1}", pts[i - 1].1));
            } else {
                path.push_str(&format!(" L{x:.1},{y:.1}"));
            }
        }

        if is_area && !pts.is_empty() {
            let base_y = top_pad + plot_h;
            let area_path = format!(
                "{path} L{:.1},{base_y:.1} L{:.1},{base_y:.1} Z",
                pts.last().unwrap().0,
                pts[0].0
            );
            out.push_str(&format!(
                r#"<path d="{area_path}" fill="{color}" fill-opacity="0.22"/>"#
            ));
        }

        out.push_str(&format!(
            r#"<path d="{path}" fill="none" stroke="{color}" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>"#
        ));

        for (x, y) in pts {
            out.push_str(&format!(
                r#"<circle cx="{x:.1}" cy="{y:.1}" r="3.5" fill="{color}"/>"#
            ));
        }
    }

    let label_step = (n / 8).max(1);
    for (i, lbl) in s.labels.iter().enumerate().step_by(label_step) {
        let x = if n > 1 { left + i as f64 * step_x } else { left + plot_w / 2.0 };
        out.push_str(&format!(
            r#"<text x="{x:.1}" y="{:.1}" text-anchor="middle" font-size="11" fill="{}">{}</text>"#,
            top_pad + plot_h + 18.0,
            esc(&theme.muted_text_color),
            esc(lbl)
        ));
    }

    if s.series.len() > 1 {
        let names: Vec<&str> = s.series.iter().map(|ds| ds.name.as_str()).collect();
        draw_legend(out, &names, w, h - 12.0, theme);
    }
}

fn draw_lollipop(
    out: &mut String,
    s: &SeriesData,
    theme: &ThemeTokens,
    w: f64,
    h: f64,
    top_pad: f64,
) {
    let left = 56.0;
    let right = 24.0;
    let bottom = 38.0;
    let plot_w = (w - left - right).max(40.0);
    let plot_h = (h - top_pad - bottom).max(40.0);
    let first = &s.series[0];
    let n = s.labels.len().max(1);
    let max_val = first.values.iter().flatten().copied().fold(0.0_f64, f64::max).max(1.0);
    draw_grid(out, left, top_pad, plot_w, plot_h, max_val, false, theme);
    let slot_w = plot_w / n as f64;
    let color = color_at(&theme.palette, 0);

    for i in 0..n {
        let val = first.values.get(i).copied().flatten().unwrap_or(0.0).max(0.0);
        let x = left + (i as f64 + 0.5) * slot_w;
        let y_top = top_pad + plot_h - (val / max_val) * plot_h;
        out.push_str(&format!(
            r#"<line x1="{x:.1}" y1="{:.1}" x2="{x:.1}" y2="{y_top:.1}" stroke="{color}" stroke-width="3"/>"#,
            top_pad + plot_h
        ));
        out.push_str(&format!(r#"<circle cx="{x:.1}" cy="{y_top:.1}" r="7" fill="{color}"/>"#));
        out.push_str(&format!(
            r#"<text x="{x:.1}" y="{:.1}" text-anchor="middle" font-size="11" fill="{}">{}</text>"#,
            top_pad + plot_h + 18.0,
            esc(&theme.muted_text_color),
            esc(&s.labels[i])
        ));
    }
}

fn draw_waterfall(
    out: &mut String,
    s: &SeriesData,
    theme: &ThemeTokens,
    w: f64,
    h: f64,
    top_pad: f64,
) {
    let left = 56.0;
    let right = 24.0;
    let bottom = 38.0;
    let plot_w = (w - left - right).max(40.0);
    let plot_h = (h - top_pad - bottom).max(40.0);
    let first = &s.series[0];
    let mut running = 0.0_f64;
    let mut bars = Vec::new();
    let mut max_y = 1.0_f64;

    for (i, lbl) in s.labels.iter().enumerate() {
        let delta = first.values.get(i).copied().flatten().unwrap_or(0.0);
        let start = running;
        running += delta;
        max_y = max_y.max(start.abs()).max(running.abs());
        bars.push((lbl.clone(), start.min(running), delta.abs(), delta >= 0.0));
    }
    bars.push(("Total".to_string(), 0.0, running.abs(), true));
    max_y = max_y.max(running.abs()).max(1.0);

    draw_grid(out, left, top_pad, plot_w, plot_h, max_y, false, theme);
    let slot_w = plot_w / bars.len().max(1) as f64;
    let bw = slot_w * 0.62;

    for (i, (lbl, base, height_v, positive)) in bars.iter().enumerate() {
        let x = left + i as f64 * slot_w + (slot_w - bw) / 2.0;
        let bh = (height_v / max_y) * plot_h;
        let y = top_pad + plot_h - ((base + height_v) / max_y) * plot_h;
        let color = if i == bars.len() - 1 {
            color_at(&theme.palette, 0)
        } else if *positive {
            "#10B981"
        } else {
            "#EF4444"
        };
        out.push_str(&format!(
            r#"<rect x="{x:.1}" y="{y:.1}" width="{bw:.1}" height="{bh:.1}" rx="3" fill="{color}"/>"#
        ));
        out.push_str(&format!(
            r#"<text x="{:.1}" y="{:.1}" text-anchor="middle" font-size="11" fill="{}">{}</text>"#,
            left + (i as f64 + 0.5) * slot_w,
            top_pad + plot_h + 18.0,
            esc(&theme.muted_text_color),
            esc(lbl)
        ));
    }
}

fn draw_pie_like(
    out: &mut String,
    s: &SeriesData,
    variant: &str,
    theme: &ThemeTokens,
    w: f64,
    h: f64,
    top_pad: f64,
) {
    let first = &s.series[0];
    let vals: Vec<f64> = (0..s.labels.len())
        .map(|i| first.values.get(i).copied().flatten().unwrap_or(0.0).max(0.0))
        .collect();
    let total: f64 = vals.iter().sum::<f64>().max(1e-9);
    let max_v = vals.iter().copied().fold(0.0_f64, f64::max).max(1.0);

    let cx = w / 2.0;
    let cy = if variant == "semi-donut" {
        top_pad + (h - top_pad - 42.0) * 0.78
    } else {
        top_pad + (h - top_pad - 36.0) / 2.0
    };
    let outer_r = ((h - top_pad - 52.0).min(w - 80.0) / 2.0).max(30.0);
    let inner_r = match variant {
        "donut" | "semi-donut" => outer_r * 0.56,
        "rose" => outer_r * 0.22,
        _ => 0.0,
    };

    let sweep_total = if variant == "semi-donut" { PI } else { 2.0 * PI };
    let mut angle = if variant == "semi-donut" { PI } else { -PI / 2.0 };

    for (i, &val) in vals.iter().enumerate() {
        let sweep = (val / total) * sweep_total;
        let end = angle + sweep;
        let r = if variant == "rose" {
            inner_r + (outer_r - inner_r) * (val / max_v).sqrt()
        } else {
            outer_r
        };
        let color = color_at(&theme.palette, i);
        let d = arc_slice_path(cx, cy, r, inner_r, angle, end);
        out.push_str(&format!(
            r#"<path d="{d}" fill="{color}" stroke="{}" stroke-width="2"/>"#,
            esc(&theme.background)
        ));
        angle = end;
    }

    let names: Vec<&str> = s.labels.iter().map(String::as_str).collect();
    draw_legend(out, &names, w, h - 14.0, theme);
}

fn arc_slice_path(cx: f64, cy: f64, r_out: f64, r_in: f64, start: f64, end: f64) -> String {
    let sweep = end - start;
    let large = if sweep > PI { 1 } else { 0 };
    let x1 = cx + r_out * start.cos();
    let y1 = cy + r_out * start.sin();
    let x2 = cx + r_out * end.cos();
    let y2 = cy + r_out * end.sin();

    if r_in <= 0.1 {
        format!("M{cx:.1},{cy:.1} L{x1:.1},{y1:.1} A{r_out:.1},{r_out:.1} 0 {large} 1 {x2:.1},{y2:.1} Z")
    } else {
        let x3 = cx + r_in * end.cos();
        let y3 = cy + r_in * end.sin();
        let x4 = cx + r_in * start.cos();
        let y4 = cy + r_in * start.sin();
        format!(
            "M{x1:.1},{y1:.1} A{r_out:.1},{r_out:.1} 0 {large} 1 {x2:.1},{y2:.1} L{x3:.1},{y3:.1} A{r_in:.1},{r_in:.1} 0 {large} 0 {x4:.1},{y4:.1} Z"
        )
    }
}

fn draw_funnel(
    out: &mut String,
    s: &SeriesData,
    theme: &ThemeTokens,
    w: f64,
    h: f64,
    top_pad: f64,
) {
    let first = &s.series[0];
    let mut pairs: Vec<(&str, f64)> = s
        .labels
        .iter()
        .enumerate()
        .map(|(i, l)| (l.as_str(), first.values.get(i).copied().flatten().unwrap_or(0.0).max(0.0)))
        .collect();
    pairs.sort_by(|a, b| b.1.partial_cmp(&a.1).unwrap_or(std::cmp::Ordering::Equal));
    let max_v = pairs.first().map(|p| p.1).unwrap_or(1.0).max(1.0);
    let max_w = (w - 80.0).max(60.0);
    let stage_h = ((h - top_pad - 24.0) / pairs.len().max(1) as f64).max(14.0);
    let cx = w / 2.0;

    for (i, &(label, val)) in pairs.iter().enumerate() {
        let w_top = (val / max_v) * max_w;
        let next_val = pairs.get(i + 1).map(|p| p.1).unwrap_or(val * 0.65);
        let w_bot = (next_val / max_v) * max_w;
        let y1 = top_pad + i as f64 * stage_h + 2.0;
        let y2 = y1 + stage_h - 4.0;
        let pts = format!(
            "{:.1},{y1:.1} {:.1},{y1:.1} {:.1},{y2:.1} {:.1},{y2:.1}",
            cx - w_top / 2.0,
            cx + w_top / 2.0,
            cx + w_bot / 2.0,
            cx - w_bot / 2.0
        );
        out.push_str(&format!(r#"<polygon points="{pts}" fill="{}"/>"#, color_at(&theme.palette, i)));
        out.push_str(&format!(
            r##"<text x="{cx:.1}" y="{:.1}" text-anchor="middle" font-size="12" font-weight="600" fill="#FFFFFF">{} ({})</text>"##,
            (y1 + y2) / 2.0 + 4.0,
            esc(label),
            fmt_val(val)
        ));
    }
}

fn draw_radar(
    out: &mut String,
    s: &SeriesData,
    theme: &ThemeTokens,
    w: f64,
    h: f64,
    top_pad: f64,
) {
    let n = s.labels.len().max(3);
    let cx = w / 2.0;
    let cy = top_pad + (h - top_pad - 36.0) / 2.0;
    let r = ((h - top_pad - 80.0).min(w - 120.0) / 2.0).max(30.0);
    let max_v = s
        .series
        .iter()
        .flat_map(|ds| ds.values.iter().flatten())
        .copied()
        .fold(0.0_f64, f64::max)
        .max(1.0);

    for ring in 1..=4 {
        let rr = r * (ring as f64 / 4.0);
        let mut pts = Vec::new();
        for i in 0..n {
            let a = -PI / 2.0 + 2.0 * PI * (i as f64 / n as f64);
            pts.push(format!("{:.1},{:.1}", cx + rr * a.cos(), cy + rr * a.sin()));
        }
        out.push_str(&format!(
            r#"<polygon points="{}" fill="none" stroke="{}"/>"#,
            pts.join(" "),
            esc(&theme.grid_line_color)
        ));
    }

    for (i, lbl) in s.labels.iter().enumerate() {
        let a = -PI / 2.0 + 2.0 * PI * (i as f64 / n as f64);
        out.push_str(&format!(
            r#"<text x="{:.1}" y="{:.1}" text-anchor="middle" font-size="11" fill="{}">{}</text>"#,
            cx + (r + 16.0) * a.cos(),
            cy + (r + 16.0) * a.sin() + 4.0,
            esc(&theme.muted_text_color),
            esc(lbl)
        ));
    }

    for (si, ds) in s.series.iter().enumerate() {
        let color = color_at(&theme.palette, si);
        let mut pts = Vec::new();
        for i in 0..n {
            let v = ds.values.get(i).copied().flatten().unwrap_or(0.0).max(0.0);
            let rr = r * (v / max_v);
            let a = -PI / 2.0 + 2.0 * PI * (i as f64 / n as f64);
            pts.push(format!("{:.1},{:.1}", cx + rr * a.cos(), cy + rr * a.sin()));
        }
        out.push_str(&format!(
            r#"<polygon points="{}" fill="{color}" fill-opacity="0.22" stroke="{color}" stroke-width="2"/>"#,
            pts.join(" ")
        ));
    }
}

fn draw_matrix(
    out: &mut String,
    m: &MatrixData,
    variant: &str,
    theme: &ThemeTokens,
    w: f64,
    h: f64,
    top_pad: f64,
) {
    let left = 56.0;
    let right = 28.0;
    let bottom = 38.0;
    let plot_w = (w - left - right).max(40.0);
    let plot_h = (h - top_pad - bottom).max(40.0);

    match m {
        MatrixData::Points { points, .. } => {
            let max_x = points.iter().map(|p| p.x).fold(1.0_f64, f64::max).max(1.0);
            let max_y = points.iter().map(|p| p.y).fold(1.0_f64, f64::max).max(1.0);
            let max_s = points.iter().filter_map(|p| p.size).fold(1.0_f64, f64::max).max(1.0);
            draw_grid(out, left, top_pad, plot_w, plot_h, max_y, false, theme);

            for (i, p) in points.iter().enumerate() {
                let x = left + (p.x / max_x) * plot_w;
                let y = top_pad + plot_h - (p.y / max_y) * plot_h;
                let r = if variant == "bubble" {
                    6.0 + (p.size.unwrap_or(10.0) / max_s) * 24.0
                } else {
                    6.0
                };
                out.push_str(&format!(
                    r#"<circle cx="{x:.1}" cy="{y:.1}" r="{r:.1}" fill="{}" fill-opacity="0.78"/>"#,
                    color_at(&theme.palette, i)
                ));
            }
        }
        MatrixData::Grid { x_labels, y_labels, cells } => {
            let cols = x_labels.len().max(1);
            let rows = y_labels.len().max(1);
            let cell_w = plot_w / cols as f64;
            let cell_h = plot_h / rows as f64;
            let max_v = cells.iter().map(|c| c.2).fold(1.0_f64, f64::max).max(1.0);

            for &(xi, yi, val) in cells {
                let intensity = (val / max_v).clamp(0.08, 1.0);
                let x = left + xi as f64 * cell_w + 2.0;
                let y = top_pad + yi as f64 * cell_h + 2.0;
                out.push_str(&format!(
                    r#"<rect x="{x:.1}" y="{y:.1}" width="{:.1}" height="{:.1}" rx="4" fill="{}" fill-opacity="{intensity:.2}"/>"#,
                    (cell_w - 4.0).max(2.0),
                    (cell_h - 4.0).max(2.0),
                    color_at(&theme.palette, 0)
                ));
                out.push_str(&format!(
                    r#"<text x="{:.1}" y="{:.1}" text-anchor="middle" font-size="11" fill="{}">{}</text>"#,
                    x + cell_w / 2.0 - 2.0,
                    y + cell_h / 2.0 + 3.0,
                    esc(&theme.text_color),
                    fmt_val(val)
                ));
            }
            for (xi, lbl) in x_labels.iter().enumerate() {
                out.push_str(&format!(
                    r#"<text x="{:.1}" y="{:.1}" text-anchor="middle" font-size="11" fill="{}">{}</text>"#,
                    left + (xi as f64 + 0.5) * cell_w,
                    top_pad + plot_h + 18.0,
                    esc(&theme.muted_text_color),
                    esc(lbl)
                ));
            }
            for (yi, lbl) in y_labels.iter().enumerate() {
                out.push_str(&format!(
                    r#"<text x="{:.1}" y="{:.1}" text-anchor="end" font-size="11" fill="{}">{}</text>"#,
                    left - 8.0,
                    top_pad + (yi as f64 + 0.5) * cell_h + 4.0,
                    esc(&theme.muted_text_color),
                    esc(lbl)
                ));
            }
        }
        MatrixData::Calendar { entries, .. } => {
            let max_v = entries.iter().map(|(_, v)| *v).fold(1.0_f64, f64::max).max(1.0);
            let cols = entries.len().max(1).min(14);
            let cell = ((plot_w / cols as f64).min(38.0)).max(12.0);
            for (i, (date, val)) in entries.iter().enumerate() {
                let cx = left + (i % cols) as f64 * (cell + 6.0);
                let cy = top_pad + (i / cols) as f64 * (cell + 6.0);
                let op = (val / max_v).clamp(0.12, 1.0);
                out.push_str(&format!(
                    r#"<rect x="{cx:.1}" y="{cy:.1}" width="{cell:.1}" height="{cell:.1}" rx="4" fill="{}" fill-opacity="{op:.2}"/>"#,
                    color_at(&theme.palette, 1)
                ));
                if i < 6 {
                    out.push_str(&format!(
                        r#"<text x="{:.1}" y="{:.1}" text-anchor="middle" font-size="9" fill="{}">{}</text>"#,
                        cx + cell / 2.0,
                        cy + cell + 12.0,
                        esc(&theme.muted_text_color),
                        esc(&date[5..])
                    ));
                }
            }
        }
        MatrixData::Ohlc { entries } => {
            let min_v = entries.iter().map(|e| e.low).fold(f64::INFINITY, f64::min);
            let max_v = entries.iter().map(|e| e.high).fold(f64::NEG_INFINITY, f64::max);
            let span = (max_v - min_v).max(1.0);
            let slot_w = plot_w / entries.len().max(1) as f64;
            for (i, e) in entries.iter().enumerate() {
                let cx = left + (i as f64 + 0.5) * slot_w;
                let y_hi = top_pad + plot_h - ((e.high - min_v) / span) * plot_h;
                let y_lo = top_pad + plot_h - ((e.low - min_v) / span) * plot_h;
                let y_o = top_pad + plot_h - ((e.open - min_v) / span) * plot_h;
                let y_c = top_pad + plot_h - ((e.close - min_v) / span) * plot_h;
                let col = if e.close >= e.open { "#10B981" } else { "#EF4444" };
                let body_y = y_o.min(y_c);
                let body_h = (y_o - y_c).abs().max(2.0);
                out.push_str(&format!(r#"<line x1="{cx:.1}" y1="{y_hi:.1}" x2="{cx:.1}" y2="{y_lo:.1}" stroke="{col}" stroke-width="2"/>"#));
                out.push_str(&format!(r#"<rect x="{:.1}" y="{body_y:.1}" width="18" height="{body_h:.1}" fill="{col}"/>"#, cx - 9.0));
                out.push_str(&format!(
                    r#"<text x="{cx:.1}" y="{:.1}" text-anchor="middle" font-size="11" fill="{}">{}</text>"#,
                    top_pad + plot_h + 18.0,
                    esc(&theme.muted_text_color),
                    esc(&e.label)
                ));
            }
        }
        MatrixData::Boxplot { entries } => {
            let min_v = entries.iter().map(|e| e.min).fold(f64::INFINITY, f64::min);
            let max_v = entries.iter().map(|e| e.max).fold(f64::NEG_INFINITY, f64::max);
            let span = (max_v - min_v).max(1.0);
            let slot_w = plot_w / entries.len().max(1) as f64;
            let color = color_at(&theme.palette, 0);
            for (i, e) in entries.iter().enumerate() {
                let cx = left + (i as f64 + 0.5) * slot_w;
                let y_map = |v: f64| top_pad + plot_h - ((v - min_v) / span) * plot_h;
                let (ymin, yq1, ymed, yq3, ymax) = (y_map(e.min), y_map(e.q1), y_map(e.median), y_map(e.q3), y_map(e.max));
                out.push_str(&format!(r#"<line x1="{cx:.1}" y1="{ymax:.1}" x2="{cx:.1}" y2="{ymin:.1}" stroke="{color}" stroke-width="2"/>"#));
                out.push_str(&format!(r#"<rect x="{:.1}" y="{yq3:.1}" width="32" height="{:.1}" fill="{color}" fill-opacity="0.3" stroke="{color}" stroke-width="2"/>"#, cx - 16.0, (yq1 - yq3).max(2.0)));
                out.push_str(&format!(r#"<line x1="{:.1}" y1="{ymed:.1}" x2="{:.1}" y2="{ymed:.1}" stroke="{color}" stroke-width="3"/>"#, cx - 16.0, cx + 16.0));
                out.push_str(&format!(
                    r#"<text x="{cx:.1}" y="{:.1}" text-anchor="middle" font-size="11" fill="{}">{}</text>"#,
                    top_pad + plot_h + 18.0,
                    esc(&theme.muted_text_color),
                    esc(&e.label)
                ));
            }
        }
    }
}

fn draw_flow(
    out: &mut String,
    f: &FlowData,
    theme: &ThemeTokens,
    w: f64,
    h: f64,
    top_pad: f64,
) {
    let left_x = 120.0;
    let right_x = w - 140.0;
    let plot_h = (h - top_pad - 30.0).max(60.0);

    let sources: Vec<&str> = f
        .links
        .iter()
        .map(|l| l.source.as_str())
        .collect::<std::collections::HashSet<_>>()
        .into_iter()
        .collect();
    let targets: Vec<&str> = f
        .links
        .iter()
        .map(|l| l.target.as_str())
        .collect::<std::collections::HashSet<_>>()
        .into_iter()
        .collect();
    let max_v = f.links.iter().map(|l| l.value).fold(1.0_f64, f64::max).max(1.0);

    let pos_y = |list: &[&str], name: &str| -> f64 {
        let idx = list.iter().position(|&n| n == name).unwrap_or(0);
        top_pad + (idx as f64 + 0.5) * (plot_h / list.len().max(1) as f64)
    };

    for (i, link) in f.links.iter().enumerate() {
        let y1 = pos_y(&sources, &link.source);
        let y2 = pos_y(&targets, &link.target);
        let stroke_w = 2.0 + (link.value / max_v) * 18.0;
        let mid_x = (left_x + right_x) / 2.0;
        out.push_str(&format!(
            r#"<path d="M{left_x:.1},{y1:.1} C{mid_x:.1},{y1:.1} {mid_x:.1},{y2:.1} {right_x:.1},{y2:.1}" fill="none" stroke="{}" stroke-width="{stroke_w:.1}" stroke-opacity="0.48"/>"#,
            color_at(&theme.palette, i)
        ));
    }

    for (i, name) in sources.iter().enumerate() {
        let y = pos_y(&sources, name);
        out.push_str(&format!(
            r#"<rect x="{:.1}" y="{:.1}" width="14" height="24" rx="3" fill="{}"/>"#,
            left_x - 14.0,
            y - 12.0,
            color_at(&theme.palette, i)
        ));
        out.push_str(&format!(
            r#"<text x="{:.1}" y="{:.1}" text-anchor="end" font-size="11" fill="{}">{}</text>"#,
            left_x - 20.0,
            y + 4.0,
            esc(&theme.text_color),
            esc(name)
        ));
    }
    for (i, name) in targets.iter().enumerate() {
        let y = pos_y(&targets, name);
        out.push_str(&format!(
            r#"<rect x="{right_x:.1}" y="{:.1}" width="14" height="24" rx="3" fill="{}"/>"#,
            y - 12.0,
            color_at(&theme.palette, i + 2)
        ));
        out.push_str(&format!(
            r#"<text x="{:.1}" y="{:.1}" font-size="11" fill="{}">{}</text>"#,
            right_x + 20.0,
            y + 4.0,
            esc(&theme.text_color),
            esc(name)
        ));
    }
}

fn draw_hierarchy(
    out: &mut String,
    hd: &HierarchyData,
    theme: &ThemeTokens,
    w: f64,
    h: f64,
    top_pad: f64,
) {
    let mut leaves = Vec::new();
    for root in &hd.roots {
        collect_leaves(root, &mut leaves);
    }
    let total: f64 = leaves.iter().map(|(_, v)| *v).sum::<f64>().max(1e-9);
    let pad = 20.0;
    let mut x = pad;
    let usable_w = (w - pad * 2.0).max(40.0);
    let usable_h = (h - top_pad - pad).max(40.0);

    for (i, (name, val)) in leaves.iter().enumerate() {
        let bw = (val / total) * usable_w;
        out.push_str(&format!(
            r#"<rect x="{:.1}" y="{top_pad:.1}" width="{:.1}" height="{usable_h:.1}" rx="6" fill="{}" stroke="{}" stroke-width="2"/>"#,
            x,
            (bw - 2.0).max(4.0),
            color_at(&theme.palette, i),
            esc(&theme.background)
        ));
        if bw > 44.0 {
            out.push_str(&format!(
                r##"<text x="{:.1}" y="{:.1}" text-anchor="middle" font-size="12" font-weight="600" fill="#FFFFFF">{}</text>"##,
                x + bw / 2.0,
                top_pad + usable_h / 2.0,
                esc(name)
            ));
            out.push_str(&format!(
                r##"<text x="{:.1}" y="{:.1}" text-anchor="middle" font-size="11" fill="#F8FAFC">{}</text>"##,
                x + bw / 2.0,
                top_pad + usable_h / 2.0 + 16.0,
                fmt_val(*val)
            ));
        }
        x += bw;
    }
}

fn collect_leaves<'a>(node: &'a HierarchyNode, out: &mut Vec<(&'a str, f64)>) {
    if node.children.is_empty() {
        out.push((node.name.as_str(), node.value.unwrap_or(0.0).max(0.0)));
    } else {
        for c in &node.children {
            collect_leaves(c, out);
        }
    }
}

fn draw_metric(
    out: &mut String,
    md: &MetricData,
    variant: &str,
    theme: &ThemeTokens,
    w: f64,
    h: f64,
    top_pad: f64,
) {
    let item = match md.items.first() {
        Some(i) => i,
        None => return,
    };
    let unit = item.unit.as_deref().unwrap_or("");
    let ratio = ((item.value - item.min) / (item.max - item.min).max(1e-9)).clamp(0.0, 1.0);
    let primary = color_at(&theme.palette, 0);

    if variant == "bullet" {
        let left = 110.0;
        let bar_w = (w - left - 60.0).max(60.0);
        let row_h = ((h - top_pad - 36.0) / md.items.len().max(1) as f64).min(76.0);
        for (i, it) in md.items.iter().enumerate() {
            let cy = top_pad + (i as f64 + 0.5) * row_h;
            let r = ((it.value - it.min) / (it.max - it.min).max(1e-9)).clamp(0.0, 1.0);
            out.push_str(&format!(
                r#"<text x="{:.1}" y="{:.1}" text-anchor="end" font-size="12" fill="{}">{}</text>"#,
                left - 12.0,
                cy + 4.0,
                esc(&theme.text_color),
                esc(&it.label)
            ));
            out.push_str(&format!(
                r#"<rect x="{left:.1}" y="{:.1}" width="{bar_w:.1}" height="28" rx="4" fill="{}"/>"#,
                cy - 14.0,
                esc(&theme.grid_line_color)
            ));
            out.push_str(&format!(
                r#"<rect x="{left:.1}" y="{:.1}" width="{:.1}" height="14" rx="3" fill="{primary}"/>"#,
                cy - 7.0,
                bar_w * r
            ));
            if let Some(target) = it.target {
                let tr = ((target - it.min) / (it.max - it.min).max(1e-9)).clamp(0.0, 1.0);
                let tx = left + bar_w * tr;
                out.push_str(&format!(
                    r##"<line x1="{tx:.1}" y1="{:.1}" x2="{tx:.1}" y2="{:.1}" stroke="#EF4444" stroke-width="3.5"/>"##,
                    cy - 18.0,
                    cy + 18.0
                ));
            }
            out.push_str(&format!(
                r#"<text x="{:.1}" y="{:.1}" font-size="11" fill="{}">{}{}</text>"#,
                left + bar_w + 8.0,
                cy + 4.0,
                esc(&theme.text_color),
                fmt_val(it.value),
                esc(it.unit.as_deref().unwrap_or(""))
            ));
        }
        return;
    }

    // Gauge / Progress Ring
    let cx = w / 2.0;
    let cy = top_pad + (h - top_pad - 24.0) / 2.0;
    let r = ((h - top_pad - 56.0).min(w - 80.0) / 2.0).max(32.0);
    let circ = 2.0 * PI * r;
    let dash = circ * ratio;
    out.push_str(&format!(
        r#"<circle cx="{cx:.1}" cy="{cy:.1}" r="{r:.1}" fill="none" stroke="{}" stroke-width="18"/>"#,
        esc(&theme.grid_line_color)
    ));
    out.push_str(&format!(
        r#"<circle cx="{cx:.1}" cy="{cy:.1}" r="{r:.1}" fill="none" stroke="{primary}" stroke-width="18" stroke-linecap="round" stroke-dasharray="{dash:.1} {circ:.1}" transform="rotate(-90 {cx:.1} {cy:.1})"/>"#
    ));
    out.push_str(&format!(
        r#"<text x="{cx:.1}" y="{:.1}" text-anchor="middle" font-size="28" font-weight="700" fill="{}">{}{}</text>"#,
        cy + 8.0,
        esc(&theme.text_color),
        fmt_val(item.value),
        esc(unit)
    ));
    out.push_str(&format!(
        r#"<text x="{cx:.1}" y="{:.1}" text-anchor="middle" font-size="12" fill="{}">{}</text>"#,
        cy + 30.0,
        esc(&theme.muted_text_color),
        esc(&item.label)
    ));
}

fn draw_grid(
    out: &mut String,
    left: f64,
    top: f64,
    plot_w: f64,
    plot_h: f64,
    max_val: f64,
    pct: bool,
    theme: &ThemeTokens,
) {
    for step in 0..=4 {
        let frac = step as f64 / 4.0;
        let y = top + plot_h - frac * plot_h;
        let label = if pct {
            format!("{:.0}%", max_val * frac)
        } else {
            fmt_val(max_val * frac)
        };
        out.push_str(&format!(
            r#"<line x1="{left:.1}" y1="{y:.1}" x2="{:.1}" y2="{y:.1}" stroke="{}" stroke-width="1"/>"#,
            left + plot_w,
            esc(&theme.grid_line_color)
        ));
        out.push_str(&format!(
            r#"<text x="{:.1}" y="{:.1}" text-anchor="end" font-size="10" fill="{}">{label}</text>"#,
            left - 8.0,
            y + 3.0,
            esc(&theme.muted_text_color)
        ));
    }
}

fn draw_legend(out: &mut String, items: &[&str], w: f64, y: f64, theme: &ThemeTokens) {
    let spacing = 92.0;
    let total_w = items.len().min(6) as f64 * spacing;
    let mut x = (w - total_w) / 2.0;
    for (i, &name) in items.iter().take(6).enumerate() {
        out.push_str(&format!(
            r#"<rect x="{x:.1}" y="{:.1}" width="10" height="10" rx="2" fill="{}"/>"#,
            y - 8.0,
            color_at(&theme.palette, i)
        ));
        out.push_str(&format!(
            r#"<text x="{:.1}" y="{y:.1}" font-size="11" fill="{}">{}</text>"#,
            x + 14.0,
            esc(&theme.muted_text_color),
            esc(name)
        ));
        x += spacing;
    }
}

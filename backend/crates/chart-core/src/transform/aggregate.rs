use crate::shapes::{AxisKind, BoxplotPoint, DataSeries, SeriesData};
use crate::spec::SortOrder;

/// Ordena rótulos e todas as séries alinhadas usando a primeira série como critério.
/// Valores ausentes (`None`) ou `NaN` ficam sempre ao final.
pub fn sort_series(data: &SeriesData, order: SortOrder) -> SeriesData {
    if data.labels.len() <= 1 || data.series.is_empty() {
        return data.clone();
    }

    let first = &data.series[0];
    let mut indices: Vec<usize> = (0..data.labels.len()).collect();
    indices.sort_by(|&a, &b| {
        let va = first.values.get(a).copied().flatten().filter(|v| v.is_finite());
        let vb = first.values.get(b).copied().flatten().filter(|v| v.is_finite());
        match (va, vb) {
            (Some(x), Some(y)) => match order {
                SortOrder::Asc => x.partial_cmp(&y).unwrap_or(std::cmp::Ordering::Equal),
                SortOrder::Desc => y.partial_cmp(&x).unwrap_or(std::cmp::Ordering::Equal),
            },
            (Some(_), None) => std::cmp::Ordering::Less,
            (None, Some(_)) => std::cmp::Ordering::Greater,
            (None, None) => std::cmp::Ordering::Equal,
        }
    });

    let labels = indices.iter().map(|&i| data.labels[i].clone()).collect();
    let series = data
        .series
        .iter()
        .map(|s| DataSeries {
            name: s.name.clone(),
            values: indices
                .iter()
                .map(|&i| s.values.get(i).copied().flatten())
                .collect(),
        })
        .collect();

    SeriesData {
        labels,
        series,
        unit: data.unit.clone(),
        x_axis_kind: data.x_axis_kind,
    }
}

/// Agrupa categorias excedentes em "Outros" mantendo as `top_n` maiores por soma absoluta.
pub fn aggregate_top_n(data: &SeriesData, top_n: usize) -> SeriesData {
    if top_n == 0 || data.labels.len() <= top_n {
        return data.clone();
    }

    let mut indexed: Vec<(usize, f64)> = (0..data.labels.len())
        .map(|i| {
            let total: f64 = data
                .series
                .iter()
                .filter_map(|s| s.values.get(i).copied().flatten())
                .map(|v| v.abs())
                .sum();
            (i, total)
        })
        .collect();

    indexed.sort_by(|a, b| b.1.partial_cmp(&a.1).unwrap_or(std::cmp::Ordering::Equal));

    let keep: Vec<usize> = indexed.iter().take(top_n).map(|(i, _)| *i).collect();
    let rest: Vec<usize> = indexed.iter().skip(top_n).map(|(i, _)| *i).collect();

    let mut labels: Vec<String> = keep.iter().map(|&i| data.labels[i].clone()).collect();
    labels.push("Outros".to_string());

    let series = data
        .series
        .iter()
        .map(|s| {
            let mut vals: Vec<Option<f64>> = keep
                .iter()
                .map(|&i| s.values.get(i).copied().flatten())
                .collect();
            let other_sum: f64 = rest
                .iter()
                .filter_map(|&i| s.values.get(i).copied().flatten())
                .sum();
            vals.push(Some(other_sum));
            DataSeries {
                name: s.name.clone(),
                values: vals,
            }
        })
        .collect();

    SeriesData {
        labels,
        series,
        unit: data.unit.clone(),
        x_axis_kind: data.x_axis_kind,
    }
}

/// Constrói bins de histograma usando a regra de Sturges quando `bin_count` é `None`.
pub fn compute_histogram_bins(values: &[f64], bin_count: Option<usize>) -> SeriesData {
    if values.is_empty() {
        return SeriesData {
            labels: Vec::new(),
            series: Vec::new(),
            unit: None,
            x_axis_kind: AxisKind::Category,
        };
    }

    let min = values.iter().copied().fold(f64::INFINITY, f64::min);
    let max = values.iter().copied().fold(f64::NEG_INFINITY, f64::max);

    let bins = bin_count
        .unwrap_or_else(|| ((values.len() as f64).log2().ceil() as usize + 1).clamp(4, 24));

    if (max - min).abs() < f64::EPSILON {
        return SeriesData {
            labels: vec![format!("{min:.1}")],
            series: vec![DataSeries {
                name: "Frequência".to_string(),
                values: vec![Some(values.len() as f64)],
            }],
            unit: None,
            x_axis_kind: AxisKind::Category,
        };
    }

    let width = (max - min) / bins as f64;
    let mut counts = vec![0usize; bins];

    for &v in values {
        let mut idx = ((v - min) / width).floor() as usize;
        if idx >= bins {
            idx = bins - 1;
        }
        counts[idx] += 1;
    }

    let labels = (0..bins)
        .map(|i| {
            let start = min + i as f64 * width;
            let end = start + width;
            format!("{start:.0}–{end:.0}")
        })
        .collect();

    SeriesData {
        labels,
        series: vec![DataSeries {
            name: "Frequência".to_string(),
            values: counts.into_iter().map(|c| Some(c as f64)).collect(),
        }],
        unit: None,
        x_axis_kind: AxisKind::Category,
    }
}

/// Calcula o resumo de 5 números (min, Q1, mediana, Q3, max) para um `BoxplotPoint`.
pub fn compute_boxplot(label: impl Into<String>, raw: &[f64]) -> Option<BoxplotPoint> {
    if raw.is_empty() {
        return None;
    }
    let mut sorted = raw.to_vec();
    sorted.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));

    let percentile = |p: f64| -> f64 {
        let n = sorted.len();
        if n == 1 {
            return sorted[0];
        }
        let pos = p * (n - 1) as f64;
        let lo = pos.floor() as usize;
        let hi = pos.ceil() as usize;
        let frac = pos - lo as f64;
        sorted[lo] * (1.0 - frac) + sorted[hi] * frac
    };

    Some(BoxplotPoint {
        label: label.into(),
        min: sorted[0],
        q1: percentile(0.25),
        median: percentile(0.50),
        q3: percentile(0.75),
        max: sorted[sorted.len() - 1],
    })
}

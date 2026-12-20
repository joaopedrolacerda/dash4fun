use std::collections::HashMap;

use serde::{Deserialize, Serialize};

use crate::lexer::fold_pt;
use crate::shapes::{DataSeries, SeriesData};
use crate::spec::SortOrder;
use crate::transform::{aggregate_top_n, sort_series};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AggOp {
    Sum,
    Count,
    Avg,
    Median,
    Min,
    Max,
    First,
    Last,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum CompareOp {
    Gt,
    Gte,
    Lt,
    Lte,
    Eq,
    Neq,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum LabelMatchOp {
    Contains,
    StartsWith,
    Equals,
    NotEquals,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum FillStrategy {
    Zero,
    Avg,
    Prev,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SeriesMathOp {
    Add,
    Sub,
    Mul,
    Div,
    PctOf,
}

/// Operação determinística e segura (zero `eval`) aplicada sobre `SeriesData`.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "op", rename_all = "snake_case")]
pub enum TransformStep {
    GroupBy {
        agg: AggOp,
    },
    FilterValue {
        cmp: CompareOp,
        value: f64,
    },
    FilterLabel {
        mode: LabelMatchOp,
        pattern: String,
    },
    DropNulls,
    FillNulls {
        strategy: FillStrategy,
    },
    NormalizePct,
    CumulativeSum,
    MovingAverage {
        window: usize,
    },
    PctChange,
    Diff,
    Scale {
        factor: f64,
    },
    Round {
        decimals: u32,
    },
    DeriveSeries {
        name: String,
        left: String,
        right: String,
        math: SeriesMathOp,
    },
    Sort {
        order: SortOrder,
    },
    TopN {
        limit: usize,
    },
}

/// Executa uma lista ordenada de operadores determinísticos sobre `SeriesData`.
pub fn apply_transform_steps(data: &SeriesData, steps: &[TransformStep]) -> SeriesData {
    let mut current = data.clone();
    for step in steps {
        current = match step {
            TransformStep::GroupBy { agg } => apply_group_by(&current, *agg),
            TransformStep::FilterValue { cmp, value } => apply_filter_value(&current, *cmp, *value),
            TransformStep::FilterLabel { mode, pattern } => {
                apply_filter_label(&current, *mode, pattern)
            }
            TransformStep::DropNulls => apply_drop_nulls(&current),
            TransformStep::FillNulls { strategy } => apply_fill_nulls(&current, *strategy),
            TransformStep::NormalizePct => apply_normalize_pct(&current),
            TransformStep::CumulativeSum => apply_cumsum(&current),
            TransformStep::MovingAverage { window } => apply_moving_average(&current, *window),
            TransformStep::PctChange => apply_pct_change(&current),
            TransformStep::Diff => apply_diff(&current),
            TransformStep::Scale { factor } => apply_scale(&current, *factor),
            TransformStep::Round { decimals } => apply_round(&current, *decimals),
            TransformStep::DeriveSeries {
                name,
                left,
                right,
                math,
            } => apply_derive_series(&current, name, left, right, *math),
            TransformStep::Sort { order } => sort_series(&current, *order),
            TransformStep::TopN { limit } => aggregate_top_n(&current, *limit),
        };
    }
    current
}

fn apply_group_by(data: &SeriesData, agg: AggOp) -> SeriesData {
    if data.labels.is_empty() || data.series.is_empty() {
        return data.clone();
    }

    let mut order: Vec<String> = Vec::new();
    let mut groups: HashMap<String, Vec<usize>> = HashMap::new();

    for (idx, raw_label) in data.labels.iter().enumerate() {
        let key = raw_label.trim().to_string();
        if !groups.contains_key(&key) {
            order.push(key.clone());
        }
        groups.entry(key).or_default().push(idx);
    }

    let series: Vec<DataSeries> = data
        .series
        .iter()
        .map(|s| {
            let values = order
                .iter()
                .map(|key| {
                    let idxs = &groups[key];
                    let nums: Vec<f64> = idxs
                        .iter()
                        .filter_map(|&i| s.values.get(i).copied().flatten())
                        .filter(|v| v.is_finite())
                        .collect();
                    compute_agg(&nums, idxs.len(), agg)
                })
                .collect();
            DataSeries {
                name: s.name.clone(),
                values,
            }
        })
        .collect();

    SeriesData {
        labels: order,
        series,
        unit: if agg == AggOp::Count {
            Some("un".to_string())
        } else {
            data.unit.clone()
        },
        x_axis_kind: data.x_axis_kind,
    }
}

fn compute_agg(nums: &[f64], raw_count: usize, agg: AggOp) -> Option<f64> {
    match agg {
        AggOp::Count => Some(raw_count as f64),
        AggOp::Sum => {
            if nums.is_empty() {
                None
            } else {
                Some(nums.iter().sum())
            }
        }
        AggOp::Avg => {
            if nums.is_empty() {
                None
            } else {
                Some(nums.iter().sum::<f64>() / nums.len() as f64)
            }
        }
        AggOp::Median => {
            if nums.is_empty() {
                return None;
            }
            let mut sorted = nums.to_vec();
            sorted.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
            let mid = sorted.len() / 2;
            if sorted.len() % 2 == 0 {
                Some((sorted[mid - 1] + sorted[mid]) / 2.0)
            } else {
                Some(sorted[mid])
            }
        }
        AggOp::Min => nums.iter().copied().reduce(f64::min),
        AggOp::Max => nums.iter().copied().reduce(f64::max),
        AggOp::First => nums.first().copied(),
        AggOp::Last => nums.last().copied(),
    }
}

fn keep_indices(data: &SeriesData, keep: &[usize]) -> SeriesData {
    let labels = keep.iter().map(|&i| data.labels[i].clone()).collect();
    let series = data
        .series
        .iter()
        .map(|s| DataSeries {
            name: s.name.clone(),
            values: keep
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

fn apply_filter_value(data: &SeriesData, cmp: CompareOp, target: f64) -> SeriesData {
    if data.series.is_empty() {
        return data.clone();
    }
    let first = &data.series[0];
    let keep: Vec<usize> = (0..data.labels.len())
        .filter(|&i| {
            let Some(v) = first.values.get(i).copied().flatten() else {
                return false;
            };
            match cmp {
                CompareOp::Gt => v > target,
                CompareOp::Gte => v >= target,
                CompareOp::Lt => v < target,
                CompareOp::Lte => v <= target,
                CompareOp::Eq => (v - target).abs() < 1e-9,
                CompareOp::Neq => (v - target).abs() >= 1e-9,
            }
        })
        .collect();
    keep_indices(data, &keep)
}

fn apply_filter_label(data: &SeriesData, mode: LabelMatchOp, pattern: &str) -> SeriesData {
    let p = fold_pt(pattern.trim());
    if p.is_empty() {
        return data.clone();
    }
    let keep: Vec<usize> = data
        .labels
        .iter()
        .enumerate()
        .filter(|(_, lbl)| {
            let f = fold_pt(lbl.trim());
            match mode {
                LabelMatchOp::Contains => f.contains(&p),
                LabelMatchOp::StartsWith => f.starts_with(&p),
                LabelMatchOp::Equals => f == p,
                LabelMatchOp::NotEquals => f != p,
            }
        })
        .map(|(i, _)| i)
        .collect();
    keep_indices(data, &keep)
}

fn apply_drop_nulls(data: &SeriesData) -> SeriesData {
    let keep: Vec<usize> = (0..data.labels.len())
        .filter(|&i| {
            data.series
                .iter()
                .all(|s| s.values.get(i).copied().flatten().is_some())
        })
        .collect();
    keep_indices(data, &keep)
}

fn apply_fill_nulls(data: &SeriesData, strategy: FillStrategy) -> SeriesData {
    let series = data
        .series
        .iter()
        .map(|s| {
            let avg = {
                let valid: Vec<f64> = s.values.iter().flatten().copied().collect();
                if valid.is_empty() {
                    0.0
                } else {
                    valid.iter().sum::<f64>() / valid.len() as f64
                }
            };
            let mut last = 0.0;
            let values = s
                .values
                .iter()
                .map(|v| match v {
                    Some(x) => {
                        last = *x;
                        Some(*x)
                    }
                    None => Some(match strategy {
                        FillStrategy::Zero => 0.0,
                        FillStrategy::Avg => avg,
                        FillStrategy::Prev => last,
                    }),
                })
                .collect();
            DataSeries {
                name: s.name.clone(),
                values,
            }
        })
        .collect();

    SeriesData {
        labels: data.labels.clone(),
        series,
        unit: data.unit.clone(),
        x_axis_kind: data.x_axis_kind,
    }
}

fn apply_normalize_pct(data: &SeriesData) -> SeriesData {
    let series = data
        .series
        .iter()
        .map(|s| {
            let total: f64 = s.values.iter().flatten().map(|v| v.abs()).sum();
            let values = if total.abs() < 1e-12 {
                s.values.iter().map(|_| Some(0.0)).collect()
            } else {
                s.values
                    .iter()
                    .map(|v| v.map(|x| ((x / total) * 1000.0).round() / 10.0))
                    .collect()
            };
            DataSeries {
                name: s.name.clone(),
                values,
            }
        })
        .collect();

    SeriesData {
        labels: data.labels.clone(),
        series,
        unit: Some("%".to_string()),
        x_axis_kind: data.x_axis_kind,
    }
}

fn apply_cumsum(data: &SeriesData) -> SeriesData {
    let series = data
        .series
        .iter()
        .map(|s| {
            let mut acc = 0.0;
            let values = s
                .values
                .iter()
                .map(|v| {
                    if let Some(x) = v {
                        acc += *x;
                        Some(acc)
                    } else {
                        Some(acc)
                    }
                })
                .collect();
            DataSeries {
                name: s.name.clone(),
                values,
            }
        })
        .collect();

    SeriesData {
        labels: data.labels.clone(),
        series,
        unit: data.unit.clone(),
        x_axis_kind: data.x_axis_kind,
    }
}

fn apply_moving_average(data: &SeriesData, window: usize) -> SeriesData {
    let w = window.max(1);
    let series = data
        .series
        .iter()
        .map(|s| {
            let values = (0..s.values.len())
                .map(|i| {
                    let start = i.saturating_sub(w - 1);
                    let slice: Vec<f64> = s.values[start..=i].iter().flatten().copied().collect();
                    if slice.is_empty() {
                        None
                    } else {
                        let mean = slice.iter().sum::<f64>() / slice.len() as f64;
                        Some((mean * 100.0).round() / 100.0)
                    }
                })
                .collect();
            DataSeries {
                name: s.name.clone(),
                values,
            }
        })
        .collect();

    SeriesData {
        labels: data.labels.clone(),
        series,
        unit: data.unit.clone(),
        x_axis_kind: data.x_axis_kind,
    }
}

fn apply_pct_change(data: &SeriesData) -> SeriesData {
    let series = data
        .series
        .iter()
        .map(|s| {
            let mut prev: Option<f64> = None;
            let values = s
                .values
                .iter()
                .map(|v| {
                    let cur = (*v)?;
                    let out = match prev {
                        Some(p) if p.abs() > 1e-12 => Some((((cur - p) / p.abs()) * 1000.0).round() / 10.0),
                        _ => Some(0.0),
                    };
                    prev = Some(cur);
                    out
                })
                .collect();
            DataSeries {
                name: s.name.clone(),
                values,
            }
        })
        .collect();

    SeriesData {
        labels: data.labels.clone(),
        series,
        unit: Some("%".to_string()),
        x_axis_kind: data.x_axis_kind,
    }
}

fn apply_diff(data: &SeriesData) -> SeriesData {
    let series = data
        .series
        .iter()
        .map(|s| {
            let mut prev: Option<f64> = None;
            let values = s
                .values
                .iter()
                .map(|v| {
                    let cur = (*v)?;
                    let out = prev.map(|p| cur - p).unwrap_or(0.0);
                    prev = Some(cur);
                    Some(out)
                })
                .collect();
            DataSeries {
                name: s.name.clone(),
                values,
            }
        })
        .collect();

    SeriesData {
        labels: data.labels.clone(),
        series,
        unit: data.unit.clone(),
        x_axis_kind: data.x_axis_kind,
    }
}

fn apply_scale(data: &SeriesData, factor: f64) -> SeriesData {
    let series = data
        .series
        .iter()
        .map(|s| DataSeries {
            name: s.name.clone(),
            values: s.values.iter().map(|v| v.map(|x| x * factor)).collect(),
        })
        .collect();
    SeriesData {
        labels: data.labels.clone(),
        series,
        unit: data.unit.clone(),
        x_axis_kind: data.x_axis_kind,
    }
}

fn apply_round(data: &SeriesData, decimals: u32) -> SeriesData {
    let factor = 10_f64.powi(decimals.min(6) as i32);
    let series = data
        .series
        .iter()
        .map(|s| DataSeries {
            name: s.name.clone(),
            values: s
                .values
                .iter()
                .map(|v| v.map(|x| (x * factor).round() / factor))
                .collect(),
        })
        .collect();
    SeriesData {
        labels: data.labels.clone(),
        series,
        unit: data.unit.clone(),
        x_axis_kind: data.x_axis_kind,
    }
}

fn resolve_series<'a>(series: &'a [DataSeries], key: &str) -> Option<&'a DataSeries> {
    let k = key.trim();
    if let Some(s) = series.iter().find(|s| s.name.eq_ignore_ascii_case(k)) {
        return Some(s);
    }
    if let Ok(idx1) = k.parse::<usize>() {
        if idx1 >= 1 {
            return series.get(idx1 - 1);
        }
    }
    None
}

fn apply_derive_series(
    data: &SeriesData,
    name: &str,
    left: &str,
    right: &str,
    math: SeriesMathOp,
) -> SeriesData {
    let (Some(ls), Some(rs)) = (resolve_series(&data.series, left), resolve_series(&data.series, right)) else {
        return data.clone();
    };

    let values: Vec<Option<f64>> = (0..data.labels.len())
        .map(|i| {
            let a = ls.values.get(i).copied().flatten()?;
            let b = rs.values.get(i).copied().flatten()?;
            match math {
                SeriesMathOp::Add => Some(a + b),
                SeriesMathOp::Sub => Some(a - b),
                SeriesMathOp::Mul => Some(a * b),
                SeriesMathOp::Div => {
                    if b.abs() < 1e-12 {
                        None
                    } else {
                        Some(((a / b) * 100.0).round() / 100.0)
                    }
                }
                SeriesMathOp::PctOf => {
                    if b.abs() < 1e-12 {
                        None
                    } else {
                        Some(((a / b) * 1000.0).round() / 10.0)
                    }
                }
            }
        })
        .collect();

    let mut series = data.series.clone();
    let final_name = if name.trim().is_empty() {
        "Derivada".to_string()
    } else {
        name.trim().to_string()
    };
    series.push(DataSeries {
        name: final_name,
        values,
    });

    SeriesData {
        labels: data.labels.clone(),
        series,
        unit: data.unit.clone(),
        x_axis_kind: data.x_axis_kind,
    }
}

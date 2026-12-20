use crate::shapes::{DataSeries, SeriesData};

/// Algoritmo determinístico *Largest-Triangle-Three-Buckets* (LTTB).
/// Reduz uma série `(x, y)` preservando o primeiro e o último ponto, além dos picos
/// e vales visualmente mais relevantes. Ideal para séries temporais massivas (milhões de pontos).
pub fn downsample_points(data: &[(f64, f64)], threshold: usize) -> Vec<(f64, f64)> {
    let n = data.len();
    if threshold >= n || threshold == 0 {
        return data.to_vec();
    }
    if threshold == 1 {
        return vec![data[0]];
    }
    if threshold == 2 {
        return vec![data[0], data[n - 1]];
    }

    let mut sampled = Vec::with_capacity(threshold);
    sampled.push(data[0]);

    let bucket_size = (n - 2) as f64 / (threshold - 2) as f64;
    let mut a = 0usize;

    for i in 0..(threshold - 2) {
        // Ponto médio do próximo bucket
        let avg_start = ((i + 1) as f64 * bucket_size).floor() as usize + 1;
        let avg_end = (((i + 2) as f64 * bucket_size).floor() as usize + 1).min(n);
        let avg_len = (avg_end.saturating_sub(avg_start)).max(1) as f64;

        let mut avg_x = 0.0_f64;
        let mut avg_y = 0.0_f64;
        for pt in &data[avg_start..avg_end.min(n)] {
            avg_x += pt.0;
            avg_y += pt.1;
        }
        avg_x /= avg_len;
        avg_y /= avg_len;

        // Intervalo do bucket atual
        let range_offs = (i as f64 * bucket_size).floor() as usize + 1;
        let range_to = (((i + 1) as f64 * bucket_size).floor() as usize + 1).min(n - 1);

        let point_ax = data[a].0;
        let point_ay = data[a].1;

        let mut max_area = -1.0_f64;
        let mut next_a = range_offs;

        for (idx, pt) in data[range_offs..range_to].iter().enumerate() {
            let area = ((point_ax - avg_x) * (pt.1 - point_ay)
                - (point_ax - pt.0) * (avg_y - point_ay))
                .abs();
            if area > max_area {
                max_area = area;
                next_a = range_offs + idx;
            }
        }

        sampled.push(data[next_a]);
        a = next_a;
    }

    sampled.push(data[n - 1]);
    sampled
}

/// Retorna os índices selecionados pelo LTTB para manter rótulos e múltiplas séries alinhados.
fn lttb_indices(values: &[f64], threshold: usize) -> Vec<usize> {
    let n = values.len();
    if threshold >= n || threshold == 0 {
        return (0..n).collect();
    }
    if threshold == 1 {
        return vec![0];
    }
    if threshold == 2 {
        return vec![0, n - 1];
    }

    let mut indices = Vec::with_capacity(threshold);
    indices.push(0);

    let bucket_size = (n - 2) as f64 / (threshold - 2) as f64;
    let mut a = 0usize;

    for i in 0..(threshold - 2) {
        let avg_start = ((i + 1) as f64 * bucket_size).floor() as usize + 1;
        let avg_end = (((i + 2) as f64 * bucket_size).floor() as usize + 1).min(n);
        let avg_len = (avg_end.saturating_sub(avg_start)).max(1) as f64;

        let mut avg_x = 0.0_f64;
        let mut avg_y = 0.0_f64;
        for (offset, &y) in values[avg_start..avg_end].iter().enumerate() {
            avg_x += (avg_start + offset) as f64;
            avg_y += y;
        }
        avg_x /= avg_len;
        avg_y /= avg_len;

        let range_offs = (i as f64 * bucket_size).floor() as usize + 1;
        let range_to = (((i + 1) as f64 * bucket_size).floor() as usize + 1).min(n - 1);

        let ax = a as f64;
        let ay = values[a];

        let mut max_area = -1.0_f64;
        let mut next_a = range_offs;

        for (offset, &y) in values[range_offs..range_to].iter().enumerate() {
            let x = (range_offs + offset) as f64;
            let area = ((ax - avg_x) * (y - ay) - (ax - x) * (avg_y - ay)).abs();
            if area > max_area {
                max_area = area;
                next_a = range_offs + offset;
            }
        }

        indices.push(next_a);
        a = next_a;
    }

    indices.push(n - 1);
    indices
}

/// Aplica downsampling LTTB em um `SeriesData` mantendo todas as séries alinhadas nos mesmos índices.
/// Retorna `(series_reduzido, downsampled)`.
pub fn downsample_series(data: &SeriesData, max_points_per_series: usize) -> (SeriesData, bool) {
    let n = data.labels.len();
    if max_points_per_series == 0 || n <= max_points_per_series || data.series.is_empty() {
        return (data.clone(), false);
    }

    // Usa a primeira série como referência para os índices (preserva alinhamento no eixo X)
    let ref_values: Vec<f64> = data.series[0]
        .values
        .iter()
        .map(|v| v.unwrap_or(0.0))
        .collect();
    let keep_indices = lttb_indices(&ref_values, max_points_per_series);

    let labels = keep_indices.iter().map(|&i| data.labels[i].clone()).collect();
    let series = data
        .series
        .iter()
        .map(|s| DataSeries {
            name: s.name.clone(),
            values: keep_indices
                .iter()
                .map(|&i| s.values.get(i).copied().flatten())
                .collect(),
        })
        .collect();

    (
        SeriesData {
            labels,
            series,
            unit: data.unit.clone(),
            x_axis_kind: data.x_axis_kind,
        },
        true,
    )
}

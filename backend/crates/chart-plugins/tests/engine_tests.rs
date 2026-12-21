use chart_core::{
    parse_localized_number,
    transform::{aggregate_top_n, compute_boxplot, compute_histogram_bins, downsample_points},
    AxisKind, CanonicalData, ChartBuildInput, ChartEngine, ChartMetadata, ChartPlugin, CoreError,
    DataSeries, DataShapeKind, GenerateOptions, MatrixKind, ParseContext, ParsedInput,
    ParserPlugin, SeriesData, ThemePlugin,
};
use chart_plugins::default_engine;
use serde_json::{json, Value};

#[test]
fn test_pt_br_and_en_number_normalization() {
    let cases = vec![
        ("R$ 1.200,50", 1200.5, Some("R$")),
        ("14,5k", 14500.0, None),
        ("1,5 mil", 1500.0, None),
        ("2,3 milhões", 2_300_000.0, None),
        ("1,2 bi", 1_200_000_000.0, None),
        ("40%", 40.0, Some("%")),
        ("$1,200.50", 1200.5, Some("$")),
        ("-R$ 50,25", -50.25, None),
        ("R$ -50,25", -50.25, Some("R$")),
        ("1.200", 1200.0, None),
    ];

    for (raw, expected_val, expected_unit) in cases {
        let parsed = parse_localized_number(raw)
            .unwrap_or_else(|| panic!("falha ao normalizar número: '{raw}'"));
        assert!(
            (parsed.value - expected_val).abs() < 1e-6,
            "para '{raw}', esperado {expected_val}, obteve {}",
            parsed.value
        );
        if let Some(u) = expected_unit {
            assert_eq!(parsed.unit.as_deref(), Some(u), "unidade errada para '{raw}'");
        }
    }
}

#[test]
fn test_catalog_has_35_charts_and_4_themes() {
    let engine = default_engine();
    assert_eq!(engine.list_charts().len(), 35);
    assert_eq!(engine.list_themes().len(), 5);
    assert_eq!(engine.list_parsers().len(), 8);
}

#[test]
fn test_natural_pt_br_prose_infers_line_and_title() {
    let engine = default_engine();
    let input = "Gráfico de linha de receita: em janeiro foi R$ 10 mil, fevereiro 14,5k e março chegou a 22 mil.";
    let spec = engine
        .generate_from_text(input, &GenerateOptions::default())
        .expect("deveria parsear frase natural PT-BR");

    assert_eq!(spec.diagnostics.parser_id, "natural");
    assert_eq!(spec.chart_type, "line");
    assert_eq!(spec.title.as_deref(), Some("Receita"));

    match &spec.data {
        CanonicalData::Series(s) => {
            assert_eq!(s.labels, vec!["Janeiro", "Fevereiro", "Março"]);
            assert_eq!(
                s.series[0].values,
                vec![Some(10_000.0), Some(14_500.0), Some(22_000.0)]
            );
            assert_eq!(s.x_axis_kind, AxisKind::Temporal);
        }
        other => panic!("esperado Series, obteve {other:?}"),
    }
}

#[test]
fn test_percentage_dsl_infers_donut() {
    let engine = default_engine();
    let input = "Chrome: 64%\nSafari: 19%\nFirefox: 9%\nOutros: 8%";
    let spec = engine
        .generate_from_text(input, &GenerateOptions::default())
        .unwrap();
    assert_eq!(spec.diagnostics.parser_id, "dsl");
    assert_eq!(spec.chart_type, "donut");
}

#[test]
fn test_markdown_and_csv_tables() {
    let engine = default_engine();
    let md = "| Mês | Receita | Custo |\n| --- | ---: | ---: |\n| Jan | 100 | 60 |\n| Fev | 135 | 72 |";
    let spec_md = engine
        .generate_from_text(md, &GenerateOptions::default())
        .unwrap();
    assert_eq!(spec_md.diagnostics.parser_id, "table");
    assert_eq!(spec_md.chart_type, "line");

    let csv = "Produto,Q1,Q2\nAlpha,120,180\nBeta,90,140";
    let spec_csv = engine
        .generate_from_text(csv, &GenerateOptions::default())
        .unwrap();
    assert_eq!(spec_csv.diagnostics.parser_id, "table");
    assert_eq!(spec_csv.chart_type, "bar");
}

#[test]
fn test_flow_hierarchy_metric_and_matrix_shapes() {
    let engine = default_engine();

    // Flow -> Sankey
    let flow = "Tráfego -> Site: 500\nSite -> Compra: 80";
    let s_flow = engine.generate_from_text(flow, &GenerateOptions::default()).unwrap();
    assert_eq!(s_flow.diagnostics.detected_shape, DataShapeKind::Flow);
    assert_eq!(s_flow.chart_type, "sankey");

    // Hierarchy (path & indented) -> Treemap
    let h_path = "Empresa > Tech > Backend: 12\nEmpresa > Tech > Frontend: 8";
    let s_h = engine.generate_from_text(h_path, &GenerateOptions::default()).unwrap();
    assert_eq!(s_h.diagnostics.detected_shape, DataShapeKind::Hierarchy);
    assert_eq!(s_h.chart_type, "treemap");

    let h_ind = "Empresa\n  Tech\n    Backend: 12\n    Frontend: 8\n  Design: 5";
    let s_hi = engine.generate_from_text(h_ind, &GenerateOptions::default()).unwrap();
    assert_eq!(s_hi.diagnostics.detected_shape, DataShapeKind::Hierarchy);
    assert_eq!(s_hi.chart_type, "treemap");

    // Metric -> Gauge / Bullet
    let gauge = engine.generate_from_text("progresso 65%", &GenerateOptions::default()).unwrap();
    assert_eq!(gauge.diagnostics.detected_shape, DataShapeKind::Metric);
    assert_eq!(gauge.chart_type, "gauge");

    let bullet = engine
        .generate_from_text("SLA: 94,5% (meta 98%)", &GenerateOptions::default())
        .unwrap();
    assert_eq!(bullet.diagnostics.detected_shape, DataShapeKind::Metric);
    assert_eq!(bullet.chart_type, "bullet");

    // Matrix: Scatter, Bubble, Heatmap, Calendar, OHLC, Boxplot
    let scatter = engine
        .generate_from_text("(10, 20)\n(30, 45)\n(50, 60)", &GenerateOptions::default())
        .unwrap();
    assert_eq!(scatter.diagnostics.detected_matrix_kind, Some(MatrixKind::Points));
    assert_eq!(scatter.chart_type, "scatter");

    let bubble = engine
        .generate_from_text("A: (10, 20, 50)\nB: (30, 45, 90)", &GenerateOptions::default())
        .unwrap();
    assert_eq!(bubble.chart_type, "bubble");

    let heatmap = engine
        .generate_from_text("Seg / Manhã: 12\nSeg / Tarde: 45\nTer / Manhã: 22\nTer / Tarde: 38", &GenerateOptions::default())
        .unwrap();
    assert_eq!(heatmap.diagnostics.detected_matrix_kind, Some(MatrixKind::Grid));
    assert_eq!(heatmap.chart_type, "heatmap");

    let calendar = engine
        .generate_from_text("2026-01-01: 4\n2026-01-02: 9\n2026-01-03: 15", &GenerateOptions::default())
        .unwrap();
    assert_eq!(calendar.diagnostics.detected_matrix_kind, Some(MatrixKind::Calendar));
    assert_eq!(calendar.chart_type, "calendar-heatmap");

    let ohlc = engine
        .generate_from_text("candlestick\n01/03: 100, 108, 97, 112\n02/03: 108, 103, 101, 110", &GenerateOptions::default())
        .unwrap();
    assert_eq!(ohlc.diagnostics.detected_matrix_kind, Some(MatrixKind::Ohlc));
    assert_eq!(ohlc.chart_type, "candlestick");

    let boxplot = engine
        .generate_from_text("Time A: 10, 12, 15, 18, 25, 30\nTime B: 5, 9, 14, 20, 22, 28", &GenerateOptions::default())
        .unwrap();
    assert_eq!(boxplot.diagnostics.detected_matrix_kind, Some(MatrixKind::Boxplot));
    assert_eq!(boxplot.chart_type, "boxplot");
}

#[test]
fn test_all_35_charts_produce_valid_echarts_series() {
    let engine = default_engine();

    let series_input = "Q1: 100, 60\nQ2: 140, 75\nQ3: 120, 80\nQ4: 190, 95";
    let points_input = "A: (10, 20, 50)\nB: (25, 35, 80)\nC: (40, 15, 30)";
    let grid_input = "Seg / Manhã: 10\nSeg / Tarde: 30\nTer / Manhã: 20\nTer / Tarde: 40";
    let cal_input = "2026-01-01: 3\n2026-01-02: 7\n2026-01-03: 11";
    let ohlc_input = "candlestick\n01/03: 100, 110, 95, 115\n02/03: 110, 105, 102, 112";
    let box_input = "boxplot\nA: 10, 15, 20, 25, 30\nB: 5, 12, 18, 22, 29";
    let flow_input = "A -> B: 100\nB -> C: 60";
    let hier_input = "Root > Child1: 40\nRoot > Child2: 60";
    let metric_input = "KPI: 72 / 100 (meta 85)";

    for meta in engine.list_charts() {
        let input = match meta.id.as_str() {
            "big-number" => "Jan: 120\nFev: 180",
            "scatter" | "bubble" => points_input,
            "heatmap" => grid_input,
            "calendar-heatmap" => cal_input,
            "candlestick" => ohlc_input,
            "boxplot" => box_input,
            "sankey" | "graph" => flow_input,
            "treemap" | "sunburst" | "tree" => hier_input,
            "gauge" | "progress-ring" | "bullet" => metric_input,
            _ => series_input,
        };

        let opts = GenerateOptions {
            chart_type: Some(meta.id.clone()),
            theme: Some("dark".to_string()),
            ..Default::default()
        };
        let spec = engine
            .generate_from_text(input, &opts)
            .unwrap_or_else(|e| panic!("falha ao renderizar '{}': {e}", meta.id));

        let series = spec
            .option
            .get("series")
            .and_then(Value::as_array)
            .unwrap_or_else(|| panic!("chart '{}' não gerou array 'series'", meta.id));
        assert!(!series.is_empty(), "chart '{}' gerou 'series' vazio", meta.id);
    }
}

#[test]
fn test_lttb_downsampling_and_aggregates() {
    let n = 100_000usize;
    let points: Vec<(f64, f64)> = (0..n)
        .map(|i| {
            let x = i as f64;
            let y = if i == 50_000 { 999.0 } else { (x * 0.01).sin() * 10.0 };
            (x, y)
        })
        .collect();

    let reduced = downsample_points(&points, 500);
    assert_eq!(reduced.len(), 500);
    assert_eq!(reduced.first().unwrap().0, 0.0);
    assert_eq!(reduced.last().unwrap().0, (n - 1) as f64);
    assert!(reduced.iter().any(|(_, y)| *y > 900.0), "pico deveria ser preservado pelo LTTB");

    // Engine auto-downsampling em SeriesData grande
    let engine = default_engine();
    let big_series = CanonicalData::Series(SeriesData {
        labels: (0..5000).map(|i| format!("t{i}")).collect(),
        series: vec![DataSeries {
            name: "CPU".into(),
            values: (0..5000).map(|i| Some((i as f64 * 0.05).sin() * 40.0 + 50.0)).collect(),
        }],
        unit: Some("%".into()),
        x_axis_kind: AxisKind::Temporal,
    });
    let spec = engine
        .generate_from_data(big_series, "big-test", &GenerateOptions::default())
        .unwrap();
    assert!(spec.diagnostics.downsampled);
    assert_eq!(spec.diagnostics.original_points, 5000);
    assert_eq!(spec.diagnostics.rendered_points, 2000);

    // Top-N
    let cats = SeriesData {
        labels: (0..8).map(|i| format!("C{i}")).collect(),
        series: vec![DataSeries {
            name: "Vendas".into(),
            values: vec![Some(100.0), Some(80.0), Some(50.0), Some(5.0), Some(4.0), Some(3.0), Some(2.0), Some(1.0)],
        }],
        unit: None,
        x_axis_kind: AxisKind::Category,
    };
    let top3 = aggregate_top_n(&cats, 3);
    assert_eq!(top3.labels.len(), 4);
    assert_eq!(top3.labels[3], "Outros");
    assert_eq!(top3.series[0].values[3], Some(15.0));

    // Histogram & Boxplot
    let hist = compute_histogram_bins(&[1.0, 2.0, 2.5, 5.0, 8.0, 10.0, 12.0, 15.0], Some(4));
    assert_eq!(hist.labels.len(), 4);
    let bp = compute_boxplot("S", &[1.0, 2.0, 3.0, 4.0, 5.0]).unwrap();
    assert_eq!(bp.median, 3.0);
    assert_eq!(bp.min, 1.0);
    assert_eq!(bp.max, 5.0);
}

#[test]
fn test_custom_parser_and_chart_plugins() {
    struct CustomKvParser;
    impl ParserPlugin for CustomKvParser {
        fn id(&self) -> &str { "custom-kv" }
        fn priority(&self) -> u16 { 1 }
        fn parse(&self, ctx: &ParseContext) -> Option<ParsedInput> {
            let rest = ctx.body.strip_prefix("CUSTOM:")?;
            let val: f64 = rest.trim().parse().ok()?;
            Some(ParsedInput {
                parser_id: "custom-kv".into(),
                data: CanonicalData::Series(SeriesData {
                    labels: vec!["Único".into()],
                    series: vec![DataSeries { name: "Custom".into(), values: vec![Some(val)] }],
                    unit: None,
                    x_axis_kind: AxisKind::Category,
                }),
                title: None,
                warnings: Vec::new(),
                tokens: Vec::new(),
            })
        }
    }

    struct CustomChartPlugin(ChartMetadata);
    impl ChartPlugin for CustomChartPlugin {
        fn id(&self) -> &str { &self.0.id }
        fn meta(&self) -> &ChartMetadata { &self.0 }
        fn can_render(&self, data: &CanonicalData) -> bool {
            matches!(data, CanonicalData::Series(_))
        }
        fn build_option(&self, _input: &ChartBuildInput<'_>, _theme: &dyn ThemePlugin) -> Result<Value, CoreError> {
            Ok(json!({ "series": [{ "type": "custom", "data": [1] }] }))
        }
    }

    let mut engine = ChartEngine::new();
    chart_plugins::register_builtin_plugins(&mut engine);
    engine.use_parser(CustomKvParser);
    engine.use_chart(CustomChartPlugin(ChartMetadata {
        id: "my-custom-chart".into(),
        name: "Meu Gráfico Custom".into(),
        family: "Custom".into(),
        description: "Plugin externo".into(),
        supported_shapes: vec![DataShapeKind::Series],
        supported_matrix_kinds: vec![],
        keywords: vec![],
    }));

    assert_eq!(engine.list_charts().len(), 36);
    let spec = engine
        .generate_from_text(
            "CUSTOM: 42",
            &GenerateOptions {
                chart_type: Some("my-custom-chart".into()),
                ..Default::default()
            },
        )
        .unwrap();
    assert_eq!(spec.diagnostics.parser_id, "custom-kv");
    assert_eq!(spec.chart_type, "my-custom-chart");
}

#[test]
fn test_text_engine_v2_intents_modifiers_and_dashboard() {
    let engine = default_engine();

    // 1. Ranking natural -> bar-horizontal ordenado decrescente
    let spec_rank = engine
        .generate_from_text(
            "ranking de vendedores: Ana 45 mil, Bruno 62 mil, Carla 38 mil",
            &GenerateOptions::default(),
        )
        .unwrap();
    assert_eq!(spec_rank.chart_type, "bar-horizontal");
    assert_eq!(spec_rank.title.as_deref(), Some("Vendedores"));
    match &spec_rank.data {
        CanonicalData::Series(s) => {
            assert_eq!(s.labels, vec!["Bruno", "Ana", "Carla"]);
            assert_eq!(s.series[0].values, vec![Some(62_000.0), Some(45_000.0), Some(38_000.0)]);
        }
        other => panic!("esperado Series, obteve {other:?}"),
    }

    // 2. Pares inline `Label: Valor, Label: Valor`
    let spec_inline = engine
        .generate_from_text("Jan: 120, Fev: 150, Mar: 90", &GenerateOptions::default())
        .unwrap();
    assert_eq!(spec_inline.chart_type, "line");
    match &spec_inline.data {
        CanonicalData::Series(s) => {
            assert_eq!(s.labels, vec!["Jan", "Fev", "Mar"]);
        }
        other => panic!("esperado Series, obteve {other:?}"),
    }

    // 3. Pares separados por espaço `SP 45% RJ 30% MG 25%`
    let spec_space = engine
        .generate_from_text("SP 45% RJ 30% MG 25%", &GenerateOptions::default())
        .unwrap();
    assert_eq!(spec_space.chart_type, "donut");
    match &spec_space.data {
        CanonicalData::Series(s) => {
            assert_eq!(s.labels.len(), 3);
            assert_eq!(s.series[0].values, vec![Some(45.0), Some(30.0), Some(25.0)]);
        }
        other => panic!("esperado Series, obteve {other:?}"),
    }

    // 4. Meta natural `meta de vendas: atingimos 82 mil de 100 mil`
    let spec_meta = engine
        .generate_from_text(
            "meta de vendas: atingimos 82 mil de 100 mil",
            &GenerateOptions::default(),
        )
        .unwrap();
    assert_eq!(spec_meta.diagnostics.detected_shape, DataShapeKind::Metric);
    match &spec_meta.data {
        CanonicalData::Metric(m) => {
            assert_eq!(m.items[0].value, 82_000.0);
            assert_eq!(m.items[0].max, 100_000.0);
        }
        other => panic!("esperado Metric, obteve {other:?}"),
    }

    // 5. Modificadores inline (`top 3`, `tema escuro`, `ordenado`)
    let spec_mod = engine
        .generate_from_text(
            "A: 10\nB: 80\nC: 50\nD: 30\nE: 5\nordenado\ntop 3\ntema escuro",
            &GenerateOptions::default(),
        )
        .unwrap();
    assert_eq!(spec_mod.theme, "dark");
    match &spec_mod.data {
        CanonicalData::Series(s) => {
            assert_eq!(s.labels, vec!["B", "C", "D", "Outros"]);
            assert_eq!(s.series[0].values[3], Some(15.0));
        }
        other => panic!("esperado Series, obteve {other:?}"),
    }

    // 6. Multi-bloco `---` para dashboard
    let dash = "ranking de vendedores: Ana 45 mil, Bruno 62 mil\n---\nmeta de vendas: atingimos 82 mil de 100 mil\n---\nSP 45% RJ 30% MG 25%";
    let widgets = engine
        .generate_dashboard_from_text(dash, &GenerateOptions::default())
        .unwrap();
    assert_eq!(widgets.len(), 3);
    assert_eq!(widgets[0].chart_type, "bar-horizontal");
    assert_eq!(widgets[1].diagnostics.detected_shape, DataShapeKind::Metric);
    assert_eq!(widgets[2].chart_type, "donut");

    // 7. Intenção com preposição "por" + label exibindo valor no donut
    let spec_share = engine
        .generate_from_text(
            "participação por região: SP 45% RJ 30% MG 25%",
            &GenerateOptions::default(),
        )
        .unwrap();
    assert_eq!(spec_share.chart_type, "donut");
    assert_eq!(spec_share.title.as_deref(), Some("Região"));
    match &spec_share.data {
        CanonicalData::Series(s) => assert_eq!(s.labels, vec!["SP", "RJ", "MG"]),
        other => panic!("esperado Series, obteve {other:?}"),
    }
    assert_eq!(
        spec_share.option["series"][0]["label"]["formatter"],
        "{b}: {c}%"
    );
}

#[test]
fn test_custom_style_directives_and_overrides() {
    let engine = default_engine();

    // 1. Diretivas de estilo direto no texto
    let input = "@colors #FF0055, #00CC88, #3366FF\n@bg #111122\n@text #FAFAFA\nA: 10\nB: 20\nC: 30";
    let spec = engine
        .generate_from_text(input, &GenerateOptions::default())
        .unwrap();
    assert_eq!(spec.option["backgroundColor"], "#111122");
    assert_eq!(spec.option["color"][0], "#FF0055");
    assert_eq!(spec.option["color"][1], "#00CC88");
    assert_eq!(
        spec.resolved_theme.as_ref().unwrap().text_color,
        "#FAFAFA"
    );

    // 2. Override programático via GenerateOptions.style vence as diretivas
    let opts = GenerateOptions {
        style: Some(chart_core::StyleOverride {
            background: Some("#222233".into()),
            palette: Some(vec!["#AABBCC".into()]),
            ..Default::default()
        }),
        ..Default::default()
    };
    let spec2 = engine.generate_from_text(input, &opts).unwrap();
    assert_eq!(spec2.option["backgroundColor"], "#222233");
    assert_eq!(spec2.option["color"][0], "#AABBCC");
    assert_eq!(
        spec2.resolved_theme.as_ref().unwrap().text_color,
        "#FAFAFA"
    );

    // 3. Gauge moderno: splitNumber limpo + suporte a gauge_pointer = "none"
    let gauge_default = engine
        .generate_from_text(
            "gauge \"Vendas\"\nVendas: 82000 / 100000",
            &GenerateOptions::default(),
        )
        .unwrap();
    assert_eq!(gauge_default.option["series"][0]["splitNumber"], 4);
    assert_eq!(gauge_default.option["series"][0]["pointer"]["show"], true);

    let gauge_no_ptr = engine
        .generate_from_text(
            "gauge \"Vendas\"\nVendas: 82000 / 100000",
            &GenerateOptions {
                style: Some(chart_core::StyleOverride {
                    gauge_pointer: Some("none".into()),
                    ..Default::default()
                }),
                ..Default::default()
            },
        )
        .unwrap();
    assert_eq!(gauge_no_ptr.option["series"][0]["pointer"]["show"], false);
}

#[test]
fn test_transform_pipeline_and_frequency_parser() {
    use chart_core::{AggOp, CompareOp, SeriesMathOp, TransformStep};

    let engine = default_engine();

    // 1. FrequencyParser em lista categórica sem números
    let spec_freq = engine
        .generate_from_text(
            "Pago, Pago, Pendente, Cancelado, Pago",
            &GenerateOptions::default(),
        )
        .unwrap();
    assert_eq!(spec_freq.diagnostics.parser_id, "frequency");
    match &spec_freq.data {
        CanonicalData::Series(s) => {
            assert_eq!(s.labels, vec!["Pago", "Pendente", "Cancelado"]);
            assert_eq!(s.series[0].values, vec![Some(3.0), Some(1.0), Some(1.0)]);
        }
        other => panic!("esperado Series, obteve {other:?}"),
    }

    // 2. Diretivas @agg sum + @filter + @cumsum
    let spec_sum = engine
        .generate_from_text(
            "@agg sum\n@filter > 60\n@cumsum\nSP: 100\nRJ: 40\nSP: 50\nMG: 80",
            &GenerateOptions::default(),
        )
        .unwrap();
    match &spec_sum.data {
        CanonicalData::Series(s) => {
            assert_eq!(s.labels, vec!["SP", "MG"]);
            assert_eq!(s.series[0].values, vec![Some(150.0), Some(230.0)]);
        }
        other => panic!("esperado Series, obteve {other:?}"),
    }

    // 3. COUNT, AVG, MEDIAN, MIN, MAX + DeriveSeries (Lucro = Receita - Custo)
    let table = "| Item | Receita | Custo |\n| --- | ---: | ---: |\n| A | 100 | 40 |\n| A | 200 | 60 |\n| B | 150 | 50 |";
    let spec_derived = engine
        .generate_from_text(
            table,
            &GenerateOptions {
                transforms: vec![
                    TransformStep::GroupBy { agg: AggOp::Sum },
                    TransformStep::DeriveSeries {
                        name: "Lucro".into(),
                        left: "Receita".into(),
                        right: "Custo".into(),
                        math: SeriesMathOp::Sub,
                    },
                    TransformStep::FilterValue {
                        cmp: CompareOp::Gte,
                        value: 150.0,
                    },
                ],
                ..Default::default()
            },
        )
        .unwrap();
    match &spec_derived.data {
        CanonicalData::Series(s) => {
            assert_eq!(s.labels, vec!["A", "B"]);
            assert_eq!(s.series.len(), 3);
            assert_eq!(s.series[2].name, "Lucro");
            assert_eq!(s.series[2].values, vec![Some(200.0), Some(100.0)]);
        }
        other => panic!("esperado Series, obteve {other:?}"),
    }

    // 4. Median & NormalizePct
    let spec_med = engine
        .generate_from_text(
            "X: 10\nX: 20\nX: 100\nY: 50\nY: 70",
            &GenerateOptions {
                transforms: vec![
                    TransformStep::GroupBy { agg: AggOp::Median },
                    TransformStep::NormalizePct,
                ],
                ..Default::default()
            },
        )
        .unwrap();
    match &spec_med.data {
        CanonicalData::Series(s) => {
            assert_eq!(s.unit.as_deref(), Some("%"));
            assert_eq!(s.series[0].values, vec![Some(25.0), Some(75.0)]);
        }
        other => panic!("esperado Series, obteve {other:?}"),
    }
}

#[test]
fn test_visual_pro_directives_and_style_override() {
    let engine = default_engine();
    let input = r#"bar "Vendas Q4"
@subtitle Meta trimestral
@labels on
@legend top
@radius 12
@gradient on
@shadow on
@grid_style dashed
@ref 50 Meta
@mark_avg on
@mark_minmax on
@format brl
Ana: 45
Bruno: 62
Carla: 38"#;

    let spec = engine
        .generate_from_text(input, &GenerateOptions::default())
        .unwrap();

    assert_eq!(spec.option["title"]["subtext"], "Meta trimestral");
    assert_eq!(spec.option["legend"]["orient"], "horizontal");
    assert_eq!(spec.option["series"][0]["itemStyle"]["borderRadius"], json!([12, 12, 0, 0]));
    assert_eq!(spec.option["series"][0]["itemStyle"]["color"]["type"], "linear");
    assert_eq!(spec.option["series"][0]["itemStyle"]["shadowBlur"], 14);
    assert_eq!(spec.option["series"][0]["label"]["show"], true);
    assert_eq!(spec.option["yAxis"]["splitLine"]["lineStyle"]["type"], "dashed");
    assert_eq!(spec.option["yAxis"]["axisLabel"]["formatter"], "R$ {value}");
    assert_eq!(spec.option["series"][0]["markLine"]["data"].as_array().unwrap().len(), 2);
    assert_eq!(spec.option["series"][0]["markPoint"]["data"].as_array().unwrap().len(), 2);
    assert!(spec.applied_style.is_some());
}

#[test]
fn incompatible_scatter_can_opt_into_series_recommendations() {
    let engine = default_engine();
    let text = "A: 12\nB: 8\nC: 4";
    let mut opts = GenerateOptions {
        chart_type: Some("scatter".into()),
        ..Default::default()
    };
    assert!(matches!(
        engine.generate_from_text(text, &opts),
        Err(CoreError::IncompatibleChart { .. })
    ));
    opts.auto_compatible = true;
    let spec = engine.generate_from_text(text, &opts).unwrap();
    assert_eq!(spec.chart_type, spec.compatible_charts[0]);
    assert!(!spec.compatible_charts.contains(&"scatter".to_string()));
    assert!(spec.diagnostics.warnings.iter().any(|w| w.contains("scatter")));
    for id in &spec.compatible_charts {
        opts.chart_type = Some(id.clone());
        assert_eq!(engine.generate_from_text(text, &opts).unwrap().chart_type, *id);
    }
}

#[test]
fn big_number_uses_one_measure_before_downsampling() {
    let engine = default_engine();
    let opts = GenerateOptions {
        chart_type: Some("big-number".into()),
        max_points: Some(3),
        ..Default::default()
    };
    let spec = engine.generate_from_text("A: 1000\nB: 10\nC: 20\nD: 100\nE: 5", &opts).unwrap();
    assert_eq!(spec.option["series"][0]["data"][0]["value"], 1135.0);
    assert_eq!(spec.option["series"][0]["detail"]["formatter"], "1.135");
    let single = engine.generate_from_text("bignumber\nPedidos: 42", &GenerateOptions::default()).unwrap();
    assert_eq!(single.chart_type, "big-number");
    assert_eq!(single.option["series"][0]["data"][0]["value"], 42.0);
    let multi = engine.generate_from_text("series: A, B\nJan: 2 | 3\nFev: 4 | 5", &opts);
    assert!(matches!(multi, Err(CoreError::IncompatibleChart { .. })));
}

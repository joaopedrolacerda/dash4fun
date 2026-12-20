use std::env;
use std::time::Instant;

use chart_core::{transform::downsample_points, GenerateOptions};
use chart_plugins::default_engine;

fn main() {
    let args: Vec<String> = env::args().skip(1).collect();
    let engine = default_engine();

    match args.first().map(String::as_str) {
        Some("types") => cmd_types(&engine),
        Some("demo") => cmd_demo(&engine),
        Some("bench-lttb") => cmd_bench_lttb(),
        Some("parse") => cmd_parse(&engine, &args[1..]),
        _ => print_usage(),
    }
}

fn print_usage() {
    println!("Text2Chart CLI (Fase 1 - Motor Determinístico em Rust)");
    println!();
    println!("Uso:");
    println!("  chart-cli types                                     Lista os 34 tipos de gráficos agrupados por Data Shape");
    println!("  chart-cli demo                                      Executa exemplos para todos os 5 Data Shapes");
    println!("  chart-cli bench-lttb                                Benchmark LTTB com 1.000.000 de pontos");
    println!("  chart-cli parse \"<texto>\" [--chart id] [--theme id] Gera o ChartSpec JSON completo");
}

fn cmd_types(engine: &chart_core::ChartEngine) {
    let charts = engine.list_charts();
    println!("=== Catálogo de Gráficos Registrados ({}) ===", charts.len());
    println!();

    let shapes = [
        ("Séries", "series"),
        ("Proporção", "series"),
        ("Distribuição", "matrix/series"),
        ("Fluxo", "flow"),
        ("Hierarquia", "hierarchy"),
        ("Indicador", "metric"),
    ];

    for (family, shape_label) in shapes {
        let group: Vec<_> = charts.iter().filter(|c| c.family == family).collect();
        println!("{} [shape: {}] ({}):", family, shape_label, group.len());
        for c in group {
            println!("  - {:<18} {:<28} {}", c.id, c.name, c.description);
        }
        println!();
    }

    println!("Temas registrados ({}):", engine.list_themes().len());
    for (id, name) in engine.list_themes() {
        println!("  - {:<14} {}", id, name);
    }
}

fn cmd_demo(engine: &chart_core::ChartEngine) {
    let samples: Vec<(&str, &str)> = vec![
        (
            "1. DSL Categórico",
            "barras \"Vendas por Trimestre\"\nQ1: R$ 120 mil\nQ2: R$ 185 mil\nQ3: R$ 152 mil\nQ4: R$ 240 mil",
        ),
        (
            "2. Texto Natural PT-BR (Temporal)",
            "Gráfico de linha de receita: em janeiro foi R$ 10 mil, fevereiro 14,5k e março chegou a 22 mil.",
        ),
        (
            "3. Percentuais (Proporção -> Donut)",
            "Chrome: 64%\nSafari: 19%\nFirefox: 9%\nOutros: 8%",
        ),
        (
            "4. Tabela Markdown (Multi-série)",
            "| Mês | Receita | Custo |\n| --- | ---: | ---: |\n| Jan | 100 | 60 |\n| Fev | 135 | 72 |\n| Mar | 160 | 80 |",
        ),
        (
            "5. Fluxo (Sankey)",
            "Tráfego -> Site: 1000\nSite -> Carrinho: 320\nSite -> Saída: 680\nCarrinho -> Compra: 140\nCarrinho -> Abandono: 180",
        ),
        (
            "6. Hierarquia (Treemap)",
            "Empresa > Tech > Backend: 18\nEmpresa > Tech > Frontend: 12\nEmpresa > Produto > Design: 8\nEmpresa > Vendas > Enterprise: 15",
        ),
        (
            "7. Indicador com Meta (Bullet / Gauge)",
            "SLA Mensal: 94,5% (meta 98%)",
        ),
        (
            "8. Matriz / Calor (Heatmap)",
            "Seg / Manhã: 18\nSeg / Tarde: 42\nTer / Manhã: 25\nTer / Tarde: 51\nQua / Manhã: 31\nQua / Tarde: 39",
        ),
        (
            "9. Coordenadas com Tamanho (Bubble)",
            "Alpha: (10, 25, 40)\nBeta: (22, 48, 85)\nGamma: (35, 30, 60)",
        ),
    ];

    println!("=== Demo Text2Chart (5 Data Shapes, 100% sem IA) ===");
    println!();

    for (label, input) in samples {
        match engine.generate_from_text(input, &GenerateOptions::default()) {
            Ok(spec) => {
                let top_reason = spec
                    .recommendations
                    .first()
                    .map(|r| format!("{} (score: {}, motivo: {})", r.chart_id, r.score, r.reason))
                    .unwrap_or_default();
                let alts: Vec<&str> = spec
                    .compatible_charts
                    .iter()
                    .take(5)
                    .map(String::as_str)
                    .collect();

                println!("[{label}]");
                println!("  Parser:       {}", spec.diagnostics.parser_id);
                println!("  Data Shape:   {:?}{}", spec.diagnostics.detected_shape, spec.diagnostics.detected_matrix_kind.map(|m| format!(" ({m:?})")).unwrap_or_default());
                println!("  Selecionado:  {} — {}", spec.chart_type, spec.chart_name);
                println!("  Top Inference:{top_reason}");
                println!("  Compatíveis:  {} ({} no total)", alts.join(", "), spec.compatible_charts.len());
                println!();
            }
            Err(e) => {
                eprintln!("[{label}] ERRO: {e}");
            }
        }
    }
}

fn cmd_parse(engine: &chart_core::ChartEngine, args: &[String]) {
    if args.is_empty() {
        eprintln!("Erro: informe o texto para parsing.");
        print_usage();
        std::process::exit(1);
    }

    let text = &args[0];
    let mut opts = GenerateOptions::default();

    let mut i = 1;
    while i < args.len() {
        match args[i].as_str() {
            "--chart" => {
                if let Some(val) = args.get(i + 1) {
                    opts.chart_type = Some(val.clone());
                    i += 1;
                }
            }
            "--theme" => {
                if let Some(val) = args.get(i + 1) {
                    opts.theme = Some(val.clone());
                    i += 1;
                }
            }
            "--title" => {
                if let Some(val) = args.get(i + 1) {
                    opts.title = Some(val.clone());
                    i += 1;
                }
            }
            _ => {}
        }
        i += 1;
    }

    match engine.generate_from_text(text, &opts) {
        Ok(spec) => println!("{}", serde_json::to_string_pretty(&spec).unwrap()),
        Err(e) => {
            eprintln!("Erro: {e}");
            std::process::exit(1);
        }
    }
}

fn cmd_bench_lttb() {
    let total = 1_000_000usize;
    let target = 1_500usize;

    let gen_start = Instant::now();
    let points: Vec<(f64, f64)> = (0..total)
        .map(|i| {
            let x = i as f64;
            let wave = (x * 0.0005).sin() * 50.0 + (x * 0.013).cos() * 12.0;
            let spike = if i == 420_000 { 250.0 } else { 0.0 };
            (x, 100.0 + wave + spike)
        })
        .collect();
    let gen_ms = gen_start.elapsed().as_secs_f64() * 1000.0;

    let start = Instant::now();
    let reduced = downsample_points(&points, target);
    let elapsed_ms = start.elapsed().as_secs_f64() * 1000.0;

    let peak_preserved = reduced.iter().any(|(_, y)| *y > 250.0);

    println!("=== Benchmark LTTB (Rust) ===");
    println!("  Pontos originais:  {total}");
    println!("  Pontos reduzidos:  {}", reduced.len());
    println!("  Geração dos dados: {gen_ms:.2} ms");
    println!("  Tempo LTTB:        {elapsed_ms:.2} ms");
    println!("  Pico preservado:   {peak_preserved}");
}

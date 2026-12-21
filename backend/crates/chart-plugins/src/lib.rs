pub mod charts;
pub mod themes;

use chart_core::ChartEngine;

/// Registra todos os 35 `ChartPlugin`s e 4 `ThemePlugin`s oficiais em um `ChartEngine`.
pub fn register_builtin_plugins(engine: &mut ChartEngine) {
    for theme in themes::builtin_themes() {
        engine.use_theme(theme);
    }
    for plugin in charts::series::register_series_charts() {
        engine.use_chart(plugin);
    }
    for plugin in charts::proportion::register_proportion_charts() {
        engine.use_chart(plugin);
    }
    for plugin in charts::distribution::register_distribution_charts() {
        engine.use_chart(plugin);
    }
    for plugin in charts::flow_hierarchy::register_flow_hierarchy_charts() {
        engine.use_chart(plugin);
    }
    engine.use_chart(charts::indicator::BigNumber::new());
    for plugin in charts::indicator::register_indicator_charts() {
        engine.use_chart(plugin);
    }
}

/// Constrói um `ChartEngine` pronto para uso com os 7 parsers, 35 gráficos e 4 temas oficiais.
pub fn default_engine() -> ChartEngine {
    let mut engine = ChartEngine::new();
    register_builtin_plugins(&mut engine);
    engine
}

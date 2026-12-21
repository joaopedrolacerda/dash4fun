pub mod png;
pub mod svg;

use std::collections::HashMap;

use chart_core::{ChartSpec, CoreError, ImageRendererPlugin, ThemeTokens};

pub use png::rasterize_svg_to_png;
pub use svg::render_spec_to_svg;

/// Renderizador nativo 100% Rust (SVG vetorial + PNG via `resvg`), sem dependência de Node/Chromium.
pub struct NativeSvgRenderer {
    themes: HashMap<String, ThemeTokens>,
    fallback_theme: ThemeTokens,
}

impl NativeSvgRenderer {
    pub fn new(themes: HashMap<String, ThemeTokens>, fallback_theme: ThemeTokens) -> Self {
        Self {
            themes,
            fallback_theme,
        }
    }

    pub fn resolve_theme(&self, id: &str) -> &ThemeTokens {
        self.themes.get(id).unwrap_or(&self.fallback_theme)
    }
}

impl ImageRendererPlugin for NativeSvgRenderer {
    fn id(&self) -> &str {
        "native-svg"
    }

    fn supports_format(&self, format: &str) -> bool {
        matches!(format.to_ascii_lowercase().as_str(), "svg" | "png")
    }

    fn render(
        &self,
        spec: &ChartSpec,
        format: &str,
        width: u32,
        height: u32,
    ) -> Result<Vec<u8>, CoreError> {
        let theme = spec
            .resolved_theme
            .as_ref()
            .unwrap_or_else(|| self.resolve_theme(&spec.theme));
        let svg_str = render_spec_to_svg(spec, theme, width, height)?;

        match format.to_ascii_lowercase().as_str() {
            "svg" => Ok(svg_str.into_bytes()),
            "png" => rasterize_svg_to_png(&svg_str, width, height),
            other => Err(CoreError::RenderError(format!(
                "Formato não suportado pelo renderer 'native-svg': {other}"
            ))),
        }
    }
}

/// Registro plugável de `ImageRendererPlugin`s.
#[derive(Default)]
pub struct RendererRegistry {
    renderers: Vec<Box<dyn ImageRendererPlugin>>,
}

impl RendererRegistry {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn register(&mut self, renderer: impl ImageRendererPlugin + 'static) {
        self.renderers.retain(|r| r.id() != renderer.id());
        self.renderers.push(Box::new(renderer));
    }

    pub fn render(
        &self,
        spec: &ChartSpec,
        format: &str,
        width: u32,
        height: u32,
    ) -> Result<Vec<u8>, CoreError> {
        for r in &self.renderers {
            if r.supports_format(format) {
                return r.render(spec, format, width, height);
            }
        }
        Err(CoreError::RenderError(format!(
            "Nenhum renderer registrado suporta o formato '{format}'"
        )))
    }
}

#[cfg(test)]
mod tests {
    use std::collections::HashMap;

    use chart_core::{GenerateOptions, ThemePlugin};
    use chart_plugins::{default_engine, themes::builtin_themes};

    use super::*;

    fn test_renderer() -> NativeSvgRenderer {
        let mut map = HashMap::new();
        let mut fallback = None;
        for t in builtin_themes() {
            if t.id() == "default" {
                fallback = Some(t.tokens().clone());
            }
            map.insert(t.id().to_string(), t.tokens().clone());
        }
        NativeSvgRenderer::new(map, fallback.unwrap())
    }

    #[test]
    fn test_svg_and_png_for_all_5_data_shapes() {
        let engine = default_engine();
        let renderer = test_renderer();

        let cases = [
            "big-number\nPedidos: 12840",
            "Q1: 120\nQ2: 185\nQ3: 152",
            "Tráfego -> Site: 500\nSite -> Compra: 80",
            "Empresa > Tech > Backend: 12\nEmpresa > Design: 5",
            "SLA: 94,5% (meta 98%)",
            "Seg / Manhã: 12\nSeg / Tarde: 45\nTer / Manhã: 22\nTer / Tarde: 38",
        ];

        for input in cases {
            let spec = engine
                .generate_from_text(input, &GenerateOptions::default())
                .unwrap();

            let svg_bytes = renderer.render(&spec, "svg", 640, 360).unwrap();
            let svg = String::from_utf8(svg_bytes).unwrap();
            if input.starts_with("big-number") {
                assert!(svg.contains(">12.840</text>"));
            }
            assert!(svg.starts_with("<svg"), "SVG inválido para '{input}'");
            assert!(svg.ends_with("</svg>"), "SVG incompleto para '{input}'");

            let png_bytes = renderer.render(&spec, "png", 640, 360).unwrap();
            assert!(
                png_bytes.starts_with(&[0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A]),
                "PNG magic bytes inválidos para '{input}'"
            );
        }
    }
}

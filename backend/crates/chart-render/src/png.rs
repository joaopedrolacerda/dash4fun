use std::sync::{Arc, OnceLock};

use chart_core::CoreError;
use resvg::tiny_skia::Pixmap;
use resvg::usvg;

fn shared_fontdb() -> Arc<usvg::fontdb::Database> {
    static FONT_DB: OnceLock<Arc<usvg::fontdb::Database>> = OnceLock::new();
    FONT_DB
        .get_or_init(|| {
            let mut db = usvg::fontdb::Database::new();
            db.load_system_fonts();
            Arc::new(db)
        })
        .clone()
}

/// Rasteriza um SVG em PNG usando `resvg` (100% Rust, sem navegador headless).
pub fn rasterize_svg_to_png(svg: &str, width: u32, height: u32) -> Result<Vec<u8>, CoreError> {
    let w = width.max(64);
    let h = height.max(64);

    let opt = usvg::Options {
        fontdb: shared_fontdb(),
        ..Default::default()
    };

    let tree = usvg::Tree::from_str(svg, &opt)
        .map_err(|e| CoreError::RenderError(format!("Erro ao interpretar SVG: {e}")))?;

    let mut pixmap = Pixmap::new(w, h)
        .ok_or_else(|| CoreError::RenderError("Dimensões de PNG inválidas".into()))?;

    let size = tree.size();
    let sx = w as f32 / size.width().max(1.0);
    let sy = h as f32 / size.height().max(1.0);
    let transform = usvg::Transform::from_scale(sx, sy);

    resvg::render(&tree, transform, &mut pixmap.as_mut());

    pixmap
        .encode_png()
        .map_err(|e| CoreError::RenderError(format!("Erro ao codificar PNG: {e}")))
}

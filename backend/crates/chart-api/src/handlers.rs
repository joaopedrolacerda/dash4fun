use std::collections::{BTreeMap, HashMap};
use std::sync::Arc;

use axum::body::Bytes;
use axum::extract::{Path, Query, State};
use axum::http::{header, HeaderMap, HeaderValue, StatusCode};
use axum::response::{Html, IntoResponse, Response};
use axum::Json;
use chart_auth::{
    build_csp_frame_ancestors, constant_time_eq, now_unix_seconds, sign_embed_jwt,
    ApiKeyAuthProvider, EmbedClaims, EmbedJwtAuthProvider, OriginAllowlistAuthProvider,
    PublicAuthProvider,
};
use chart_core::{
    AuthPermissions, AuthPlugin, AuthRequest, CoreError, GenerateOptions, ImageRendererPlugin,
    SortOrder, StyleOverride, TransformStep,
};
use serde::{Deserialize, Serialize};
use serde_json::json;

use crate::config::{RouteConfig, SourceConfig};
use crate::embed_html::render_embed_page;
use crate::http_source::{self, HttpRequestParams};
use crate::mongo::{self, MongoQueryMode, MongoQueryParams};
use crate::state::{AppState, CachedResponse};

#[derive(Debug, Default, Deserialize)]
pub struct RenderQuery {
    pub format: Option<String>,
    pub chart: Option<String>,
    pub theme: Option<String>,
    pub title: Option<String>,
    pub unit: Option<String>,
    pub width: Option<u32>,
    pub height: Option<u32>,
    pub max_points: Option<usize>,
    pub top_n: Option<usize>,
    pub sort_order: Option<SortOrder>,
    #[serde(default)]
    pub style: Option<StyleOverride>,
    #[serde(default)]
    pub transforms: Vec<TransformStep>,
}

#[derive(Debug, Deserialize)]
pub struct ParseBody {
    pub text: String,
    pub chart_type: Option<String>,
    #[serde(default)]
    pub auto_compatible: bool,
    pub theme: Option<String>,
    pub title: Option<String>,
    pub unit: Option<String>,
    pub max_points: Option<usize>,
    pub top_n: Option<usize>,
    pub sort_order: Option<SortOrder>,
    #[serde(default)]
    pub style: Option<StyleOverride>,
    #[serde(default)]
    pub transforms: Vec<TransformStep>,
}

#[derive(Debug, Deserialize)]
pub struct MintTokenRequest {
    #[serde(default)]
    pub sub: Option<String>,
    pub route: String,
    #[serde(default)]
    pub locked_params: HashMap<String, String>,
    #[serde(default)]
    pub allowed_origins: Vec<String>,
    #[serde(default)]
    pub permissions: Option<AuthPermissions>,
    #[serde(default)]
    pub ttl_seconds: Option<u64>,
}

#[derive(Debug, Serialize)]
pub struct RouteSummary {
    pub id: String,
    pub path: String,
    pub method: String,
    pub description: Option<String>,
    pub source_type: String,
    pub default_chart: String,
    pub theme: String,
    pub format: String,
    pub auth_mode: String,
    pub allowed_types: Vec<String>,
}

pub async fn health(State(state): State<Arc<AppState>>) -> impl IntoResponse {
    Json(json!({
        "status": "ok",
        "service": "dash4fun-api",
        "routes_loaded": state.config.routes.len(),
        "charts_registered": state.engine.list_charts().len()
    }))
}

pub async fn list_types(State(state): State<Arc<AppState>>) -> impl IntoResponse {
    let charts = state.engine.list_charts();
    let themes: Vec<_> = state
        .engine
        .list_themes()
        .into_iter()
        .map(|(id, name)| json!({ "id": id, "name": name }))
        .collect();
    let parsers = state.engine.list_parsers();

    Json(json!({
        "count": charts.len(),
        "charts": charts,
        "themes": themes,
        "parsers": parsers
    }))
}

pub async fn list_routes(State(state): State<Arc<AppState>>) -> impl IntoResponse {
    let routes: Vec<RouteSummary> = state
        .config
        .routes
        .iter()
        .map(|r| RouteSummary {
            id: r.id.clone(),
            path: r.path.clone(),
            method: r.method.clone(),
            description: r.description.clone(),
            source_type: r.source.source_type().to_string(),
            default_chart: r.chart.default_type.clone(),
            theme: r.chart.theme.clone(),
            format: r.chart.format.clone(),
            auth_mode: r.auth.mode.clone(),
            allowed_types: r.chart.allowed_types.clone(),
        })
        .collect();

    Json(json!({
        "count": routes.len(),
        "routes": routes
    }))
}

#[derive(Debug, Deserialize)]
pub struct MongoCollectionsRequest {
    #[serde(default)]
    pub uri_env: Option<String>,
    #[serde(default)]
    pub uri: Option<String>,
    #[serde(default)]
    pub database: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct MongoQueryRequest {
    #[serde(default)]
    pub uri_env: Option<String>,
    #[serde(default)]
    pub uri: Option<String>,
    pub database: String,
    pub collection: String,
    #[serde(default)]
    pub mode: MongoQueryMode,
    #[serde(default)]
    pub filter: Option<serde_json::Value>,
    #[serde(default)]
    pub pipeline: Option<Vec<serde_json::Value>>,
    #[serde(default)]
    pub sort: Option<serde_json::Value>,
    #[serde(default)]
    pub limit: Option<i64>,
    pub label_field: String,
    pub value_fields: Vec<String>,
    #[serde(default)]
    pub chart_type: Option<String>,
    #[serde(default)]
    pub auto_compatible: bool,
    #[serde(default)]
    pub theme: Option<String>,
    #[serde(default)]
    pub title: Option<String>,
    #[serde(default)]
    pub unit: Option<String>,
    #[serde(default)]
    pub style: Option<StyleOverride>,
    #[serde(default)]
    pub transforms: Vec<TransformStep>,
}

#[derive(Debug, Deserialize)]
pub struct HttpInspectRequest {
    pub url: String,
    #[serde(default = "default_get_method")]
    pub method: String,
    #[serde(default)]
    pub body: Option<serde_json::Value>,
    #[serde(default)]
    pub items_path: Option<String>,
    #[serde(default)]
    pub auth_secret_ref: Option<String>,
    #[serde(default)]
    pub auth_header_name: Option<String>,
    #[serde(default)]
    pub auth_scheme: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct HttpProxyQueryRequest {
    pub url: String,
    #[serde(default = "default_get_method")]
    pub method: String,
    #[serde(default)]
    pub body: Option<serde_json::Value>,
    #[serde(default)]
    pub items_path: Option<String>,
    pub label_field: String,
    pub value_fields: Vec<String>,
    #[serde(default)]
    pub auth_secret_ref: Option<String>,
    #[serde(default)]
    pub auth_header_name: Option<String>,
    #[serde(default)]
    pub auth_scheme: Option<String>,
    #[serde(default)]
    pub chart_type: Option<String>,
    #[serde(default)]
    pub auto_compatible: bool,
    #[serde(default)]
    pub theme: Option<String>,
    #[serde(default)]
    pub title: Option<String>,
    #[serde(default)]
    pub unit: Option<String>,
    #[serde(default)]
    pub style: Option<StyleOverride>,
    #[serde(default)]
    pub transforms: Vec<TransformStep>,
}

fn default_get_method() -> String {
    "GET".to_string()
}

pub async fn secrets_status(State(state): State<Arc<AppState>>) -> impl IntoResponse {
    Json(state.secrets.status())
}

pub async fn http_source_inspect(
    State(state): State<Arc<AppState>>,
    Json(req): Json<HttpInspectRequest>,
) -> Response {
    let allow_private = http_source::allow_private_hosts(state.config.embed.allow_dev_secret);
    let params = HttpRequestParams {
        url: req.url,
        method: req.method,
        body: req.body,
        auth_secret_ref: req.auth_secret_ref,
        auth_header_name: req.auth_header_name,
        auth_scheme: req.auth_scheme,
    };
    let payload = match http_source::fetch_http_json(
        &state.http_client,
        &state.secrets,
        allow_private,
        &params,
    )
    .await
    {
        Ok(v) => v,
        Err(e) => return core_error_response(e),
    };
    match http_source::inspect_http_json(&payload, req.items_path.as_deref()) {
        Ok(info) => (StatusCode::OK, Json(info)).into_response(),
        Err(e) => core_error_response(e),
    }
}

pub async fn http_source_query(
    State(state): State<Arc<AppState>>,
    Json(req): Json<HttpProxyQueryRequest>,
) -> Response {
    let allow_private = http_source::allow_private_hosts(state.config.embed.allow_dev_secret);
    let params = HttpRequestParams {
        url: req.url,
        method: req.method,
        body: req.body,
        auth_secret_ref: req.auth_secret_ref,
        auth_header_name: req.auth_header_name,
        auth_scheme: req.auth_scheme,
    };
    let payload = match http_source::fetch_http_json(
        &state.http_client,
        &state.secrets,
        allow_private,
        &params,
    )
    .await
    {
        Ok(v) => v,
        Err(e) => return core_error_response(e),
    };
    let dsl = match http_source::http_json_to_dsl(
        &payload,
        req.items_path.as_deref(),
        &req.label_field,
        &req.value_fields,
        req.title.as_deref(),
    ) {
        Ok(text) => text,
        Err(e) => return core_error_response(e),
    };

    let opts = GenerateOptions {
        auto_compatible: req.auto_compatible,
        chart_type: req.chart_type,
        theme: req.theme,
        title: req.title,
        unit: req.unit,
        max_points: None,
        top_n: None,
        sort_order: None,
        style: req.style,
        transforms: req.transforms,
    };
    match state.engine.generate_from_text(&dsl, &opts) {
        Ok(spec) => (StatusCode::OK, Json(spec)).into_response(),
        Err(e) => core_error_response(e),
    }
}

pub async fn mongo_status(State(state): State<Arc<AppState>>) -> impl IntoResponse {
    Json(json!({
        "env_vars": mongo::list_configured_mongo_env_vars(),
        "allow_direct_uri": mongo::allow_direct_uri(state.config.embed.allow_dev_secret),
    }))
}

pub async fn mongo_collections(
    State(state): State<Arc<AppState>>,
    Json(req): Json<MongoCollectionsRequest>,
) -> Response {
    let allow_direct = mongo::allow_direct_uri(state.config.embed.allow_dev_secret);
    match mongo::list_databases_and_collections(
        &state.mongo_clients,
        &state.secrets,
        req.uri_env.as_deref(),
        req.uri.as_deref(),
        allow_direct,
        req.database.as_deref(),
    )
    .await
    {
        Ok(res) => (StatusCode::OK, Json(res)).into_response(),
        Err(e) => core_error_response(e),
    }
}

pub async fn mongo_inspect(
    State(state): State<Arc<AppState>>,
    Json(mut params): Json<MongoQueryParams>,
) -> Response {
    let allow_direct = mongo::allow_direct_uri(state.config.embed.allow_dev_secret);
    if params.limit.is_none() {
        params.limit = Some(20);
    }
    let docs = match mongo::execute_mongo_docs(
        &state.mongo_clients,
        &state.secrets,
        allow_direct,
        &params,
    )
    .await
    {
        Ok(d) => d,
        Err(e) => return core_error_response(e),
    };
    match mongo::inspect_mongo_docs(&docs) {
        Ok(info) => (StatusCode::OK, Json(info)).into_response(),
        Err(e) => core_error_response(e),
    }
}

pub async fn mongo_values(
    State(state): State<Arc<AppState>>,
    Json(params): Json<mongo::MongoValuesParams>,
) -> Response {
    let allow_direct = mongo::allow_direct_uri(state.config.embed.allow_dev_secret);
    match mongo::field_values(&state.mongo_clients, &state.secrets, allow_direct, &params).await {
        Ok(values) => (StatusCode::OK, Json(values)).into_response(),
        Err(e) => core_error_response(e),
    }
}

pub async fn mongo_query(
    State(state): State<Arc<AppState>>,
    Json(req): Json<MongoQueryRequest>,
) -> Response {
    let allow_direct = mongo::allow_direct_uri(state.config.embed.allow_dev_secret);
    let expanded = req.pipeline.as_ref().is_some_and(|stages| {
        stages.iter().any(|stage| stage.get("$unwind").is_some())
    });
    let params = MongoQueryParams {
        uri_env: req.uri_env,
        uri: req.uri,
        database: req.database,
        collection: req.collection,
        mode: req.mode,
        filter: req.filter,
        pipeline: req.pipeline,
        sort: req.sort,
        limit: req.limit,
    };

    let docs = match mongo::execute_mongo_docs(
        &state.mongo_clients,
        &state.secrets,
        allow_direct,
        &params,
    )
    .await
    {
        Ok(d) => d,
        Err(e) => return core_error_response(e),
    };

    let mut opts = GenerateOptions {
        auto_compatible: req.auto_compatible,
        chart_type: req.chart_type,
        theme: req.theme,
        title: req.title,
        unit: req.unit,
        max_points: None,
        top_n: None,
        sort_order: None,
        style: req.style,
        transforms: req.transforms,
    };

    if opts.auto_compatible {
        if let [field] = req.value_fields.as_slice() {
            if let Some(mut data) = mongo::category_counts(&docs, field.trim()) {
                let unit = if expanded { "itens" } else { "documentos" };
                if expanded {
                    if let chart_core::CanonicalData::Series(series) = &mut data {
                        series.series[0].name = "Itens".into();
                    }
                }
                let summary = format!("Contagem por {field} na amostra de {} {unit}", docs.len());
                opts.title.get_or_insert_with(|| summary.clone());
                return match state.engine.generate_from_data(data, "mongo_categories", &opts) {
                    Ok(mut spec) => {
                        spec.diagnostics.warnings.push(summary);
                        (StatusCode::OK, Json(spec)).into_response()
                    }
                    Err(e) => core_error_response(e),
                };
            }
        }
    }

    let dsl = match mongo::docs_to_dsl(
        &docs,
        &req.label_field,
        &req.value_fields,
        opts.title.as_deref(),
    ) {
        Ok(text) => text,
        Err(e) => return core_error_response(e),
    };

    match state.engine.generate_from_text(&dsl, &opts) {
        Ok(spec) => (StatusCode::OK, Json(spec)).into_response(),
        Err(e) => core_error_response(e),
    }
}

#[derive(Deserialize)]
pub struct SeriesPreview {
    data: chart_core::SeriesData,
    chart_type: String,
    title: Option<String>,
    theme: Option<String>,
    style: Option<StyleOverride>,
}

/// Reuse the rendered snapshot without re-querying a connector or repeating transforms.
pub async fn preview_series(
    State(state): State<Arc<AppState>>,
    Json(req): Json<SeriesPreview>,
) -> Response {
    let rows = req.data.labels.len();
    if rows == 0 || req.data.series.is_empty()
        || req.data.series.iter().any(|s| s.values.len() != rows)
    {
        return json_error(StatusCode::BAD_REQUEST, "Série com dimensões inválidas");
    }
    let opts = GenerateOptions {
        chart_type: Some(req.chart_type),
        title: req.title,
        theme: req.theme,
        style: req.style,
        max_points: Some(rows),
        ..Default::default()
    };
    let data = chart_core::CanonicalData::Series(req.data);
    match state.engine.generate_from_data(data, "preview", &opts) {
        Ok(spec) => Json(spec).into_response(),
        Err(e) => core_error_response(e),
    }
}

pub async fn parse_text(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    body: Bytes,
) -> Response {
    let (text, opts) = match extract_text_and_options(&headers, &body, &RenderQuery::default()) {
        Ok(v) => v,
        Err(resp) => return resp,
    };

    match state.engine.generate_from_text(&text, &opts) {
        Ok(spec) => (StatusCode::OK, Json(spec)).into_response(),
        Err(e) => core_error_response(e),
    }
}

pub async fn parse_dashboard(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    body: Bytes,
) -> Response {
    let (text, opts) = match extract_text_and_options(&headers, &body, &RenderQuery::default()) {
        Ok(v) => v,
        Err(resp) => return resp,
    };

    match state.engine.generate_dashboard_from_text(&text, &opts) {
        Ok(widgets) => (
            StatusCode::OK,
            Json(json!({
                "count": widgets.len(),
                "widgets": widgets
            })),
        )
            .into_response(),
        Err(e) => core_error_response(e),
    }
}

pub async fn render_chart(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Query(query): Query<RenderQuery>,
    body: Bytes,
) -> Response {
    let (text, opts) = match extract_text_and_options(&headers, &body, &query) {
        Ok(v) => v,
        Err(resp) => return resp,
    };

    let spec = match state.engine.generate_from_text(&text, &opts) {
        Ok(s) => s,
        Err(e) => return core_error_response(e),
    };

    let format = query.format.as_deref().unwrap_or("json");
    let width = query.width.unwrap_or(800);
    let height = query.height.unwrap_or(450);

    encode_spec_response(&state, &spec, format, width, height, None, None)
}

pub async fn mint_embed_token(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Json(req): Json<MintTokenRequest>,
) -> Response {
    if state.admin_api_key.is_empty() || state.embed_jwt_secret.is_empty() {
        return json_error(
            StatusCode::INTERNAL_SERVER_ERROR,
            "Segredos de embed/admin não configurados no servidor",
        );
    }

    let provided_key = headers
        .get("x-api-key")
        .and_then(|v| v.to_str().ok())
        .map(str::trim)
        .unwrap_or("");

    if !constant_time_eq(provided_key.as_bytes(), state.admin_api_key.as_bytes()) {
        return json_error(StatusCode::UNAUTHORIZED, "Header X-API-Key inválido ou ausente");
    }

    if req.route != "*" && !state.routes_by_id.contains_key(&req.route) {
        return json_error(
            StatusCode::NOT_FOUND,
            &format!("Rota '{}' não encontrada", req.route),
        );
    }

    let now = now_unix_seconds();
    let ttl = req
        .ttl_seconds
        .unwrap_or(state.config.embed.default_ttl_seconds)
        .clamp(30, 86_400);

    let claims = EmbedClaims {
        sub: req.sub,
        route: req.route,
        locked_params: req.locked_params,
        permissions: req.permissions.unwrap_or(AuthPermissions {
            export_png: true,
            switch_chart: false,
            edit_text: false,
        }),
        allowed_origins: req.allowed_origins,
        iat: now,
        exp: now + ttl,
    };

    match sign_embed_jwt(&claims, &state.embed_jwt_secret) {
        Ok(token) => (
            StatusCode::OK,
            Json(json!({
                "token": token,
                "token_type": "Bearer",
                "expires_in": ttl,
                "exp": claims.exp
            })),
        )
            .into_response(),
        Err(e) => core_error_response(e),
    }
}

pub async fn embed_iframe_page(
    State(state): State<Arc<AppState>>,
    Path(route_id): Path<String>,
) -> Response {
    let route = match state.routes_by_id.get(&route_id) {
        Some(r) => r,
        None => {
            return json_error(
                StatusCode::NOT_FOUND,
                &format!("Rota '{route_id}' não encontrada"),
            )
        }
    };

    let requires_auth = route.auth.mode != "public";
    let allow_any = route.auth.mode == "public";
    let csp = build_csp_frame_ancestors(&route.auth.allowed_origins, allow_any);

    let mut resp = Html(render_embed_page(&route.id, requires_auth)).into_response();
    attach_embed_headers(resp.headers_mut(), &csp);
    resp
}

pub async fn handle_named_route(
    State(state): State<Arc<AppState>>,
    Path(route_id): Path<String>,
    headers: HeaderMap,
    Query(query_map): Query<HashMap<String, String>>,
    body: Bytes,
) -> Response {
    let route = match state.routes_by_id.get(&route_id).cloned() {
        Some(r) => r,
        None => {
            return json_error(
                StatusCode::NOT_FOUND,
                &format!("Rota '{route_id}' não encontrada"),
            )
        }
    };

    execute_route(state, route, headers, query_map, body).await
}

pub async fn execute_route(
    state: Arc<AppState>,
    route: RouteConfig,
    headers: HeaderMap,
    query_map: HashMap<String, String>,
    body: Bytes,
) -> Response {
    // 1. Autenticação plugável
    let header_map = headers_to_map(&headers);
    let auth_req = AuthRequest {
        route_id: route.id.clone(),
        headers: header_map,
        query: query_map.clone(),
        origin: None,
    };

    let provider = build_auth_provider(&route, &state);
    let auth_ctx = match provider.verify(&auth_req).await {
        Ok(ctx) => ctx,
        Err(e) => return json_error(StatusCode::UNAUTHORIZED, &e.to_string()),
    };

    let allow_any = route.auth.mode == "public";
    let csp = build_csp_frame_ancestors(&auth_ctx.allowed_frame_ancestors, allow_any);

    // 2. Mescla parâmetros: locked_params vindos do token ASSINADO sempre vencem!
    let mut effective_params: BTreeMap<String, String> = query_map.into_iter().collect();
    for (k, v) in &auth_ctx.locked_params {
        effective_params.insert(k.clone(), v.clone());
    }

    // 3. Verifica gráfico pedido e whitelist allowed_types
    let format = effective_params
        .get("format")
        .map(String::as_str)
        .unwrap_or(&route.chart.format);
    let width = effective_params
        .get("width")
        .and_then(|s| s.parse::<u32>().ok())
        .or(route.chart.width)
        .unwrap_or(800);
    let height = effective_params
        .get("height")
        .and_then(|s| s.parse::<u32>().ok())
        .or(route.chart.height)
        .unwrap_or(450);

    let requested_chart = effective_params.get("chart").cloned();
    if let Some(ref c) = requested_chart {
        if !route.chart.allowed_types.is_empty() && !route.chart.allowed_types.contains(c) {
            let mut resp = json_error(
                StatusCode::BAD_REQUEST,
                &format!("Gráfico '{c}' não permitido nesta rota"),
            );
            attach_embed_headers(resp.headers_mut(), &csp);
            return resp;
        }
    }

    let chart_type = requested_chart.or_else(|| {
        if route.chart.default_type == "auto" {
            None
        } else {
            Some(route.chart.default_type.clone())
        }
    });
    let theme = effective_params
        .get("theme")
        .cloned()
        .or_else(|| Some(route.chart.theme.clone()));

    // 4. Determina texto de entrada (texto livre ou MongoDB nativo) ou avisa conector da Fase 4
    let raw_text = match &route.source {
        SourceConfig::Text { default_text } => {
            if !body.is_empty() {
                match extract_body_text(&headers, &body) {
                    Ok(t) => t,
                    Err(e) => return json_error(StatusCode::BAD_REQUEST, &e),
                }
            } else if let Some(t) = effective_params.get("text") {
                t.clone()
            } else if let Some(def) = default_text {
                def.clone()
            } else {
                return json_error(
                    StatusCode::BAD_REQUEST,
                    "Informe o texto no corpo da requisição ou em ?text=...",
                );
            }
        }
        SourceConfig::Http {
            url,
            method,
            body,
            items_path,
            label_field,
            value_fields,
            auth_secret_ref,
            auth_header_name,
            auth_scheme,
        } => {
            let allow_private = http_source::allow_private_hosts(state.config.embed.allow_dev_secret);
            let params = HttpRequestParams {
                url: url.clone(),
                method: method.clone(),
                body: body.clone(),
                auth_secret_ref: auth_secret_ref.clone(),
                auth_header_name: auth_header_name.clone(),
                auth_scheme: auth_scheme.clone(),
            };
            let payload = match http_source::fetch_http_json(
                &state.http_client,
                &state.secrets,
                allow_private,
                &params,
            )
            .await
            {
                Ok(v) => v,
                Err(e) => {
                    let mut resp = core_error_response(e);
                    attach_embed_headers(resp.headers_mut(), &csp);
                    return resp;
                }
            };
            match http_source::http_json_to_dsl(
                &payload,
                items_path.as_deref(),
                label_field,
                value_fields,
                effective_params.get("title").map(String::as_str),
            ) {
                Ok(text) => text,
                Err(e) => {
                    let mut resp = core_error_response(e);
                    attach_embed_headers(resp.headers_mut(), &csp);
                    return resp;
                }
            }
        }
        SourceConfig::Mongodb {
            uri_env,
            database,
            collection,
            mode,
            filter,
            pipeline,
            sort,
            limit,
            label_field,
            value_fields,
        } => {
            let params = MongoQueryParams {
                uri_env: Some(uri_env.clone()),
                uri: None,
                database: database.clone(),
                collection: collection.clone(),
                mode: *mode,
                filter: filter.clone(),
                pipeline: pipeline.clone(),
                sort: sort.clone(),
                limit: *limit,
            };
            let docs = match mongo::execute_mongo_docs(
                &state.mongo_clients,
                &state.secrets,
                false,
                &params,
            )
            .await
            {
                Ok(d) => d,
                Err(e) => {
                    let mut resp = core_error_response(e);
                    attach_embed_headers(resp.headers_mut(), &csp);
                    return resp;
                }
            };
            match mongo::docs_to_dsl(
                &docs,
                label_field,
                value_fields,
                effective_params.get("title").map(String::as_str),
            ) {
                Ok(text) => text,
                Err(e) => {
                    let mut resp = core_error_response(e);
                    attach_embed_headers(resp.headers_mut(), &csp);
                    return resp;
                }
            }
        }
        other => {
            let mut resp = json_error(
                StatusCode::NOT_IMPLEMENTED,
                &format!(
                    "Conector '{}' está configurado declarativamente em routes.yaml e será ativado na Fase 4 (chart-sources).",
                    other.source_type()
                ),
            );
            attach_embed_headers(resp.headers_mut(), &csp);
            return resp;
        }
    };

    // Interpolação segura APENAS de rótulos/título com parâmetros efetivos (já travados por locked_params)
    let interpolated_text = interpolate_template(&raw_text, &effective_params);

    // 5. Cache concorrente (moka) quando habilitado
    let use_cache = route.chart.cache_ttl_seconds.unwrap_or(state.config.server.default_cache_ttl_seconds) > 0
        && body.is_empty();
    let cache_key = format!(
        "{}|{}|{}|{}|{}|{}|{}",
        route.id,
        format,
        width,
        height,
        chart_type.as_deref().unwrap_or("auto"),
        theme.as_deref().unwrap_or("default"),
        interpolated_text
    );

    if use_cache {
        if let Some(hit) = state.cache.get(&cache_key).await {
            let mut resp = (
                StatusCode::OK,
                [(header::CONTENT_TYPE, hit.content_type)],
                hit.body,
            )
                .into_response();
            resp.headers_mut()
                .insert("x-cache", HeaderValue::from_static("HIT"));
            attach_embed_headers(resp.headers_mut(), &csp);
            return resp;
        }
    }

    // 6. Executa o motor determinístico
    let opts = GenerateOptions {
        auto_compatible: false,
        chart_type,
        theme,
        title: effective_params.get("title").cloned(),
        unit: effective_params.get("unit").cloned(),
        max_points: route.transform.max_points,
        top_n: route.transform.top_n,
        sort_order: None,
        style: route.chart.style.clone(),
        transforms: route.transform.steps.clone(),
    };

    let spec = match state.engine.generate_from_text(&interpolated_text, &opts) {
        Ok(s) => s,
        Err(e) => {
            let mut resp = core_error_response(e);
            attach_embed_headers(resp.headers_mut(), &csp);
            return resp;
        }
    };

    let (status, content_type, bytes) =
        match render_bytes(&state, &spec, format, width, height) {
            Ok(v) => v,
            Err(e) => {
                let mut resp = core_error_response(e);
                attach_embed_headers(resp.headers_mut(), &csp);
                return resp;
            }
        };

    if use_cache {
        state
            .cache
            .insert(
                cache_key,
                CachedResponse {
                    content_type: content_type.clone(),
                    body: bytes.clone(),
                },
            )
            .await;
    }

    let mut resp = (status, [(header::CONTENT_TYPE, content_type)], bytes).into_response();
    if use_cache {
        resp.headers_mut()
            .insert("x-cache", HeaderValue::from_static("MISS"));
    }
    attach_embed_headers(resp.headers_mut(), &csp);
    resp
}

fn build_auth_provider(route: &RouteConfig, state: &AppState) -> Box<dyn AuthPlugin> {
    match route.auth.mode.as_str() {
        "api-key" => {
            let expected_key = route
                .auth
                .api_key_env
                .as_deref()
                .and_then(|env| std::env::var(env).ok())
                .unwrap_or_default();
            Box::new(ApiKeyAuthProvider {
                expected_key,
                allowed_origins: route.auth.allowed_origins.clone(),
            })
        }
        "embed-jwt" => Box::new(EmbedJwtAuthProvider {
            secret: state.embed_jwt_secret.clone(),
            route_id: route.id.clone(),
            allowed_origins: route.auth.allowed_origins.clone(),
            required_locked_params: route.auth.required_locked_params.clone(),
        }),
        "origin-allowlist" => {
            let publishable_key = route
                .auth
                .publishable_key_env
                .as_deref()
                .and_then(|env| std::env::var(env).ok());
            Box::new(OriginAllowlistAuthProvider {
                allowed_origins: route.auth.allowed_origins.clone(),
                publishable_key,
            })
        }
        _ => Box::new(PublicAuthProvider {
            allowed_origins: route.auth.allowed_origins.clone(),
        }),
    }
}

fn extract_text_and_options(
    headers: &HeaderMap,
    body: &Bytes,
    query: &RenderQuery,
) -> Result<(String, GenerateOptions), Response> {
    let content_type = headers
        .get(header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_ascii_lowercase();

    if content_type.contains("application/json") {
        let parsed: ParseBody = serde_json::from_slice(body).map_err(|e| {
            json_error(StatusCode::BAD_REQUEST, &format!("JSON inválido: {e}"))
        })?;
        Ok((
            parsed.text,
            GenerateOptions {
                auto_compatible: parsed.auto_compatible,
                chart_type: query.chart.clone().or(parsed.chart_type),
                theme: query.theme.clone().or(parsed.theme),
                title: query.title.clone().or(parsed.title),
                unit: query.unit.clone().or(parsed.unit),
                max_points: query.max_points.or(parsed.max_points),
                top_n: query.top_n.or(parsed.top_n),
                sort_order: query.sort_order.or(parsed.sort_order),
                style: parsed.style,
                transforms: parsed.transforms,
            },
        ))
    } else {
        let text = String::from_utf8(body.to_vec())
            .map_err(|_| json_error(StatusCode::BAD_REQUEST, "Corpo deve estar em UTF-8 válido"))?;
        Ok((
            text,
            GenerateOptions {
                auto_compatible: false,
                chart_type: query.chart.clone(),
                theme: query.theme.clone(),
                title: query.title.clone(),
                unit: query.unit.clone(),
                max_points: query.max_points,
                top_n: query.top_n,
                sort_order: query.sort_order,
                style: None,
                transforms: Vec::new(),
            },
        ))
    }
}

fn extract_body_text(headers: &HeaderMap, body: &Bytes) -> Result<String, String> {
    let content_type = headers
        .get(header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_ascii_lowercase();
    if content_type.contains("application/json") {
        let parsed: ParseBody =
            serde_json::from_slice(body).map_err(|e| format!("JSON inválido: {e}"))?;
        Ok(parsed.text)
    } else {
        String::from_utf8(body.to_vec()).map_err(|_| "Corpo deve estar em UTF-8".to_string())
    }
}

fn encode_spec_response(
    state: &AppState,
    spec: &chart_core::ChartSpec,
    format: &str,
    width: u32,
    height: u32,
    csp: Option<&str>,
    cache_status: Option<&'static str>,
) -> Response {
    match render_bytes(state, spec, format, width, height) {
        Ok((status, content_type, bytes)) => {
            let mut resp = (status, [(header::CONTENT_TYPE, content_type)], bytes).into_response();
            if let Some(c) = csp {
                attach_embed_headers(resp.headers_mut(), c);
            }
            if let Some(cs) = cache_status {
                resp.headers_mut().insert("x-cache", HeaderValue::from_static(cs));
            }
            resp
        }
        Err(e) => core_error_response(e),
    }
}

fn render_bytes(
    state: &AppState,
    spec: &chart_core::ChartSpec,
    format: &str,
    width: u32,
    height: u32,
) -> Result<(StatusCode, String, Vec<u8>), CoreError> {
    match format.to_ascii_lowercase().as_str() {
        "json" => Ok((
            StatusCode::OK,
            "application/json; charset=utf-8".to_string(),
            serde_json::to_vec(spec)?,
        )),
        "svg" => Ok((
            StatusCode::OK,
            "image/svg+xml; charset=utf-8".to_string(),
            state.renderer.render(spec, "svg", width, height)?,
        )),
        "png" => Ok((
            StatusCode::OK,
            "image/png".to_string(),
            state.renderer.render(spec, "png", width, height)?,
        )),
        other => Err(CoreError::RenderError(format!(
            "Formato inválido '{other}'. Use json, svg ou png."
        ))),
    }
}

fn headers_to_map(headers: &HeaderMap) -> HashMap<String, String> {
    let mut map = HashMap::new();
    for (k, v) in headers {
        if let Ok(s) = v.to_str() {
            map.insert(k.as_str().to_string(), s.to_string());
        }
    }
    map
}

fn interpolate_template(template: &str, params: &BTreeMap<String, String>) -> String {
    let mut out = template.to_string();
    for (k, v) in params {
        out = out.replace(&format!("{{{{{k}}}}}"), v);
    }
    out
}

fn attach_embed_headers(headers: &mut HeaderMap, csp_frame_ancestors: &str) {
    if let Ok(val) = HeaderValue::from_str(csp_frame_ancestors) {
        headers.insert(header::CONTENT_SECURITY_POLICY, val);
    }
    headers.insert(
        header::REFERRER_POLICY,
        HeaderValue::from_static("no-referrer"),
    );
}

fn core_error_response(err: CoreError) -> Response {
    let status = match err {
        CoreError::ParseFailed
        | CoreError::UnknownChartType(_)
        | CoreError::UnknownTheme(_)
        | CoreError::IncompatibleChart { .. }
        | CoreError::InvalidData(_) => StatusCode::BAD_REQUEST,
        CoreError::AuthError(_) => StatusCode::UNAUTHORIZED,
        _ => StatusCode::INTERNAL_SERVER_ERROR,
    };
    json_error(status, &err.to_string())
}

fn json_error(status: StatusCode, message: &str) -> Response {
    (status, Json(json!({ "error": message }))).into_response()
}

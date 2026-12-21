use std::collections::HashMap;
use std::time::Duration;

use chart_core::CoreError;
use futures_util::TryStreamExt;
use mongodb::bson::{self, doc, Bson, Document};
use mongodb::options::ClientOptions;
use mongodb::Client;
use serde::{Deserialize, Serialize};
use serde_json::{json, Number, Value};
use tokio::sync::RwLock;

use crate::secrets::SecretResolver;

const DEFAULT_URI_ENV: &str = "MONGODB_URI";
const DEFAULT_FIND_LIMIT: i64 = 50;
const DEFAULT_AGG_LIMIT: i64 = 200;
const MAX_LIMIT: i64 = 500;
const FORBIDDEN_OPERATORS: &[&str] = &["$out", "$merge", "$where", "$function", "$accumulator"];

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum MongoQueryMode {
    #[default]
    Find,
    Aggregate,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MongoQueryParams {
    #[serde(default)]
    pub uri_env: Option<String>,
    #[serde(default)]
    pub uri: Option<String>,
    pub database: String,
    pub collection: String,
    #[serde(default)]
    pub mode: MongoQueryMode,
    #[serde(default)]
    pub filter: Option<Value>,
    #[serde(default)]
    pub pipeline: Option<Vec<Value>>,
    #[serde(default)]
    pub sort: Option<Value>,
    #[serde(default)]
    pub limit: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MongoInspectResult {
    pub item_count: usize,
    pub string_fields: Vec<String>,
    pub numeric_fields: Vec<String>,
    pub suggested_label_field: String,
    pub suggested_value_fields: Vec<String>,
    pub sample: Vec<Value>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MongoCollectionsResult {
    pub databases: Vec<String>,
    pub collections: Vec<String>,
}

/// Lista apenas os NOMES das variáveis de ambiente MongoDB configuradas (nunca valores/segredos).
pub fn list_configured_mongo_env_vars() -> Vec<String> {
    let mut names: Vec<String> = std::env::vars()
        .filter_map(|(k, v)| {
            if v.trim().is_empty() {
                return None;
            }
            let matches = k == DEFAULT_URI_ENV
                || (k.starts_with("MONGO") && k.ends_with("_URI"))
                || k.starts_with("T2C_MONGO_");
            matches.then_some(k)
        })
        .collect();
    names.sort();
    names.dedup();
    names
}

pub fn allow_direct_uri(allow_dev_secret: bool) -> bool {
    if allow_dev_secret {
        return true;
    }
    matches!(
        std::env::var("T2C_ALLOW_DIRECT_MONGO_URI")
            .ok()
            .map(|s| s.trim().to_ascii_lowercase())
            .as_deref(),
        Some("true" | "1" | "yes")
    )
}

pub async fn resolve_mongo_uri(
    secrets: &SecretResolver,
    uri_env: Option<&str>,
    direct_uri: Option<&str>,
    allow_direct: bool,
) -> Result<(String, String), CoreError> {
    if let Some(raw) = direct_uri.map(str::trim).filter(|s| !s.is_empty()) {
        if !allow_direct {
            return Err(CoreError::AuthError(
                "URI direta desabilitada em produção; use uri_env.".to_string(),
            ));
        }
        validate_mongo_scheme(raw)?;
        return Ok((format!("direct:{raw}"), raw.to_string()));
    }

    let secret_ref = uri_env
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(DEFAULT_URI_ENV);

    let (scheme, key) = secrets.parse_ref(secret_ref)?;
    let resolved = secrets.resolve(secret_ref).await?;
    let trimmed = resolved.expose().trim();
    validate_mongo_scheme(trimmed)?;
    Ok((format!("{scheme}:{key}"), trimmed.to_string()))
}

fn validate_mongo_scheme(uri: &str) -> Result<(), CoreError> {
    if uri.starts_with("mongodb://") || uri.starts_with("mongodb+srv://") {
        Ok(())
    } else {
        Err(CoreError::InvalidData(
            "A URI MongoDB deve começar com 'mongodb://' ou 'mongodb+srv://'.".to_string(),
        ))
    }
}

/// Bloqueia estágios/operadores de escrita ou execução JavaScript em qualquer profundidade.
pub fn validate_readonly_value(val: &Value) -> Result<(), CoreError> {
    match val {
        Value::Object(map) => {
            for (k, v) in map {
                if FORBIDDEN_OPERATORS.contains(&k.as_str()) {
                    return Err(CoreError::InvalidData(format!(
                        "Operador ou estágio '{k}' não é permitido (modo somente leitura)."
                    )));
                }
                validate_readonly_value(v)?;
            }
            Ok(())
        }
        Value::Array(arr) => {
            for item in arr {
                validate_readonly_value(item)?;
            }
            Ok(())
        }
        _ => Ok(()),
    }
}

fn json_object_to_bson_doc(val: &Value, context: &str) -> Result<Document, CoreError> {
    validate_readonly_value(val)?;
    if !val.is_object() {
        return Err(CoreError::InvalidData(format!(
            "{context} deve ser um objeto JSON."
        )));
    }
    match bson::to_bson(val) {
        Ok(Bson::Document(d)) => Ok(d),
        Ok(_) => Err(CoreError::InvalidData(format!(
            "{context} deve ser um objeto JSON."
        ))),
        Err(e) => Err(CoreError::InvalidData(format!(
            "Erro ao converter {context} para BSON: {e}"
        ))),
    }
}

pub async fn get_or_create_client(
    cache: &RwLock<HashMap<String, Client>>,
    key: &str,
    uri: &str,
) -> Result<Client, CoreError> {
    {
        let guard = cache.read().await;
        if let Some(client) = guard.get(key) {
            return Ok(client.clone());
        }
    }

    let mut opts = ClientOptions::parse(uri).await.map_err(|e| {
        CoreError::InvalidData(format!("URI MongoDB inválida ou inacessível: {e}"))
    })?;
    opts.connect_timeout = Some(Duration::from_secs(5));
    opts.server_selection_timeout = Some(Duration::from_secs(5));
    opts.app_name = Some("text2chart-api".to_string());

    let client = Client::with_options(opts).map_err(|e| {
        CoreError::InvalidData(format!("Falha ao inicializar cliente MongoDB: {e}"))
    })?;

    let mut guard = cache.write().await;
    guard.insert(key.to_string(), client.clone());
    Ok(client)
}

pub async fn list_databases_and_collections(
    cache: &RwLock<HashMap<String, Client>>,
    secrets: &SecretResolver,
    uri_env: Option<&str>,
    direct_uri: Option<&str>,
    allow_direct: bool,
    database: Option<&str>,
) -> Result<MongoCollectionsResult, CoreError> {
    let (key, uri) = resolve_mongo_uri(secrets, uri_env, direct_uri, allow_direct).await?;
    let client = get_or_create_client(cache, &key, &uri).await?;

    let mut databases = match client.list_database_names().await {
        Ok(list) => {
            let filtered: Vec<String> = list
                .iter()
                .filter(|name| !matches!(name.as_str(), "admin" | "local" | "config"))
                .cloned()
                .collect();
            if filtered.is_empty() { list } else { filtered }
        }
        Err(_) => Vec::new(),
    };
    databases.sort();

    let requested_db = database
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .or_else(|| databases.first().cloned());

    let mut collections = if let Some(db_name) = requested_db {
        let mut names = client
            .database(&db_name)
            .list_collection_names()
            .await
            .map_err(|e| {
                CoreError::InvalidData(format!(
                    "Erro ao listar collections do banco '{db_name}': {e}"
                ))
            })?;
        names.sort();
        names
    } else {
        Vec::new()
    };
    collections.dedup();

    Ok(MongoCollectionsResult {
        databases,
        collections,
    })
}

pub async fn execute_mongo_docs(
    cache: &RwLock<HashMap<String, Client>>,
    secrets: &SecretResolver,
    allow_direct: bool,
    params: &MongoQueryParams,
) -> Result<Vec<Value>, CoreError> {
    let db_name = params.database.trim();
    let col_name = params.collection.trim();
    if db_name.is_empty() {
        return Err(CoreError::InvalidData(
            "Informe o nome do banco (database).".to_string(),
        ));
    }
    if col_name.is_empty() {
        return Err(CoreError::InvalidData(
            "Informe o nome da coleção (collection).".to_string(),
        ));
    }

    let (key, uri) =
        resolve_mongo_uri(secrets, params.uri_env.as_deref(), params.uri.as_deref(), allow_direct)
            .await?;
    let client = get_or_create_client(cache, &key, &uri).await?;
    let coll = client.database(db_name).collection::<Document>(col_name);

    let mut docs = Vec::new();
    match params.mode {
        MongoQueryMode::Find => {
            let filter_val = params.filter.clone().unwrap_or_else(|| json!({}));
            let filter_doc = json_object_to_bson_doc(&filter_val, "filter")?;
            let limit = params.limit.unwrap_or(DEFAULT_FIND_LIMIT).clamp(1, MAX_LIMIT);

            let mut action = coll.find(filter_doc).limit(limit);
            if let Some(ref sort_val) = params.sort {
                if !sort_val.is_null() {
                    let sort_doc = json_object_to_bson_doc(sort_val, "sort")?;
                    if !sort_doc.is_empty() {
                        action = action.sort(sort_doc);
                    }
                }
            }

            let mut cursor = action.await.map_err(|e| {
                CoreError::InvalidData(format!("Erro ao executar find em '{db_name}.{col_name}': {e}"))
            })?;
            while let Some(doc) = cursor.try_next().await.map_err(|e| {
                CoreError::InvalidData(format!("Erro ao ler cursor MongoDB: {e}"))
            })? {
                docs.push(bson_to_clean_json(&Bson::Document(doc)));
            }
        }
        MongoQueryMode::Aggregate => {
            let raw_stages = params.pipeline.as_deref().unwrap_or(&[]);
            if raw_stages.is_empty() {
                return Err(CoreError::InvalidData(
                    "Pipeline de aggregation deve ser um array JSON não vazio.".to_string(),
                ));
            }
            let mut pipeline_docs = Vec::with_capacity(raw_stages.len() + 1);
            let mut has_limit = false;
            for (idx, stage) in raw_stages.iter().enumerate() {
                let d = json_object_to_bson_doc(stage, &format!("pipeline[{idx}]"))?;
                if d.contains_key("$limit") {
                    has_limit = true;
                }
                pipeline_docs.push(d);
            }
            if !has_limit {
                let limit = params.limit.unwrap_or(DEFAULT_AGG_LIMIT).clamp(1, MAX_LIMIT);
                pipeline_docs.push(doc! { "$limit": limit });
            }

            let mut cursor = coll.aggregate(pipeline_docs).await.map_err(|e| {
                CoreError::InvalidData(format!(
                    "Erro ao executar aggregate em '{db_name}.{col_name}': {e}"
                ))
            })?;
            while let Some(doc) = cursor.try_next().await.map_err(|e| {
                CoreError::InvalidData(format!("Erro ao ler cursor de aggregation MongoDB: {e}"))
            })? {
                docs.push(bson_to_clean_json(&Bson::Document(doc)));
            }
        }
    }

    Ok(docs)
}

/// Converte BSON em JSON limpo (ObjectId -> hex, DateTime -> RFC3339, Decimal128 -> número quando finito).
pub fn bson_to_clean_json(val: &Bson) -> Value {
    match val {
        Bson::Double(f) => Number::from_f64(*f)
            .map(Value::Number)
            .unwrap_or(Value::Null),
        Bson::Int32(i) => Value::Number((*i).into()),
        Bson::Int64(i) => Value::Number((*i).into()),
        Bson::Decimal128(d) => {
            let s = d.to_string();
            if let Ok(f) = s.parse::<f64>() {
                if let Some(n) = Number::from_f64(f) {
                    return Value::Number(n);
                }
            }
            Value::String(s)
        }
        Bson::ObjectId(oid) => Value::String(oid.to_hex()),
        Bson::DateTime(dt) => dt
            .try_to_rfc3339_string()
            .map(Value::String)
            .unwrap_or_else(|_| Value::String(dt.to_string())),
        Bson::String(s) => Value::String(s.clone()),
        Bson::Boolean(b) => Value::Bool(*b),
        Bson::Null | Bson::Undefined => Value::Null,
        Bson::Array(arr) => Value::Array(arr.iter().map(bson_to_clean_json).collect()),
        Bson::Document(doc) => {
            let mut map = serde_json::Map::new();
            for (k, v) in doc {
                map.insert(k.clone(), bson_to_clean_json(v));
            }
            Value::Object(map)
        }
        other => Value::String(other.to_string()),
    }
}

pub fn get_json_by_path<'a>(root: &'a Value, path: &str) -> Option<&'a Value> {
    let trimmed = path.trim();
    if trimmed.is_empty() {
        return Some(root);
    }
    let mut cur = root;
    for part in trimmed.split('.').map(str::trim).filter(|p| !p.is_empty()) {
        cur = cur.get(part)?;
    }
    Some(cur)
}

pub fn inspect_mongo_docs(docs: &[Value]) -> Result<MongoInspectResult, CoreError> {
    if docs.is_empty() {
        return Err(CoreError::InvalidData(
            "A consulta MongoDB retornou 0 documentos.".to_string(),
        ));
    }
    let Some(sample_obj) = docs[0].as_object() else {
        return Err(CoreError::InvalidData(
            "Os documentos retornados não são objetos JSON válidos.".to_string(),
        ));
    };

    let mut string_fields = Vec::new();
    let mut numeric_fields = Vec::new();

    let mut classify = |key: String, val: &Value| match val {
        Value::Number(n) if n.as_f64().is_some_and(f64::is_finite) => numeric_fields.push(key),
        Value::String(s) => {
            let t = s.trim();
            if !t.is_empty() && t.parse::<f64>().is_ok_and(f64::is_finite) {
                numeric_fields.push(key);
            } else if !t.is_empty() {
                string_fields.push(key);
            }
        }
        _ => {}
    };

    for (k, v) in sample_obj {
        if let Some(nested) = v.as_object() {
            for (nk, nv) in nested {
                classify(format!("{k}.{nk}"), nv);
            }
        } else {
            classify(k.clone(), v);
        }
    }

    let suggested_label_field = string_fields
        .iter()
        .find(|k| k.as_str() != "_id")
        .or_else(|| string_fields.first())
        .cloned()
        .or_else(|| sample_obj.keys().next().cloned())
        .unwrap_or_else(|| "_id".to_string());

    let suggested_value_fields = numeric_fields
        .first()
        .cloned()
        .map(|f| vec![f])
        .unwrap_or_else(|| vec!["value".to_string()]);

    Ok(MongoInspectResult {
        item_count: docs.len(),
        string_fields,
        numeric_fields,
        suggested_label_field,
        suggested_value_fields,
        sample: docs.iter().take(5).cloned().collect(),
    })
}

pub fn docs_to_dsl(
    docs: &[Value],
    label_field: &str,
    value_fields: &[String],
    title: Option<&str>,
) -> Result<String, CoreError> {
    if docs.is_empty() {
        return Err(CoreError::InvalidData(
            "A consulta MongoDB retornou 0 documentos.".to_string(),
        ));
    }
    let clean_fields: Vec<&str> = value_fields
        .iter()
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
        .collect();
    if clean_fields.is_empty() {
        return Err(CoreError::InvalidData(
            "Informe pelo menos um campo de valor (value_fields).".to_string(),
        ));
    }

    let mut lines = Vec::with_capacity(docs.len() + 2);
    if let Some(t) = title.map(str::trim).filter(|s| !s.is_empty()) {
        lines.push(format!("@title {t}"));
    }
    if clean_fields.len() > 1 {
        lines.push(format!("series: {}", clean_fields.join(", ")));
    }

    let sep = if clean_fields.len() > 1 { " | " } else { ", " };
    for (idx, doc_val) in docs.iter().enumerate() {
        let lbl = match get_json_by_path(doc_val, label_field) {
            Some(Value::String(s)) => s.clone(),
            Some(Value::Number(n)) => n.to_string(),
            Some(Value::Bool(b)) => b.to_string(),
            Some(Value::Null) | None => format!("Item {}", idx + 1),
            Some(other) => other.to_string(),
        }
        .replace([':', '\n', '\r'], " ")
        .trim()
        .to_string();

        let safe_lbl = if lbl.is_empty() {
            format!("Item {}", idx + 1)
        } else {
            lbl
        };

        let vals: Vec<String> = clean_fields
            .iter()
            .map(|field| match get_json_by_path(doc_val, field) {
                Some(Value::Number(n)) => n
                    .as_f64()
                    .filter(|f| f.is_finite())
                    .map(|f| f.to_string())
                    .unwrap_or_else(|| "0".to_string()),
                Some(Value::String(s)) => s
                    .trim()
                    .parse::<f64>()
                    .ok()
                    .filter(|f| f.is_finite())
                    .map(|f| f.to_string())
                    .unwrap_or_else(|| "0".to_string()),
                _ => "0".to_string(),
            })
            .collect();

        lines.push(format!("{safe_lbl}: {}", vals.join(sep)));
    }

    Ok(lines.join("\n"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn blocks_write_and_js_operators_at_any_depth() {
        let out_stage = json!({ "$out": "outra_colecao" });
        assert!(validate_readonly_value(&out_stage).is_err());

        let merge_nested = json!({
            "$facet": {
                "a": [{ "$merge": { "into": "alvo" } }]
            }
        });
        assert!(validate_readonly_value(&merge_nested).is_err());

        let where_filter = json!({ "$where": "this.a > 1" });
        assert!(validate_readonly_value(&where_filter).is_err());

        let function_op = json!({ "$function": { "body": "return 1" } });
        assert!(validate_readonly_value(&function_op).is_err());

        let safe_agg = json!({
            "$group": { "_id": "$categoria", "total": { "$sum": "$valor" } }
        });
        assert!(validate_readonly_value(&safe_agg).is_ok());
    }

    #[test]
    fn converts_bson_types_to_clean_json() {
        let oid = bson::oid::ObjectId::from_bytes([1; 12]);
        let dt = bson::DateTime::from_millis(1_700_000_000_000);
        let d = doc! {
            "_id": oid,
            "count": 42_i32,
            "big": 9000_i64,
            "score": 9.5_f64,
            "createdAt": dt,
            "meta": { "region": "SP" }
        };
        let v = bson_to_clean_json(&Bson::Document(d));
        assert_eq!(v["_id"], json!(oid.to_hex()));
        assert_eq!(v["count"], json!(42));
        assert_eq!(v["big"], json!(9000));
        assert_eq!(v["score"], json!(9.5));
        assert!(v["createdAt"].as_str().unwrap().starts_with("2023-11-14"));
        assert_eq!(v["meta"]["region"], json!("SP"));
    }

    #[test]
    fn inspects_and_converts_docs_to_dsl() {
        let docs = vec![
            json!({ "_id": "abc", "info": { "cat": "Eletrônicos" }, "vendas": 120, "meta": 100 }),
            json!({ "_id": "def", "info": { "cat": "Moda" }, "vendas": 80, "meta": 90 }),
        ];

        let info = inspect_mongo_docs(&docs).unwrap();
        assert_eq!(info.item_count, 2);
        assert_eq!(info.suggested_label_field, "info.cat");
        assert!(info.numeric_fields.contains(&"vendas".to_string()));

        let single = docs_to_dsl(&docs, "info.cat", &["vendas".to_string()], Some("Vendas")).unwrap();
        assert!(single.contains("@title Vendas"));
        assert!(single.contains("Eletrônicos: 120"));
        assert!(single.contains("Moda: 80"));

        let multi = docs_to_dsl(
            &docs,
            "info.cat",
            &["vendas".to_string(), "meta".to_string()],
            None,
        )
        .unwrap();
        assert!(multi.starts_with("series: vendas, meta\n"));
        assert!(multi.contains("Eletrônicos: 120 | 100"));

        assert!(inspect_mongo_docs(&[]).is_err());
        assert!(docs_to_dsl(&[], "_id", &["vendas".to_string()], None).is_err());
    }
}

/// Gera a página HTML ultra-leve `/embed/{route_id}` para `<iframe>`.
/// Suporta token via hash fragment (`#token=<jwt>`, nunca enviado em Referer/HTTP)
/// e handshake seguro via `postMessage` (`t2c:ready` -> `t2c:auth`).
pub fn render_embed_page(route_id: &str, requires_auth: bool) -> String {
    let safe_id = route_id
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;");
    let req_flag = if requires_auth { "true" } else { "false" };

    format!(
        r#"<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta name="referrer" content="no-referrer" />
  <title>Text2Chart Embed — {safe_id}</title>
  <style>
    * {{ box-sizing: border-box; margin: 0; padding: 0; }}
    html, body {{ width: 100%; height: 100%; overflow: hidden; background: transparent; font-family: Inter, system-ui, sans-serif; }}
    #chart {{ width: 100%; display: flex; align-items: center; justify-content: center; padding: 4px; }}
    #chart svg {{ width: 100%; height: auto; display: block; }}
    .status {{ color: #64748b; font-size: 13px; padding: 24px; text-align: center; }}
  </style>
</head>
<body>
  <div id="chart"><div class="status">Carregando gráfico...</div></div>
  <script>
    (function () {{
      const routeId = {safe_id_json};
      const requiresAuth = {req_flag};
      const container = document.getElementById('chart');

      function notifyResize() {{
        const h = document.body.scrollHeight || container.scrollHeight;
        window.parent.postMessage({{ type: 't2c:resize', route: routeId, height: h }}, '*');
      }}

      if (typeof ResizeObserver !== 'undefined') {{
        new ResizeObserver(notifyResize).observe(container);
      }}

      async function loadChart(token) {{
        try {{
          const headers = {{}};
          if (token) headers['Authorization'] = 'Bearer ' + token;
          const res = await fetch('/api/routes/' + encodeURIComponent(routeId) + '?format=svg', {{
            headers,
            credentials: 'omit',
            referrerPolicy: 'no-referrer'
          }});
          if (res.status === 401 || res.status === 403) {{
            container.innerHTML = '<div class="status">Acesso não autorizado ou token expirado.</div>';
            window.parent.postMessage({{ type: 't2c:auth:expired', route: routeId }}, '*');
            return;
          }}
          if (!res.ok) {{
            container.innerHTML = '<div class="status">Erro ao carregar gráfico (' + res.status + ').</div>';
            return;
          }}
          container.innerHTML = await res.text();
          notifyResize();
        }} catch (err) {{
          container.innerHTML = '<div class="status">Falha de conexão ao renderizar gráfico.</div>';
        }}
      }}

      function readHashToken() {{
        const hash = window.location.hash || '';
        const match = hash.match(/token=([^&]+)/);
        return match ? decodeURIComponent(match[1]) : null;
      }}

      window.addEventListener('message', function (event) {{
        const data = event.data;
        if (data && data.type === 't2c:auth' && typeof data.token === 'string') {{
          loadChart(data.token);
        }}
      }});

      const hashToken = readHashToken();
      if (hashToken) {{
        loadChart(hashToken);
      }} else if (!requiresAuth) {{
        loadChart(null);
      }} else {{
        window.parent.postMessage({{ type: 't2c:ready', route: routeId }}, '*');
      }}
    }})();
  </script>
</body>
</html>"#,
        safe_id = safe_id,
        safe_id_json = serde_json::to_string(route_id).unwrap_or_else(|_| "\"\"".to_string()),
        req_flag = req_flag
    )
}

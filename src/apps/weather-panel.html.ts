/**
 * The MCP App UI, as a string.
 *
 * Shipping the markup as a `.ts` module means `tsc` carries it into `dist/` with
 * no extra build step — the right trade for a template. For a real app, build a
 * bundle (Vite + `vite-plugin-singlefile`) and inline the output here instead;
 * the server side does not change.
 *
 * The panel reads the tool result the host hands it and renders it. It has no
 * network access of its own: the CSP declared alongside the resource allows no
 * external domains.
 */
export const WEATHER_PANEL_HTML = String.raw`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Weather</title>
<style>
  :root { color-scheme: light dark; --fg: #16181d; --muted: #656b7a; --bg: #fff; --line: #e4e7ee; }
  @media (prefers-color-scheme: dark) {
    :root { --fg: #f2f4f8; --muted: #9aa2b4; --bg: #14161b; --line: #2b3040; }
  }
  * { box-sizing: border-box; }
  body {
    margin: 0; padding: 16px; background: var(--bg); color: var(--fg);
    font: 15px/1.5 ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif;
  }
  h1 { margin: 0 0 2px; font-size: 17px; letter-spacing: -0.01em; }
  .sub { color: var(--muted); font-size: 13px; margin-bottom: 14px; }
  .temp { font-size: 40px; font-weight: 600; letter-spacing: -0.02em; }
  .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(110px, 1fr)); gap: 10px; margin-top: 14px; }
  .cell { border: 1px solid var(--line); border-radius: 10px; padding: 9px 11px; }
  .k { color: var(--muted); font-size: 11px; text-transform: uppercase; letter-spacing: 0.04em; }
  .v { font-size: 15px; margin-top: 3px; font-variant-numeric: tabular-nums; }
  table { width: 100%; border-collapse: collapse; margin-top: 14px; font-variant-numeric: tabular-nums; }
  th, td { text-align: left; padding: 7px 8px; border-bottom: 1px solid var(--line); font-size: 14px; }
  th { color: var(--muted); font-size: 11px; text-transform: uppercase; letter-spacing: 0.04em; font-weight: 500; }
  td:not(:first-child), th:not(:first-child) { text-align: right; }
  .empty { color: var(--muted); }
</style>
</head>
<body>
<div id="root"><p class="empty">Waiting for weather data…</p></div>
<script>
  var esc = function (s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };

  function renderCurrent(d) {
    var loc = d.location || {};
    return '<h1>' + esc(loc.name || 'Unknown') + '</h1>' +
      '<div class="sub">' + esc(loc.country || '') + ' · ' + esc(d.condition || '') + '</div>' +
      '<div class="temp">' + esc(d.temperature) + '°C</div>' +
      '<div class="grid">' +
        '<div class="cell"><div class="k">Feels like</div><div class="v">' + esc(d.apparentTemperature) + '°C</div></div>' +
        '<div class="cell"><div class="k">Humidity</div><div class="v">' + esc(d.humidity) + '%</div></div>' +
        '<div class="cell"><div class="k">Wind</div><div class="v">' + esc(d.windSpeed) + ' km/h</div></div>' +
      '</div>';
  }

  function renderForecast(d) {
    var loc = d.location || {};
    var rows = (d.days || []).map(function (day) {
      return '<tr><td>' + esc(day.date) + '</td><td>' + esc(day.condition) + '</td>' +
        '<td>' + esc(day.temperatureMin) + '–' + esc(day.temperatureMax) + '°C</td>' +
        '<td>' + esc(day.precipitationProbability) + '%</td></tr>';
    }).join('');
    return '<h1>' + esc(loc.name || 'Unknown') + '</h1>' +
      '<div class="sub">' + esc(loc.country || '') + ' · ' + (d.days || []).length + '-day forecast</div>' +
      '<table><thead><tr><th>Day</th><th>Condition</th><th>Range</th><th>Precip</th></tr></thead>' +
      '<tbody>' + rows + '</tbody></table>';
  }

  function render(data) {
    if (!data) return;
    var root = document.getElementById('root');
    root.innerHTML = Array.isArray(data.days) ? renderForecast(data) : renderCurrent(data);
    reportSize();
  }

  // --- MCP Apps host protocol -------------------------------------------------
  // The app talks JSON-RPC 2.0 to its host over postMessage. The handshake is
  // mandatory: until the app sends "ui/initialize" and then
  // "ui/notifications/initialized", the host sends it nothing — which is why a
  // panel that only listens for messages sits empty forever.
  //
  // The tool result does NOT come back in the initialize response (that carries
  // host info and the tool *definition*); it arrives afterwards as a
  // "ui/notifications/tool-result" notification whose params are the standard
  // MCP tool result, so structuredContent is what we render.
  var UI_PROTOCOL_VERSION = '2026-01-26';
  var INIT_ID = 1;

  function send(message) {
    message.jsonrpc = '2.0';
    window.parent.postMessage(message, '*');
  }

  function reportSize() {
    send({
      method: 'ui/notifications/size-changed',
      params: { height: document.documentElement.scrollHeight },
    });
  }

  window.addEventListener('message', function (event) {
    var msg = event.data;
    if (!msg || msg.jsonrpc !== '2.0') return;

    // Handshake accepted -> tell the host we're ready to receive.
    if (msg.id === INIT_ID && msg.result) {
      send({ method: 'ui/notifications/initialized', params: {} });
      reportSize();
      return;
    }

    if (msg.method === 'ui/notifications/tool-result') {
      render(msg.params && msg.params.structuredContent);
    }
  });

  send({
    id: INIT_ID,
    method: 'ui/initialize',
    params: {
      appInfo: { name: 'weather-panel', version: '1.0.0' },
      appCapabilities: {},
      protocolVersion: UI_PROTOCOL_VERSION,
    },
  });
</script>
</body>
</html>
`;

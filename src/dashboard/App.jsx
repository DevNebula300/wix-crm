import React, { useState, useEffect } from "react";

const API_BASE =
  import.meta.env.VITE_API_BASE ||
  (import.meta.env.DEV ? "http://localhost:3000" : "");

// VITE_API_SECRET is the shared secret for protected API endpoints (same value as server-side API_SECRET).
// It is intentionally embedded in the dashboard bundle — the dashboard is the sole authorized caller.
const API_KEY = import.meta.env.VITE_API_SECRET || "";

function apiFetch(url, options = {}) {
  const headers = { "Content-Type": "application/json", ...(options.headers || {}) };
  if (API_KEY) headers["x-api-key"] = API_KEY;
  return fetch(url, { ...options, headers });
}

// Static field lists — hardcoded so they are always available regardless of server auth state
const WIX_CONTACT_FIELDS = [
  { id: "info.name.first", label: "First name" },
  { id: "info.name.last", label: "Last name" },
  { id: "info.emails.primary", label: "Primary email" },
  { id: "info.phones.primary", label: "Primary phone" },
  { id: "info.addresses.primary", label: "Primary address" },
  { id: "info.company", label: "Company" },
  { id: "info.jobTitle", label: "Job title" },
  { id: "labels", label: "Labels" },
];

const SYNC_DIRECTIONS = [
  { id: "wix_to_hubspot", label: "Wix → HubSpot" },
  { id: "hubspot_to_wix", label: "HubSpot → Wix" },
  { id: "bidirectional", label: "Bi-directional" },
];

function getInstanceId() {
  const params = new URLSearchParams(window.location.search);
  return params.get("instanceId") || params.get("instance") || "default";
}

export default function App() {
  function hashToPage() {
    const raw =
      (window.location.hash || "#/connect").slice(1).replace(/^\//, "") ||
      "connect";
    return raw === "mapping" ? "mapping" : "connect";
  }
  const [page, setPage] = useState(hashToPage);
  const instanceId = getInstanceId();

  useEffect(() => {
    const onHash = () => setPage(hashToPage());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  return (
    <div className="app">
      <header className="app-header">
        <h1>Wix ↔ HubSpot Sync</h1>
        <p className="tagline">
          Connect your HubSpot account and map contact fields for two-way sync.
        </p>
        <nav className="nav">
          <a href="#/connect" className={page === "connect" ? "active" : ""}>
            Connect
          </a>
          <a href="#/mapping" className={page === "mapping" ? "active" : ""}>
            Field Mapping
          </a>
        </nav>
      </header>
      {page === "connect" && (
        <ConnectPage instanceId={instanceId} apiBase={API_BASE} />
      )}
      {page === "mapping" && (
        <MappingPage instanceId={instanceId} apiBase={API_BASE} />
      )}
    </div>
  );
}

function ConnectPage({ instanceId, apiBase }) {
  const [connected, setConnected] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    fetch(
      `${apiBase}/api/hubspot/status?instanceId=${encodeURIComponent(instanceId)}`,
    )
      .then((r) => r.json())
      .then((d) => {
        setConnected(!!d.connected);
        setLoading(false);
      })
      .catch(() => {
        setConnected(false);
        setLoading(false);
      });
  }, [instanceId, apiBase]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("connected") === "1") setConnected(true);
    if (params.get("error")) setError(params.get("error"));
  }, []);

  const startConnect = () => {
    window.location.href = `${apiBase}/api/hubspot/oauth/start?instanceId=${encodeURIComponent(instanceId)}`;
  };

  const doDisconnect = () => {
    apiFetch(`${apiBase}/api/hubspot/disconnect`, {
      method: "POST",
      body: JSON.stringify({ instanceId }),
    })
      .then((r) => r.json())
      .then(() => setConnected(false))
      .catch(() => setError("Disconnect failed"));
  };

  if (loading) {
    return (
      <div className="page-content">
        <div className="status-card info">
          <span className="status-text">Checking connection…</span>
        </div>
      </div>
    );
  }

  return (
    <div className="page-content">
      <h2 className="page-title">HubSpot connection</h2>
      <p className="page-desc">
        Connect or disconnect your HubSpot account. Tokens are stored securely
        on the server.
      </p>
      <div
        className={`status-card ${connected ? "connected" : "disconnected"}`}
      >
        <span className="status-text">
          {connected ? "HubSpot is connected." : "HubSpot is not connected."}
        </span>
      </div>
      {error && <div className="error-msg">{error}</div>}
      {connected ? (
        <button type="button" className="btn btn-danger" onClick={doDisconnect}>
          Disconnect HubSpot
        </button>
      ) : (
        <button
          type="button"
          className="btn btn-primary"
          onClick={startConnect}
        >
          Connect HubSpot
        </button>
      )}
      <p className="instance-id">Instance: {instanceId}</p>
    </div>
  );
}

function MappingPage({ instanceId, apiBase }) {
  const [mapping, setMapping] = useState([]);
  const [hubspotProperties, setHubspotProperties] = useState([]);
  const [hubspotConnected, setHubspotConnected] = useState(true);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    // Load saved mapping rules from the server (public read endpoint)
    fetch(`${apiBase}/api/mapping?instanceId=${encodeURIComponent(instanceId)}`)
      .then((r) => r.json())
      .then((mapRes) => {
        setMapping(Array.isArray(mapRes.mapping) ? mapRes.mapping : []);
      })
      .catch(() => {})
      .finally(() => setLoading(false));

    // Load HubSpot properties — public endpoint, only returns data when HubSpot is connected
    fetch(`${apiBase}/api/hubspot/properties?instanceId=${encodeURIComponent(instanceId)}`)
      .then((r) => {
        if (!r.ok) { setHubspotConnected(false); return { properties: [] }; }
        setHubspotConnected(true);
        return r.json();
      })
      .then((propRes) => {
        setHubspotProperties(Array.isArray(propRes.properties) ? propRes.properties : []);
      })
      .catch(() => setHubspotConnected(false));
  }, [instanceId, apiBase]);

  const addRow = () => {
    setMapping([
      ...mapping,
      {
        wixField: "",
        hubSpotProperty: "",
        direction: "bidirectional",
        transform: "",
      },
    ]);
  };

  const updateRow = (i, key, value) => {
    const next = [...mapping];
    next[i] = { ...next[i], [key]: value };
    setMapping(next);
  };

  const removeRow = (i) => {
    setMapping(mapping.filter((_, j) => j !== i));
  };

  const save = () => {
    setSaving(true);
    setMessage("");
    const payload = mapping.filter((r) => r.wixField && r.hubSpotProperty);
    apiFetch(`${apiBase}/api/mapping`, {
      method: "POST",
      body: JSON.stringify({ instanceId, mapping: payload }),
    })
      .then((r) => {
        if (!r.ok)
          return r
            .json()
            .then((d) => ({ ok: false, error: d?.error || r.statusText }));
        return r.json();
      })
      .then((d) => {
        if (d.ok) {
          setMessage("Mapping saved.");
          setMapping(d.mapping || payload);
        } else setMessage(d.error || "Save failed");
      })
      .catch(() =>
        setMessage("Save failed. Is the backend running? (npm start)"),
      )
      .finally(() => setSaving(false));
  };

  if (loading) {
    return (
      <div className="page-content">
        <div className="status-card info">
          <span className="status-text">Loading mapping…</span>
        </div>
      </div>
    );
  }

  return (
    <div className="page-content">
      <h2 className="page-title">Field mapping</h2>
      <p className="page-desc">
        Map Wix contact fields to HubSpot properties. Choose sync direction: Wix
        → HubSpot, HubSpot → Wix, or both.
      </p>
      {!hubspotConnected && (
        <div className="status-card info" style={{ marginBottom: '12px' }}>
          <span className="status-text">
            ⚠️ HubSpot not connected — go to <a href="#/connect">Connect</a> first to load HubSpot properties.
          </span>
        </div>
      )}
      <div className="mapping-table-wrap">
        <table>
          <thead>
            <tr>
              <th>Wix field</th>
              <th>HubSpot property</th>
              <th>Direction</th>
              <th>Transform</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {mapping.map((row, i) => (
              <tr key={i}>
                <td>
                  <select
                    value={row.wixField}
                    onChange={(e) => updateRow(i, "wixField", e.target.value)}
                  >
                    <option value="">— Select —</option>
                    {WIX_CONTACT_FIELDS.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.label}
                      </option>
                    ))}
                  </select>
                </td>
                <td>
                  <select
                    value={row.hubSpotProperty}
                    onChange={(e) =>
                      updateRow(i, "hubSpotProperty", e.target.value)
                    }
                  >
                    <option value="">— Select —</option>
                    {hubspotProperties.length === 0 && (
                      <option disabled value="">Connect HubSpot to load properties</option>
                    )}
                    {hubspotProperties.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.label}
                      </option>
                    ))}
                  </select>
                </td>
                <td>
                  <select
                    value={row.direction}
                    onChange={(e) => updateRow(i, "direction", e.target.value)}
                  >
                    {SYNC_DIRECTIONS.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.label}
                      </option>
                    ))}
                  </select>
                </td>
                <td>
                  <select
                    value={row.transform || ""}
                    onChange={(e) =>
                      updateRow(i, "transform", e.target.value || null)
                    }
                  >
                    <option value="">None</option>
                    <option value="trim">Trim</option>
                    <option value="lowercase">Lowercase</option>
                    <option value="uppercase">Uppercase</option>
                  </select>
                </td>
                <td>
                  <button
                    type="button"
                    className="btn remove-btn"
                    onClick={() => removeRow(i)}
                  >
                    Remove
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="mapping-actions">
        <button type="button" className="btn btn-secondary" onClick={addRow}>
          Add row
        </button>
        <button
          type="button"
          className="btn btn-primary"
          onClick={save}
          disabled={saving}
        >
          {saving ? "Saving…" : "Save mapping"}
        </button>
      </div>
      {message && (
        <div
          className={
            message.startsWith("Mapping saved") ? "success-msg" : "error-msg"
          }
        >
          {message}
        </div>
      )}
      <p className="instance-id">Instance: {instanceId}</p>
    </div>
  );
}

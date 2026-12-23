const API_BASE = import.meta.env.VITE_API_BASE || '';

export function buildWsUrl(matchId, sinceSeq) {
  const configured = import.meta.env.VITE_WS_BASE;
  let origin;
  if (configured) {
    origin = configured.replace(/\/$/, '');
  } else {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    origin = `${protocol}//${window.location.host}`;
  }
  const params = new URLSearchParams({ matchId });
  if (sinceSeq !== null && sinceSeq !== undefined) {
    params.set('since', String(sinceSeq));
  }
  return `${origin}/ws?${params.toString()}`;
}

export async function apiFetch(path, { method = 'GET', body, token } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(`${API_BASE}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}


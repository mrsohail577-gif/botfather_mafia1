export class ApiError extends Error {
  status: number;
  rawDetail?: unknown;
  constructor(status: number, message: string, rawDetail?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.rawDetail = rawDetail;
  }
}

function formatErrorDetail(detail: unknown): string {
  if (typeof detail === 'string') return detail.trim();
  if (Array.isArray(detail)) {
    const parts = detail
      .map((item) => {
        if (typeof item === 'string') return item.trim();
        if (item && typeof item === 'object') {
          const rec = item as { loc?: unknown; msg?: unknown; message?: unknown };
          const msg =
            typeof rec.msg === 'string'
              ? rec.msg.trim()
              : typeof rec.message === 'string'
                ? rec.message.trim()
                : '';
          if (msg) {
            const locParts = Array.isArray(rec.loc)
              ? rec.loc.filter((seg) => seg !== 'body').map(String)
              : [];
            return locParts.length ? `${locParts.join('.')}: ${msg}` : msg;
          }
        }
        try {
          return JSON.stringify(item);
        } catch {
          return '';
        }
      })
      .filter(Boolean);
    return parts.join('; ');
  }
  if (detail && typeof detail === 'object') {
    const rec = detail as { msg?: unknown; message?: unknown };
    if (typeof rec.message === 'string' && rec.message.trim()) return rec.message.trim();
    if (typeof rec.msg === 'string' && rec.msg.trim()) return rec.msg.trim();
    try {
      return JSON.stringify(detail);
    } catch {
      return '';
    }
  }
  return '';
}

export async function apiFetch<T>(
  path: string,
  token: string,
  options: RequestInit = {}
): Promise<T> {
  const headers = new Headers(options.headers || {});
  headers.set('Authorization', `Bearer ${token}`);
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const resp = await fetch(path, { ...options, headers });
  if (!resp.ok) {
    let detail = `Request failed (${resp.status})`;
    let rawDetail: unknown;
    try {
      const data = await resp.json();
      if (data?.detail !== undefined && data?.detail !== null) {
        rawDetail = data.detail;
        const formatted = formatErrorDetail(data.detail);
        if (formatted) detail = formatted;
      }
    } catch {
      // ignore non-json errors
    }
    throw new ApiError(resp.status, detail, rawDetail);
  }
  return (await resp.json()) as T;
}

export async function apiDownloadText(path: string, token: string): Promise<string> {
  const resp = await fetch(path, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!resp.ok) {
    throw new ApiError(resp.status, `Export failed (${resp.status})`);
  }
  return await resp.text();
}

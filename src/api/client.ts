const API_BASE = import.meta.env.VITE_API_BASE ?? "";

async function readErrorBody(res: Response): Promise<string> {
  const text = await res.text().catch(() => "");
  try {
    const j = JSON.parse(text) as { message?: string };
    if (typeof j.message === "string" && j.message) {
      return j.message;
    }
  } catch {
    /* ignore */
  }
  return text || res.statusText;
}

export async function apiGet<T>(path: string): Promise<T> {
  const url = `${API_BASE}${path}`;
  const res = await fetch(url, {
    headers: { Accept: "application/json" },
  });
  if (!res.ok) {
    const detail = await readErrorBody(res);
    throw new Error(`GET ${url} failed: ${res.status} ${detail}`);
  }
  return res.json() as Promise<T>;
}

export async function apiPost<T>(path: string, body: unknown): Promise<T> {
  const url = `${API_BASE}${path}`;
  const res = await fetch(url, {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const detail = await readErrorBody(res);
    throw new Error(`POST ${url} failed: ${res.status} ${detail}`);
  }
  return res.json() as Promise<T>;
}

export async function apiPut<T>(path: string, body: unknown): Promise<T> {
  const url = `${API_BASE}${path}`;
  const res = await fetch(url, {
    method: "PUT",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const detail = await readErrorBody(res);
    throw new Error(`PUT ${url} failed: ${res.status} ${detail}`);
  }
  return res.json() as Promise<T>;
}

export async function apiDelete(path: string): Promise<void> {
  const url = `${API_BASE}${path}`;
  const res = await fetch(url, {
    method: "DELETE",
    headers: { Accept: "application/json" },
  });
  if (!res.ok) {
    const detail = await readErrorBody(res);
    throw new Error(`DELETE ${url} failed: ${res.status} ${detail}`);
  }
}

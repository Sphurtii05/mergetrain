const TOKEN_KEY = "mergetrain-token";
let memoryToken = null;

export function getToken() {
  try {
    const token = localStorage.getItem(TOKEN_KEY);
    if (token) memoryToken = token;
    return token || memoryToken;
  } catch {
    return memoryToken;
  }
}

export function saveToken(token) {
  memoryToken = token;
  try {
    localStorage.setItem(TOKEN_KEY, token);
  } catch {
    // The current session can still authenticate in memory.
  }
}

export function clearToken() {
  memoryToken = null;
  try {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem("mergetrain-user");
  } catch {
    // Storage may be blocked by the browser.
  }
}

export function tokenExpired(token = getToken()) {
  if (!token) return true;
  try {
    const payload = JSON.parse(atob(token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
    return typeof payload.exp !== "number" || payload.exp * 1000 <= Date.now();
  } catch {
    return true;
  }
}

export async function api(path, options = {}) {
  const headers = new Headers(options.headers ?? {});
  const token = getToken();
  if (token) headers.set("Authorization", `Bearer ${token}`);
  if (options.body !== undefined) headers.set("Content-Type", "application/json");

  let response;
  try {
    response = await fetch(path, { ...options, headers });
  } catch {
    throw new Error("Could not reach MergeTrain. Check that the server is running.");
  }
  if (response.status === 401) {
    clearToken();
    window.dispatchEvent(new Event("auth-expired"));
    throw new Error("Your session expired. Please sign in again.");
  }
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error ?? `Request failed (${response.status})`);
  return body;
}

export function request(method, body) {
  return { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) };
}

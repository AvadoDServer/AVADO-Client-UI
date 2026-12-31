import { BackendError, RefusedError, type ActionsApi, type FollowQuery } from "./types";

/** The package's own backend, on the page's own address. Reads only. */
export function createRealApi(doFetch: typeof fetch = (...a) => globalThis.fetch(...a)): ActionsApi {
  async function get<T>(path: string, params: Record<string, string | null> = {}, timeoutMs = 90_000): Promise<T> {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (v !== null && v !== "") q.set(k, v);
    const query = q.toString();
    let res: Response;
    let body: unknown;
    try {
      res = await doFetch(`/api/${path}${query ? `?${query}` : ""}`, { headers: { Accept: "application/json", "X-Avado-Request": "1" }, signal: AbortSignal.timeout(timeoutMs) });
      body = await res.json();
    } catch (e) {
      throw new BackendError("The app on your AVADO does not answer.", e instanceof Error ? e.message : String(e));
    }
    const b = body as { status?: unknown; code?: unknown; error?: unknown };
    if (res.status === 409 && b?.status === "refused" && typeof b.code === "string") {
      throw new RefusedError(b.code as RefusedError["code"], body as RefusedError["extra"]);
    }
    if (!res.ok || b?.status !== "success") {
      throw new BackendError("Your Ethereum client gave no useful answer.", typeof b?.error === "string" ? b.error : `HTTP ${res.status}`);
    }
    return body as T;
  }

  return {
    status: () => get("status", {}, 30_000),
    validators: (extra) => get("validators", { extra: extra.join(",") }),
    prepare: (action, pubkey, amountGwei) => get("prepare", { action, pubkey, amountGwei }),
    follow: (q: FollowQuery) => get("follow", { ...q, before: q.before.join(","), fromBlock: String(q.fromBlock), nonce: q.nonce === null ? null : String(q.nonce) }),
  };
}

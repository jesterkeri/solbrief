// Every outbound fetch goes through here: timeout + response byte cap. Errors carry no URL
// and no headers, so a keyed request can never leak into a log or response.

export class UpstreamError extends Error {
  // bytes: body bytes already read when it failed, so a caller with a byte budget can charge them.
  constructor(public readonly kind: "timeout" | "status" | "too_large" | "network" | "parse", public readonly status?: number, public readonly bytes = 0) {
    super(`upstream ${kind}${status ? " " + status : ""}`);
  }
}

export async function boundedFetch(
  url: string,
  opts: { headers?: Record<string, string>; timeoutMs?: number; maxBytes: number; fetchImpl?: typeof fetch; method?: "GET" | "POST"; body?: string; truncate?: boolean },
): Promise<{ status: number; text: string; bytes: number }> {
  const f = opts.fetchImpl ?? fetch;
  let res: Response;
  try {
    res = await f(url, {
      method: opts.method ?? "GET",
      ...(opts.body !== undefined ? { body: opts.body } : {}),
      headers: opts.headers,
      signal: AbortSignal.timeout(opts.timeoutMs ?? 8000),
      redirect: "manual",
    });
  } catch (e) {
    const name = (e as { name?: string })?.name;
    if (name !== "TimeoutError" && name !== "AbortError") console.error("[fetch] network error:", name);
    throw new UpstreamError(name === "TimeoutError" || name === "AbortError" ? "timeout" : "network");
  }
  // A failed status is decided before the body is read: its body is never needed, so it costs nothing.
  if (res.status < 200 || res.status >= 300) {
    await res.body?.cancel().catch(() => {});
    throw new UpstreamError("status", res.status);
  }
  const declared = Number(res.headers.get("content-length") ?? "0");
  if (declared > opts.maxBytes && !opts.truncate) {
    await res.body?.cancel();
    throw new UpstreamError("too_large");
  }
  const reader = res.body?.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  if (reader) {
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (total + value.byteLength > opts.maxBytes) {
          await reader.cancel();
          // truncate: keep the first maxBytes and stop reading (a page's start is enough to check it).
          if (!opts.truncate) throw new UpstreamError("too_large", undefined, total + value.byteLength);
          chunks.push(value.subarray(0, opts.maxBytes - total));
          total = opts.maxBytes;
          break;
        }
        total += value.byteLength;
        chunks.push(value);
      }
    } catch (e) {
      if (e instanceof UpstreamError) throw e;
      throw new UpstreamError("timeout", undefined, total);
    }
  }
  const buf = new Uint8Array(total);
  let o = 0;
  for (const c of chunks) { buf.set(c, o); o += c.byteLength; }
  const text = new TextDecoder().decode(buf);
  return { status: res.status, text, bytes: total };
}

export async function boundedJson(url: string, opts: Parameters<typeof boundedFetch>[1]): Promise<unknown> {
  const { text } = await boundedFetch(url, opts);
  try { return JSON.parse(text); } catch { throw new UpstreamError("parse"); }
}

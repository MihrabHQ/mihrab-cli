/** How long a server is waited for: for its answer, and after that for more of what it is sending. */
export const PATIENCE_MS = 30_000;

/** The answer to a request, or an error when none has come. What follows the answer is not timed here: see `chunksOf`. */
export async function answerTo(
  url: string,
  init: RequestInit = {},
  fetchFn: typeof fetch = fetch,
  patienceMs = PATIENCE_MS,
): Promise<Response> {
  const waiting = new AbortController();
  const timer = setTimeout(() => waiting.abort(new Error(`no answer in ${patienceMs / 1000} seconds`)), patienceMs);
  try {
    return await fetchFn(url, { ...init, signal: waiting.signal });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * What a server sends, piece by piece, or an error when nothing more has come
 * for a while. Not a limit on the whole: a long surah on a slow line takes as
 * long as it takes, and only silence is a failure.
 */
export async function* chunksOf(body: ReadableStream<Uint8Array>, patienceMs = PATIENCE_MS): AsyncGenerator<Buffer, void> {
  const reader = body.getReader();
  try {
    while (true) {
      let timer: NodeJS.Timeout | undefined;
      const silence = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`nothing more came for ${patienceMs / 1000} seconds`)), patienceMs);
      });
      const { done, value } = await Promise.race([reader.read(), silence]).finally(() => clearTimeout(timer));
      if (done) return;
      yield Buffer.from(value.buffer, value.byteOffset, value.byteLength);
    }
  } finally {
    void reader.cancel().catch(() => {});
  }
}

/** The size the server says the whole file has, or null. */
export function sizeOf(res: Response): number | null {
  // Of a compressed answer the length is that of what was sent, not of the file.
  if (res.headers.get('content-encoding')) return null;
  const said = res.status === 206 ? /\/(\d+)$/.exec(res.headers.get('content-range') ?? '')?.[1] : res.headers.get('content-length');
  return Number(said) || null;
}

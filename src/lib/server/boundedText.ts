/**
 * Read UTF-8 under the caller's fetch deadline. Preview mode stops at the cap
 * without verifying EOF. Otherwise an exact-size body is accepted if it ends there.
 * The optional absolute deadline also covers streams that keep the timer from running.
 */
export async function readBoundedText(
  response: Response,
  { signal, maxBytes, maxChars, preview = maxChars !== undefined, deadline }: {
    signal: AbortSignal;
    maxBytes: number;
    maxChars?: number;
    preview?: boolean;
    deadline?: number;
  },
): Promise<{ text: string; truncated: boolean }> {
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1 ||
      (maxChars !== undefined && (!Number.isSafeInteger(maxChars) || maxChars < 1))) {
    throw new RangeError('Response limits must be positive integers');
  }
  if (!response.body) {
    signal.throwIfAborted();
    return { text: '', truncated: false };
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let text = '';
  let remaining = maxBytes;
  let activeRead: Promise<ReadableStreamReadResult<Uint8Array>> | null = null;
  let cancelRequested = false;
  // Cancel also unblocks a pending read on streams independent of fetch's signal.
  // Never wait on upstream cleanup or log upstream error details.
  const cancel = () => {
    if (cancelRequested) return;
    cancelRequested = true;
    void reader.cancel().catch((err) => {
      // Fetch may have already aborted the stream with this exact reason.
      if (!signal.aborted || err !== signal.reason) console.warn('Upstream response cancellation failed');
    });
  };
  signal.addEventListener('abort', cancel, { once: true });
  try {
    if (signal.aborted) cancel();
    signal.throwIfAborted();
    while (true) {
      if (deadline !== undefined && Date.now() > deadline) {
        cancel();
        throw new Error('Response read deadline exceeded');
      }
      activeRead = reader.read();
      let removeReadAbort = () => {};
      const aborted = new Promise<never>((_, reject) => {
        const onAbort = () => {
          cancel();
          reject(signal.reason);
        };
        signal.addEventListener('abort', onAbort, { once: true });
        removeReadAbort = () => signal.removeEventListener('abort', onAbort);
        if (signal.aborted) onAbort();
      });
      let result: ReadableStreamReadResult<Uint8Array>;
      try {
        result = await Promise.race([activeRead, aborted]);
      } finally {
        removeReadAbort();
      }
      activeRead = null;
      const { done, value } = result;
      signal.throwIfAborted();
      if (done) return { text: text + decoder.decode(), truncated: false };

      const chunk = value.subarray(0, remaining);
      remaining -= chunk.byteLength;
      text += decoder.decode(chunk, { stream: true });
      if (chunk.byteLength < value.byteLength || (preview && remaining === 0) ||
          (maxChars !== undefined && text.length >= maxChars)) {
        cancel();
        // Do not flush a partial UTF-8 sequence or split a surrogate pair.
        return { text: text.slice(0, maxChars).replace(/[\uD800-\uDBFF]$/, ''), truncated: true };
      }
    }
  } finally {
    signal.removeEventListener('abort', cancel);
    if (activeRead) {
      // A non-cooperative stream may leave read() pending after cancellation.
      // Do not block the deadline return or release a reader with a pending read.
      void activeRead
        .then(
          () => reader.releaseLock(),
          () => reader.releaseLock(),
        )
        .catch(() => console.warn('Upstream response reader lock release failed'));
    } else {
      reader.releaseLock();
    }
  }
}

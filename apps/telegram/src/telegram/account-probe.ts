import { MemoryStorage, TelegramClient } from "@mtcute/bun";

/** mtcute's own logger prints to stdout; only its warnings are worth a line. */
export const MTCUTE_LOG_WARN = 2;

/** The app's API pair and the logged-in client whose session is borrowed. */
export interface ProbeSource {
  readonly apiHash: string;
  readonly apiId: number;
  readonly client: TelegramClient;
}

/**
 * Run `fn` on a throwaway client with the main client's auth key. The main
 * one has updates off, so Telegram neither moves the session's `date_active`
 * for it nor sends it any; this one gets both. It keeps its copy of the
 * session in memory, never in the session file, and has no updates manager,
 * so it fetches no missed updates. Past `timeoutMs` it fails and is closed.
 */
export const withProbe = async <A>(
  source: ProbeSource,
  timeoutMs: number,
  fn: (probe: TelegramClient) => Promise<A>
) => {
  const session = await source.client.exportSession();
  const probe = new TelegramClient({
    apiHash: source.apiHash,
    apiId: source.apiId,
    disableUpdates: false,
    logLevel: MTCUTE_LOG_WARN,
    storage: new MemoryStorage(),
    updates: false,
  });
  const late = Promise.withResolvers<never>();
  const timer = setTimeout(() => {
    late.reject(new Error(`no answer in ${timeoutMs} ms`));
  }, timeoutMs);
  const work = async () => {
    await probe.importSession(session);
    return await fn(probe);
  };
  try {
    return await Promise.race([work(), late.promise]);
  } finally {
    clearTimeout(timer);
    try {
      await probe.destroy();
    } catch {
      // A probe that fails to close is dropped; the call's own error matters.
    }
  }
};

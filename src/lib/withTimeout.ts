// Wraps a Supabase Postgrest/RPC call with a hard deadline. Plain fetch has
// no timeout of its own, so on a dead or very slow connection (a lost
// mobile-data packet, a NAT mapping that silently dropped) a call can sit
// "loading" for minutes until the OS gives up -- exactly what pupils were
// seeing when submitting a test. Aborting at a known deadline turns that
// into a fast, retriable failure instead.
export async function withTimeout<T>(
  build: (signal: AbortSignal) => PromiseLike<{ data: T | null; error: { message: string } | null }>,
  ms: number,
  timeoutMessage = 'That took too long -- check your connection and try again.',
): Promise<{ data: T | null; error: { message: string } | null }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    return await build(controller.signal);
  } catch (e) {
    const aborted = e instanceof Error && e.name === 'AbortError';
    return { data: null, error: { message: aborted ? timeoutMessage : (e instanceof Error ? e.message : 'Network error.') } };
  } finally {
    clearTimeout(timer);
  }
}

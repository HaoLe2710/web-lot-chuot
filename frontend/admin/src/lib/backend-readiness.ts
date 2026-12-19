const MAX_READINESS_ATTEMPTS = 6;
const READINESS_RETRY_DELAY_MS = 2_000;
const MAX_READINESS_WINDOW_MS = 75_000;

interface ReadinessOptions {
  fetcher?: typeof fetch;
  maxAttempts?: number;
  retryDelayMs?: number;
  onRetry?: (nextAttempt: number, maxAttempts: number) => void;
}

function wait(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

export async function waitForAdminApiReadiness({
  fetcher = fetch,
  maxAttempts = MAX_READINESS_ATTEMPTS,
  retryDelayMs = READINESS_RETRY_DELAY_MS,
  onRetry,
}: ReadinessOptions = {}): Promise<boolean> {
  const attempts = Math.min(MAX_READINESS_ATTEMPTS, Math.max(1, Math.trunc(maxAttempts)));
  const deadline = Date.now() + MAX_READINESS_WINDOW_MS;

  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    const remainingMs = deadline - Date.now();
    if (remainingMs <= 0) return false;
    const controller = new AbortController();
    const requestTimeout = setTimeout(() => controller.abort(), remainingMs);
    try {
      const response = await fetcher('/api/v1/health/ready', {
        method: 'GET',
        cache: 'no-store',
        credentials: 'same-origin',
        headers: { accept: 'application/json' },
        signal: controller.signal,
      });
      if (response.ok) return true;
    } catch {
      // Keep the error generic. A network failure does not prove the API is cold-starting.
    } finally {
      clearTimeout(requestTimeout);
    }

    const remainingWindowMs = deadline - Date.now();
    const delayMs = Math.min(Math.max(0, retryDelayMs), Math.max(0, remainingWindowMs));
    if (attempt < attempts && remainingWindowMs > 0) {
      onRetry?.(attempt + 1, attempts);
      if (delayMs > 0) await wait(delayMs);
    }
  }

  return false;
}

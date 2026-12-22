import { auth } from '../firebase/client';
import { createManagedAbortController, isAppOnline } from '../utils/network';

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code?: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  if (!isAppOnline()) {
    throw new ApiError('No internet connection.', 0, 'OFFLINE');
  }

  const headers = new Headers(init.headers);
  if (!headers.has('Content-Type') && init.body && !(init.body instanceof FormData)) {
    headers.set('Content-Type', 'application/json');
  }

  const user = auth?.currentUser ?? null;
  if (user) {
    const token = await user.getIdToken();
    headers.set('Authorization', `Bearer ${token}`);
  }

  const { controller, cleanup, didTimeout } = createManagedAbortController(15_000);
  const externalSignal = init.signal;
  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      cleanup();
      throw new ApiError('Request aborted.', 0, 'ABORTED');
    }
    externalSignal.addEventListener('abort', onExternalAbort, { once: true });
  }

  let response: Response;
  try {
    response = await fetch(path, {
      ...init,
      headers,
      credentials: init.credentials ?? 'same-origin',
      signal: controller.signal,
    });
  } catch (err) {
    if (didTimeout()) {
      throw new ApiError('Network request timed out.', 408, 'TIMEOUT');
    }
    if (!isAppOnline() || (err instanceof Error && err.name === 'AbortError')) {
      throw new ApiError('Request aborted due to network interruption.', 0, 'OFFLINE');
    }
    throw err;
  } finally {
    if (externalSignal) externalSignal.removeEventListener('abort', onExternalAbort);
    cleanup();
  }

  const contentType = response.headers.get('content-type') || '';
  const payload = contentType.includes('application/json') ? await response.json() : await response.text();

  if (!response.ok) {
    const isGatewayErr = response.status === 502 || response.status === 503 || response.status === 504;
    const msg =
      typeof payload === 'object' && payload && 'error' in payload
        ? String((payload as { error: unknown }).error)
        : isGatewayErr
          ? 'Server problem. Please try again later.'
          : `Unable to complete request. Please try again.`;
    const code =
      typeof payload === 'object' && payload && 'code' in payload
        ? String((payload as { code: unknown }).code)
        : isGatewayErr
          ? 'SERVER_UNAVAILABLE'
          : undefined;
    throw new ApiError(msg, response.status, code);
  }

  return payload as T;
}

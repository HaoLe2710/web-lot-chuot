import { createApiClient } from '@pod/global';

export const api = createApiClient();

export async function apiProblemMessage(response: Response, fallback: string): Promise<string> {
  try {
    const value: unknown = await response.json();
    if (typeof value === 'object' && value !== null && 'detail' in value && typeof value.detail === 'string') {
      return value.detail;
    }
  } catch {
    // The API may return an empty or non-JSON response during an outage.
  }
  return fallback;
}

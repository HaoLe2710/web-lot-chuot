'use client';

import { useEffect, useState } from 'react';

type ConnectionState = 'checking' | 'connected' | 'unavailable' | 'unconfigured';

interface HealthResponse {
  data: {
    status: 'ok';
  };
}

function isHealthResponse(value: unknown): value is HealthResponse {
  if (typeof value !== 'object' || value === null || !('data' in value)) return false;
  const data = value.data;
  return (
    typeof data === 'object' &&
    data !== null &&
    'status' in data &&
    data.status === 'ok'
  );
}

const messages: Record<ConnectionState, string> = {
  checking: 'Đang kiểm tra kết nối backend…',
  connected: 'Backend đã phản hồi',
  unavailable: 'Không kết nối được backend',
  unconfigured: 'Chưa cấu hình NEXT_PUBLIC_API_BASE_URL',
};

const indicatorStyles: Record<ConnectionState, string> = {
  checking: 'bg-sunny-yellow',
  connected: 'bg-vivid-cobalt',
  unavailable: 'bg-vibrant-coral',
  unconfigured: 'bg-muted',
};

export interface BackendConnectionProps {
  apiBaseUrl: string;
  className?: string;
}

export function BackendConnection({
  apiBaseUrl,
  className = '',
}: BackendConnectionProps) {
  const [state, setState] = useState<ConnectionState>('checking');

  useEffect(() => {
    const baseUrl = apiBaseUrl.trim().replace(/\/+$/, '');
    if (!baseUrl) {
      setState('unconfigured');
      return;
    }

    const controller = new AbortController();
    let active = true;
    setState('checking');

    void fetch(baseUrl + '/health', {
      cache: 'no-store',
      signal: controller.signal,
    })
      .then(async (response) => {
        if (!response.ok) throw new Error('Backend health request failed.');
        const payload: unknown = await response.json();
        if (!isHealthResponse(payload)) throw new Error('Unexpected backend health response.');
        if (active) setState('connected');
      })
      .catch(() => {
        if (active) setState('unavailable');
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [apiBaseUrl]);

  return (
    <div
      className={
        'inline-flex min-h-12 items-center gap-3 rounded-xl border border-line bg-bright-white px-4 py-3 text-sm text-deep-ink ' +
        className
      }
      role="status"
      aria-live="polite"
    >
      <span
        aria-hidden="true"
        className={'h-2.5 w-2.5 shrink-0 rounded-full ' + indicatorStyles[state]}
      />
      <span>{messages[state]}</span>
    </div>
  );
}

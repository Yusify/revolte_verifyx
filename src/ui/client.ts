'use client';

import { useEffect, useState } from 'react';

export class ClientError extends Error {}

export async function apiCall<T>(
  path: string,
  method = 'GET',
  data?: unknown,
  signal?: AbortSignal,
): Promise<T> {
  const response = await fetch(`/api/v1/${path}`, {
    method,
    signal,
    ...(data === undefined
      ? {}
      : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) }),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok) {
    if (response.status === 401 && path !== 'auth/login' && path !== 'auth/session')
      window.dispatchEvent(new Event('verifyx-session-ended'));
    throw new ClientError(result?.error ?? 'server_error');
  }
  return result as T;
}

export function errorCode(error: unknown) {
  return error instanceof ClientError ? error.message : 'server_error';
}

export function useData<T>(path: string, revision = 0) {
  const requestKey = `${path}:${revision}`;
  const [state, setState] = useState<{ requestKey: string; data?: T; error?: string }>({
    requestKey: '',
  });
  useEffect(() => {
    const controller = new AbortController();
    apiCall<T>(path, 'GET', undefined, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) setState({ requestKey, data });
      })
      .catch((error) => {
        if (!controller.signal.aborted) setState({ requestKey, error: errorCode(error) });
      });
    return () => controller.abort();
  }, [path, requestKey]);
  return {
    data: state.data,
    error: state.requestKey === requestKey ? state.error : undefined,
    loading: state.requestKey !== requestKey,
  };
}

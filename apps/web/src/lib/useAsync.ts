import { useEffect, useRef, useState } from 'react';
import { live } from './live';

export interface AsyncState<T> {
  data: T | undefined;
  error: Error | undefined;
  loading: boolean;
}

/** 간단한 데이터 불러오기 훅. deps가 바뀌거나, 실패한 뒤 서버에 다시 연결되면 다시 불러옴 */
export function useAsync<T>(fn: () => Promise<T>, deps: readonly unknown[]): AsyncState<T> {
  const [state, setState] = useState<AsyncState<T>>({ data: undefined, error: undefined, loading: true });
  const [retry, setRetry] = useState(0);
  const failed = useRef(false);
  failed.current = state.error !== undefined;
  useEffect(() => live.onReconnect(() => failed.current && setRetry((n) => n + 1)), []);
  useEffect(() => {
    let alive = true;
    setState((s) => ({ ...s, loading: true, error: undefined }));
    fn().then(
      (data) => alive && setState({ data, error: undefined, loading: false }),
      (error: unknown) => alive && setState({ data: undefined, error: error instanceof Error ? error : new Error(String(error)), loading: false }),
    );
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, retry]);
  return state;
}

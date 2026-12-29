import { useEffect, useState, type ComponentType } from 'react';
import { ScreenError } from '../components/ScreenError';
import { api } from './api';
import { live } from './live';

const loaders = new Set<() => Promise<unknown>>();

/**
 * 그 화면을 열 때 내려받는 컴포넌트. React.lazy와 달리 내려받기에 실패해도 앱이 멈추지 않고
 * '다시 시도'가 나오며, 연결이 돌아오면 알아서 다시 받음
 */
export function lazyPage<K extends string>(load: () => Promise<Record<K, ComponentType>>, name: K): ComponentType {
  let ready: ComponentType | undefined;
  const get = () => load().then((m) => (ready = m[name]));
  loaders.add(get);

  return function LazyPage() {
    const [Page, setPage] = useState<ComponentType | undefined>(() => ready);
    const [failed, setFailed] = useState(false);

    useEffect(() => {
      if (Page) return;
      let alive = true;
      const run = () =>
        void get().then(
          (C) => alive && setPage(() => C),
          () => alive && setFailed(true),
        );
      run();
      const off = live.onReconnect(run);
      window.addEventListener('online', run);
      return () => {
        alive = false;
        off();
        window.removeEventListener('online', run);
      };
    }, [Page]);

    if (Page) return <Page />;
    if (!failed) return <div className="p-8 text-center text-sm text-sub">불러오는 중…</div>;
    return (
      <ScreenError
        title="화면을 불러오지 못했어요"
        desc="인터넷 연결을 확인해주세요"
        onRetry={async () => {
          try {
            const C = await get();
            setPage(() => C);
          } catch {
            // 서버는 되는데 파일만 못 받으면 앱이 새 버전으로 바뀐 것 → 새로고침 (보던 화면은 유지됨)
            await api.health().then(() => window.location.reload(), () => undefined);
          }
        }}
      />
    );
  };
}

/** 첫 화면이 뜬 뒤 한가할 때 나머지 화면을 미리 받아둠 (나중에 신호가 약해도 바로 열리게) */
export function preloadPages(): void {
  const run = () => void Promise.allSettled([...loaders].map((load) => load()));
  if ('requestIdleCallback' in window) window.requestIdleCallback(run, { timeout: 5_000 });
  else setTimeout(run, 2_000);
}

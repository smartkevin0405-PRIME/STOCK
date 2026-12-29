import { Component, useState, type ReactNode } from 'react';
import { Empty } from './Layout';

/** 화면 하나가 통째로 실패했을 때: 이유 + 다시 시도 + 홈으로 */
export function ScreenError({ title, desc, onRetry }: { title: string; desc?: string; onRetry: () => void | Promise<void> }) {
  const [busy, setBusy] = useState(false);
  return (
    <div className="mx-auto max-w-[480px] px-4 pt-[calc(env(safe-area-inset-top)+80px)]">
      <Empty
        title={title}
        desc={desc}
        action={
          <div className="flex gap-2">
            <button
              onClick={() => {
                window.location.hash = '#/';
              }}
              className="rounded-xl bg-soft px-4 py-2.5 text-sm font-semibold"
            >
              홈으로
            </button>
            <button
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                await onRetry();
                setBusy(false);
              }}
              className="rounded-xl bg-brand px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-40"
            >
              {busy ? '불러오는 중…' : '다시 시도'}
            </button>
          </div>
        }
      />
    </div>
  );
}

/** 화면을 그리다 오류가 나도 앱 전체가 빈 화면이 되지 않게. 다른 화면으로 가면(resetKey) 풀림 */
export class ErrorBoundary extends Component<{ resetKey: string; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidUpdate(prev: { resetKey: string }) {
    if (this.state.failed && prev.resetKey !== this.props.resetKey) this.setState({ failed: false });
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return <ScreenError title="화면을 표시하지 못했어요" desc="계속되면 앱을 새로고침해주세요" onRetry={() => this.setState({ failed: false })} />;
  }
}

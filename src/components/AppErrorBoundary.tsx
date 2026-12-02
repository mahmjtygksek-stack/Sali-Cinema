import React, { Component, type ErrorInfo, type ReactNode } from "react";

type AppErrorBoundaryProps = {
  children: ReactNode;
};

type AppErrorBoundaryState = {
  error: Error | null;
};

const clearRecoverableLocalState = () => {
  try {
    const keys = Array.from({ length: window.localStorage.length }, (_, index) => (
      window.localStorage.key(index)
    )).filter((key): key is string => Boolean(key?.startsWith("sali_")));
    keys.forEach((key) => window.localStorage.removeItem(key));
  } catch {
    // Reload remains available when browser storage itself is inaccessible.
  }
};

export class AppErrorBoundary extends Component<AppErrorBoundaryProps, AppErrorBoundaryState> {
  declare readonly props: AppErrorBoundaryProps;
  state: AppErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): AppErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("Sali Cinema renderer recovery boundary", error, info.componentStack);
  }

  private reload = () => {
    window.location.reload();
  };

  private resetAndReload = () => {
    clearRecoverableLocalState();
    window.location.reload();
  };

  render() {
    if (!this.state.error) return this.props.children;

    return (
      <main className="flex min-h-screen items-center justify-center bg-[#050505] px-6 text-white">
        <section
          role="alert"
          aria-live="assertive"
          className="w-full max-w-xl rounded-3xl border border-white/10 bg-white/[0.045] p-8 shadow-2xl"
        >
          <p className="text-xs font-bold uppercase tracking-[0.28em] text-emerald-400">Sali Cinema</p>
          <h1 className="mt-3 text-3xl font-black tracking-tight">Arayüz güvenli biçimde durduruldu</h1>
          <p className="mt-4 text-sm leading-6 text-white/65">
            Beklenmeyen bir yerel veri veya arayüz hatası oluştu. Önce yeniden yüklemeyi deneyin;
            sorun sürerse yalnızca bu cihazdaki arayüz önbelleğini temizleyin.
          </p>
          <div className="mt-7 flex flex-wrap gap-3">
            <button
              type="button"
              onClick={this.reload}
              className="rounded-xl bg-emerald-400 px-5 py-3 text-sm font-black text-black focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-300"
            >
              Yeniden yükle
            </button>
            <button
              type="button"
              onClick={this.resetAndReload}
              className="rounded-xl border border-white/15 bg-white/[0.04] px-5 py-3 text-sm font-bold text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
            >
              Yerel arayüz verisini onar
            </button>
          </div>
        </section>
      </main>
    );
  }
}

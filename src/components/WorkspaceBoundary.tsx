import { Component, type ReactNode } from "react";
import { logEvent } from "../ui/eventLog";

export class WorkspaceBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown, info: { componentStack?: string | null }) {
    const message = error instanceof Error ? error.message : String(error);
    const where = info.componentStack?.trim().split("\n")[0]?.trim() ?? "";
    void logEvent("falha-interface", { motivo: message.slice(0, 120), onde: where.slice(0, 80) });
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <main className="page">
        <section className="panel" role="alert">
          <h1 className="page-title">Não foi possível exibir a tela</h1>
          <p className="form-hint">Reabra o controle para continuar a partir dos dados salvos.</p>
          <div className="summary-actions">
            <button type="button" className="btn-primary" onClick={() => this.setState({ failed: false })}>
              Tentar de novo
            </button>
            <button type="button" className="btn-secondary" onClick={() => window.location.reload()}>
              Reabrir controle
            </button>
          </div>
        </section>
      </main>
    );
  }
}

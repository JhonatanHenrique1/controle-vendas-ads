import type { ReactNode } from "react";

type Props = {
  children: ReactNode;
  className?: string;
  actions: readonly { readonly label: string; readonly run: () => void }[];
};

/** Aviso que diz o que falta e já traz o botão que leva até lá. */
export function ActionNote({ children, className = "", actions }: Props) {
  return (
    <div className={`action-note ${className}`.trim()}>
      <p>{children}</p>
      {actions.map(({ label, run }) => (
        <button key={label} type="button" className="btn-link" onClick={run}>
          {label}
        </button>
      ))}
    </div>
  );
}

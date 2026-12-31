/**
 * Qual formulário o Ctrl+S envia. Os que guardam lançamentos levam `data-unsaved`; os curtos (nome,
 * meta) não levam e só valem quando a pessoa está dentro deles.
 */
export type SaveForm = { readonly dataset: { readonly unsaved?: string }; checkVisibility(): boolean };
export type SaveChoice<F> = { readonly kind: "save"; readonly form: F } | { readonly kind: "elsewhere" | "clean" };

export function formToSave<F extends SaveForm>(active: F | null, all: readonly F[]): SaveChoice<F> {
  if (active && active.dataset.unsaved !== "false") return { kind: "save", form: active };
  const pending = all.filter(form => form.dataset.unsaved === "true");
  const visible = pending.find(form => form.checkVisibility());
  if (visible) return { kind: "save", form: visible };
  return { kind: pending.length > 0 ? "elsewhere" : "clean" };
}

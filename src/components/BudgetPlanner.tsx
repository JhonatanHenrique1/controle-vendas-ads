import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { formatMoney, formatMoneyInput, formatShare } from "../domain/format";
import { parseMoneyInput } from "../domain/input";
import {
  budgetFor,
  effectiveLimit,
  GENERAL,
  limitKey,
  PERCENT_SCALE,
  sameAdsLimit,
  type AdsLimit,
  type Budget,
  type Workspace,
} from "../domain/marketplace";
import type { MetricValue } from "../domain/metrics";
import { samePeriod, type CalendarDay, type Period } from "../domain/period";
import { roundScaled } from "../domain/ratio";
import { pasteColumn } from "../ui/pasteColumn";
import { budgetMath } from "../ui/realMath";
import { AnimatedValue } from "./AnimatedValue";

const moneyMetric = (value: bigint | null): MetricValue | null =>
  value === null ? null : { defined: true, value: { num: value, den: 1n } };
type LimitMode = "pair" | "percent";
const limitMode = (limit: AdsLimit | null | undefined): LimitMode =>
  limit && typeof limit === "object" ? "percent" : "pair";

function limitText(limit: AdsLimit | null | undefined) {
  if (limit === null || limit === undefined) return "";
  if (typeof limit === "number") return formatMoneyInput(limit);
  const whole = Math.floor(limit.units / PERCENT_SCALE);
  const decimals = String(limit.units % PERCENT_SCALE)
    .padStart(4, "0")
    .replace(/0+$/, "");
  return decimals ? `${whole},${decimals}` : String(whole);
}

export function parsePercentLimit(text: string): AdsLimit | null {
  const match = /^(\d{1,3})(?:[,.](\d{1,4}))?\s*%?$/.exec(text.trim());
  if (!match) return null;
  const units = Number(match[1]) * PERCENT_SCALE + Number((match[2] ?? "").padEnd(4, "0"));
  return units <= 100 * PERCENT_SCALE ? { mode: "percent", units } : null;
}

function readLimit(
  text: string,
  mode: LimitMode,
  removable: boolean,
): { ok: true; limit: AdsLimit | null } | { ok: false } {
  if (mode === "pair" || text.trim() === "") {
    const parsed = parseLimit(text, removable);
    return parsed.ok ? { ok: true, limit: parsed.cents } : parsed;
  }
  const limit = parsePercentLimit(text);
  return limit === null ? { ok: false } : { ok: true, limit };
}

/** Campo vazio quer dizer "sem teto" quando há um teto para remover ali. */
export function parseLimit(text: string, removable: boolean): { ok: true; cents: number | null } | { ok: false } {
  if (text.trim() === "") return removable ? { ok: true, cents: null } : { ok: false };
  const parsed = parseMoneyInput(text);
  return parsed.ok ? { ok: true, cents: parsed.value } : { ok: false };
}

type Props = {
  base: Workspace;
  clientId: string;
  marketId: string;
  period: Period;
  today: CalendarDay;
  onLimit: (limit: AdsLimit | null) => boolean;
  onDraftChange?: (dirty: boolean) => void;
  /** Muda ao trocar cliente, marketplace, período ou ao descartar: reinicia o rascunho do teto. */
  resetKey?: string;
  /** Vai para a Visão geral, onde fica o teto padrão do cliente. */
  onOpenGeneral?: (() => void) | undefined;
};

const focusLimit = () => document.getElementById("teto-por-par")?.focus();

export function BudgetPlanner({
  base,
  clientId,
  marketId,
  period,
  today,
  onLimit,
  onDraftChange,
  resetKey,
  onOpenGeneral,
}: Props) {
  const general = marketId === GENERAL;
  const budget = budgetFor(base, clientId, marketId, period, today);
  const limit = effectiveLimit(base, clientId, period, marketId);
  const own = base.limits[limitKey(clientId, period, marketId)];
  const clientDefault = base.limits[limitKey(clientId, period)];
  const [mode, setMode] = useState(() => limitMode(limit));
  const [input, setInput] = useState(limitText(limit));
  const [error, setError] = useState(false);
  const [edited, setEdited] = useState(false);
  const [seenKey, setSeenKey] = useState(resetKey);

  function restart(value: AdsLimit | null | undefined) {
    setMode(limitMode(value));
    setInput(limitText(value));
    setError(false);
    setEdited(false);
  }
  if (seenKey !== resetKey) {
    setSeenKey(resetKey);
    restart(limit);
  }
  useEffect(() => {
    if (!edited) {
      setInput(limitText(limit));
      setMode(limitMode(limit));
    }
  }, [limit, edited]);
  const parsed = readLimit(input, mode, own !== undefined);
  const changed =
    edited &&
    (mode !== limitMode(limit) ||
      ((input.trim() !== "" || own !== undefined) && (!parsed.ok || !sameAdsLimit(parsed.limit, limit))));
  useEffect(() => onDraftChange?.(changed), [changed, onDraftChange]);
  useEffect(() => () => onDraftChange?.(false), [onDraftChange]);

  function type(text: string) {
    setInput(text);
    setError(false);
    setEdited(true);
  }
  function apply(value: AdsLimit | null) {
    if (onLimit(value)) restart(value ?? (general ? null : clientDefault));
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    const parsed = readLimit(input, mode, own !== undefined);
    if (parsed.ok) apply(parsed.limit);
    else setError(true);
  }

  const unset = limit === null;
  const scope =
    unset && !general
      ? "Nenhum teto definido neste mês."
      : general
        ? "Padrão deste mês. Tetos específicos por marketplace têm prioridade."
        : own !== undefined
          ? "Teto próprio deste marketplace, somente para o mês selecionado."
          : "Usando o padrão do cliente neste mês. Você pode definir um teto próprio.";

  return (
    <section className="ads-budget" aria-labelledby="limite-ads-titulo">
      <div className="ads-budget__heading">
        <h3 id="limite-ads-titulo">Limite de Ads</h3>
        <form onSubmit={submit} className="ads-target" data-unsaved={changed} noValidate>
          <label htmlFor="teto-unidade">Unidade do teto</label>
          <select
            id="teto-unidade"
            className="control"
            value={mode}
            onChange={event => {
              const next = event.target.value === "percent" ? "percent" : "pair";
              setMode(next);
              type(next === limitMode(limit) ? limitText(limit) : "");
            }}
          >
            <option value="pair">R$/par</option>
            <option value="percent">% do faturamento</option>
          </select>
          <label htmlFor="teto-por-par" className="sr-only">
            Valor do teto
          </label>
          <div className="ads-target__field">
            <span aria-hidden="true">{mode === "percent" ? "%" : "R$"}</span>
            <input
              id="teto-por-par"
              className="control"
              type="text"
              inputMode="decimal"
              value={input}
              placeholder="Sem teto"
              onChange={event => type(event.target.value)}
              onPaste={pasteColumn(type)}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? "teto-erro" : "teto-escopo"}
            />
          </div>
          <button type="submit" className="btn-secondary btn-compact">
            Aplicar
          </button>
        </form>
      </div>
      <p id="teto-escopo" className="ads-budget__note">
        {scope}
        {own !== undefined && (
          <button className="budget-reset" type="button" onClick={() => apply(null)}>
            {!general && clientDefault !== undefined ? "Usar padrão" : "Remover teto"}
          </button>
        )}
      </p>
      {unset && (
        <div className="action-note">
          <button type="button" className="btn-link" onClick={focusLimit}>
            Definir teto
          </button>
          {!general && onOpenGeneral && (
            <button type="button" className="btn-link" onClick={onOpenGeneral}>
              Definir padrão na Visão geral
            </button>
          )}
        </div>
      )}
      {error && (
        <p id="teto-erro" className="field-error" role="alert">
          {mode === "percent"
            ? "Informe um percentual de 0 a 100 com até quatro casas decimais."
            : "Informe um valor em reais, como 5,00. Zero também é válido."}
        </p>
      )}
      <BudgetResult budget={budget} current={samePeriod(period, today)} />
      <details className="projection__help ads-budget__help">
        <summary>Como usar este limite</summary>
        {budget.kind === "ready" &&
          budgetMath(budget).map(line => (
            <p key={line} className="help-math">
              {line}
            </p>
          ))}
        <p>
          O teto usa os pares vendidos ou o faturamento realizado, conforme a unidade de cada marketplace. O saldo
          desconta o Ads já gasto. Estar abaixo do teto não significa que você deva gastar a diferença.
        </p>
        <p>
          Ainda cabe no mês = teto calculado pela projeção − Ads já gasto, com mínimo de zero. Cada marketplace é
          projetado pela própria data de corte e, na visão geral, somamos os limites. Tetos e saldos são arredondados
          para baixo no centavo, uma única vez.
        </p>
        <p>
          A verba estimada depende de manter o ritmo de vendas até a data de corte informada. Ela não é verba já
          disponível: reavalie os acumulados ao longo do mês. O valor não representa lucro nem custo total do produto.
        </p>
      </details>
    </section>
  );
}

function BudgetResult({ budget, current }: { budget: Budget; current: boolean }) {
  if (budget.kind === "empty")
    return <p className="ads-budget__note">Salve os totais deste mês para calcular o limite disponível.</p>;
  if (budget.kind === "missingLimit") {
    return (
      <p className="ads-budget__note">
        O orçamento completo aparece com um teto para {budget.names.join(", ")}, próprio ou padrão do cliente.
      </p>
    );
  }
  const projectionUnavailable =
    budget.cutoffNote === "ahead"
      ? "Confira a data de corte para estimar a verba."
      : current
        ? "Aguarde o primeiro dia encerrado."
        : "Projeção disponível apenas para o mês em andamento.";
  const overNow = budget.balanceNow < 0n;
  const overAtClose = budget.forecastOverrun !== null && budget.forecastOverrun > 0n ? budget.forecastOverrun : null;
  const usage = budget.consumption;
  const tone = consumptionTone(usage, overNow);
  const fill = usage ? (usage.num >= usage.den ? 1000 : Number(roundScaled(usage, 3))) : budget.spent > 0n ? 1000 : 0;
  const usageText = usage
    ? `${formatShare(usage)} do teto consumido`
    : budget.spent > 0n
      ? "Gasto acima do teto de R$ 0,00"
      : "Teto de R$ 0,00 · sem gasto";
  return (
    <>
      <div className={`ads-budget__consumption${tone === "within" ? "" : ` budget--${tone}`}`}>
        <label htmlFor="teto-consumo">{usageText}</label>
        <progress id="teto-consumo" max={1000} value={fill} />
      </div>
      <div className="ads-budget__grid">
        <BudgetFigure title="Teto até agora" name="allowed" value={budget.capSoFar}>
          Sobre os lançamentos realizados
        </BudgetFigure>
        <BudgetFigure
          title={overNow ? "Acima do teto" : "Saldo até agora"}
          name="balance"
          value={overNow ? -budget.balanceNow : budget.balanceNow}
          tone={
            overNow ? "budget--over" : tone === "near" ? "budget--near" : budget.balanceNow > 0n ? "budget--within" : ""
          }
        >
          {formatMoney(budget.spent)} já gastos em Ads
        </BudgetFigure>
        <BudgetFigure
          title={
            <>
              Ainda cabe no mês <span className="ads-budget__estimated">estimado</span>
            </>
          }
          name="remaining"
          value={budget.remainingMonth}
          tone="metric__value--mint"
        >
          {budget.remainingDaily === null
            ? projectionUnavailable
            : budget.remainingDays === 1
              ? `${formatMoney(budget.remainingDaily)} no último dia`
              : `${formatMoney(budget.remainingDaily)}/dia nos ${budget.remainingDays} dias restantes`}
          {budget.remainingMonth !== null && (
            <span className="ads-budget__conditional">Depende de manter a projeção de vendas.</span>
          )}
        </BudgetFigure>
      </div>
      {budget.cutoffNote === "stale" && (
        <p className="ads-budget__note">
          Calculado com os totais salvos até a data de corte. Atualize os acumulados para o teto e a verba refletirem os
          dias seguintes.
        </p>
      )}
      <p className={`ads-budget__outlook${overAtClose === null ? "" : " budget--over"}`}>
        {budget.projectedCap === null ? (
          projectionUnavailable
        ) : (
          <>
            Teto de Ads no fechamento: <strong>{formatMoney(budget.projectedCap)}</strong>.
            {overAtClose === null
              ? " O gasto projetado está dentro desse teto."
              : ` No ritmo atual, o gasto projetado ultrapassa esse teto em ${formatMoney(overAtClose)}.`}
          </>
        )}
      </p>
    </>
  );
}

/** Semáforo do teto: verde com folga, amarelo a partir de 80% do teto, vermelho acima dele. */
export function consumptionTone(usage: { num: bigint; den: bigint } | null, over: boolean): "within" | "near" | "over" {
  if (over) return "over";
  return usage && usage.num * 5n >= usage.den * 4n ? "near" : "within";
}

type FigureProps = { title: ReactNode; name: string; value: bigint | null; tone?: string; children: ReactNode };

function BudgetFigure({ title, name, value, tone = "", children }: FigureProps) {
  return (
    <div>
      <h4>{title}</h4>
      <p className={`ads-budget__value ${tone}`.trim()} data-budget={name}>
        <AnimatedValue id="ads" value={moneyMetric(value)} />
      </p>
      <p className="ads-budget__caption">{children}</p>
    </div>
  );
}

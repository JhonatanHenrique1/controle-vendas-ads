import { HelpNote } from "./HelpNote";
import { useId } from "react";
import { formatAverage, formatMoneyRatio } from "../domain/format";
import { AnimatedValue } from "./AnimatedValue";
import { ADS_TREND_HELP } from "../domain/metrics";
import { MetricTrend } from "./MetricTrend";
import { formatPeriodShort } from "../domain/period";
import { PROJECTION_ORDER, type MonthProjection } from "../domain/projection";
import { indicatorLabel } from "../ui/indicators";
import { projectionMath } from "../ui/realMath";

/** Bloco secundário no próprio painel, sem subcards nem novos registros no histórico. */
export function ProjectionSummary({ projection }: { projection: MonthProjection | null }) {
  const titleId = useId();
  if (projection === null) return null;
  const { metrics, elapsedDays, totalDays, through, historyMonths, cutoffKind } = projection;
  const previousLabel = formatPeriodShort(projection.previousPeriod);
  const endDate = `${totalDays}/${String(projection.period.month).padStart(2, "0")}`;
  return (
    <section className="projection" aria-labelledby={titleId}>
      <div className="projection__heading">
        <div className="help-row">
          <h3 id={titleId}>Projeção para {endDate}</h3>
          {metrics !== null && (
            <HelpNote label="Como a projeção é calculada">
              {PROJECTION_ORDER.map(id => (
                <span key={id} className="help-math">
                  {indicatorLabel(id)}: {projectionMath(id, projection.totals![id], elapsedDays, totalDays)}
                </span>
              ))}
              Estimativa se o ritmo até {through} continuar. Atualiza ao salvar.
            </HelpNote>
          )}
        </div>
        <span>
          {projection.unavailable === "mixedCutoff"
            ? "Datas de corte diferentes"
            : projection.unavailable === "aheadCutoff"
              ? "Data de corte posterior a ontem"
              : `${elapsedDays} de ${totalDays} dias ${cutoffKind === "stale" ? "considerados" : "encerrados"}`}
        </span>
      </div>
      {metrics === null ? (
        <p className="projection__note">
          {projection.unavailable === "mixedCutoff"
            ? "Os canais deste mês foram salvos com datas de corte diferentes. Atualize todos os canais com a mesma data para ver a projeção consolidada."
            : projection.unavailable === "aheadCutoff"
              ? "A estimativa fica indisponível até a data do computador e as datas dos lançamentos estarem coerentes."
              : projection.unavailable === "noDays"
                ? "A projeção aparece após o primeiro dia encerrado. Salve os totais acumulados até ontem."
                : "Salve os totais acumulados até ontem para ver a estimativa de fechamento."}
        </p>
      ) : (
        <>
          <div className="projection__grid">
            {PROJECTION_ORDER.map(id => {
              const metric = metrics[id];
              const daily =
                id === "pairs" ? `${formatAverage(metric.daily)} pares/dia` : `${formatMoneyRatio(metric.daily)}/dia`;
              return (
                <div key={id} className="projection__metric" data-projection-metric={id}>
                  <h4>{indicatorLabel(id)}</h4>
                  <p className={`projection__value metric__value--${id === "pairs" ? "mint" : "lavender"}`}>
                    <span className="sr-only">Estimativa de fechamento: </span>
                    <AnimatedValue id={id} value={{ defined: true, value: metric.closing }} />
                  </p>
                  <p className="projection__daily">{daily}</p>
                  <dl className="projection__comparisons">
                    <dt>Ritmo vs {previousLabel}</dt>
                    <dd>
                      <MetricTrend
                        id={id}
                        change={metric.versusPrevious}
                        changes={projection.previousEfficiency}
                        revenue={metrics.revenue.versusPrevious}
                        comparison={`vs ${previousLabel}`}
                      />
                    </dd>
                    <dt>
                      vs histórico{" "}
                      <span>
                        ({historyMonths} {historyMonths === 1 ? "mês" : "meses"})
                      </span>
                    </dt>
                    <dd>
                      <MetricTrend
                        id={id}
                        change={metric.versusHistory}
                        changes={projection.historyEfficiency}
                        revenue={metrics.revenue.versusHistory}
                        comparison="vs histórico"
                      />
                    </dd>
                  </dl>
                </div>
              );
            })}
          </div>
          <details className="projection__help">
            <summary>Entenda a projeção e as comparações</summary>
            <p>
              Projeção = total salvo ÷ {elapsedDays} {elapsedDays === 1 ? "dia" : "dias"} até a data de corte ×{" "}
              {totalDays} dias do mês. Os totais valem do dia 1 até {through}
              {cutoffKind === "assumed" ? " (suposto: o lançamento não tem data de corte salva)" : ""}. A estimativa não
              considera sazonalidade nem garante o resultado.
            </p>
            <p>
              Os percentuais comparam médias por dia, para meses de durações diferentes serem comparáveis. Meses salvos
              só até uma data de corte usam os dias salvos. No faturamento e nos pares, positivo significa ritmo acima
              da base e negativo, abaixo. {ADS_TREND_HELP}
            </p>
            {historyMonths > 0 ? (
              <p>
                Histórico = totais dos {historyMonths}{" "}
                {historyMonths === 1 ? "mês anterior salvo" : "meses anteriores salvos"} deste cliente ÷{" "}
                {projection.historyDays} dias. Inclui {previousLabel} se estiver salvo; lacunas e meses futuros ficam de
                fora.
              </p>
            ) : (
              <p>Este cliente ainda não tem meses anteriores salvos para comparar o ritmo diário.</p>
            )}
            <p>
              O traço (—) indica ausência de base ou base zero. A projeção é informativa e não altera os totais do
              histórico.
            </p>
          </details>
        </>
      )}
    </section>
  );
}

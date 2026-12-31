import { useId, useMemo, useState, useSyncExternalStore } from "react";
import type { AdsLimit } from "../domain/marketplace";
import { periodKey } from "../domain/period";
import { ceilingFor, type TrendLine, type TrendMonth } from "../domain/trend";
import { barsAverage, trendHighlights } from "../domain/trendHighlights";
import { sharedTrendPreferences, TREND_BARS, TREND_LINES, type TrendPreferencesStore } from "../ui/trendPreferences";
import { HelpNote } from "./HelpNote";
import { TrendDetail, TrendHighlights } from "./TrendDetail";
import { TrendInsight } from "./TrendInsight";
import { TrendPlot } from "./TrendPlot";

/** Tira os meses vazios do começo, mas nunca mostra menos de seis. */
export function visibleMonths(months: readonly TrendMonth[]): readonly TrendMonth[] {
  const first = months.findIndex(month => !month.missing);
  if (first === -1) return [];
  return months.slice(Math.max(0, Math.min(first, months.length - 6)));
}

type Props = {
  months: readonly TrendMonth[];
  /** Teto de Ads do escopo no mês escolhido; `null` quando não há um teto único. */
  limit: AdsLimit | null;
  scopeName: string;
  /** Frase de leitura acima do gráfico; `null` quando não há o que resumir. */
  insight?: string | null;
  /** Onde ficam as métricas escolhidas; os testes passam uma separada. */
  store?: TrendPreferencesStore;
};

/**
 * O crescimento está saudável ou foi comprado com Ads? Barras de volume e, alinhada acima, a linha
 * de eficiência, com o teto configurado quando ele está na mesma unidade.
 */
export function RevenueAdsChart({
  months: all,
  limit,
  scopeName,
  insight = null,
  store = sharedTrendPreferences,
}: Props) {
  const titleId = useId();
  const months = useMemo(() => visibleMonths(all), [all]);
  const preferences = useSyncExternalStore(store.subscribe, store.get, store.get);
  const [locked, setLocked] = useState<string | null>(null);
  const [hovered, setHovered] = useState<string | null>(null);
  const highlights = useMemo(() => trendHighlights(months), [months]);
  if (months.length === 0) return null;

  const { bars } = preferences;
  const line: TrendLine = preferences.line ?? (typeof limit === "number" ? "perPair" : "share");
  const indexOf = (key: string | null) =>
    key === null ? -1 : months.findIndex(month => periodKey(month.period) === key);
  const lockedAt = indexOf(locked),
    hoveredAt = indexOf(hovered);
  // Travado, o rodapé fica no mês escolhido; o mouse continua lendo os outros no desenho.
  const detail = lockedAt >= 0 ? lockedAt : hoveredAt >= 0 ? hoveredAt : months.length - 1;
  const focus = hoveredAt >= 0 ? hoveredAt : detail;
  const lockedKey = lockedAt >= 0 ? locked : null;
  const toggle = (key: string) => setLocked(current => (current === key ? null : key));

  const average = barsAverage(months, bars);
  const showAverage = preferences.average && average !== null;
  const hasYearAgo = months.some(month => month.versusYear !== null);
  const yearAgo = preferences.yearAgo && hasYearAgo;
  const ceiling = ceilingFor(limit, line);
  const hasProjection = bars !== "ticket" && months.some(month => month.projection);
  const labelOf = <T extends string>(options: readonly { id: T; label: string }[], id: T) =>
    options.find(item => item.id === id)!.label;
  const barsLabel = labelOf(TREND_BARS, bars),
    lineLabel = labelOf(TREND_LINES, line);

  return (
    <section className="panel trend-panel" aria-labelledby={titleId}>
      <div className="trend-heading">
        <div className="help-row">
          <h2 id={titleId} className="panel-title">
            Faturamento e eficiência de Ads
          </h2>
          <HelpNote label="Como ler o gráfico de faturamento e Ads">
            As barras mostram o volume de cada mês e a parte hachurada é a projeção do mês em andamento pelo ritmo
            atual. A linha de cima mostra a eficiência, com escala própria. A tracejada é o teto de Ads configurado.
            Passe o mouse para ler cada mês; clique para travar um mês no rodapé e clique de novo para soltar. No
            teclado, use as setas, Enter e Esc. No ticket médio a escala da linha não começa no zero. Com o ano anterior
            ligado, a barra só de contorno é o mesmo mês do ano passado; no mês em andamento ela conta os mesmos dias.
          </HelpNote>
        </div>
        <div className="trend-extras">
          <label
            className="check-option"
            title={hasYearAgo ? undefined : "Sem lançamentos nos mesmos meses do ano anterior para comparar."}
          >
            <input
              type="checkbox"
              checked={yearAgo}
              disabled={!hasYearAgo}
              onChange={event => store.choose({ yearAgo: event.target.checked })}
            />
            Comparar ano anterior (YoY)
          </label>
          <label
            className="check-option"
            title={average ? undefined : "A média precisa de pelo menos dois meses encerrados."}
          >
            <input
              type="checkbox"
              checked={showAverage}
              disabled={average === null}
              onChange={event => store.choose({ average: event.target.checked })}
            />
            Média do período
          </label>
        </div>
      </div>
      {insight && <TrendInsight text={insight} />}
      <div className="trend-controls control-layer">
        <Options
          name="Barras"
          kind="bar"
          options={TREND_BARS}
          value={bars}
          onChange={id => store.choose({ bars: id })}
        />
        <Options
          name="Linha"
          kind="line"
          options={TREND_LINES}
          value={line}
          onChange={id => store.choose({ line: id })}
        />
      </div>
      {/* Outro período redesenha do zero; trocar a métrica desliza de um valor ao outro. */}
      <TrendPlot
        key={`${periodKey(months[0]!.period)}/${months.length}`}
        months={months}
        bars={bars}
        barsLabel={barsLabel}
        line={line}
        lineLabel={lineLabel}
        ceiling={ceiling}
        average={showAverage ? average.value : null}
        yearAgo={yearAgo}
        scopeName={scopeName}
        focus={focus}
        detail={detail}
        hovering={hoveredAt >= 0}
        locked={lockedKey}
        onHover={setHovered}
        onToggle={toggle}
        onRelease={() => setLocked(null)}
      />
      {(hasProjection || showAverage || yearAgo) && (
        // Barras e linha têm a chave de cor nos seletores; teto e média, o nome na própria linha.
        <ul className="trend-legend">
          {yearAgo && (
            <li>
              <i className="trend-key trend-key--ghost" aria-hidden="true" />
              Mesmo mês do ano anterior
            </li>
          )}
          {hasProjection && (
            <li>
              <i className="trend-key trend-key--projection" aria-hidden="true" />
              Projeção do mês em andamento
            </li>
          )}
          {showAverage && (
            <li>
              <i className="trend-key trend-key--average" aria-hidden="true" />
              Média de {average.months} meses encerrados
            </li>
          )}
        </ul>
      )}
      <TrendDetail
        month={months[detail]!}
        bars={bars}
        limit={limit}
        locked={lockedKey !== null}
        yearAgo={yearAgo}
        onRelease={() => setLocked(null)}
      />
      <TrendHighlights highlights={highlights} locked={lockedKey} onToggle={toggle} />
      {limit !== null && ceiling === null && (line === "perPair" || line === "share") && (
        <p className="form-hint">
          O teto deste escopo é {typeof limit === "number" ? "em reais por par" : "em % do faturamento"}: troque a linha
          para {typeof limit === "number" ? "Ads por par" : "Ads em %"} para ver o teto.
        </p>
      )}
    </section>
  );
}

type OptionsProps<T extends string> = {
  name: string;
  kind: "bar" | "line";
  options: readonly { id: T; label: string }[];
  value: T;
  onChange: (id: T) => void;
};

function Options<T extends string>({ name, kind, options, value, onChange }: OptionsProps<T>) {
  const id = useId();
  return (
    <div className="trend-options">
      <span id={id} className="trend-options__name">
        <i className={`trend-key trend-key--${kind}`} aria-hidden="true" />
        {name}
      </span>
      <div className="segmented segmented--compact" role="group" aria-labelledby={id}>
        {options.map(option => (
          <button
            key={option.id}
            type="button"
            className="segmented__item"
            aria-pressed={option.id === value}
            onClick={() => onChange(option.id)}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  );
}

// Gráfico do resultado do relatório. Lê SEMPRE a config usada na geração (`resultado.config`), nunca a do construtor ao vivo.
// Fonte dos dados: 1º nível da árvore (`serieGrafico`); empilhado usa o 2º eixo (`serieEmpilhada`). Cores só via chart-colors.
import type { ReactNode } from "react";
import { Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { CHART_CATEGORICAL, CHART_GRID, CHART_SERIE } from "@/lib/chart-colors";
import { MEDIDA_BY_KEY, DIM_BY_KEY, type MedidaKey } from "@/lib/relatorio/catalogo";
import { EIXOS_TEMPO } from "@/lib/relatorio/config";
import { serieEmpilhada, serieGrafico } from "@/lib/relatorio/grafico";
import { formatarMedida } from "@/lib/relatorio/formatar";
import type { NoArvore } from "@/lib/relatorio/arvore";
import type { ResultadoGerado } from "@/lib/relatorio/resultado";
import { fmtNum } from "@/lib/format";

const TOOLTIP_STYLE = {
  background: "var(--popover)", color: "var(--popover-foreground)", border: "1px solid var(--border)", borderRadius: 8, fontSize: 12,
} as const;
const cor = (i: number) => CHART_CATEGORICAL[i % CHART_CATEGORICAL.length];

/** Eixo de valores compacto (1,2 mil) — o valor cheio fica no tooltip. */
const compacto = (v: number) => Math.abs(v) >= 1000 ? v.toLocaleString("pt-BR", { notation: "compact", maximumFractionDigits: 1 }) : fmtNum(v).replace(/,00$/, "");

export function ResultadoGrafico({ resultado, nos, isMobile }: { resultado: ResultadoGerado; nos: NoArvore[]; isMobile: boolean }) {
  const { config } = resultado;
  const { tipo, top } = config.grafico;
  if (tipo === "tabela") return null;

  const medida: MedidaKey | undefined = config.grafico.medida && config.medidas.includes(config.grafico.medida) ? config.grafico.medida : config.medidas[0];
  if (!medida) return null;
  const rotuloMedida = MEDIDA_BY_KEY[medida]?.rotulo ?? medida;
  const eixoTempo = (EIXOS_TEMPO as string[]).includes(config.eixos[0]);
  const fmt = (v: unknown) => formatarMedida(medida, typeof v === "number" ? v : Number(v));

  // Top N: padrão 10 (a config padrão não traz `top`; sem isto sairiam centenas de barras). Pizza/rosca: no máx. 7 + "Outros" = 8 fatias (a paleta categórica tem 8 cores e não recicla).
  // Série temporal não usa top (a linha mantém todos os pontos, em ordem cronológica).
  const ehPizza = tipo === "pizza" || tipo === "rosca";
  const topEfetivo = eixoTempo ? undefined : ehPizza ? Math.min(top ?? 10, CHART_CATEGORICAL.length - 1) : (top ?? 10);

  const serie = serieGrafico(nos, medida, topEfetivo, eixoTempo);
  // Pizza/rosca só mostram fatias positivas (valor ≤ 0 não tem fatia).
  const fatias = ehPizza ? serie.filter((s) => s.valor > 0) : serie;
  // Sem dados (ou só zeros / nenhuma fatia positiva): estado vazio em vez de um gráfico em branco.
  const vazio = serie.length === 0 || serie.every((s) => s.valor === 0) || (ehPizza && fatias.length === 0);

  const empilhado = tipo === "barras_empilhadas" ? serieEmpilhada(nos, medida, topEfetivo, eixoTempo) : null;
  const usaEmpilhado = !!empilhado && empilhado.chaves.length > 0;

  const altura = isMobile ? 260 : 320;
  const horizontal = tipo === "barras_horizontais";
  const alturaH = Math.max(altura, serie.length * 30 + 50);
  const muitos = serie.length > 6;
  const tituloEixo = DIM_BY_KEY[config.eixos[0]]?.rotulo ?? "";

  let corpo: ReactNode;
  if (vazio) {
    corpo = <p className="py-10 text-center text-sm text-muted-foreground">Sem dados para o gráfico com os filtros escolhidos.</p>;
  } else if (ehPizza) {
    corpo = (
      <div style={{ width: "100%", height: altura }}>
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie data={fatias} dataKey="valor" nameKey="nome" innerRadius={tipo === "rosca" ? "55%" : 0} outerRadius="80%" paddingAngle={tipo === "rosca" ? 2 : 0} isAnimationActive={false}>
              {fatias.map((_, i) => <Cell key={i} fill={cor(i)} stroke="var(--card)" />)}
            </Pie>
            <Tooltip formatter={(v) => fmt(v)} contentStyle={TOOLTIP_STYLE} />
            <Legend wrapperStyle={{ fontSize: 12 }} />
          </PieChart>
        </ResponsiveContainer>
      </div>
    );
  } else if (tipo === "linha") {
    corpo = (
      <div style={{ width: "100%", height: altura }}>
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={serie} margin={{ left: 4, right: 16, top: 8, bottom: 4 }}>
            <CartesianGrid strokeDasharray="3 3" stroke={CHART_GRID} vertical={false} />
            <XAxis dataKey="nome" tick={{ fontSize: 11 }} tickLine={false} minTickGap={12} />
            <YAxis tick={{ fontSize: 11 }} tickFormatter={compacto} axisLine={false} tickLine={false} width={48} />
            <Tooltip formatter={(v) => fmt(v)} contentStyle={TOOLTIP_STYLE} />
            <Line type="monotone" dataKey="valor" name={rotuloMedida} stroke={CHART_SERIE} strokeWidth={2} dot={{ r: 3, fill: CHART_SERIE }} isAnimationActive={false} />
          </LineChart>
        </ResponsiveContainer>
      </div>
    );
  } else if (horizontal) {
    corpo = (
      <div style={{ width: "100%", height: alturaH }}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={serie} layout="vertical" margin={{ left: 4, right: 16, top: 4, bottom: 4 }}>
            <CartesianGrid strokeDasharray="3 3" stroke={CHART_GRID} horizontal={false} />
            <XAxis type="number" tick={{ fontSize: 11 }} tickFormatter={compacto} axisLine={false} tickLine={false} />
            <YAxis type="category" dataKey="nome" width={isMobile ? 96 : 140} tick={{ fontSize: 11 }} axisLine={false} tickLine={false} interval={0} />
            <Tooltip formatter={(v) => fmt(v)} contentStyle={TOOLTIP_STYLE} cursor={{ fill: "var(--muted)", opacity: 0.4 }} />
            <Bar dataKey="valor" name={rotuloMedida} fill={CHART_SERIE} radius={[0, 3, 3, 0]} isAnimationActive={false} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    );
  } else if (usaEmpilhado && empilhado) {
    corpo = (
      <div style={{ width: "100%", height: altura + (muitos ? 30 : 0) }}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={empilhado.linhas} margin={{ left: 4, right: 16, top: 8, bottom: 4 }}>
            <CartesianGrid strokeDasharray="3 3" stroke={CHART_GRID} vertical={false} />
            <XAxis dataKey="nome" tick={{ fontSize: 11 }} tickLine={false} interval={0} angle={muitos ? -35 : 0} textAnchor={muitos ? "end" : "middle"} height={muitos ? 70 : 30} />
            <YAxis tick={{ fontSize: 11 }} tickFormatter={compacto} axisLine={false} tickLine={false} width={48} />
            <Tooltip formatter={(v) => fmt(v)} contentStyle={TOOLTIP_STYLE} cursor={{ fill: "var(--muted)", opacity: 0.4 }} />
            <Legend wrapperStyle={{ fontSize: 12 }} />
            {empilhado.chaves.map((k, i) => <Bar key={k} dataKey={k} stackId="e" fill={cor(i)} isAnimationActive={false} />)}
          </BarChart>
        </ResponsiveContainer>
      </div>
    );
  } else {
    corpo = (
      <div style={{ width: "100%", height: altura + (muitos ? 30 : 0) }}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={serie} margin={{ left: 4, right: 16, top: 8, bottom: 4 }}>
            <CartesianGrid strokeDasharray="3 3" stroke={CHART_GRID} vertical={false} />
            <XAxis dataKey="nome" tick={{ fontSize: 11 }} tickLine={false} interval={0} angle={muitos ? -35 : 0} textAnchor={muitos ? "end" : "middle"} height={muitos ? 70 : 30} />
            <YAxis tick={{ fontSize: 11 }} tickFormatter={compacto} axisLine={false} tickLine={false} width={48} />
            <Tooltip formatter={(v) => fmt(v)} contentStyle={TOOLTIP_STYLE} cursor={{ fill: "var(--muted)", opacity: 0.4 }} />
            <Bar dataKey="valor" name={rotuloMedida} fill={CHART_SERIE} radius={[3, 3, 0, 0]} isAnimationActive={false} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    );
  }

  return (
    <figure className="rounded-lg border bg-card p-3" aria-label={`Gráfico de ${rotuloMedida} por ${tituloEixo}`}>
      <figcaption className="mb-2 text-sm font-semibold">
        {rotuloMedida}{tituloEixo ? <span className="font-normal text-muted-foreground"> · por {tituloEixo}</span> : null}
      </figcaption>
      {tipo === "barras_empilhadas" && !usaEmpilhado && !vazio && (
        <p className="mb-2 text-xs text-muted-foreground">Barras empilhadas precisam de 2 eixos — mostrando barras simples.</p>
      )}
      {corpo}
    </figure>
  );
}

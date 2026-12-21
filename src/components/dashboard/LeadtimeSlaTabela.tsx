// Seção "SLA por produto e etapa" na aba Dashboard › Leadtime (Deploy D Item 5 — E2).
// Mostra os dias corridos por produto × etapa (sem coluna/etiqueta "Gargalo" por produto),
// linha de média no rodapé, resumo por etapa destacando os gargalos (média real × SLA ideal ×
// desvio médio × % no prazo) e exportação Excel (.xlsx) no padrão E6 (`leadtime-sla-AAAAMMDD-HHMM.xlsx`).
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { AlertTriangle, CheckCircle2, Clock, Download, Search, X } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { useStoreTimezone } from "@/hooks/useStoreTimezone";
import { TONE_BG, TONE_FG } from "@/lib/chart-colors";
import { fmtInt } from "@/lib/format";
import { cn } from "@/lib/utils";
import {
  baixarLeadtimeSlaExcel,
  calcularLinhasSla,
  calcularResumoEtapasSla,
  calcularTotaisRodapeSla,
  filtrarLinhasSla,
  fmtDesvioSla,
  fmtDiasSla,
  nomeArquivoLeadtimeSla,
  resolverColunasEtapasSla,
  type EtapaSlaConfig,
  type ItemLeadtimeRaw,
} from "@/lib/leadtime-sla";

export interface LeadtimeSlaTabelaProps {
  itens: readonly ItemLeadtimeRaw[];
  etapas: readonly EtapaSlaConfig[];
  slaServico: string | null;
  kanbanOrder?: unknown;
  origem: "interno" | "revenda" | "importado";
}

export function LeadtimeSlaTabela({
  itens,
  etapas,
  slaServico,
  kanbanOrder,
  origem,
}: LeadtimeSlaTabelaProps) {
  const tz = useStoreTimezone();
  const [busca, setBusca] = useState("");
  const [soComAtraso, setSoComAtraso] = useState(false);
  const [exportando, setExportando] = useState(false);

  const colunas = useMemo(
    () => resolverColunasEtapasSla(etapas, itens, { slaServico, kanbanOrder, origem }),
    [etapas, itens, slaServico, kanbanOrder, origem],
  );

  const linhas = useMemo(() => calcularLinhasSla(itens, colunas), [itens, colunas]);

  const qtdComAtraso = useMemo(() => linhas.filter((l) => l.temAtraso).length, [linhas]);

  const linhasFiltradas = useMemo(
    () => filtrarLinhasSla(linhas, { busca, soComAtraso }),
    [linhas, busca, soComAtraso],
  );

  // Base do Resumo por etapa, do rodapé e da aba "Resumo por etapa" do Excel: todos os produtos do recorte
  // (filtro global/aba vêm nos `itens`; a busca vale), IGNORANDO "Só com atraso". Esse toggle só esconde
  // linhas da tabela por produto e da aba "SLA por produto" — senão o resumo nunca sairia "no prazo".
  const linhasResumo = useMemo(() => filtrarLinhasSla(linhas, { busca }), [linhas, busca]);

  const resumo = useMemo(
    () => calcularResumoEtapasSla(colunas, linhasResumo),
    [colunas, linhasResumo],
  );

  const resumoByEtapa = useMemo(
    () => new Map(resumo.map((r) => [r.etapa, r] as const)),
    [resumo],
  );

  const totaisRodape = useMemo(() => calcularTotaisRodapeSla(linhasResumo), [linhasResumo]);

  async function handleExportarExcel() {
    if (linhasFiltradas.length === 0 || exportando) return;
    setExportando(true);
    try {
      const nomeArquivo = nomeArquivoLeadtimeSla(undefined, tz);
      await baixarLeadtimeSlaExcel({
        colunas,
        linhas: linhasFiltradas,
        resumo,
        linhasBase: linhasResumo,
        timeZone: tz,
        nomeArquivo,
      });
      toast.success(`Excel exportado: ${nomeArquivo}`);
    } catch {
      toast.error("Não foi possível gerar o arquivo Excel.");
    } finally {
      setExportando(false);
    }
  }

  if (itens.length === 0 || colunas.length === 0) return null;

  return (
    <section className="space-y-3" aria-label="SLA por produto e etapa">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-foreground text-background">
            <Clock className="h-4 w-4" aria-hidden />
          </span>
          <div className="min-w-0">
            <h3 className="font-semibold leading-tight">SLA por produto e etapa</h3>
            <p className="text-xs text-muted-foreground">
              Dias corridos gastos em cada etapa comparados ao SLA de Config da Loja › Leadtime
              {slaServico ? " (e SLA da Subcategoria 1 na etapa de Serviços)" : ""}.
            </p>
          </div>
        </div>

        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={handleExportarExcel}
          disabled={linhasFiltradas.length === 0 || exportando}
          className="shrink-0"
        >
          <Download className="mr-1.5 h-4 w-4" aria-hidden />
          {exportando ? "Exportando…" : "Exportar Excel"}
        </Button>
      </div>

      {/* Resumo por etapa: média real × SLA ideal × desvio médio × % no prazo + destaque de gargalos */}
      <Card className="p-0 overflow-hidden">
        <div className="border-b px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 className="text-sm font-semibold">Resumo por etapa (média e gargalos)</h4>
            <p className="text-xs text-muted-foreground">
              Ordenado pelo pior atraso médio e menor % no prazo. Considera {fmtInt(linhasResumo.length)} produto(s)
              do recorte; o botão &quot;Só com atraso&quot; não muda estes números.
            </p>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs sm:text-sm" data-testid="leadtime-sla-resumo-tabela">
            <thead className="border-b bg-muted/30 text-left text-muted-foreground">
              <tr>
                <th className="py-2 px-3 whitespace-nowrap font-medium">Etapa</th>
                <th className="py-2 px-3 whitespace-nowrap text-right font-medium">Produtos</th>
                <th className="py-2 px-3 whitespace-nowrap text-right font-medium">Média real (dias)</th>
                <th className="py-2 px-3 whitespace-nowrap text-right font-medium">SLA ideal (dias)</th>
                <th className="py-2 px-3 whitespace-nowrap text-right font-medium">Desvio médio (dias)</th>
                <th className="py-2 px-3 whitespace-nowrap text-right font-medium">% no prazo</th>
                <th className="py-2 px-3 whitespace-nowrap text-left font-medium">Situação</th>
              </tr>
            </thead>
            <tbody>
              {resumo.map((r) => {
                const atrasoPositivo = r.desvioMedio != null && r.desvioMedio > 0;
                const noPrazoTotal = r.avaliadosSla > 0 && !r.gargalo;
                return (
                  <tr
                    key={r.etapa}
                    className={cn(
                      "border-b last:border-0",
                      r.gargaloPrincipal && "bg-destructive/5",
                    )}
                  >
                    <td className="py-2 px-3 font-medium whitespace-nowrap">
                      <span>{r.label}</span>
                      {r.usaSlaSub1 && (
                        <span className="ml-1.5 text-[11px] font-normal text-muted-foreground">
                          (SLA Sub1)
                        </span>
                      )}
                    </td>
                    <td className="py-2 px-3 text-right tabular-nums whitespace-nowrap">
                      {fmtInt(r.produtos)}
                    </td>
                    <td className="py-2 px-3 text-right tabular-nums whitespace-nowrap font-medium">
                      {fmtDiasSla(r.mediaReal)}
                    </td>
                    <td className="py-2 px-3 text-right tabular-nums whitespace-nowrap text-muted-foreground">
                      {fmtDiasSla(r.slaIdeal)}
                    </td>
                    <td
                      className="py-2 px-3 text-right tabular-nums whitespace-nowrap font-semibold"
                      style={{
                        color: atrasoPositivo
                          ? TONE_FG.danger
                          : r.desvioMedio != null
                            ? TONE_FG.success
                            : undefined,
                      }}
                    >
                      {fmtDesvioSla(r.desvioMedio)}
                    </td>
                    <td className="py-2 px-3 text-right tabular-nums whitespace-nowrap">
                      {r.pctNoPrazo != null ? `${r.pctNoPrazo}%` : "—"}
                    </td>
                    <td className="py-2 px-3 whitespace-nowrap">
                      {r.gargalo ? (
                        <span
                          className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold"
                          style={{ background: TONE_BG.danger, color: TONE_FG.danger }}
                        >
                          <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden />
                          {r.gargaloPrincipal ? "Gargalo principal" : "Gargalo"}
                        </span>
                      ) : noPrazoTotal ? (
                        <span
                          className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium"
                          style={{ background: TONE_BG.success, color: TONE_FG.success }}
                        >
                          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden />
                          No prazo
                        </span>
                      ) : (
                        <span className="text-[11px] text-muted-foreground">Sem SLA</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Controles rápidos da tabela por produto */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="relative flex-1 min-w-[200px] max-w-sm">
          <Search
            className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden
          />
          <Input
            type="text"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder="Buscar por REF, produto ou coleção…"
            aria-label="Buscar por REF ou produto"
            className="h-9 pl-8 pr-8 text-sm"
          />
          {busca && (
            <button
              type="button"
              onClick={() => setBusca("")}
              aria-label="Limpar busca"
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-muted-foreground hover:text-foreground"
            >
              <X className="h-4 w-4" aria-hidden />
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            aria-pressed={soComAtraso}
            onClick={() => setSoComAtraso((v) => !v)}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors",
              soComAtraso
                ? "border-destructive/50 bg-destructive/10 text-destructive"
                : "border-border bg-background text-muted-foreground hover:text-foreground",
            )}
          >
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden />
            <span>Só com atraso</span>
            <span className="tabular-nums">({fmtInt(qtdComAtraso)})</span>
          </button>

          <span className="text-xs text-muted-foreground tabular-nums">
            {fmtInt(linhasFiltradas.length)} de {fmtInt(linhas.length)} produto(s)
          </span>
        </div>
      </div>

      {/* Tabela por produto × etapa (dias corridos com destaque de atraso — SEM coluna "Gargalo" por produto) */}
      <Card className="p-0 overflow-hidden">
        <div className="max-h-[70vh] overflow-x-auto overflow-y-auto">
          <table className="w-full text-xs sm:text-sm" data-testid="leadtime-sla-produtos-tabela">
            <thead className="border-b bg-muted/30 text-left text-muted-foreground">
              <tr>
                <th className="py-2 px-3 whitespace-nowrap font-medium">REF</th>
                <th className="py-2 px-3 whitespace-nowrap font-medium min-w-[150px]">Produto</th>
                <th className="py-2 px-3 whitespace-nowrap font-medium">Coleção</th>
                {colunas.map((col) => (
                  <th
                    key={col.etapa}
                    className="py-2 px-2.5 whitespace-nowrap text-right font-medium"
                    title={
                      col.usaSlaSub1
                        ? `${col.label} · SLA definido pela Subcategoria 1 do produto`
                        : col.idealDias != null
                          ? `${col.label} · SLA ideal ${fmtDiasSla(col.idealDias)}`
                          : `${col.label} · sem SLA configurado`
                    }
                  >
                    <span className="block">{col.label}</span>
                    <span className="block text-[11px] font-normal text-muted-foreground/80">
                      {col.usaSlaSub1
                        ? "SLA Sub1"
                        : col.idealDias != null
                          ? `SLA ${fmtDiasSla(col.idealDias)}`
                          : "sem SLA"}
                    </span>
                  </th>
                ))}
                <th
                  className="py-2 px-3 whitespace-nowrap text-right font-semibold text-foreground"
                  title="Soma dos dias de TODAS as etapas mostradas, inclusive as sem SLA (ex.: Compra). O SLA ideal e o desvio do rodapé usam só as etapas com prazo: veja a linha &quot;Média nas etapas com prazo&quot;."
                >
                  <span className="block">Total (dias)</span>
                  <span className="block text-[11px] font-normal text-muted-foreground/80">todas as etapas</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {linhasFiltradas.map((l) => (
                <tr key={l.modeloId} className="border-b last:border-0 hover:bg-muted/20">
                  <td className="py-2 px-3 whitespace-nowrap font-mono text-xs text-muted-foreground">
                    {l.ref || "—"}
                  </td>
                  <td className="py-2 px-3 max-w-[220px]" title={[l.ref, l.nome].filter(Boolean).join(" · ")}>
                    <span className="flex items-center gap-1.5 min-w-0">
                      <span className="truncate font-medium text-foreground">
                        {l.nome || l.ref || "—"}
                      </span>
                      {l.versao != null && l.versao > 1 && (
                        <Badge variant="secondary" className="h-5 shrink-0 px-1.5 text-[11px]">
                          v{l.versao}
                        </Badge>
                      )}
                    </span>
                  </td>
                  <td className="py-2 px-3 whitespace-nowrap text-xs text-muted-foreground">
                    {l.colecao || "—"}
                  </td>
                  {colunas.map((col) => {
                    const cel = l.etapas[col.etapa];
                    if (!cel || cel.dias == null) {
                      return (
                        <td
                          key={col.etapa}
                          className="py-2 px-2.5 text-right tabular-nums text-muted-foreground/50 whitespace-nowrap"
                        >
                          —
                        </td>
                      );
                    }
                    const tip =
                      cel.sla != null && cel.desvio != null
                        ? `${col.label}: ${fmtDiasSla(cel.dias)} · SLA ${fmtDiasSla(cel.sla)} · desvio ${fmtDesvioSla(cel.desvio)}`
                        : `${col.label}: ${fmtDiasSla(cel.dias)} · sem SLA configurado`;
                    return (
                      <td key={col.etapa} className="py-2 px-2.5 text-right whitespace-nowrap">
                        {cel.atrasado ? (
                          <span
                            className="inline-flex items-center justify-end gap-1 rounded px-1.5 py-0.5 font-semibold tabular-nums"
                            style={{ background: TONE_BG.danger, color: TONE_FG.danger }}
                            title={tip}
                            data-atraso="true"
                          >
                            {fmtDiasSla(cel.dias)}
                            <span aria-hidden>▲</span>
                          </span>
                        ) : (
                          <span className="tabular-nums text-foreground" title={tip}>
                            {fmtDiasSla(cel.dias)}
                          </span>
                        )}
                      </td>
                    );
                  })}
                  <td className="py-2 px-3 text-right font-semibold tabular-nums whitespace-nowrap">
                    {fmtDiasSla(l.totalDias)}
                  </td>
                </tr>
              ))}
              {linhasFiltradas.length === 0 && (
                <tr>
                  <td
                    colSpan={colunas.length + 4}
                    className="py-6 px-3 text-center text-sm text-muted-foreground"
                  >
                    Nenhum produto encontrado com os filtros atuais.
                  </td>
                </tr>
              )}
            </tbody>
            {linhasFiltradas.length > 0 && (
              <tfoot className="border-t-2 bg-muted/40 text-xs">
                <tr className="border-b font-semibold" data-testid="leadtime-sla-rodape-media">
                  <td colSpan={3} className="py-2 px-3 whitespace-nowrap text-foreground">
                    Média (dias)
                  </td>
                  {colunas.map((col) => {
                    const r = resumoByEtapa.get(col.etapa);
                    const atraso = r?.desvioMedio != null && r.desvioMedio > 0;
                    const tip =
                      r && r.slaIdeal != null && r.desvioMedio != null
                        ? `${col.label} · média ${fmtDiasSla(r.mediaReal)} · SLA ${fmtDiasSla(r.slaIdeal)} · desvio ${fmtDesvioSla(r.desvioMedio)}${r.pctNoPrazo != null ? ` · ${r.pctNoPrazo}% no prazo` : ""}`
                        : undefined;
                    return (
                      <td
                        key={col.etapa}
                        className="py-2 px-2.5 text-right tabular-nums whitespace-nowrap"
                        style={atraso ? { color: TONE_FG.danger } : undefined}
                        title={tip}
                      >
                        {fmtDiasSla(r?.mediaReal)}
                        {atraso && <span className="ml-0.5" aria-hidden>▲</span>}
                      </td>
                    );
                  })}
                  <td className="py-2 px-3 text-right tabular-nums whitespace-nowrap text-foreground">
                    {fmtDiasSla(totaisRodape.mediaTotalDias)}
                  </td>
                </tr>
                <tr className="border-b text-muted-foreground" data-testid="leadtime-sla-rodape-media-prazo">
                  <td
                    colSpan={3}
                    className="py-1.5 px-3 whitespace-nowrap"
                    title="Média só dos dias nas etapas que têm SLA: esta linha menos o SLA ideal dá o desvio médio."
                  >
                    Média nas etapas com prazo (dias)
                  </td>
                  {colunas.map((col) => {
                    const r = resumoByEtapa.get(col.etapa);
                    return (
                      <td key={col.etapa} className="py-1.5 px-2.5 text-right tabular-nums whitespace-nowrap">
                        {fmtDiasSla(r?.mediaRealComSla)}
                      </td>
                    );
                  })}
                  <td className="py-1.5 px-3 text-right tabular-nums whitespace-nowrap">
                    {fmtDiasSla(totaisRodape.mediaTotalDiasComPrazo)}
                  </td>
                </tr>
                <tr className="border-b text-muted-foreground" data-testid="leadtime-sla-rodape-sla">
                  <td colSpan={3} className="py-1.5 px-3 whitespace-nowrap">
                    SLA ideal (dias)
                  </td>
                  {colunas.map((col) => {
                    const r = resumoByEtapa.get(col.etapa);
                    return (
                      <td key={col.etapa} className="py-1.5 px-2.5 text-right tabular-nums whitespace-nowrap">
                        {fmtDiasSla(r?.slaIdeal)}
                      </td>
                    );
                  })}
                  <td className="py-1.5 px-3 text-right tabular-nums whitespace-nowrap">
                    {fmtDiasSla(totaisRodape.mediaSlaTotal)}
                  </td>
                </tr>
                <tr className="text-muted-foreground" data-testid="leadtime-sla-rodape-desvio">
                  <td colSpan={3} className="py-1.5 px-3 whitespace-nowrap">
                    Desvio médio (dias)
                  </td>
                  {colunas.map((col) => {
                    const r = resumoByEtapa.get(col.etapa);
                    const atraso = r?.desvioMedio != null && r.desvioMedio > 0;
                    return (
                      <td
                        key={col.etapa}
                        className="py-1.5 px-2.5 text-right font-medium tabular-nums whitespace-nowrap"
                        style={{
                          color: atraso
                            ? TONE_FG.danger
                            : r?.desvioMedio != null
                              ? TONE_FG.success
                              : undefined,
                        }}
                      >
                        {fmtDesvioSla(r?.desvioMedio)}
                      </td>
                    );
                  })}
                  <td
                    className="py-1.5 px-3 text-right font-medium tabular-nums whitespace-nowrap"
                    style={{
                      color:
                        totaisRodape.desvioTotalMedio != null && totaisRodape.desvioTotalMedio > 0
                          ? TONE_FG.danger
                          : totaisRodape.desvioTotalMedio != null
                            ? TONE_FG.success
                            : undefined,
                    }}
                  >
                    {fmtDesvioSla(totaisRodape.desvioTotalMedio)}
                  </td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
        {soComAtraso && (
          <p className="border-t px-3 py-2 text-[11px] text-muted-foreground" data-testid="leadtime-sla-nota-rodape">
            As linhas do rodapé e o Resumo por etapa usam os {fmtInt(linhasResumo.length)} produto(s) do recorte, mesmo
            com &quot;Só com atraso&quot; ligado.
          </p>
        )}
      </Card>
    </section>
  );
}

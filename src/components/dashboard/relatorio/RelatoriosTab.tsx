// Aba "Relatórios" do Dashboard: construtor (Montar) + salvos. A config (`ConfigRelatorio`) é o ÚNICO estado do construtor e é
// exatamente o que a RPC `relatorio_executar` recebe. Spec: docs/superpowers/specs/2026-11-24-relatorio-personalizavel-design.md §8.
import { useState, type ReactNode } from "react";
import { useMutation } from "@tanstack/react-query";
import { Loader2, Play } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useIsMobile } from "@/hooks/use-mobile";
import { cn } from "@/lib/utils";
import { mensagemErro } from "@/lib/erro-mensagem";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { SegmentedTabs } from "@/components/dashboard/mobile";
import { CONFIG_PADRAO, validarConfig, type ConfigRelatorio, type Filtros } from "@/lib/relatorio/config";
import { normalizarConfig } from "@/lib/relatorio/gates";
import type { DimKey, MedidaKey } from "@/lib/relatorio/catalogo";
import { BarraPeriodoFiltros } from "./BarraPeriodoFiltros";
import { EixosEditor } from "./EixosEditor";
import { MedidasEditor } from "./MedidasEditor";
import { GraficoSeletor } from "./GraficoSeletor";

type Visao = "montar" | "salvos";
const VISOES: { value: Visao; label: string }[] = [
  { value: "montar", label: "Montar" },
  { value: "salvos", label: "Salvos" },
];

/** Retorno de `relatorio_executar` (ver `_relatorio_executar_core`). As Tasks 9–10 tipam/consomem a fundo. */
export type ResultadoRelatorio = {
  colunas: { key: string; rotulo: string; tipo: string; papel: "eixo" | "medida" }[];
  linhas: { nivel: number; chaves: string[]; rotulos: string[]; m: Record<string, number | null> }[];
  total_base: number;
  truncado: boolean;
  avisos: string[];
  gerado_em: string;
};

/** Remove chaves `undefined` (o jsonb da RPC e o `.strict()` da config não querem chave vazia). */
function limpar<T extends object>(o: T): T {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;
}

/** Recusas do motor (P0001/57014/42501) → PT-BR; o resto passa por `mensagemErro`. */
function textoErroGerar(e: unknown): string {
  const msg = String((e as { message?: string } | null)?.message ?? "");
  const code = String((e as { code?: string } | null)?.code ?? "");
  if (code === "57014" || /statement timeout/i.test(msg)) return "O relatório demorou demais. Reduza o período, os filtros ou o número de eixos.";
  if (msg.startsWith("relatorio_eixos_demais")) return "Há eixos demais. Use no máximo 5.";
  if (msg.startsWith("relatorio_sem_medida")) return "Escolha ao menos uma medida.";
  if (msg.startsWith("relatorio_config_invalida")) return "Alguma opção do relatório é inválida. Revise eixos, medidas e filtros.";
  if (code === "42501" || msg.startsWith("relatorio_sem_permissao")) return "Você não tem permissão para gerar relatórios.";
  return mensagemErro(e, "Não foi possível gerar o relatório.");
}

export function RelatoriosTab({ tabsList }: { /** `<DashTabsList />` do dashboard.tsx (só desktop; o mobile usa o SegmentedTabs da página). */ tabsList?: ReactNode }) {
  const isMobile = useIsMobile();
  const [visao, setVisao] = useState<Visao>("montar");
  // structuredClone: o CONFIG_PADRAO é compartilhado e NUNCA pode ser mutado.
  const [config, setConfig] = useState<ConfigRelatorio>(() => structuredClone(CONFIG_PADRAO));
  const [erro, setErro] = useState<string | null>(null);
  const [resultado, setResultado] = useState<ResultadoRelatorio | null>(null);

  const atualizar = (f: (c: ConfigRelatorio) => ConfigRelatorio) => setConfig((c) => normalizarConfig(f(c)));
  const setEixos = (eixos: DimKey[]) => atualizar((c) => ({ ...c, eixos }));
  const setMedidas = (medidas: MedidaKey[]) => atualizar((c) => ({ ...c, medidas }));
  const setPeriodo = (p: Partial<ConfigRelatorio["periodo"]>) =>
    atualizar((c) => ({ ...c, periodo: limpar({ ...c.periodo, ...p }) }));
  const setFiltros = (p: Partial<Record<keyof Filtros, Filtros[keyof Filtros] | undefined>>) =>
    atualizar((c) => ({ ...c, filtros: limpar({ ...c.filtros, ...p }) as Filtros }));
  const setGraficoOpcoes = (p: { grafico?: Partial<ConfigRelatorio["grafico"]>; opcoes?: Partial<ConfigRelatorio["opcoes"]> }) =>
    atualizar((c) => ({
      ...c,
      grafico: p.grafico ? limpar({ ...c.grafico, ...p.grafico }) : c.grafico,
      opcoes: p.opcoes ? limpar({ ...c.opcoes, ...p.opcoes }) : c.opcoes,
    }));

  const gerar = useMutation({
    mutationFn: async (cfg: ConfigRelatorio) => {
      const { data, error } = await supabase.rpc("relatorio_executar" as never, { _config: cfg } as never);
      if (error) throw error;
      return data as unknown as ResultadoRelatorio;
    },
    onSuccess: (data) => { setErro(null); setResultado(data); },
    onError: (e) => { setResultado(null); setErro(textoErroGerar(e)); },
  });

  const aoGerar = () => {
    const v = validarConfig(normalizarConfig(config));
    if (!v.ok) { setErro(v.erro); return; }
    setErro(null);
    gerar.mutate(v.config);
  };

  const secoes: { id: string; titulo: string; conteudo: ReactNode }[] = [
    { id: "eixos", titulo: "Eixos (agrupar por)", conteudo: <EixosEditor value={config.eixos} onChange={setEixos} /> },
    {
      id: "medidas", titulo: "Medidas (o que calcular)",
      conteudo: <MedidasEditor value={config.medidas} onChange={setMedidas} incluirReprovados={config.filtros.incluir_reprovados === true} />,
    },
    { id: "grafico", titulo: "Gráfico", conteudo: <GraficoSeletor config={config} onChange={setGraficoOpcoes} /> },
  ];

  const trocaVisao = (
    isMobile ? (
      <SegmentedTabs tabs={VISOES} value={visao} onChange={(v) => setVisao(v as Visao)} />
    ) : (
      <div className="inline-flex rounded-lg border bg-muted/40 p-0.5" role="group" aria-label="Visão do relatório">
        {VISOES.map((v) => (
          <button key={v.value} type="button" aria-pressed={visao === v.value} onClick={() => setVisao(v.value)}
            className={cn("rounded-md px-3 py-1.5 text-sm font-medium transition-colors",
              visao === v.value ? "bg-background text-primary shadow-sm" : "text-muted-foreground hover:text-foreground")}>
            {v.label}
          </button>
        ))}
      </div>
    )
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {tabsList}
        {trocaVisao}
      </div>

      {visao === "salvos" ? (
        // TODO(Task 11): blocos Prontos de fábrica / Da loja / Meus + busca + aviso de expurgo de 6 meses.
        <p className="rounded-md border p-6 text-center text-sm text-muted-foreground">Relatórios salvos (em breve).</p>
      ) : (
        <>
          <BarraPeriodoFiltros config={config} onPeriodo={setPeriodo} onFiltros={setFiltros} isMobile={isMobile} />

          {isMobile ? (
            <Accordion type="multiple" defaultValue={["eixos", "medidas"]} className="rounded-md border px-3">
              {secoes.map((s) => (
                <AccordionItem key={s.id} value={s.id}>
                  <AccordionTrigger className="min-h-11 text-sm font-semibold">{s.titulo}</AccordionTrigger>
                  <AccordionContent>{s.conteudo}</AccordionContent>
                </AccordionItem>
              ))}
            </Accordion>
          ) : (
            <div className="grid gap-4 lg:grid-cols-2">
              <div className="space-y-4">
                {[secoes[0], secoes[2]].map((s) => (
                  <Card key={s.id}>
                    <CardHeader className="pb-3"><CardTitle className="text-base">{s.titulo}</CardTitle></CardHeader>
                    <CardContent>{s.conteudo}</CardContent>
                  </Card>
                ))}
              </div>
              <Card>
                <CardHeader className="pb-3"><CardTitle className="text-base">{secoes[1].titulo}</CardTitle></CardHeader>
                <CardContent>{secoes[1].conteudo}</CardContent>
              </Card>
            </div>
          )}

          <div className={cn("flex items-center gap-3", isMobile && "flex-col items-stretch")}>
            <Button type="button" onClick={aoGerar} disabled={gerar.isPending} className={cn(isMobile && "min-h-11 w-full")}>
              {gerar.isPending ? <Loader2 className="animate-spin" /> : <Play />}
              {gerar.isPending ? "Gerando…" : "Gerar relatório"}
            </Button>
            {erro && <p role="alert" className="text-sm text-destructive">{erro}</p>}
          </div>

          {resultado && (
            // TODO(Task 9/10): ResultadoArvore + ResultadoGrafico + KPIs + ações (Salvar/Imprimir/Baixar). Por ora só confirma a chamada.
            <div className="space-y-2 rounded-md border p-4 text-sm" aria-live="polite">
              <p className="font-medium">
                Relatório gerado: {resultado.linhas.length} linha(s) · {resultado.total_base} produto(s) na base
                {resultado.truncado ? " · resultado truncado no limite de linhas" : ""}.
              </p>
              {resultado.avisos.length > 0 && (
                <ul className="list-disc pl-5 text-muted-foreground">
                  {resultado.avisos.map((a) => <li key={a}>{a}</li>)}
                </ul>
              )}
              <p className="text-muted-foreground">A visualização (árvore e gráfico) chega na próxima etapa.</p>
            </div>
          )}
        </>
      )}
    </div>
  );
}

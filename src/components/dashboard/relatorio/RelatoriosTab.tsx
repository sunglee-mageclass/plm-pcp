// Aba "Relatórios" do Dashboard: construtor (Montar) + salvos. A config (`ConfigRelatorio`) é o ÚNICO estado do construtor e é
// exatamente o que a RPC `relatorio_executar` recebe. Spec: docs/superpowers/specs/2026-11-24-relatorio-personalizavel-design.md §8.
import { useMemo, useRef, useState, type ReactNode } from "react";
import { useMutation } from "@tanstack/react-query";
import { AlertTriangle, Loader2, Play, Save } from "lucide-react";
import { toast } from "sonner";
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
import { montarArvore } from "@/lib/relatorio/arvore";
import type { ResultadoGerado, ResultadoRelatorio } from "@/lib/relatorio/resultado";
import { TONE_BG, TONE_FG } from "@/lib/chart-colors";
import { BarraPeriodoFiltros } from "./BarraPeriodoFiltros";
import { EixosEditor } from "./EixosEditor";
import { MedidasEditor } from "./MedidasEditor";
import { GraficoSeletor } from "./GraficoSeletor";
import { ResultadoKpis } from "./ResultadoKpis";
import { ResultadoGrafico } from "./ResultadoGrafico";
import { ResultadoArvore } from "./ResultadoArvore";
import { ResultadoAcoes } from "./ResultadoAcoes";
import { ListaSalvos } from "./ListaSalvos";
import { SalvarRelatorioDialog } from "./SalvarRelatorioDialog";
import type { RelatorioAberto } from "@/lib/relatorio/salvos";

type Visao = "montar" | "salvos";
const VISOES: { value: Visao; label: string }[] = [
  { value: "montar", label: "Montar" },
  { value: "salvos", label: "Salvos" },
];

export type { ResultadoRelatorio, ResultadoGerado };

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
  // Relatório salvo/pronto aberto no construtor (título da impressão + "Salvar" atualiza o MESMO se for meu) e a "carga" de filtros
  // que a BarraPeriodoFiltros aplica no persistido (id novo a cada abertura).
  const [aberto, setAberto] = useState<RelatorioAberto | null>(null);
  const [carga, setCarga] = useState<{ id: number; filtros: Filtros } | null>(null);
  const [salvarAberto, setSalvarAberto] = useState(false);
  // Maior "N apagados" visto nesta tela: o expurgo só devolve `apagados>0` na 1ª chamada (os refetch devolvem 0) — o aviso não pode sumir.
  const [apagadosVisto, setApagadosVisto] = useState(0);
  // Época das aberturas: um "Gerar" disparado antes de abrir OUTRO relatório não pode pousar o resultado sob o nome novo.
  const epoca = useRef(0);
  // Resultado + a CONFIG usada na geração: o resultado é sempre renderizado com ELA, nunca com a `config` ao vivo do construtor.
  const [resultado, setResultado] = useState<ResultadoGerado | null>(null);
  const nos = useMemo(() => (resultado ? montarArvore(resultado.dados.linhas) : []), [resultado]);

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

  /** Abrir (salvo OU pronto): a config vira o estado do construtor e a tela vai para "Montar". */
  const abrir = (cfg: ConfigRelatorio, meta: RelatorioAberto) => {
    const nova = normalizarConfig(structuredClone(cfg));
    setConfig(nova);
    epoca.current += 1; // também serve de id da carga (monotônico: a carga é consumida pela barra e volta a null)
    setCarga({ id: epoca.current, filtros: nova.filtros });
    setAberto(meta);
    gerar.reset();
    setResultado(null); // o resultado em tela era de OUTRA config
    setErro(null);
    setVisao("montar");
  };

  const gerar = useMutation({
    onMutate: () => epoca.current,
    mutationFn: async (cfg: ConfigRelatorio) => {
      const { data, error } = await supabase.rpc("relatorio_executar" as never, { _config: cfg } as never);
      if (error) throw error;
      return data as unknown as ResultadoRelatorio;
    },
    onSuccess: (dados, configGerada, ep) => { if (ep !== epoca.current) return; setErro(null); setResultado({ dados, config: configGerada }); },
    // Mantém o último resultado bom na tela; só avisa do erro.
    onError: (e, _cfg, ep) => { if (ep !== epoca.current) return; const t = textoErroGerar(e); setErro(t); toast.error(t); },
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
        <ListaSalvos
          onAbrir={abrir}
          apagadosVisto={apagadosVisto}
          onApagados={(n) => setApagadosVisto((v) => Math.max(v, n))}
          // Excluiu o relatório aberto: o construtor segue com a config, mas já não é "aquele relatório" (nem pronto de fábrica).
          onExcluido={(id) => setAberto((a) => (a?.id === id ? null : a))}
          onCompartilhado={(id, loja) => setAberto((a) => (a?.id === id ? { ...a, compartilhado: loja } : a))}
          onRenomeado={(r) => setAberto((a) => (a?.id === r.id ? { ...a, nome: r.nome, descricao: r.descricao, compartilhado: r.compartilhado } : a))}
        />
      ) : (
        <>
          {aberto && (
            <p className="text-sm text-muted-foreground">
              Relatório: <strong className="text-foreground">{aberto.nome}</strong>
              {!aberto.id && " (pronto de fábrica — “Salvar” cria uma cópia sua)"}
              {aberto.id && !aberto.dono && " (da loja — “Salvar” cria uma cópia sua)"}
            </p>
          )}
          <BarraPeriodoFiltros config={config} onPeriodo={setPeriodo} onFiltros={setFiltros} isMobile={isMobile} carregar={carga}
            onCarregado={(id) => setCarga((c) => (c?.id === id ? null : c))} />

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
            <Button type="button" variant="outline" onClick={() => setSalvarAberto(true)} className={cn(isMobile && "min-h-11 w-full")}>
              <Save /> Salvar
            </Button>
            {/* Imprimir/Baixar operam sobre o último resultado gerado (desabilitados enquanto não há). */}
            <ResultadoAcoes resultado={resultado} nome={aberto?.nome} isMobile={isMobile} />
            {erro && <p role="alert" className="text-sm text-destructive">{erro}</p>}
          </div>

          {resultado && (
            <section className="space-y-3" aria-live="polite" aria-label="Resultado do relatório">
              {(resultado.dados.truncado || resultado.dados.avisos.length > 0) && (
                <div role="status" className="space-y-1 rounded-md border p-3 text-sm"
                  style={{ background: TONE_BG.warning, color: TONE_FG.warning, borderColor: "var(--warning)" }}>
                  {resultado.dados.truncado && (
                    <p className="flex items-start gap-2"><AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
                      <span>Mostrando as primeiras 2.000 linhas — refine o período ou os filtros para ver o restante.</span></p>
                  )}
                  {resultado.dados.avisos.map((a) => (
                    <p key={a} className="flex items-start gap-2"><AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden /><span>{a}</span></p>
                  ))}
                </div>
              )}
              <p className="text-xs text-muted-foreground">
                {resultado.dados.total_base.toLocaleString("pt-BR")} produto(s) na base · {resultado.dados.linhas.length.toLocaleString("pt-BR")} linha(s)
              </p>
              <ResultadoKpis resultado={resultado} />
              <ResultadoGrafico resultado={resultado} nos={nos} isMobile={isMobile} />
              <ResultadoArvore key={resultado.dados.gerado_em} resultado={resultado} nos={nos} isMobile={isMobile} />
            </section>
          )}
        </>
      )}
      <SalvarRelatorioDialog
        open={salvarAberto} onOpenChange={setSalvarAberto} config={config}
        // Só o dono atualiza o próprio; pronto de fábrica / da loja → novo (nome sugerido = o do aberto).
        inicial={aberto ? { id: aberto.dono ? aberto.id : undefined, nome: aberto.nome, descricao: aberto.descricao, compartilhado: aberto.dono ? aberto.compartilhado : false } : undefined}
        onSalvo={(r) => setAberto({ id: r.id, nome: r.nome, descricao: r.descricao, compartilhado: r.compartilhado, dono: true })}
      />
    </div>
  );
}

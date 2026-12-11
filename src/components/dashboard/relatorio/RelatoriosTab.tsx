// Aba "Relatórios" do Dashboard: construtor (Montar) + salvos. O estado é um DOCUMENTO (`DocumentoRelatorio`: N blocos, cada um um
// cruzamento) + o bloco em edição; o construtor (barra/eixos/medidas/gráfico) edita a config do bloco em edição. O motor
// `relatorio_executar` recebe SEMPRE a config efetiva de UM bloco (`configEfetiva`), nunca o documento. A lógica pura mora em
// `@/lib/relatorio/documento-editor`. Spec: docs/superpowers/specs/2026-11-24-relatorio-personalizavel-design.md §8.
import { useMemo, useRef, useState, type ReactNode } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, ArrowDown, ArrowRight, ListPlus, Loader2, Play, PlayCircle, Save } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useIsMobile } from "@/hooks/use-mobile";
import { useActiveTenantId } from "@/hooks/useActiveTenantId";
import { buscarLancamentoOpcoes, chaveLancamentoOpcoes } from "@/hooks/useLancamentoOpcoes";
import { aplicarNomesLancamento, temEixoLancamento } from "@/lib/relatorio/nomes-lancamento";
import { cn } from "@/lib/utils";
import { mensagemErro } from "@/lib/erro-mensagem";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { SegmentedTabs } from "@/components/dashboard/mobile";
import type { ConfigRelatorio, Filtros } from "@/lib/relatorio/config";
import { DOCUMENTO_PADRAO, MAX_BLOCOS, configEfetiva, type DocumentoRelatorio } from "@/lib/relatorio/documento";
import {
  ErroDeBloco, alternarHerdaFiltros, alvoDeFiltros, anexarBloco, aplicarFiltros, aplicarPeriodo, desatualizadosDoDocumento,
  duplicarBloco, editarConfigDoBloco, executarPlano, planoDeGeracao, removerBloco, renomearBloco, rotuloDoBloco, validarPlano,
  type ItemPlano,
} from "@/lib/relatorio/documento-editor";
import type { DimKey, MedidaKey } from "@/lib/relatorio/catalogo";
import { montarArvore } from "@/lib/relatorio/arvore";
import type { ResultadoGerado, ResultadoRelatorio } from "@/lib/relatorio/resultado";
import { TONE_BG, TONE_FG } from "@/lib/chart-colors";
import { BarraPeriodoFiltros, type EscopoFiltros } from "./BarraPeriodoFiltros";
import { EixosEditor } from "./EixosEditor";
import { MedidasEditor } from "./MedidasEditor";
import { GraficoSeletor } from "./GraficoSeletor";
import { ResultadoKpis } from "./ResultadoKpis";
import { ResultadoGrafico } from "./ResultadoGrafico";
import { ResultadoArvore } from "./ResultadoArvore";
import { BlocosDoDocumento } from "./BlocosDoDocumento";
import { DocumentoAcoes } from "./DocumentoAcoes";
import { ListaSalvos } from "./ListaSalvos";
import { SalvarRelatorioDialog } from "./SalvarRelatorioDialog";
import type { RelatorioAberto } from "@/lib/relatorio/salvos";

type Visao = "montar" | "salvos";
const VISOES: { value: Visao; label: string }[] = [
  { value: "montar", label: "Montar" },
  { value: "salvos", label: "Salvos" },
];

export type { ResultadoRelatorio, ResultadoGerado };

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

/** Chamada ao motor para UM bloco (a config já é a EFETIVA e validada). */
async function executarRpc(cfg: ConfigRelatorio): Promise<ResultadoRelatorio> {
  const { data, error } = await supabase.rpc("relatorio_executar" as never, { _config: cfg } as never);
  if (error) throw error;
  return data as unknown as ResultadoRelatorio;
}

/** Resultado de UM bloco (avisos + KPIs + gráfico + árvore). Renderiza com a config USADA na geração, nunca a ao vivo. */
function PreviaBloco({ titulo, mostrarTitulo, resultado, desatualizado, isMobile }: {
  titulo: string; mostrarTitulo: boolean; resultado: ResultadoGerado; desatualizado: boolean; isMobile: boolean;
}) {
  const nos = useMemo(() => montarArvore(resultado.dados.linhas), [resultado]);
  return (
    <div className="space-y-3">
      {mostrarTitulo && (
        <h3 className="flex flex-wrap items-center gap-2 text-sm font-semibold">
          {titulo}
          {desatualizado && <Badge variant="outline" className="border-warning text-warning">desatualizado — gere de novo</Badge>}
        </h3>
      )}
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
    </div>
  );
}

export function RelatoriosTab({ tabsList }: { /** `<DashTabsList />` do dashboard.tsx (só desktop; o mobile usa o SegmentedTabs da página). */ tabsList?: ReactNode }) {
  const isMobile = useIsMobile();
  const qc = useQueryClient();
  const tenantId = useActiveTenantId();
  const [visao, setVisao] = useState<Visao>("montar");
  // structuredClone: o DOCUMENTO_PADRAO é compartilhado e NUNCA pode ser mutado.
  const [documento, setDocumento] = useState<DocumentoRelatorio>(() => structuredClone(DOCUMENTO_PADRAO));
  // Bloco que o construtor (barra/eixos/medidas/gráfico) está editando; inexistente/nulo → o 1º.
  const [blocoEmEdicao, setBlocoEmEdicao] = useState<string | null>(() => DOCUMENTO_PADRAO.blocos[0].id);
  const blocoAtual = documento.blocos.find((b) => b.id === blocoEmEdicao) ?? documento.blocos[0];
  const idAtual = blocoAtual.id;
  const [erro, setErro] = useState<string | null>(null);
  // Relatório salvo/pronto aberto no construtor (título da impressão + "Salvar" atualiza o MESMO se for meu) e a "carga" de filtros
  // que a BarraPeriodoFiltros aplica no persistido (id novo a cada abertura OU troca de bloco/escopo).
  const [aberto, setAberto] = useState<RelatorioAberto | null>(null);
  const [carga, setCarga] = useState<{ id: number; filtros: Filtros } | null>(null);
  const cargaSeq = useRef(0);
  const [salvarAberto, setSalvarAberto] = useState(false);
  // Maior "N apagados" visto nesta tela: o expurgo só devolve `apagados>0` na 1ª chamada (os refetch devolvem 0) — o aviso não pode sumir.
  const [apagadosVisto, setApagadosVisto] = useState(0);
  // Época das aberturas: um "Gerar" disparado antes de abrir OUTRO relatório não pode pousar o resultado sob o nome novo (cobre as N chamadas).
  const epoca = useRef(0);
  // Resultado de cada bloco (por id) + a CONFIG usada na geração (o resultado é renderizado com ELA, nunca com a config ao vivo).
  const [resultadosPorBloco, setResultadosPorBloco] = useState<Map<string, ResultadoGerado>>(() => new Map());
  const [progresso, setProgresso] = useState<{ feitos: number; total: number } | null>(null);
  // DERIVADO (não guardado): bloco com resultado cuja config EFETIVA mudou desde a geração → nunca fica preso nem marca à toa.
  // Mudar período/filtros do relatório só afeta os blocos que herdam (a config efetiva dos outros não muda).
  const desatualizados = useMemo(() => desatualizadosDoDocumento(documento, resultadosPorBloco), [documento, resultadosPorBloco]);

  /** Passa a editar o bloco `id`: a barra recarrega os filtros do ALVO dele (os do relatório se herda; os próprios se não). */
  const focar = (doc: DocumentoRelatorio, id: string) => {
    setBlocoEmEdicao(id);
    setCarga({ id: ++cargaSeq.current, filtros: alvoDeFiltros(doc, id).filtros });
  };

  const editar = (f: (c: ConfigRelatorio) => ConfigRelatorio) => setDocumento((d) => editarConfigDoBloco(d, idAtual, f));
  const setEixos = (eixos: DimKey[]) => editar((c) => ({ ...c, eixos }));
  const setMedidas = (medidas: MedidaKey[]) => editar((c) => ({ ...c, medidas }));
  const setPeriodo = (p: Partial<ConfigRelatorio["periodo"]>) => setDocumento((d) => aplicarPeriodo(d, idAtual, p));
  const setFiltros = (p: Partial<Record<keyof Filtros, Filtros[keyof Filtros] | undefined>>) => setDocumento((d) => aplicarFiltros(d, idAtual, p));
  const setGraficoOpcoes = (p: { grafico?: Partial<ConfigRelatorio["grafico"]>; opcoes?: Partial<ConfigRelatorio["opcoes"]> }) =>
    editar((c) => ({
      ...c,
      grafico: p.grafico ? { ...c.grafico, ...p.grafico } : c.grafico,
      opcoes: p.opcoes ? { ...c.opcoes, ...p.opcoes } : c.opcoes,
    }));
  const setEscopo = (e: EscopoFiltros) => {
    const novo = alternarHerdaFiltros(documento, idAtual, e === "documento");
    setDocumento(novo);
    focar(novo, idAtual);
  };

  /** Abrir (salvo OU pronto): o documento vira o estado do construtor e a tela vai para "Montar". */
  const abrir = (doc: DocumentoRelatorio, meta: RelatorioAberto) => {
    const novo = structuredClone(doc);
    novo.titulo = meta.nome || novo.titulo;
    epoca.current += 1;
    setDocumento(novo);
    focar(novo, novo.blocos[0].id);
    setAberto(meta);
    gerar.reset();
    setProgresso(null);
    setResultadosPorBloco(new Map()); // os resultados em tela eram de OUTRO documento
    setErro(null);
    setVisao("montar");
  };

  // O eixo Lançamento (semana) volta do motor com o NÚMERO: o rótulo vira o NOME do Cadastro › Atributos (só busca a lista se o resultado tem o eixo).
  const executar = async (cfg: ConfigRelatorio): Promise<ResultadoRelatorio> => {
    const dados = await executarRpc(cfg);
    if (!temEixoLancamento(dados)) return dados;
    const lista = await qc.fetchQuery({ queryKey: chaveLancamentoOpcoes(tenantId), queryFn: () => buscarLancamentoOpcoes(tenantId), staleTime: 60_000 });
    return aplicarNomesLancamento(dados, lista);
  };

  const gerar = useMutation({
    mutationFn: ({ plano, ep }: { plano: ItemPlano[]; ep: number }) =>
      executarPlano(plano, executar, {
        ativo: () => ep === epoca.current,
        onResultado: (id, r) => setResultadosPorBloco((m) => new Map(m).set(id, r)),
        onProgresso: (feitos, total) => setProgresso(ep === epoca.current ? { feitos, total } : null),
      }),
    onSuccess: (_r, { ep }) => { if (ep === epoca.current) setErro(null); },
    // Os blocos anteriores ao que falhou JÁ foram gravados (e o último resultado bom segue na tela); só avisa do erro.
    onError: (e, { plano, ep }) => {
      if (ep !== epoca.current) return;
      const t = e instanceof ErroDeBloco
        ? `${plano.length > 1 ? `Bloco ${e.indice + 1}: ` : ""}${textoErroGerar(e.causa)}`
        : textoErroGerar(e);
      setErro(t); toast.error(t);
    },
    onSettled: () => setProgresso(null),
  });

  /** `ids` = só esses blocos ("Gerar" do bloco em edição); sem `ids` = o documento todo, em sequência (1 chamada por bloco). */
  const gerarBlocos = (ids?: string[]) => {
    const v = validarPlano(planoDeGeracao(documento, ids), documento.blocos.length > 1);
    if (!v.ok) { setErro(v.erro); return; }
    setErro(null);
    gerar.mutate({ plano: v.plano, ep: epoca.current });
  };
  const aoGerar = () => gerarBlocos([idAtual]);
  const aoGerarTudo = () => gerarBlocos();

  const adicionar = () => {
    const r = anexarBloco(documento);
    if (!r) { toast.warning(`O relatório pode ter no máximo ${MAX_BLOCOS} blocos.`); return; }
    setDocumento(r.doc);
    focar(r.doc, r.id);
    setErro(null);
  };
  const duplicar = (id: string) => {
    const r = duplicarBloco(documento, id);
    if (!r) { toast.warning(`O relatório pode ter no máximo ${MAX_BLOCOS} blocos.`); return; }
    setDocumento(r.doc);
    focar(r.doc, r.id);
  };
  const remover = (id: string) => {
    const r = removerBloco(documento, id);
    if (!r) { toast.info("O relatório precisa de ao menos um bloco."); return; }
    setDocumento(r.doc);
    setResultadosPorBloco((m) => { const n = new Map(m); n.delete(id); return n; });
    if (id === idAtual) focar(r.doc, r.proximo);
  };

  const efetiva = configEfetiva(documento, blocoAtual);
  const gerando = gerar.isPending;
  const variosBlocos = documento.blocos.length > 1;
  const escopo: EscopoFiltros = blocoAtual.herdaFiltros ? "documento" : "bloco";

  const secoes: { id: string; titulo: string; conteudo: ReactNode }[] = [
    { id: "eixos", titulo: "Eixos (agrupar por)", conteudo: <EixosEditor value={blocoAtual.config.eixos} onChange={setEixos} /> },
    {
      id: "medidas", titulo: "Medidas (o que calcular)",
      conteudo: <MedidasEditor value={blocoAtual.config.medidas} onChange={setMedidas} incluirReprovados={efetiva.filtros.incluir_reprovados === true} />,
    },
    { id: "grafico", titulo: "Gráfico", conteudo: <GraficoSeletor config={blocoAtual.config} onChange={setGraficoOpcoes} /> },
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

  const rotuloGerar = gerando && progresso && progresso.total > 1 ? `Gerando ${Math.min(progresso.feitos + 1, progresso.total)}/${progresso.total}…` : gerando ? "Gerando…" : null;
  const btn = cn(isMobile && "min-h-11 w-full");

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
          // Excluiu o relatório aberto: o construtor segue com o documento, mas já não é "aquele relatório" (nem pronto de fábrica).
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

          {/* 2 painéis (lg+): "Montar um bloco" | botão central | "Documento". Abaixo de lg empilha: Montar → Adicionar → Documento. */}
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] lg:items-start">
            <Card aria-label="Montar um bloco">
              <CardHeader className="pb-3">
                <CardTitle className="text-base">Montar um bloco</CardTitle>
                <p className="text-sm font-medium">
                  Editando: <span className="text-primary">{rotuloDoBloco(documento, idAtual)}</span>
                </p>
              </CardHeader>
              <CardContent className="space-y-4">
                <BarraPeriodoFiltros config={alvoDeFiltros(documento, idAtual)} onPeriodo={setPeriodo} onFiltros={setFiltros} isMobile={isMobile} carregar={carga}
                  onCarregado={(id) => setCarga((c) => (c?.id === id ? null : c))} escopo={escopo} onEscopo={setEscopo} />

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
                  <div className="space-y-3">
                    {secoes.map((s) => (
                      <section key={s.id} className="space-y-2 rounded-md border p-3">
                        <h4 className="text-sm font-semibold">{s.titulo}</h4>
                        {s.conteudo}
                      </section>
                    ))}
                  </div>
                )}

                <div className={cn("flex flex-wrap items-center gap-3", isMobile && "flex-col items-stretch")}>
                  {/* Com 1 bloco só, "Gerar relatório" já é o relatório todo; com vários, o botão gera o bloco em edição e há o "todo" no painel do documento. */}
                  <Button type="button" variant="secondary" onClick={aoGerar} disabled={gerando} className={btn}>
                    {gerando ? <Loader2 className="animate-spin" /> : <Play />}
                    {rotuloGerar ?? (variosBlocos ? "Gerar este bloco" : "Gerar relatório")}
                  </Button>
                </div>
                {resultadosPorBloco.size === 0 && (
                  <p className="text-xs text-muted-foreground">Cada bloco vira um gráfico e uma tabela no relatório.</p>
                )}
              </CardContent>
            </Card>

            {/* Botão central: leva o que está montado para o documento (vertical no desktop; largura total entre os painéis no mobile). */}
            <div className="flex lg:min-h-full lg:w-40 lg:items-center lg:self-stretch">
              <Button type="button" onClick={adicionar} disabled={documento.blocos.length >= MAX_BLOCOS}
                className={cn("w-full max-lg:min-h-11 lg:h-auto lg:flex-col lg:whitespace-normal lg:px-3 lg:py-3 lg:text-center")}>
                <ListPlus /> Adicionar ao documento
                <ArrowRight className="max-lg:hidden" aria-hidden /><ArrowDown className="lg:hidden" aria-hidden />
              </Button>
            </div>

            <Card aria-label="Documento">
              <CardHeader className="pb-3">
                <CardTitle className="text-base">Documento <span className="font-normal text-muted-foreground">({documento.blocos.length}/{MAX_BLOCOS})</span></CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid gap-1.5">
                  <Label htmlFor="rel-doc-titulo" className="text-xs">Título do relatório (aparece na impressão)</Label>
                  <Input id="rel-doc-titulo" value={documento.titulo} maxLength={120} placeholder="Relatório" className="max-md:h-11"
                    onChange={(e) => setDocumento((d) => ({ ...d, titulo: e.target.value }))} />
                </div>
                {!variosBlocos && (
                  <p className="text-xs text-muted-foreground">Este relatório tem 1 bloco. Monte outro cruzamento e clique em Adicionar ao documento.</p>
                )}
                <BlocosDoDocumento
                  documento={documento} resultados={resultadosPorBloco} desatualizados={desatualizados}
                  onReordenar={(blocos) => setDocumento((d) => ({ ...d, blocos }))}
                  onEditar={(id) => focar(documento, id)}
                  onDuplicar={duplicar}
                  onRemover={remover}
                  onRenomear={(id, titulo) => setDocumento((d) => renomearBloco(d, id, titulo))}
                />
                <div className={cn("flex flex-wrap items-center gap-3", isMobile && "flex-col items-stretch")}>
                  {variosBlocos && (
                    <Button type="button" variant="outline" onClick={aoGerarTudo} disabled={gerando} className={btn}>
                      <PlayCircle /> Gerar relatório todo
                    </Button>
                  )}
                  <Button type="button" variant="outline" onClick={() => setSalvarAberto(true)} className={btn}>
                    <Save /> Salvar
                  </Button>
                  {/* Imprimir/Baixar operam sobre os blocos JÁ gerados, na ordem do documento (desabilitados enquanto não há). */}
                  <DocumentoAcoes documento={documento} resultados={resultadosPorBloco} isMobile={isMobile} />
                </div>
              </CardContent>
            </Card>
          </div>
          {erro && <p role="alert" className="text-sm text-destructive">{erro}</p>}

          {documento.blocos.some((b) => resultadosPorBloco.has(b.id)) && (
            <section className="space-y-6" aria-live="polite" aria-label="Resultado do relatório">
              {documento.blocos.map((b) => {
                const r = resultadosPorBloco.get(b.id);
                if (!r) return null;
                return (
                  <PreviaBloco key={b.id} titulo={rotuloDoBloco(documento, b.id)} mostrarTitulo={variosBlocos} resultado={r}
                    desatualizado={desatualizados.has(b.id)} isMobile={isMobile} />
                );
              })}
            </section>
          )}
        </>
      )}
      <SalvarRelatorioDialog
        open={salvarAberto} onOpenChange={setSalvarAberto} documento={documento}
        // Só o dono atualiza o próprio; pronto de fábrica / da loja → novo (nome sugerido = o do aberto).
        inicial={aberto ? { id: aberto.dono ? aberto.id : undefined, nome: aberto.nome, descricao: aberto.descricao, compartilhado: aberto.dono ? aberto.compartilhado : false } : undefined}
        onSalvo={(r) => {
          setAberto({ id: r.id, nome: r.nome, descricao: r.descricao, compartilhado: r.compartilhado, dono: true });
          setDocumento((d) => (d.titulo.trim() ? d : { ...d, titulo: r.nome }));
        }}
      />
    </div>
  );
}

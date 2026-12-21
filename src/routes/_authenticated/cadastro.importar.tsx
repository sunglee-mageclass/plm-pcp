// Importar Dados — importação em massa via planilha XLSX (multi-tipo).
// Fluxo: Baixar Modelo → subir 1 XLSX (com várias abas) + imagens soltas → parse de TODAS as
// abas presentes → lookups → agregar por tipo → ÁREA DE ANÁLISE em ABAS (uma por tipo) →
// match visual de foto → Confirmar (grava TODOS os tipos, dependências primeiro) → relatório
// consolidado. Nada grava até Confirmar. Arquitetura genérica: itera DESCRIPTORS.

import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Download, Upload, FileSpreadsheet, Loader2, CheckCircle2, XCircle, ArrowLeft, Images } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { mensagemErro } from "@/lib/erro-mensagem";
import { RequirePermission, useReadOnly } from "@/components/RequirePermission";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PageActionBar } from "@/components/shared/PageActionBar";
import { AbaAnalise, contarPendencias } from "@/components/importar/AbaAnalise";
import { RelatorioImportacao } from "@/components/importar/RelatorioImportacao";
import { ImportarFotosPorCor } from "@/components/importar/fotos-cor/ImportarFotosPorCor";
import { TEXTO_ABA_FOTOS_POR_COR } from "@/lib/import/fotos-cor/textos";
import { rotuloDoAlvo } from "@/lib/import/identificacao-ui";
import { alvosDeFoto, casarFotos } from "@/lib/import/foto-match";
import { DESCRIPTORS } from "@/lib/import/registry";
import {
  descritoresDaLoja,
  entidadeOferecida,
  moduloQueFalta,
  podeImportarFotosCor,
} from "@/lib/import/oferta";
import { useStoreTimezone } from "@/hooks/useStoreTimezone";
import { useTenantModules } from "@/hooks/useTenantModules";
import { useAuth } from "@/hooks/useAuth";
import { lerWorkbook } from "@/lib/import/parse";
import { AVISO_PLANILHA_EXPORT, lerPlanilha, linhasDoDescritor } from "@/lib/import/leitura-planilha";
import { carregarLookups, carregarOpcoes, type OpcoesLookup } from "@/lib/import/lookup";
import { agregar, type AgregadoResult } from "@/lib/import/aggregate";
import { baixarTemplate, baixarAbasXlsx, nomeArquivoTemplate } from "@/lib/import/template";
import { montarPlanilhaFora, nomeArquivoFora, type EntradaTipoIgnorado } from "@/lib/import/fora";
import { importar, type FotosConfirmadas } from "@/lib/import/engine";
import type { EntidadeAgregada, ImportReport, ImportReportItem } from "@/lib/import/types";

export const Route = createFileRoute("/_authenticated/cadastro/importar")({
  component: () => (
    <RequirePermission page="importar">
      <ImportarDadosPage />
    </RequirePermission>
  ),
});

type Fase = "vazio" | "analisando" | "analisado" | "importando" | "concluido";

// Estado de UM tipo (aba) após analisar a planilha. As fotos são globais (arquivos soltos);
// aqui guardamos só o que é por-tipo: o agregado (cada entidade com sua `decisao`, inclusive "Não importar"),
// as opções de dropdown e as trocas manuais de foto daquele tipo.
type EstadoTipo = {
  entidade: string;
  agregado: AgregadoResult;
  opcoes: OpcoesLookup;
  fotosManuais: Map<string, File>;
};

// A planilha (XLSX) + imagens soltas. O título da página e as abas ficam em `ImportarDadosPage`; `onOcupado` avisa que há
// trabalho em andamento (análise, importação) — as abas ficam desabilitadas até acabar.
function ImportarPlanilha({ onOcupado }: { onOcupado?: (ocupado: boolean) => void }) {
  const readOnly = useReadOnly();
  const qc = useQueryClient();
  const fuso = useStoreTimezone();
  // [modularidade F2, F4e] só oferece o que a loja tem: Modelo = Criação; Produto = Produto Acabado OU Importado.
  const { modules } = useTenantModules();
  const { criacao, produto_acabado, produto_importado } = modules;
  const descritores = useMemo(
    () => descritoresDaLoja(DESCRIPTORS, { criacao, produto_acabado, produto_importado }),
    [criacao, produto_acabado, produto_importado],
  );
  // Descritor COMO A LOJA O VÊ (Produto: `tipo` só com os módulos que ela tem — Ruling R9). Usado em parse, resolve, revalidar,
  // template e rótulos; o `rpc` é o mesmo.
  const descDaLoja = useCallback((entidade: string) => descritores.find((d) => d.entidade === entidade), [descritores]);
  const [fase, setFase] = useState<Fase>("vazio");
  // resultado por tipo, na ordem de DESCRIPTORS (só os tipos presentes no arquivo).
  const [porTipo, setPorTipo] = useState<Record<string, EstadoTipo>>({});
  const [abaAtiva, setAbaAtiva] = useState<string>("");
  const [fotos, setFotos] = useState<File[]>([]);
  const [relatorios, setRelatorios] = useState<ImportReport[] | null>(null);
  // abas com dados de um tipo que a loja NÃO tem (módulo desligado): ficam de fora, mas as linhas entram na planilha dos itens
  // não importados ("Módulo desligado na loja").
  const [tiposIgnorados, setTiposIgnorados] = useState<EntradaTipoIgnorado[]>([]);
  const [progresso, setProgresso] = useState<{ entidade: string; feito: number; total: number } | null>(null);
  // planilha baixada do Exportar (Fase B): aviso discreto + avisos do adaptador (internos ignorados, colunas desconhecidas…)
  const [avisosExport, setAvisosExport] = useState<string[] | null>(null);

  const xlsxRef = useRef<HTMLInputElement>(null);
  const imgRef = useRef<HTMLInputElement>(null);

  // Há trabalho em andamento (analisando, análise aberta, importando)? A página desabilita as abas enquanto sim; ao desmontar, libera.
  useEffect(() => {
    onOcupado?.(fase === "analisando" || fase === "analisado" || fase === "importando");
  }, [fase, onOcupado]);
  useEffect(() => () => onOcupado?.(false), [onOcupado]);

  // tipos analisados, na ordem canônica de DESCRIPTORS (dependências primeiro: tecido→aviamento→insumo).
  const tiposAtivos = useMemo(
    () => descritores.map((d) => d.entidade).filter((e) => porTipo[e]),
    [descritores, porTipo],
  );

  const resetar = () => {
    setFase("vazio");
    setPorTipo({});
    setAbaAtiva("");
    setFotos([]);
    setRelatorios(null);
    setTiposIgnorados([]);
    setAvisosExport(null);
    setProgresso(null);
    if (xlsxRef.current) xlsxRef.current.value = "";
    if (imgRef.current) imgRef.current.value = "";
  };

  const onBaixarModelo = () => {
    try {
      baixarTemplate(descritores, nomeArquivoTemplate(new Date(), fuso));
      toast.success("Modelo baixado.");
    } catch (e) {
      toast.error(mensagemErro(e, "Erro ao gerar o modelo."));
    }
  };

  const onImagens = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    setFotos(files);
  };

  // Sobe UM arquivo e analisa TODAS as abas presentes (uma por tipo). Cada aba com linhas vira
  // uma entrada em `porTipo`; abas ausentes/vazias são ignoradas (aviso ao final).
  const onXlsx = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFase("analisando");
    try {
      const buf = await file.arrayBuffer();
      const wb = lerWorkbook(buf);
      // Fase B: planilha do Exportar (abas SKU/Até cor) × template (Produto/Modelo/…). Export = só produtos, via adaptador.
      const leitura = lerPlanilha(wb);

      const novos: Record<string, EstadoTipo> = {};
      const semLinhas: string[] = []; // abas presentes mas vazias (só exemplos/em branco)
      const foraDaLoja: string[] = []; // abas com dados de um tipo que a loja não tem (módulo desligado) — não entram
      const ignorados: EntradaTipoIgnorado[] = []; // as mesmas, com as linhas cruas (p/ a planilha dos itens de fora)
      for (const base of DESCRIPTORS) {
        const oferecida = entidadeOferecida(base.entidade, modules);
        const desc = oferecida ? descDaLoja(base.entidade)! : base;
        const parsed = linhasDoDescritor(leitura, wb, desc);
        if (!oferecida) {
          if (parsed.encontrada && parsed.linhas.length > 0) {
            foraDaLoja.push(`${desc.label} (precisa do módulo ${moduloQueFalta(desc.entidade)})`);
            ignorados.push({ descritor: desc, linhas: parsed.linhas });
          }
          continue;
        }
        if (!parsed.encontrada || parsed.linhas.length === 0) {
          if (parsed.encontrada) semLinhas.push(desc.label);
          continue;
        }
        // lookups da loja (tenant-scoped por RLS): maps p/ casar + opções p/ os dropdowns.
        const [maps, opts] = await Promise.all([
          carregarLookups(supabase, desc.lookups),
          carregarOpcoes(supabase, desc.lookups),
        ]);
        const ag = agregar(desc, parsed.linhas, maps);
        // upsert incremental: confronta com o banco e marca o estado de cada entidade.
        if (desc.analisarBanco) await desc.analisarBanco(supabase, ag.entidades);
        novos[desc.entidade] = { entidade: desc.entidade, agregado: ag, opcoes: opts, fotosManuais: new Map() };
      }

      const tipos = Object.keys(novos);
      if (tipos.length === 0) {
        toast.error(leitura.formato === "export"
          ? `Nenhum produto a atualizar na planilha do Exportar.${leitura.adaptacao?.avisos.length ? ` ${leitura.adaptacao.avisos.join(" ")}` : ""}`
          : "Nenhuma aba com dados encontrada. Baixe o modelo, preencha e importe.");
        if (foraDaLoja.length > 0) toast.info(`Aba ignorada — módulo não ligado nesta loja: ${foraDaLoja.join("; ")}.`);
        setFase("vazio");
        return;
      }
      setPorTipo(novos);
      setAvisosExport(leitura.formato === "export" ? (leitura.adaptacao?.avisos ?? []) : null);
      setTiposIgnorados(ignorados);
      setAbaAtiva(descritores.find((d) => novos[d.entidade])?.entidade ?? tipos[0]);
      setRelatorios(null);
      setFase("analisado");
      if (semLinhas.length > 0) toast.info(`Sem dados (ignorada): ${semLinhas.join(", ")}.`);
      if (foraDaLoja.length > 0) toast.info(`Aba ignorada — módulo não ligado nesta loja: ${foraDaLoja.join("; ")}.`);
    } catch (err) {
      toast.error(mensagemErro(err, "Erro ao analisar a planilha."));
      setFase("vazio");
    }
  };

  // Fotos finais p/ o engine, POR TIPO: auto-match (por nome do arquivo) + trocas manuais.
  // O engine casa cada foto por `chaveFotoVariante`; construímos o mapa do tipo `entidade`.
  const fotosParaEngine = useCallback((entidade: string): FotosConfirmadas => {
    const out = new Map<string, File>();
    const est = porTipo[entidade];
    const desc = descDaLoja(entidade);
    if (!est || !desc) return out;
    const alvos = alvosDeFoto(desc, est.agregado.entidades);
    const fileByName = new Map(fotos.map((f) => [f.name, f]));
    const { matches } = casarFotos(alvos.map((a) => ({ chave: a.chave, rotulo: a.rotulo })), fotos.map((f) => f.name));
    for (const a of alvos) {
      const manual = est.fotosManuais.get(a.chave);
      const auto = fileByName.get(matches.find((x) => x.chave === a.chave)?.principal?.arquivo ?? "");
      const file = manual ?? auto;
      if (file) out.set(a.chave, file);
    }
    return out;
  }, [porTipo, fotos, descDaLoja]);

  // Mutações locais SEMPRE por tipo (a aba onde a mudança aconteceu).
  const onTrocarFoto = useCallback((entidade: string, chaveAlvo: string, file: File | null) => {
    setPorTipo((prev) => {
      const est = prev[entidade]; if (!est) return prev;
      const n = new Map(est.fotosManuais); if (file) n.set(chaveAlvo, file); else n.delete(chaveAlvo);
      return { ...prev, [entidade]: { ...est, fotosManuais: n } };
    });
  }, []);

  // Patch de UMA entidade (dropdown corrigido, cor trocada, decisão escolhida, etc.). Recomputa os
  // `problemas` da linha (revalidar) — senão um erro do resolve inicial persistiria e a linha
  // corrigida seria pulada em silêncio (achado da revisão).
  const onPatch = useCallback((entidade: string, chave: string, patch: Partial<EntidadeAgregada>) => {
    const desc = descDaLoja(entidade);
    setPorTipo((prev) => {
      const est = prev[entidade]; if (!est) return prev;
      return {
        ...prev,
        [entidade]: {
          ...est,
          agregado: {
            ...est.agregado,
            entidades: est.agregado.entidades.map((e) => {
              if (e.chave !== chave) return e;
              const merged = { ...e, ...patch };
              return desc?.revalidar ? { ...merged, problemas: desc.revalidar(merged) } : merged;
            }),
          },
        },
      };
    });
  }, [descDaLoja]);

  // v1: cadastrar-novo abre a tela de cadastro correspondente numa nova aba (o dono cadastra e
  // reimporta ou troca no dropdown). Refino futuro: dialog inline.
  const onCadastrar = useCallback((tipo: "fornecedor" | "cor" | "categoria" | "apelido", nome: string) => {
    const url = tipo === "fornecedor" ? "/cadastro/servico" : "/cadastro/atributos";
    toast.info(`Cadastre "${nome}" em ${tipo === "fornecedor" ? "Fornecedores" : "Atributos"} e selecione no campo.`);
    window.open(url, "_blank");
  }, []);

  // Pendências e "a importar" somam TODAS as abas (a confirmação grava tudo). "Não importar" (`decisao: pular`) tira a
  // entidade das pendências e do "a importar", mas ela continua indo ao motor, que a lista no relatório como não importada.
  const pendenciasPorTipo = useMemo(() => {
    const out: Record<string, number> = {};
    for (const t of tiposAtivos) out[t] = contarPendencias(porTipo[t].agregado.entidades as EntidadeAgregada[]);
    return out;
  }, [tiposAtivos, porTipo]);
  const pendenciasTotal = useMemo(() => Object.values(pendenciasPorTipo).reduce((a, b) => a + b, 0), [pendenciasPorTipo]);
  const aImportarTotal = useMemo(
    () => tiposAtivos.reduce((acc, t) => acc + porTipo[t].agregado.entidades.filter((e) => (e as EntidadeAgregada).decisao?.tipo !== "pular").length, 0),
    [tiposAtivos, porTipo],
  );
  const naoImportarTotal = useMemo(
    () => tiposAtivos.reduce((acc, t) => acc + porTipo[t].agregado.entidades.filter((e) => (e as EntidadeAgregada).decisao?.tipo === "pular").length, 0),
    [tiposAtivos, porTipo],
  );

  // Item do cadastro usado ao complementar ("Rótulo (detalhe)"), p/ o relatório: sai dos itens citados da identificação.
  const rotuloAlvoRelatorio = useCallback((entidade: string) => (it: ImportReportItem, alvoId: string) => {
    const ent = porTipo[entidade]?.agregado.entidades.find((e) => e.chave === it.chave) as EntidadeAgregada | undefined;
    return rotuloDoAlvo(ent, alvoId);
  }, [porTipo]);
  const nomeVarianteRelatorio = useCallback((entidade: string) => (it: ImportReportItem, i: number) => {
    const ent = porTipo[entidade]?.agregado.entidades.find((e) => e.chave === it.chave);
    const v = ent?.variantes[i] as Record<string, unknown> | undefined;
    const nome = [v?._corNome, v?._apelidoNome].map((x) => String(x ?? "").trim()).filter(Boolean).join(" · ");
    return nome || undefined;
  }, [porTipo]);

  // Planilha dos itens que ficaram de fora (não importados, recusados, cores recusadas, módulo desligado): montada a partir da
  // análise (com as edições inline) + o resultado do motor. `total` = nº de itens de fora (0 = sem botão).
  const planilhaFora = useMemo(() => {
    if (fase !== "concluido" || !relatorios) return null;
    return montarPlanilhaFora({
      porTipo: tiposAtivos.flatMap((t) => {
        const desc = descDaLoja(t);
        const rep = relatorios.find((r) => r.entidade === t);
        const est = porTipo[t];
        if (!desc || !rep || !est) return [];
        return [{ tipo: t, descritor: desc, entidades: est.agregado.entidades as EntidadeAgregada[], opcoes: est.opcoes, resultado: rep.itens }];
      }),
      tiposIgnorados,
    });
  }, [fase, relatorios, tiposAtivos, porTipo, tiposIgnorados, descDaLoja]);

  const onBaixarFora = () => {
    if (!planilhaFora || planilhaFora.total === 0) return;
    try {
      baixarAbasXlsx(planilhaFora.abas, nomeArquivoFora(new Date(), fuso));
      toast.success("Planilha baixada. Corrija e importe de novo.");
    } catch (e) {
      toast.error(mensagemErro(e, "Erro ao gerar a planilha."));
    }
  };

  // Confirmar = grava TODOS os tipos, na ordem de DESCRIPTORS (dependências primeiro).
  const onConfirmar = async () => {
    if (tiposAtivos.length === 0) return;
    setFase("importando");
    const reps: ImportReport[] = [];
    try {
      for (const entidade of tiposAtivos) {
        const desc = descDaLoja(entidade)!;
        const est = porTipo[entidade];
        // TODAS vão ao motor: o que a pessoa marcou "Não importar" (ou deixou pendente) sai dele como "pulado", com o motivo.
        const aGravar = est.agregado.entidades as EntidadeAgregada[];
        setProgresso({ entidade: desc.label, feito: 0, total: aGravar.length });
        const rep = await importar(
          supabase,
          desc,
          aGravar,
          fotosParaEngine(entidade),
          (feito, total) => setProgresso({ entidade: desc.label, feito, total }),
        );
        reps.push(rep);
      }
      setRelatorios(reps);
      setFase("concluido");
      // invalida as listas que cada tipo alimenta.
      if (porTipo["tecido"]) qc.invalidateQueries({ queryKey: ["artigos"] });
      const tot = reps.reduce((a, r) => ({
        criados: a.criados + r.criados, complementados: a.complementados + r.complementados,
        soFoto: a.soFoto + r.soFoto, pulados: a.pulados + r.pulados, erros: a.erros + r.erros,
      }), { criados: 0, complementados: 0, soFoto: 0, pulados: 0, erros: 0 });
      const resumoTxt = `${tot.criados} criado(s), ${tot.complementados} complementado(s), ${tot.soFoto} c/ foto`;
      const deFora = [tot.pulados > 0 && `${tot.pulados} não importado(s)`, tot.erros > 0 && `${tot.erros} recusado(s)`].filter(Boolean).join(", ");
      if (!deFora) toast.success(resumoTxt + ".");
      else toast.warning(`${resumoTxt}, ${deFora}.`);
    } catch (err) {
      toast.error(mensagemErro(err, "Erro na importação."));
      setFase("analisado");
    }
  };

  return (
    <>
      <div className="flex flex-wrap items-end gap-3 mb-6">
        <Button variant="outline" onClick={onBaixarModelo}>
          <Download className="h-4 w-4 mr-2" /> Baixar Modelo
        </Button>
        <input ref={xlsxRef} type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={onXlsx} />
        <Button onClick={() => xlsxRef.current?.click()} disabled={readOnly || fase === "analisando" || fase === "importando"}>
          <Upload className="h-4 w-4 mr-2" /> Importar planilha
        </Button>
        <input ref={imgRef} type="file" accept="image/*" multiple className="hidden" onChange={onImagens} />
        <Button variant="outline" onClick={() => imgRef.current?.click()} disabled={readOnly}>
          <Images className="h-4 w-4 mr-2" /> Selecionar imagens {fotos.length > 0 ? `(${fotos.length})` : ""}
        </Button>
      </div>

      {/* Área de ANÁLISE */}
      <Card className="p-5 min-h-[300px]">
        {fase === "vazio" && (
          <div className="grid place-items-center h-64 text-center text-muted-foreground">
            <div>
              <FileSpreadsheet className="h-10 w-10 mx-auto mb-3 opacity-40" />
              <p className="font-medium">Baixe o modelo, preencha as abas e importe a planilha.</p>
              <p className="text-sm">Todas as abas com dados (Tecido, Aviamento, Insumo…) são importadas de uma vez.</p>
              <p className="text-sm">Selecione também as imagens (arquivos soltos nomeados pelo nome do produto).</p>
            </div>
          </div>
        )}

        {fase === "analisando" && (
          <div className="grid place-items-center h-64 text-muted-foreground">
            <div className="flex items-center gap-2"><Loader2 className="h-5 w-5 animate-spin" /> Analisando a planilha…</div>
          </div>
        )}

        {(fase === "analisado" || fase === "importando") && tiposAtivos.length > 0 && (
          <>
            {avisosExport && (
              <div className="mb-3 rounded-md border bg-muted/40 px-3 py-2 text-xs text-muted-foreground" data-testid="aviso-planilha-export">
                <p className="font-medium text-foreground">{AVISO_PLANILHA_EXPORT}</p>
                {avisosExport.map((a, i) => <p key={i}>{a}</p>)}
              </div>
            )}
            <Tabs value={abaAtiva} onValueChange={setAbaAtiva}>
            <TabsList>
              {tiposAtivos.map((t) => {
                const desc = descDaLoja(t)!;
                const n = porTipo[t].agregado.entidades.length;
                const pend = pendenciasPorTipo[t] ?? 0;
                return (
                  <TabsTrigger key={t} value={t} className="gap-1.5">
                    {desc.label} <span className="text-muted-foreground">({n})</span>
                    {pend > 0 && <Badge variant="destructive" className="h-4 px-1.5 text-[10px]">{pend}</Badge>}
                  </TabsTrigger>
                );
              })}
            </TabsList>

            {tiposAtivos.map((t) => {
              const est = porTipo[t];
              const desc = descDaLoja(t)!;
              return (
                <TabsContent key={t} value={t} className="mt-4">
                  <AbaAnalise
                    descriptor={desc}
                    entidades={est.agregado.entidades as EntidadeAgregada[]}
                    opcoes={est.opcoes}
                    fotos={fotos}
                    onPatch={(chave, patch) => onPatch(t, chave, patch)}
                    onCadastrar={onCadastrar}
                    fotosManuais={est.fotosManuais}
                    onTrocarFoto={(chaveAlvo, file) => onTrocarFoto(t, chaveAlvo, file)}
                  />
                </TabsContent>
              );
            })}

            {fase === "importando" && progresso && (
              <div className="flex items-center gap-2 text-sm text-muted-foreground mt-4">
                <Loader2 className="h-4 w-4 animate-spin" /> Importando {progresso.entidade}… {progresso.feito}/{progresso.total}
              </div>
            )}
            </Tabs>
          </>
        )}

        {fase === "concluido" && relatorios && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="font-semibold">Resultado</h3>
              {planilhaFora && planilhaFora.total > 0 && (
                <Button variant="outline" onClick={onBaixarFora}>
                  <Download className="h-4 w-4 mr-2" /> Baixar itens não importados ({planilhaFora.total})
                </Button>
              )}
            </div>
            {relatorios.map((relatorio) => {
              const desc = descDaLoja(relatorio.entidade);
              return (
                <div key={relatorio.entidade} className="space-y-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-medium">{desc?.label ?? relatorio.entidade}</span>
                    {relatorio.criados > 0 && <Badge className="bg-emerald-600"><CheckCircle2 className="h-3.5 w-3.5 mr-1" />{relatorio.criados} criado(s)</Badge>}
                    {relatorio.complementados > 0 && <Badge variant="outline" className="text-emerald-600 border-emerald-300">{relatorio.complementados} complementado(s)</Badge>}
                    {relatorio.soFoto > 0 && <Badge variant="outline" className="text-sky-600 border-sky-300">{relatorio.soFoto} foto(s) adicionada(s)</Badge>}
                    {relatorio.inalterados > 0 && <Badge variant="outline">{relatorio.inalterados} sem mudança</Badge>}
                    {relatorio.pulados > 0 && <Badge variant="outline" className="text-amber-600 border-amber-300">{relatorio.pulados} não importado(s)</Badge>}
                    {relatorio.erros > 0 && <Badge variant="destructive"><XCircle className="h-3.5 w-3.5 mr-1" />{relatorio.erros} recusado(s)</Badge>}
                  </div>
                  <RelatorioImportacao
                    itens={relatorio.itens}
                    rotuloAlvo={rotuloAlvoRelatorio(relatorio.entidade)}
                    nomeVariante={nomeVarianteRelatorio(relatorio.entidade)}
                  />
                </div>
              );
            })}
          </div>
        )}
      </Card>

      <PageActionBar>
        <Button variant="ghost" onClick={resetar}><ArrowLeft className="h-4 w-4 mr-2" /> Recomeçar</Button>
        {fase === "analisado" && tiposAtivos.length > 0 && (
          <span className="text-sm text-muted-foreground">
            {aImportarTotal} a importar
            {naoImportarTotal > 0 && ` · ${naoImportarTotal} não importar`}
            {pendenciasTotal > 0 && ` · ${pendenciasTotal} pendência(s)`}
          </span>
        )}
        {fase === "analisado" && (
          <Button
            className="ml-auto"
            onClick={onConfirmar}
            disabled={readOnly || pendenciasTotal > 0}
            title={
              pendenciasTotal > 0
                ? "Resolva as pendências em todas as abas (escolha uma decisão nos conflitos e duplicados, corrija os campos em vermelho ou marque Não importar) para confirmar"
                : aImportarTotal === 0
                  ? "Nada será gravado: tudo está como Não importar. Confirme para ver o resultado e baixar a planilha desses itens."
                  : undefined
            }
          >
            <CheckCircle2 className="h-4 w-4 mr-2" /> Confirmar importação
          </Button>
        )}
        {fase === "importando" && (
          <Button className="ml-auto" disabled><Loader2 className="h-4 w-4 mr-2 animate-spin" /> Importando…</Button>
        )}
      </PageActionBar>
    </>
  );
}

type AbaImportar = "planilha" | "fotos";

// Página: título e abas "Planilha | Fotos por cor". A aba de fotos só existe para quem pode gravar foto de cor (Criação ligada,
// editar Importar e editar o Planejamento ou o Desenvolvimento). Monta só a aba ativa (cada uma tem a própria barra de ações).
function ImportarDadosPage() {
  const { canEdit } = useAuth();
  const { modules } = useTenantModules();
  const ofereceFotos = podeImportarFotosCor({
    criacao: !!modules.criacao,
    editarImportar: canEdit("importar"),
    editarPlanejamento: canEdit("criacao_planejamento"),
    editarDesenvolvimento: canEdit("criacao_desenvolvimento"),
  });
  const [aba, setAba] = useState<AbaImportar>("planilha");
  // A aba ativa tem trabalho em andamento: as duas abas ficam desabilitadas (trocar perderia a análise ou a prévia).
  const [ocupado, setOcupado] = useState(false);
  const abaAtiva: AbaImportar = ofereceFotos ? aba : "planilha";

  return (
    <div className="container mx-auto p-4 pb-28 max-w-5xl">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between mb-6">
        <div className="flex items-start gap-3">
          <Upload className="h-7 w-7 text-primary mt-0.5 shrink-0" />
          <div>
            <h1 className="font-display text-xl font-semibold tracking-tight">Importar Dados</h1>
            <p className="text-sm text-muted-foreground">
              Importe planilhas e imagens em massa — vários tipos de uma vez.
            </p>
          </div>
        </div>
        {ofereceFotos && (
          <Tabs value={abaAtiva} onValueChange={(v) => setAba(v as AbaImportar)}>
            <TabsList>
              <TabsTrigger value="planilha" disabled={ocupado}>
                Planilha
              </TabsTrigger>
              <TabsTrigger value="fotos" disabled={ocupado}>
                {TEXTO_ABA_FOTOS_POR_COR}
              </TabsTrigger>
            </TabsList>
          </Tabs>
        )}
      </header>

      {abaAtiva === "planilha" ? (
        <ImportarPlanilha onOcupado={setOcupado} />
      ) : (
        <ImportarFotosPorCor onOcupado={setOcupado} />
      )}
    </div>
  );
}

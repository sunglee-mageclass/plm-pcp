// Leituras da Auditoria global para a tela: lista (cursor opaco, página a página), pessoas do filtro, falhas do registro (só super admin), lojas (só super admin),
// nomes por trás dos UUIDs e o Excel. Tudo passa pelas 3 RPCs (`auditoria_listar`, `auditoria_pessoas`, `auditoria_falhas_listar`) e pelo leitor tolerante de `@/lib/auditoria/leitor`:
// NUNCA lê `audit_log` direto, e erro (do banco OU de resposta torta) SOBE — nunca vira lista vazia. O cursor volta ao banco exatamente como chegou.
import { useCallback, useMemo, useState } from "react";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { toast } from "sonner";

import { supabase } from "@/integrations/supabase/client";
import { fmtDataHoraFuso } from "@/lib/audit-legivel";
import { mensagemErro } from "@/lib/erro-mensagem";
import {
  baixarAuditoriaXlsx, avisosDaExportacao, coletarParaExportar, descreverFiltros, GRUPOS_POR_PAGINA_EXPORTAR, linhasDoExcel, resumoDoExcel,
  type AvisosDaExportacao,
} from "@/lib/auditoria/exportar";
import { periodoPredefinido, type FiltrosAuditoriaRpc, type FiltrosTela } from "@/lib/auditoria/filtros";
import {
  ehRespostaAuditoriaInvalida, lerFalhas, lerListar, lerPessoas,
  type CursorAuditoria, type FalhasAuditoria, type LinhaAuditoria, type PaginaAuditoria, type PessoasAuditoria,
} from "@/lib/auditoria/leitor";
import { emBlocos, paresDeReferencia, type ParReferencia } from "@/lib/auditoria/referencias";

/** Quantos grupos a tela pede por página. */
export const GRUPOS_POR_PAGINA = 50;
/** Quantas falhas do registro a tela pede de uma vez. */
const FALHAS_POR_CHAMADA = 50;
const CINCO_MINUTOS = 5 * 60 * 1000;

/** As RPCs da Auditoria ainda não estão nos tipos gerados do Supabase: chamada por nome, com o erro SEMPRE lançado. */
async function chamar(nome: string, args: Record<string, unknown>): Promise<unknown> {
  const { data, error } = await supabase.rpc(nome as any, args as any);
  if (error) throw error;
  return data;
}

/** O texto de um erro para a tela: a resposta torta tem texto próprio; o resto passa pelo tradutor de erros do sistema. */
export function textoDoErro(e: unknown, padrao: string): string {
  return ehRespostaAuditoriaInvalida(e) ? e.message : mensagemErro(e, padrao);
}

/** O banco recusou por falta de permissão (42501): não adianta "Tentar de novo". */
export function ehSemPermissao(e: unknown): boolean {
  return typeof e === "object" && e !== null && (e as { code?: unknown }).code === "42501";
}

// ── lista ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────

export function useAuditoriaLista(p: { filtros: FiltrosAuditoriaRpc; habilitado: boolean; lojaAtiva: string }) {
  return useInfiniteQuery({
    // a loja ativa entra na chave: trocar de loja nunca mostra a lista da anterior
    queryKey: ["auditoria", "lista", p.lojaAtiva, p.filtros],
    enabled: p.habilitado,
    initialPageParam: null as CursorAuditoria | null,
    queryFn: async ({ pageParam }): Promise<PaginaAuditoria> =>
      lerListar(await chamar("auditoria_listar", { _filtros: p.filtros, _cursor: pageParam, _limite: GRUPOS_POR_PAGINA })),
    // o cursor é opaco: vai de volta tal e qual (nenhuma chave lida, copiada à mão ou descartada). `null` = acabou.
    getNextPageParam: (ultima) => ultima.proximoCursor,
    refetchOnWindowFocus: false,
  });
}

// ── pessoas do filtro, falhas e lojas ───────────────────────────────────────────────────────────────────────────────────────────────────────────

export function useAuditoriaPessoas(p: { tenantFiltro: string | null; lojaAtiva: string; habilitado: boolean }) {
  return useQuery<PessoasAuditoria>({
    queryKey: ["auditoria", "pessoas", p.lojaAtiva, p.tenantFiltro],
    enabled: p.habilitado,
    staleTime: 60 * 1000,
    refetchOnWindowFocus: false,
    queryFn: async () => lerPessoas(await chamar("auditoria_pessoas", { _tenant_id: p.tenantFiltro })),
  });
}

/** Só o super admin chama (`habilitado` falso para todo o resto: a RPC nem é chamada). */
export function useAuditoriaFalhas(p: { tenantFiltro: string | null; lojaAtiva: string; habilitado: boolean }) {
  return useQuery<FalhasAuditoria>({
    queryKey: ["auditoria", "falhas", p.lojaAtiva, p.tenantFiltro],
    enabled: p.habilitado,
    staleTime: 60 * 1000,
    refetchOnWindowFocus: false,
    queryFn: async () => lerFalhas(await chamar("auditoria_falhas_listar", { _limite: FALHAS_POR_CHAMADA, _tenant_id: p.tenantFiltro })),
  });
}

export interface LojaDoFiltro {
  id: string;
  nome: string;
}

/** As lojas para o filtro "Loja" (só o super admin as vê). */
export function useAuditoriaLojas(habilitado: boolean) {
  return useQuery<LojaDoFiltro[]>({
    queryKey: ["auditoria", "lojas"],
    enabled: habilitado,
    staleTime: CINCO_MINUTOS,
    refetchOnWindowFocus: false,
    queryFn: async () => {
      const { data, error } = await supabase.from("tenants").select("id, nome").order("nome");
      if (error) throw error;
      return (data ?? []) as LojaDoFiltro[];
    },
  });
}

// ── nomes por trás dos UUIDs ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────

/** UUID → nome (RPC `audit_resolver_referencias`), em blocos. Falha de qualquer bloco SOBE: "(removido)" nunca é mostrado como fato quando a busca do nome falhou. */
export async function resolverNomes(pares: readonly ParReferencia[]): Promise<Record<string, string>> {
  const nomes: Record<string, string> = {};
  for (const bloco of emBlocos(pares)) {
    const dados = await chamar("audit_resolver_referencias", { _pares: bloco });
    if (dados === null || dados === undefined) continue;
    if (typeof dados !== "object" || Array.isArray(dados)) throw new Error("A busca dos nomes devolveu uma resposta que o sistema não entendeu.");
    Object.assign(nomes, dados);
  }
  return nomes;
}

export function useNomesDasLinhas(linhas: readonly LinhaAuditoria[]) {
  const pares = useMemo(() => paresDeReferencia(linhas), [linhas]);
  const chave = useMemo(() => pares.map((x) => `${x.campo}|${x.id}`).join(","), [pares]);
  const q = useQuery<Record<string, string>>({
    queryKey: ["auditoria", "nomes", chave],
    enabled: pares.length > 0,
    staleTime: CINCO_MINUTOS,
    refetchOnWindowFocus: false,
    queryFn: () => resolverNomes(pares),
  });
  return {
    nomes: q.data ?? {},
    /** há nomes a buscar e ainda não chegaram */
    carregando: pares.length > 0 && q.data === undefined && !q.isError,
    erro: q.isError,
    tentarDeNovo: () => void q.refetch(),
  };
}

// ── Excel ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────

export interface ResultadoExportacao {
  arquivo: string;
  linhas: number;
  avisos: AvisosDaExportacao;
}

export function useExportarAuditoria(p: {
  filtros: FiltrosAuditoriaRpc;
  filtrosTela: FiltrosTela;
  fuso: string;
  nomePessoa: (id: string) => string | null;
  nomeLoja: (id: string) => string | null;
}) {
  const [gerando, setGerando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [resultado, setResultado] = useState<ResultadoExportacao | null>(null);
  const { filtros, filtrosTela, fuso, nomePessoa, nomeLoja } = p;

  const exportar = useCallback(async () => {
    if (gerando) return;
    setGerando(true);
    setErro(null);
    setResultado(null);
    try {
      const coleta = await coletarParaExportar(async (cursor) =>
        lerListar(await chamar("auditoria_listar", { _filtros: filtros, _cursor: cursor, _limite: GRUPOS_POR_PAGINA_EXPORTAR })),
      );
      // os nomes (cor, fornecedor, pessoa…) vêm do banco; se não vierem, o arquivo NÃO é entregue (nunca "(removido)" por falha da busca)
      const nomes = await resolverNomes(paresDeReferencia(coleta.grupos.flatMap((g) => g.linhas)));
      const linhas = linhasDoExcel(coleta.grupos, { nomes, fuso });
      const resumo = resumoDoExcel({
        coleta,
        filtros: descreverFiltros(filtrosTela, { pessoa: nomePessoa, loja: nomeLoja }),
        geradoEm: fmtDataHoraFuso(new Date().toISOString(), fuso),
      });
      const arquivo = `auditoria-${periodoPredefinido("hoje", fuso).ateDia}.xlsx`;
      await baixarAuditoriaXlsx({ nomeArquivo: arquivo, linhas, resumo });
      const avisos = avisosDaExportacao(coleta);
      setResultado({ arquivo, linhas: coleta.totalLinhas, avisos });
      toast.success(`Excel gerado: ${coleta.totalLinhas.toLocaleString("pt-BR")} ${coleta.totalLinhas === 1 ? "linha" : "linhas"}.`);
    } catch (e) {
      setErro(`Não foi possível gerar o Excel. ${textoDoErro(e, "Tente de novo.")}`);
    } finally {
      setGerando(false);
    }
  }, [gerando, filtros, filtrosTela, fuso, nomePessoa, nomeLoja]);

  return { exportar, gerando, erro, resultado, limpar: () => { setErro(null); setResultado(null); } };
}

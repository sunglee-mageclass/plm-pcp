// Leituras da Auditoria global para a tela: lista (cursor opaco, página a página), pessoas do filtro, falhas do registro (só super admin), lojas (só super admin),
// nomes por trás dos UUIDs e o Excel. Tudo passa pelas 3 RPCs (`auditoria_listar`, `auditoria_pessoas`, `auditoria_falhas_listar`) e pelo leitor tolerante de `@/lib/auditoria/leitor`:
// NUNCA lê `audit_log` direto, e erro (do banco OU de resposta torta) SOBE — nunca vira lista vazia. O cursor volta ao banco exatamente como chegou.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { useActiveTenantId } from "@/hooks/useActiveTenantId";
import { useAuth } from "@/hooks/useAuth";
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
const TRINTA_SEGUNDOS = 30 * 1000;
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

/** Erros determinísticos em que repetir a chamada não muda nada: 42501 (permissão), P0001 (regra/filtro/cursor) e resposta malformada. */
export function ehErroNaoRepetivel(e: unknown): boolean {
  if (ehSemPermissao(e) || ehRespostaAuditoriaInvalida(e)) return true;
  return typeof e === "object" && e !== null && (e as { code?: unknown }).code === "P0001";
}

/**
 * Política de retry da Auditoria (M-6): respeita `retry: false` do cliente de teste; nunca repete 42501, P0001 nem resposta inválida;
 * para falhas transitórias (rede/timeout), tenta no máximo 2 vezes.
 */
export function deveRepetirConsultaAuditoria(failureCount: number, error: unknown, retryPadrao: unknown): boolean {
  if (retryPadrao === false) return false;
  if (ehErroNaoRepetivel(error)) return false;
  const max = typeof retryPadrao === "number" ? Math.min(retryPadrao, 2) : 2;
  return failureCount < max;
}

function useRetryAuditoria() {
  const qc = useQueryClient();
  const padrao = qc.getDefaultOptions().queries?.retry;
  return useCallback(
    (failureCount: number, error: unknown) => deveRepetirConsultaAuditoria(failureCount, error, padrao),
    [padrao],
  );
}

/** Assinatura curta e determinística dos pares de referência (evita queryKey de milhares de caracteres em grupos de 500 linhas). */
function chaveDosPares(pares: readonly ParReferencia[]): string {
  let h1 = 0x811c9dc5;
  let h2 = 5381;
  for (const p of pares) {
    const s = `${p.campo}|${p.id}\n`;
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
      h2 = (Math.imul(h2, 33) ^ c) >>> 0;
    }
  }
  return `${pares.length}:${h1.toString(16)}:${h2.toString(16)}`;
}

// ── lista ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────

export function useAuditoriaLista(p: { filtros: FiltrosAuditoriaRpc; habilitado: boolean; lojaAtiva: string }) {
  const userId = useAuth().user?.id ?? "";
  const retry = useRetryAuditoria();
  return useInfiniteQuery({
    // usuário + loja ativa entram na chave: sair/entrar na mesma SPA ou trocar de loja nunca mostra o cache de outra pessoa/loja (M-1 / RF-4)
    queryKey: ["auditoria", "lista", userId, p.lojaAtiva, p.filtros],
    enabled: p.habilitado,
    staleTime: TRINTA_SEGUNDOS,
    retry,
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
  const userId = useAuth().user?.id ?? "";
  const retry = useRetryAuditoria();
  return useQuery<PessoasAuditoria>({
    queryKey: ["auditoria", "pessoas", userId, p.lojaAtiva, p.tenantFiltro],
    enabled: p.habilitado,
    staleTime: 60 * 1000,
    retry,
    refetchOnWindowFocus: false,
    queryFn: async () => lerPessoas(await chamar("auditoria_pessoas", { _tenant_id: p.tenantFiltro })),
  });
}

/** Só o super admin chama (`habilitado` falso para todo o resto: a RPC nem é chamada). */
export function useAuditoriaFalhas(p: { tenantFiltro: string | null; lojaAtiva: string; habilitado: boolean }) {
  const userId = useAuth().user?.id ?? "";
  const retry = useRetryAuditoria();
  return useQuery<FalhasAuditoria>({
    queryKey: ["auditoria", "falhas", userId, p.lojaAtiva, p.tenantFiltro],
    enabled: p.habilitado,
    staleTime: 60 * 1000,
    retry,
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
  const userId = useAuth().user?.id ?? "";
  const retry = useRetryAuditoria();
  return useQuery<LojaDoFiltro[]>({
    queryKey: ["auditoria", "lojas", userId],
    enabled: habilitado,
    staleTime: CINCO_MINUTOS,
    retry,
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
  const userId = useAuth().user?.id ?? "";
  const lojaAtiva = useActiveTenantId();
  const retry = useRetryAuditoria();
  const pares = useMemo(() => paresDeReferencia(linhas), [linhas]);
  const chave = useMemo(() => chaveDosPares(pares), [pares]);
  const q = useQuery<Record<string, string>>({
    queryKey: ["auditoria", "nomes", userId, lojaAtiva, chave],
    enabled: pares.length > 0,
    staleTime: CINCO_MINUTOS,
    retry,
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
  podeConsultar: boolean;
  fuso: string;
  nomePessoa: (id: string) => string | null;
  nomeLoja: (id: string) => string | null;
  nomesExtras?: Record<string, string>;
}) {
  const [gerando, setGerando] = useState(false);
  const gerandoRef = useRef(false);
  const versaoRef = useRef(0);
  const [erro, setErro] = useState<string | null>(null);
  const [erroSemPermissao, setErroSemPermissao] = useState(false);
  const [resultado, setResultado] = useState<ResultadoExportacao | null>(null);
  const { filtros, filtrosTela, podeConsultar, fuso, nomePessoa, nomeLoja, nomesExtras } = p;

  useEffect(() => {
    versaoRef.current += 1;
  }, [filtros]);
  useEffect(() => () => { versaoRef.current += 1; }, []);

  const limparResultado = useCallback(() => setResultado(null), []);
  const limparErro = useCallback(() => {
    setErro(null);
    setErroSemPermissao(false);
  }, []);
  const limpar = useCallback(() => {
    setErro(null);
    setErroSemPermissao(false);
    setResultado(null);
  }, []);

  const exportar = useCallback(async () => {
    if (!podeConsultar || gerandoRef.current) return;
    const versao = versaoRef.current;
    gerandoRef.current = true;
    setGerando(true);
    setErro(null);
    setErroSemPermissao(false);
    setResultado(null);
    try {
      const coleta = await coletarParaExportar(async (cursor) =>
        lerListar(await chamar("auditoria_listar", { _filtros: filtros, _cursor: cursor, _limite: GRUPOS_POR_PAGINA_EXPORTAR })),
      );
      if (versaoRef.current !== versao) return;
      // os nomes (cor, fornecedor, pessoa…) vêm do banco; se não vierem, o arquivo NÃO é entregue (nunca "(removido)" por falha da busca)
      const nomesRef = await resolverNomes(paresDeReferencia(coleta.grupos.flatMap((g) => g.linhas)));
      if (versaoRef.current !== versao) return;
      const nomes = nomesExtras ? { ...nomesExtras, ...nomesRef } : nomesRef;
      const linhas = linhasDoExcel(coleta.grupos, { nomes, fuso });
      const resumo = resumoDoExcel({
        coleta,
        filtros: descreverFiltros(filtrosTela, { pessoa: nomePessoa, loja: nomeLoja }),
        geradoEm: fmtDataHoraFuso(new Date().toISOString(), fuso),
      });
      const arquivo = `auditoria-${periodoPredefinido("hoje", fuso).ateDia}.xlsx`;
      // §12.1 ("sem registro, sem exportação"): registra a exportação ANTES de entregar o arquivo; se falhar, nada baixa.
      await chamar("auditoria_registrar_exportacao", { _filtros: filtros, _linhas: coleta.totalLinhas });
      if (versaoRef.current !== versao) return;
      await baixarAuditoriaXlsx({ nomeArquivo: arquivo, linhas, resumo });
      if (versaoRef.current !== versao) return;
      const avisos = avisosDaExportacao(coleta);
      setResultado({ arquivo, linhas: coleta.totalLinhas, avisos });
      toast.success(`Excel gerado: ${coleta.totalLinhas.toLocaleString("pt-BR")} ${coleta.totalLinhas === 1 ? "linha" : "linhas"}.`);
    } catch (e) {
      if (versaoRef.current !== versao) return;
      setErroSemPermissao(ehSemPermissao(e));
      setErro(`Não foi possível gerar o Excel. ${textoDoErro(e, "Tente de novo.")}`);
    } finally {
      gerandoRef.current = false;
      if (versaoRef.current === versao) setGerando(false);
    }
  }, [podeConsultar, filtros, filtrosTela, fuso, nomePessoa, nomeLoja, nomesExtras]);

  return { exportar, gerando, erro, erroSemPermissao, resultado, limpar, limparResultado, limparErro };
}

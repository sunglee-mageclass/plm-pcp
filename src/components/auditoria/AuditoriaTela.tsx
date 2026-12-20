// A tela da Auditoria global (`/admin/auditoria`): lupa única, filtros num painel recolhível, 1 linha por gravação (que abre o detalhe), Exportar Excel e, só para o super admin,
// o alerta de falhas do registro. TUDO que o banco avisa aparece (valores escondidos, ações automáticas escondidas, busca cortada, linhas cortadas, texto resumido) e erro de carga
// NUNCA vira "nenhum registro": mostra o motivo e oferece "Tentar de novo". Leitura SÓ pelas RPCs (nunca `audit_log` direto); a guarda de acesso fica na rota.
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { AlertTriangle, ArrowLeft, Download, EyeOff, ScrollText, SearchX, WifiOff, X } from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/shared/EmptyState";
import { MobileActionBar } from "@/components/shared/MobileActionBar";
import { SearchToggle } from "@/components/shared/filters";
import { useActiveTenantId } from "@/hooks/useActiveTenantId";
import { useStoreTimezone } from "@/hooks/useStoreTimezone";
import { FILTROS_TELA_VAZIOS, montarFiltrosRpc, textoDoProdutoFiltrado, type FiltrosTela } from "@/lib/auditoria/filtros";
import { AuditoriaFalhasAviso } from "@/components/auditoria/AuditoriaFalhasAviso";
import { AuditoriaFiltros } from "@/components/auditoria/AuditoriaFiltros";
import { AuditoriaGrupo } from "@/components/auditoria/AuditoriaGrupo";
import {
  ehSemPermissao, textoDoErro, useAuditoriaFalhas, useAuditoriaLista, useAuditoriaLojas, useAuditoriaPessoas, useExportarAuditoria,
} from "@/components/auditoria/useAuditoria";

/** Pausa (ms) depois da última tecla antes de buscar: a lista não recarrega a cada letra. Enter busca na hora. */
const PAUSA_BUSCA_MS = 500;

export function AuditoriaTela({ isSuperAdmin, podeVoltarAoAdmin }: { isSuperAdmin: boolean; podeVoltarAoAdmin: boolean }) {
  const fuso = useStoreTimezone();
  const lojaAtiva = useActiveTenantId();
  const [filtros, setFiltros] = useState<FiltrosTela>(FILTROS_TELA_VAZIOS);
  // o que está escrito na lupa; só vira filtro depois da pausa (ou do Enter)
  const [buscaDigitada, setBuscaDigitada] = useState("");

  const mudar = useCallback((parcial: Partial<FiltrosTela>) => {
    setFiltros((f) => {
      // M-7: ao trocar a loja, a pessoa escolhida pode não existir na loja nova → zera `pessoa`
      const trocouLoja = "tenantId" in parcial && parcial.tenantId !== f.tenantId;
      return { ...f, ...parcial, ...(trocouLoja && !("pessoa" in parcial) ? { pessoa: null } : {}) };
    });
  }, []);
  const limpar = useCallback(() => setFiltros((f) => ({ ...FILTROS_TELA_VAZIOS, busca: f.busca })), []);

  useEffect(() => {
    if (buscaDigitada === filtros.busca) return;
    const t = setTimeout(() => setFiltros((f) => ({ ...f, busca: buscaDigitada })), PAUSA_BUSCA_MS);
    return () => clearTimeout(t);
  }, [buscaDigitada, filtros.busca]);

  /**
   * Atalhos do detalhe ("ver tudo deste produto / desta pessoa neste dia"): zera os outros filtros e mantém só a loja e a chave dos automáticos. A loja do atalho só
   * vale para o super admin (para os outros não existe filtro de loja: o Resumo do Excel não pode dizer "Loja" se ela não vai à RPC).
   */
  const atalho = useCallback((parcial: Partial<FiltrosTela>) => {
    setFiltros((f) => {
      const novo = { ...FILTROS_TELA_VAZIOS, tenantId: f.tenantId, mostrarSistema: f.mostrarSistema, ...parcial };
      return isSuperAdmin ? novo : { ...novo, tenantId: null };
    });
    setBuscaDigitada(parcial.busca ?? "");
  }, [isSuperAdmin]);

  const montados = useMemo(() => montarFiltrosRpc(filtros, { fuso, superAdmin: isSuperAdmin }), [filtros, fuso, isSuperAdmin]);
  const buscaPendente = buscaDigitada !== filtros.busca;
  const montadosAtual = useMemo(
    () => (buscaPendente ? montarFiltrosRpc({ ...filtros, busca: buscaDigitada }, { fuso, superAdmin: isSuperAdmin }) : montados),
    [buscaPendente, filtros, buscaDigitada, fuso, isSuperAdmin, montados],
  );
  const tenantFiltro = isSuperAdmin ? filtros.tenantId : null;

  const lista = useAuditoriaLista({ filtros: montados.filtros, habilitado: montados.podeConsultar, lojaAtiva });
  const pessoas = useAuditoriaPessoas({ tenantFiltro, lojaAtiva, habilitado: true });
  const lojas = useAuditoriaLojas(isSuperAdmin);
  const falhas = useAuditoriaFalhas({ tenantFiltro, lojaAtiva, habilitado: isSuperAdmin });

  const erroDaLista = montados.podeConsultar && lista.isError && !lista.data;
  const semPermissao = erroDaLista && ehSemPermissao(lista.error);
  const podeExportarAgora = !buscaPendente && montadosAtual.podeConsultar && !semPermissao;

  const nomePessoa = useCallback((id: string) => pessoas.data?.pessoas.find((p) => p.userId === id)?.nome ?? null, [pessoas.data]);
  const nomeLoja = useCallback((id: string) => lojas.data?.find((l) => l.id === id)?.nome ?? null, [lojas.data]);
  const nomesExtras = useMemo(() => {
    const mapa: Record<string, string> = {};
    for (const p of pessoas.data?.pessoas ?? []) if (p.nome?.trim()) mapa[p.userId] = p.nome.trim();
    for (const l of lojas.data ?? []) if (l.nome?.trim()) mapa[l.id] = l.nome.trim();
    return mapa;
  }, [pessoas.data, lojas.data]);
  const exportacao = useExportarAuditoria({
    filtros: montados.filtros,
    filtrosTela: filtros,
    podeConsultar: podeExportarAgora,
    fuso,
    nomePessoa,
    nomeLoja,
    nomesExtras,
  });

  // M-4: ao mudar qualquer filtro, some o aviso de SUCESSO da exportação anterior (o de erro fica, com botão fechar, para o "Tentar de novo" travado seguir visível)
  const { limparResultado } = exportacao;
  useEffect(() => {
    limparResultado();
  }, [filtros, limparResultado]);

  // Filtro que bloqueia a consulta (ex.: 1–2 letras): a lista em cache da consulta anterior NÃO aparece como se fosse o resultado.
  const paginas = montados.podeConsultar ? (lista.data?.pages ?? []) : [];
  const grupos = paginas.flatMap((p) => p.grupos);
  const mascarado = paginas.some((p) => p.mascarado);
  const sistemaOcultas = paginas.some((p) => p.sistemaOcultas === true);
  const buscaTruncada = paginas.some((p) => p.buscaTruncada === true);
  const carregando = montados.podeConsultar && lista.isLoading;
  const erroDeRecarga = montados.podeConsultar && lista.isError && Boolean(lista.data) && !lista.isFetchNextPageError;

  return (
    <div className="container mx-auto space-y-4 p-3 sm:p-6 max-sm:pb-24">
      {podeVoltarAoAdmin && (
        <Button asChild variant="ghost" size="sm" className="max-sm:hidden -ml-2 w-fit text-muted-foreground">
          <Link to="/admin"><ArrowLeft className="mr-1 h-4 w-4" /> Voltar ao Admin</Link>
        </Button>
      )}
      <header className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <ScrollText className="mt-0.5 h-7 w-7 shrink-0 text-primary" />
          <div className="min-w-0">
            <h1 className="font-display text-xl font-semibold tracking-tight">Auditoria</h1>
            <p className="text-sm text-muted-foreground">Quem fez o quê e quando: cada gravação, confirmação e aprovação.</p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <SearchToggle
            value={buscaDigitada}
            onChange={setBuscaDigitada}
            onSubmit={() => setFiltros((f) => ({ ...f, busca: buscaDigitada }))}
            ariaLabel="Buscar na Auditoria"
            placeholder="REF, nome, SKU ou OC"
          />
          <AuditoriaFiltros
            filtros={filtros}
            onChange={mudar}
            onLimpar={limpar}
            fuso={fuso}
            pessoas={{ dados: pessoas.data, erro: pessoas.isError, tentarDeNovo: () => void pessoas.refetch() }}
            lojas={isSuperAdmin ? { dados: lojas.data ?? [], erro: lojas.isError, tentarDeNovo: () => void lojas.refetch() } : null}
          />
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="gap-2 max-sm:aspect-square max-sm:px-0"
            disabled={!podeExportarAgora || exportacao.gerando}
            title={podeExportarAgora ? undefined : semPermissao ? "Sem acesso à Auditoria" : "Corrija os filtros para exportar"}
            onClick={() => void exportacao.exportar()}
          >
            <Download className="h-4 w-4" />
            <span className="max-sm:sr-only">{exportacao.gerando ? "Gerando…" : "Exportar Excel"}</span>
          </Button>
        </div>
      </header>

      {montados.avisos.length > 0 && (
        <Alert role="status">
          <AlertTriangle className="h-4 w-4" />
          <AlertTitle>Ajuste o filtro</AlertTitle>
          <AlertDescription>{montados.avisos.map((a) => <p key={a.codigo}>{a.texto}</p>)}</AlertDescription>
        </Alert>
      )}

      {filtros.modeloId && (
        <div className="flex flex-wrap items-center gap-2" data-testid="auditoria-etiqueta-produto">
          <Badge variant="secondary" className="gap-1 pr-1">
            <span>Produto: {textoDoProdutoFiltrado(filtros)}</span>
            <button
              type="button"
              aria-label="Tirar o filtro de produto"
              className="rounded-sm p-0.5 hover:bg-background/60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
              onClick={() => mudar({ modeloId: null, modeloRotulo: "" })}
            >
              <X className="h-3 w-3" />
            </button>
          </Badge>
        </div>
      )}

      {isSuperAdmin && (
        <AuditoriaFalhasAviso dados={falhas.data} erro={falhas.isError} tentarDeNovo={() => void falhas.refetch()} fuso={fuso} />
      )}

      {mascarado && (
        <Alert role="status">
          <EyeOff className="h-4 w-4" />
          <AlertDescription>Os valores de custo e preço estão escondidos porque você não tem permissão para ver custos.</AlertDescription>
        </Alert>
      )}
      {sistemaOcultas && (
        <Alert role="status">
          <AlertTriangle className="h-4 w-4" />
          <AlertDescription className="flex flex-wrap items-center gap-2">
            <span>Há ações automáticas do sistema escondidas da lista (rotinas e manutenção).</span>
            <Button type="button" variant="outline" size="sm" onClick={() => mudar({ mostrarSistema: true })}>Mostrar automáticos</Button>
          </AlertDescription>
        </Alert>
      )}
      {buscaTruncada && (
        <Alert role="status">
          <AlertTriangle className="h-4 w-4" />
          <AlertDescription>A busca parou nos 200 primeiros produtos, então pode haver mais resultados. Refine a busca (nome mais completo, período ou pessoa).</AlertDescription>
        </Alert>
      )}

      {exportacao.erro && (
        <Alert variant="destructive" role="alert">
          <AlertTriangle className="h-4 w-4" />
          <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
            <span className="flex flex-wrap items-center gap-2">
              <span>{exportacao.erro}</span>
              {!exportacao.erroSemPermissao && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => void exportacao.exportar()}
                  disabled={!podeExportarAgora || exportacao.gerando}
                  title={podeExportarAgora ? undefined : semPermissao ? "Sem acesso à Auditoria" : "Corrija os filtros para exportar"}
                >
                  Tentar de novo
                </Button>
              )}
            </span>
            <Button type="button" variant="ghost" size="icon" aria-label="Fechar aviso" className="h-7 w-7 shrink-0" onClick={exportacao.limparErro}>
              <X className="h-4 w-4" />
            </Button>
          </AlertDescription>
        </Alert>
      )}
      {exportacao.resultado && (
        <Alert role="status">
          <Download className="h-4 w-4" />
          <AlertTitle className="flex items-start justify-between gap-2">
            <span>
              Excel gerado: {exportacao.resultado.arquivo} ({exportacao.resultado.linhas.toLocaleString("pt-BR")} {exportacao.resultado.linhas === 1 ? "linha" : "linhas"}, com os filtros do momento do clique)
            </span>
            <Button type="button" variant="ghost" size="icon" aria-label="Fechar aviso" className="h-6 w-6 shrink-0 -mr-1 -mt-1" onClick={exportacao.limparResultado}>
              <X className="h-4 w-4" />
            </Button>
          </AlertTitle>
          {exportacao.resultado.avisos.cortes.length > 0 && (
            <AlertDescription className="space-y-1">
              {exportacao.resultado.avisos.cortes.map((t) => <p key={t}>{t}</p>)}
            </AlertDescription>
          )}
        </Alert>
      )}

      {erroDeRecarga && (
        <Alert variant="destructive" role="alert">
          <AlertTriangle className="h-4 w-4" />
          <AlertDescription className="flex flex-wrap items-center gap-2">
            <span>Não foi possível atualizar a lista (mostrando os dados anteriores). {textoDoErro(lista.error, "Tente de novo.")}</span>
            {!ehSemPermissao(lista.error) && (
              <Button type="button" variant="outline" size="sm" onClick={() => void lista.refetch()} disabled={lista.isFetching}>
                {lista.isFetching ? "Tentando…" : "Tentar de novo"}
              </Button>
            )}
          </AlertDescription>
        </Alert>
      )}

      {montados.podeConsultar && (
        carregando ? (
          <div className="space-y-2" aria-busy="true" aria-label="Carregando a Auditoria">
            {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-16 w-full" />)}
          </div>
        ) : erroDaLista ? (
          <div role="alert" className="flex flex-col items-center gap-3">
            <EmptyState
              icon={semPermissao ? EyeOff : WifiOff}
              title={semPermissao ? "Sem acesso à Auditoria" : "Não foi possível carregar a Auditoria"}
              description={textoDoErro(lista.error, "Tente de novo. Se continuar, avise o suporte.")}
              className="w-full max-w-lg"
            />
            {!semPermissao && (
              <Button type="button" onClick={() => void lista.refetch()} disabled={lista.isFetching}>
                {lista.isFetching ? "Tentando…" : "Tentar de novo"}
              </Button>
            )}
          </div>
        ) : grupos.length === 0 ? (
          <EmptyState icon={SearchX} title="Nenhum registro encontrado" description="Nada na Auditoria com estes filtros. Mude o período, a pessoa ou a busca." />
        ) : (
          <div className="space-y-2">
            <p className="text-xs text-muted-foreground">
              {grupos.length.toLocaleString("pt-BR")} {grupos.length === 1 ? "gravação" : "gravações"}{lista.hasNextPage ? " (há mais)" : ""}
            </p>
            {grupos.map((g, i) => (
              <AuditoriaGrupo key={`${i}:${g.chave}`} grupo={g} fuso={fuso} mostrarLoja={isSuperAdmin} nomesExtras={nomesExtras} onFiltrar={atalho} />
            ))}
            {lista.isFetchNextPageError ? (
              <div role="alert" className="flex flex-wrap items-center gap-2 text-sm text-destructive">
                <span>Não foi possível carregar mais. {textoDoErro(lista.error, "Tente de novo.")}</span>
                <Button type="button" variant="outline" size="sm" onClick={() => void lista.fetchNextPage()} disabled={lista.isFetchingNextPage}>Tentar de novo</Button>
              </div>
            ) : lista.hasNextPage ? (
              <div className="flex justify-center pt-2">
                <Button type="button" variant="outline" onClick={() => void lista.fetchNextPage()} disabled={lista.isFetchingNextPage}>
                  {lista.isFetchingNextPage ? "Carregando…" : "Carregar mais"}
                </Button>
              </div>
            ) : null}
          </div>
        )
      )}

      {podeVoltarAoAdmin && (
        <MobileActionBar>
          <Button asChild variant="outline" size="icon" aria-label="Voltar">
            <Link to="/admin"><ArrowLeft className="h-4 w-4" /></Link>
          </Button>
        </MobileActionBar>
      )}
    </div>
  );
}

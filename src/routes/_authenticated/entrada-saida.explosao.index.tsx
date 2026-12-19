import { SkeletonTableRow } from "@/components/shared/Skeletons";
import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Layers, RefreshCw, Search } from "lucide-react";
import { toast } from "sonner";
import { rotuloColecaoDoModelo } from "@/lib/colecao-rotulo";
import { supabase } from "@/integrations/supabase/client";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { FilterButton } from "@/components/shared/filters";
import { VersaoBadge } from "@/components/shared/VersaoBadge";
import { EmptyState } from "@/components/shared/EmptyState";
import { Sheet, SheetContent } from "@/components/ui/sheet";
import { useSort, SortTh } from "@/components/shared/sort";
import { useFieldLabels } from "@/hooks/useFieldLabels";
import { ExplosaoDetail } from "@/components/producao/explosao/ExplosaoDetail";
import { SituacaoChip } from "@/components/producao/explosao/SituacaoChip";
import { BaixaDiferenteChip } from "@/components/producao/explosao/BaixaDiferenteChip";
import { CHAVE_BAIXA_DIFERENTE, useBaixaDiferente } from "@/components/producao/explosao/useBaixaDiferente";
import { UnsavedChangesGuard, useUnsavedGuard } from "@/components/shared/UnsavedChangesGuard";
import { ModeloFotoHoverRow, ModeloResumoLinhaMobile } from "@/components/shared/ModeloFotoHover";
import { cn } from "@/lib/utils";
import { baixaDiferenteDoCad, situacaoExplosao, type ExplosaoSituacao } from "@/lib/explosao";
import { useFilterState } from "@/hooks/useFilterState";
import { useAuth } from "@/hooks/useAuth";
import { mensagemErro } from "@/lib/erro-mensagem";
import { fmtNum } from "@/lib/format";

export const Route = createFileRoute("/_authenticated/entrada-saida/explosao/")({
  component: ExplosaoListPage,
});

type Row = {
  modelo_id: string;
  ref: string | null;
  nome: string | null;
  versao: number | null;
  colecao: string | null;
  mes_id: string | null;
  ano_id: string | null;
  categoria_nome: string | null;
  enviado_corte: boolean;
  situacao: ExplosaoSituacao;
  origem: string | null;
  /** id do CAD (a divergência da baixa é por CAD) */
  cad_id: string | null;
};

function ExplosaoListPage() {
  const fl = useFieldLabels();
  const [sheetId, setSheetId] = useState<string | null>(null);
  const qc = useQueryClient();
  // Guarda de "alterações não salvas": o ExplosaoDetail reporta edições de metragem
  // pendentes; fechar (X/ESC/fora) com pendências pede confirmação de descarte.
  const [explDirty, setExplDirty] = useState(false);
  // Ao fechar o Sheet, refaz a lista para remover modelos já enviados ao corte.
  const closeSheet = () => {
    setExplDirty(false);
    setSheetId(null);
    qc.invalidateQueries({ queryKey: ["producao-explosao-list"] });
  };
  const { requestClose, confirm } = useUnsavedGuard({ dirty: explDirty, onClose: closeSheet });
  const [q, setQ] = useState("");
  const [fColecao, setFColecao] = useFilterState("explosao", "Coleção", []);
  const [fMes, setFMes] = useFilterState("explosao", "Mês", []);
  const [fAno, setFAno] = useFilterState("explosao", "Ano", []);
  const [fOrigem, setFOrigem] = useFilterState("explosao", "Origem", []);
  // Segmento Situação — Todos é o default (não esconde nada ao abrir a tela).
  const [fSituacao, setFSituacao] = useState<"todos" | "aguardando" | "enviados">("todos");
  // (leves L6, B-R1) "Reprocessar faltas": só o admin da loja/super admin. Completa, com o tecido que já está em
  // estoque, o "Faltou estoque" de cortes enviados que a baixa automática não completou (RPC reprocessar_faltas_corte).
  const { isTenantAdmin, isSuperAdmin } = useAuth();
  const podeReprocessar = isTenantAdmin || isSuperAdmin;
  const [confirmReproc, setConfirmReproc] = useState(false);
  const reprocMut = useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase.rpc("reprocessar_faltas_corte" as any, {});
      if (error) throw error;
      return data as unknown as {
        cads: number;
        metros: number;
        adiadas: number;
        erros: number;
        cads_com_falta: number;
      };
    },
    onSuccess: (r) => {
      setConfirmReproc(false);
      // mesmas chaves que o "Voltar para a Explosão" do PCP invalida (baixa de estoque nova)
      qc.invalidateQueries({ queryKey: ["producao-explosao-list"] });
      qc.invalidateQueries({ queryKey: [CHAVE_BAIXA_DIFERENTE] }); // completar a falta muda a baixa: o aviso "Baixa diferente da metragem" se recalcula
      qc.invalidateQueries({ queryKey: ["estoque-tecidos"] });
      qc.invalidateQueries({ queryKey: ["dashboard-estoque"] });
      qc.invalidateQueries({ queryKey: ["sidebar-badges"] });
      const resto = r.cads_com_falta > 0 ? ` Ainda com falta: ${r.cads_com_falta}.` : "";
      const depois = r.adiadas > 0 ? " Parte ficou para depois — clique de novo." : "";
      if (r.cads > 0)
        toast.success(
          `${r.cads} corte(s) completado(s) — ${fmtNum(r.metros)} m baixados.${resto}${depois}`,
        );
      else if (r.adiadas > 0) toast.info("Ocupado agora — clique de novo em instantes.");
      else toast.info(`Nada a completar agora: não há tecido em estoque para as faltas.${resto}`);
      if (r.erros > 0) toast.warning(`${r.erros} variante(s) não puderam ser reprocessadas.`);
    },
    onError: (e) => toast.error(mensagemErro(e, "Erro ao reprocessar as faltas.")),
  });

  const { data: rows = [], isLoading } = useQuery({
    queryKey: ["producao-explosao-list"],
    queryFn: async () => {
      // Modelos enviados do Desenvolvimento ao CAD que ainda NÃO foram cortados.
      const { data, error } = await supabase
        .from("modelos")
        .select(
          "id, ref, nome, versao, colecao, colecoes(nome), mes_id, ano_id, categoria_principal_id, origem, categorias_produto:categoria_principal_id(nome), cad(id, enviado_corte, deficit_corte), fotos_modelo, desenho_tecnico_url, croqui_url, fotos_referencia",
        )
        // Manufaturado entra por enviado_cad; REVENDA entra por origem (não seta enviado_cad —
        // materializa o cad ao receber a OC). O .filter(!!cad) abaixo garante que a revenda só
        // aparece depois da OC recebida (que cria o cad + as etiquetas a separar).
        .or("enviado_cad.eq.true,origem.eq.revenda")
        .order("created_at", { ascending: false });
      if (error) throw error;
      return (data ?? [])
        .filter((m: any) => !!m.cad?.[0]) // qualquer modelo cujo CAD exista (cortado ou não)
        .map((m: any) => {
          const enviado_corte = m.cad?.[0]?.enviado_corte === true;
          const deficit_corte = m.cad?.[0]?.deficit_corte ?? null;
          return {
            modelo_id: m.id,
            ref: m.ref,
            nome: m.nome,
            versao: m.versao,
            colecao: rotuloColecaoDoModelo(m),
            mes_id: m.mes_id,
            ano_id: m.ano_id,
            categoria_nome: (m.categorias_produto as any)?.nome ?? null,
            origem: m.origem ?? null,
            cad_id: (m.cad?.[0]?.id as string | undefined) ?? null,
            // Enviado para PCP (já cortado) → fica na lista, editável (lápis).
            enviado_corte,
            situacao: situacaoExplosao(enviado_corte, deficit_corte),
            fotos_modelo: m.fotos_modelo,
            desenho_tecnico_url: m.desenho_tecnico_url,
            croqui_url: m.croqui_url,
            fotos_referencia: m.fotos_referencia,
          };
        });
    },
  });

  // Aviso "Baixa diferente da metragem" (Deploy B, D7): só produto JÁ enviado; quem só LÊ também o vê. Consulta que falha = sem aviso (a lista não depende dela).
  const { data: divergencias } = useBaixaDiferente();
  const baixaDiferente = (r: Row): boolean => r.enviado_corte && !!r.cad_id && baixaDiferenteDoCad(divergencias, r.cad_id) !== null;

  const { data: meses = [] } = useQuery({
    queryKey: ["opt", "meses"],
    queryFn: async () => {
      const { data } = await supabase.from("meses").select("id, nome:mes").order("ordem");
      return data ?? [];
    },
  });
  const { data: anos = [] } = useQuery({
    queryKey: ["opt", "anos"],
    queryFn: async () => {
      const { data } = await supabase.from("anos").select("id, nome:ano").order("ano");
      return data ?? [];
    },
  });
  const colecoes = useMemo(
    () => Array.from(new Set(rows.map((r: any) => r.colecao).filter(Boolean))) as string[],
    [rows],
  );

  // Contagens do segmento — sobre TODAS as linhas (após busca/filtros de coleção/mês/ano,
  // pra não ficar sempre travado no total geral quando a busca já reduziu a fila).
  const buscaEFiltros = (rows as Row[]).filter((r) => {
    if (q && !`${r.ref ?? ""} ${r.nome ?? ""}`.toLowerCase().includes(q.toLowerCase())) return false;
    if (fColecao.length && !fColecao.includes(r.colecao ?? "")) return false;
    if (fMes.length && !fMes.includes(r.mes_id ?? "")) return false;
    if (fAno.length && !fAno.includes(r.ano_id ?? "")) return false;
    if (fOrigem.length && !fOrigem.includes(r.origem ?? "interno")) return false;
    return true;
  });
  const counts = useMemo(() => {
    let aguardando = 0;
    let enviados = 0;
    for (const r of buscaEFiltros) {
      if (r.situacao === "aguardando") aguardando += 1;
      else enviados += 1;
    }
    return { aguardando, enviados, todos: buscaEFiltros.length };
  }, [buscaEFiltros]);

  const filtered = buscaEFiltros.filter((r) => {
    if (fSituacao === "aguardando") return r.situacao === "aguardando";
    if (fSituacao === "enviados") return r.situacao !== "aguardando";
    return true;
  });

  const nFaltou = (rows as Row[]).filter((r) => r.situacao === "faltou_estoque").length;

  const s = useSort(filtered, { key: "ref" });
  const { sorted } = s;

  const SEGMENTOS: { key: "aguardando" | "enviados" | "todos"; label: string; n: number }[] = [
    { key: "aguardando", label: "Aguardando", n: counts.aguardando },
    { key: "enviados", label: "Enviados", n: counts.enviados },
    { key: "todos", label: "Todos", n: counts.todos },
  ];

  return (
    <div className="container mx-auto p-3 sm:p-6 space-y-6">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
        <div className="flex items-start gap-3">
          <Layers className="h-7 w-7 text-primary mt-0.5 shrink-0" />
          <div>
            <h1 className="font-display text-xl font-semibold tracking-tight">Explosão</h1>
            <p className="text-sm text-muted-foreground">Modelos prontos para dar baixa de estoque (corte).</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 max-w-sm">
            <Search className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <Input className="pl-9" placeholder={`${fl("ref")} ou nome…`} value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <FilterButton
            screen="explosao"
            filters={[
              { label: "Coleção", value: fColecao, onChange: setFColecao, options: colecoes.map((c) => ({ id: c, nome: c })) },
              { label: "Mês", value: fMes, onChange: setFMes, options: meses as any[] },
              { label: "Ano", value: fAno, onChange: setFAno, options: anos as any[] },
              { label: "Origem", value: fOrigem, onChange: setFOrigem, options: [
                { id: "interno", nome: "Interno" },
                { id: "revenda", nome: "Revenda" },
              ] },
            ]}
          />
        </div>
      </header>

      {/* Segmento Situação + contador — realça o que FALTA cortar (Todos é o default). */}
      <div className="flex items-center gap-3 flex-wrap">
        <div className="inline-flex border rounded-md overflow-hidden text-sm w-full sm:w-auto">
          {SEGMENTOS.map((seg) => (
            <button
              key={seg.key}
              type="button"
              onClick={() => setFSituacao(seg.key)}
              className={cn(
                "px-3.5 py-1.5 flex-1 sm:flex-none transition-colors border-l first:border-l-0",
                fSituacao === seg.key
                  ? "bg-primary text-primary-foreground font-semibold"
                  : "text-muted-foreground hover:bg-muted/60",
              )}
            >
              {seg.label} <b>{seg.n}</b>
            </button>
          ))}
        </div>
        <span className="text-xs text-muted-foreground sm:ml-auto">
          <b className="text-foreground">{counts.aguardando} aguardando</b> baixa · o acionável em destaque, enviados esmaecidos
        </span>
        {podeReprocessar && nFaltou > 0 && (
          <Button
            size="sm"
            variant="outline"
            onClick={() => setConfirmReproc(true)}
            disabled={reprocMut.isPending}
          >
            <RefreshCw className="h-4 w-4" /> Reprocessar faltas ({nFaltou})
          </Button>
        )}
      </div>

      <AlertDialog
        open={confirmReproc}
        onOpenChange={(o) => {
          if (!o && !reprocMut.isPending) setConfirmReproc(false);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Reprocessar as faltas do corte?</AlertDialogTitle>
            <AlertDialogDescription>
              O sistema baixa do estoque o tecido que faltou nos cortes já enviados ({nFaltou} com
              &quot;Faltou estoque&quot;), do corte mais antigo para o mais novo, só com o que já
              está em estoque. Não refaz os cortes.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={reprocMut.isPending}>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                reprocMut.mutate();
              }}
              disabled={reprocMut.isPending}
            >
              Reprocessar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Card className="overflow-x-auto">
        <table className="w-full text-sm card-table card-table-foto">
          <thead className="bg-muted/50 text-left">
            <tr>
              <SortTh label={fl("ref")} sortKey="ref" sortState={s} className="px-4 py-2" />
              <SortTh label="Nome" sortKey="nome" sortState={s} className="px-4 py-2" />
              <SortTh label="Categoria" sortKey="categoria_nome" sortState={s} className="px-4 py-2" />
              <SortTh label="Coleção" sortKey="colecao" sortState={s} className="px-4 py-2 hidden md:table-cell" />
              <th className="px-4 py-2">Situação</th>
            </tr>
          </thead>
          <tbody>
            {isLoading && <SkeletonTableRow cols={5} />}
            {!isLoading && sorted.length === 0 && (
              <tr>
                <td colSpan={5} className="p-0">
                  <EmptyState
                    icon={Layers}
                    title="Nenhum modelo aguardando baixa"
                    description="Os modelos enviados do Desenvolvimento e ainda não cortados aparecem aqui."
                    className="border-0 rounded-none"
                  />
                </td>
              </tr>
            )}
            {sorted.map((r: any) => (
              <ModeloFotoHoverRow
                key={r.modelo_id}
                fonte={r}
                nome={r.nome}
              >
              <tr
                className={cn(
                  "border-t hover:bg-muted/30 cursor-pointer",
                  r.situacao === "enviado" && !baixaDiferente(r) && "opacity-50", // o que pede ação (baixa diferente) não fica esmaecido
                )}
                onClick={() => setSheetId(r.modelo_id)}
              >
                <ModeloResumoLinhaMobile
                  fonte={r}
                  refModelo={r.ref}
                  versao={r.versao}
                  nome={r.nome}
                  categoria={r.categoria_nome}
                  extra={
                    <span className="inline-flex flex-wrap items-center gap-1">
                      <SituacaoChip situacao={r.situacao} />
                      {baixaDiferente(r) && <BaixaDiferenteChip />}
                    </span>
                  }
                />
                <td className="px-4 py-2">
                  <span className="inline-flex items-center gap-2">
                    <span className="font-mono text-primary font-semibold">{r.ref ?? "—"}</span>
                    <VersaoBadge versao={r.versao} className="text-[10px]" />
                  </span>
                </td>
                <td className="px-4 py-2" data-label="Nome">{r.nome ?? "—"}</td>
                <td className="px-4 py-2 text-muted-foreground" data-label="Categoria">{r.categoria_nome ?? "—"}</td>
                <td className="px-4 py-2 text-muted-foreground hidden md:table-cell" data-label="Coleção">{r.colecao ?? "—"}</td>
                <td className="px-4 py-2" data-label="Situação">
                  <span className="inline-flex flex-wrap items-center gap-1">
                    <SituacaoChip situacao={r.situacao} />
                    {baixaDiferente(r) && <BaixaDiferenteChip />}
                  </span>
                </td>
              </tr>
              </ModeloFotoHoverRow>
            ))}
          </tbody>
        </table>
      </Card>

      <Sheet open={!!sheetId} onOpenChange={(o) => { if (!o) requestClose(); }}>
        {/* Sem X de fechar (o botão "Voltar" do rodapé já fecha; Esc/clique-fora seguem valendo). */}
        <SheetContent size="editor" className="flex flex-col p-0 [&>button]:hidden">
          {sheetId && (
            <ExplosaoDetail
              modeloId={sheetId}
              onEnviado={closeSheet}
              onClose={requestClose}
              onDirtyChange={setExplDirty}
            />
          )}
          {/* Guarda DENTRO do SheetContent (portal): fora do portal o indicador não aparece. */}
          <UnsavedChangesGuard confirm={confirm} message="Há alterações de metragem não salvas nesta Explosão." />
        </SheetContent>
      </Sheet>
    </div>
  );
}

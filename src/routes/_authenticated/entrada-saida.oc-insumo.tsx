import { useEffect, useMemo, useRef, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Trash2, Package, X, Printer } from "lucide-react";
import { format, parseISO } from "date-fns";
import { toast } from "sonner";
import { mensagemErro } from "@/lib/erro-mensagem";
import { RecusaEsperadaError } from "@/lib/categoria-card-produto";
import { faltaNotaEntrada, invalidarVencimentos, payloadDataNota, ROTULO_DATA_NOTA } from "@/lib/nota-entrada";
import { AvisoFaltaNota, BolinhaFaltaNota, CampoDataNotaEntrada, useValidarDataNota } from "@/components/shared/NotaEntrada";
import { empresaTemCategoria, ETIQUETA_TOKENS } from "@/lib/fornecedor-categoria";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { DateField } from "@/components/shared/DateField";
import { NumberInput } from "@/components/shared/NumberInput";
import { FornecedorSelect, type EmpresaFornecedor } from "@/components/shared/FornecedorSelect";
import { ResponsavelSelect } from "@/components/shared/ResponsavelSelect";
import { FilterButton, SearchToggle } from "@/components/shared/filters";
import { useFilterState } from "@/hooks/useFilterState";
import { useNumeroPedidoAuto } from "@/hooks/useNumeroPedidoAuto";
import { useResponsavelFilter, SENTINEL_NOME } from "@/hooks/useResponsavelFilter";
import { NfList } from "@/components/oc-tecido/NfList";
import { OcAnchorRail, type SecaoOc } from "@/components/shared/OcAnchorRail";
import { OcSecTitle } from "@/components/oc-tecido/OcTecidoForm";
import { UnsavedIndicator } from "@/components/shared/UnsavedIndicator";
import { useConfirmacao } from "@/components/shared/ConfirmarAcaoDialog";
import { textoApagarTodosItensOc } from "@/lib/confirmacoes-textos";
import { ehApagarTudoPendente, exigirConfirmacaoApagarTudo, MARCA_APAGAR_TUDO_ITENS_OC } from "@/lib/apagar-tudo";
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from "@/components/ui/select";
import { DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { OcModalShell, OcVoltarButton } from "@/components/shared/OcModalShell";
import { ColabPresenceOverlay } from "@/components/shared/ColabPresenceOverlay";
import { ColabBanner } from "@/components/shared/ColabBanner";
import { useColabRegistro } from "@/hooks/useColabRegistro";
import { pathDoElemento } from "@/lib/colab/colab-field-path";
import { mergeDraft, mergeLinhas, type Conflito } from "@/lib/colab/merge";
import { juntarConflitos, baseSemAvancarEmConflito, baseComLinhaResolvida, semConflitosDeLinha } from "@/lib/colab/conflitos-pendentes";
import { Breadcrumb } from "@/components/shared/Breadcrumb";
import { useDirtySnapshot } from "@/hooks/useDirtySnapshot";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { AtrasadasBadge } from "@/components/shared/AtrasadasBadge";
import { useEstoqueInsumos, EstoqueInsumosTable } from "@/components/oc-insumo/EstoqueInsumosTab";
import { printWithImages } from "@/lib/print";
import { OcDocumentoPrint, type OcDocModelo, type OcDocItem } from "@/components/shared/OcDocumentoPrint";
import { OcImprimirLinhaButton } from "@/components/shared/OcImprimirLinhaButton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { MobileActionBar } from "@/components/shared/MobileActionBar";
import { OcPrazoBadge } from "@/components/shared/oc-prazo-badge";
import { RequirePermission, useReadOnly } from "@/components/RequirePermission";
import { fmtNum } from "@/lib/format";

export const Route = createFileRoute("/_authenticated/entrada-saida/oc-insumo")({
  component: () => (
    <RequirePermission page="entrada_oc_insumo">
      <OcInsumoPage />
    </RequirePermission>
  ),
});

const BUCKET = "oc-aviamento";
async function uploadFile(file: File, prefix: string) {
  const { tenantPrefix, sanitizeStorageName } = await import("@/lib/storage-tenant");
  const tenant = await tenantPrefix();
  const path = `${tenant}/${prefix}/${crypto.randomUUID()}-${sanitizeStorageName(file.name)}`;
  const { error } = await supabase.storage.from(BUCKET).upload(path, file, { upsert: false });
  if (error) throw error;
  return path;
}

type OCStatus = "encomendado" | "recebido";
type ParcelaRec = { data: string; recebido: boolean };
type Variante = { id: string; tamanho: string | null; cor_id: string | null; cor_nome: string | null; preco: number | null };
type EtqOpt = { id: string; nome: string; preco: number | null; formato_tamanho: string; variantes: Variante[] };
// linha de variante (checkbox + qtds + preço) dentro do bloco de um insumo
type VarRow = { itemId?: string; varianteId: string | null; corId: string | null; corNome: string | null; tamanho: string | null; label: string; incluido: boolean; qtdPedida: number | null; qtdRecebida: number | null; preco: number | null };
type Block = { etiquetaId: string; selectedCores: string[]; rows: VarRow[] };

// ── Colaboração (merge 3-vias) — tipos/adaptadores ────────────────────────────
// Cabeçalho: a OC Insumo guarda o cabeçalho em states SOLTOS (não um único `draft`), então
// montamos um objeto `DraftHead` (mesmas chaves do payload da OC) p/ o mergeDraft e distribuímos
// o resultado de volta nos setters. Itens: os `blocks` (2 níveis) são ACHATADOS em `ItemFlat[]`
// (uma linha por VarRow persistida, chaveada pelo itemId) p/ o mergeLinhas — mesmo `id` que o
// diff da RPC usa. O merge é POR LINHA (id), não por célula. Ver molde OC Aviamento.
type DraftHead = {
  numero_pedido: string;
  responsavel_nome: string;
  empresa_id: string | null;
  representante_id: string | null;
  data_pedido: string;
  data_prevista_entrega: string;
  data_nota_entrada: string; // ISO ou "" (spec 2026-09-24)
  prazo_pagamento: string;
  quantidade_prazos: number;
  nfs: { url: string; data?: string }[];
  parcelas_recebimento: ParcelaRec[];
};
type ItemFlat = {
  id: string | null;
  etiqueta_id: string;
  variante_etiqueta_id: string | null;
  quantidade_pedida: number | null;
  quantidade_recebida: number | null;
  preco: number | null;
};
// Achata os blocos em itens PERSISTIDOS (com itemId) p/ o mergeLinhas — mesma projeção de campos
// que o payload da RPC, mas SEM o filtro de selectedCores/markReceived (o merge compara o estado
// bruto por id). Linhas sem itemId (novas, ainda não salvas) não entram (o merge só olha `id`).
const blocksToItens = (bs: Block[]): ItemFlat[] =>
  bs.flatMap((b) =>
    b.rows
      .filter((r) => r.itemId)
      .map((r) => ({
        id: r.itemId as string,
        etiqueta_id: b.etiquetaId,
        variante_etiqueta_id: r.varianteId,
        quantidade_pedida: r.qtdPedida,
        quantidade_recebida: r.qtdRecebida,
        preco: r.preco,
      })),
  );

// Só o ramo do NULO mudou ("—"; placeholders claros, T4): o ramo do número é o de sempre, porque esta mesma função monta a OC impressa.
const fmtMoney = (v: number | null | undefined) => (v == null ? "—" : `R$ ${fmtNum(Number(v ?? 0))}`);
const fmtDate = (v: string | null | undefined) => (v ? format(parseISO(v), "dd/MM/yyyy") : "—");
const fmtTam = (t: string, formato: string) => {
  const [num, sig] = t.split("|");
  if (!sig) return t;
  if (formato === "numero") return num;
  if (formato === "letra") return sig;
  return `${sig} · ${num}`;
};
const rowLabel = (v: Variante, formato: string) =>
  [v.cor_nome, v.tamanho ? fmtTam(v.tamanho, formato) : null].filter(Boolean).join(" · ") || "Único";
const coresOf = (etq?: EtqOpt) => {
  const m = new Map<string, string | null>();
  for (const v of etq?.variantes ?? []) if (v.cor_id) m.set(v.cor_id, v.cor_nome);
  return [...m].map(([id, nome]) => ({ id, nome: nome ?? "Cor" }));
};
const hasTam = (etq?: EtqOpt) => (etq?.variantes ?? []).some((v) => v.tamanho);

function OcInsumoPage() {
  const qc = useQueryClient();
  const readOnly = useReadOnly();
  const [tab, setTab] = useState<OCStatus | "estoque">("recebido");
  const estoque = useEstoqueInsumos(tab === "estoque"); // controles no header (contextual) + tabela
  const [filterEmpresa, setFilterEmpresa] = useFilterState("oc-insumo", "Fornecedor", []);
  const respF = useResponsavelFilter("oc-insumo");
  const [openId, setOpenId] = useState<string | null>(null);
  const [openNew, setOpenNew] = useState(false);
  const [deleting, setDeleting] = useState<any | null>(null);

  const { data: ocs = [] } = useQuery({
    queryKey: ["ocs_etiqueta", tab, filterEmpresa.join(","), respF.tipo.join(","), respF.pessoaId.join(",")],
    enabled: tab !== "estoque", // a aba Estoque não lista OCs (mostra a posição de estoque)
    queryFn: async () => {
      let q = supabase.from("ocs_etiqueta" as any).select("*").eq("status", tab as OCStatus).order("created_at", { ascending: false });
      if (filterEmpresa.length) q = q.in("empresa_id", filterEmpresa);
      if (respF.nomesFiltro) q = q.in("responsavel_nome", respF.nomesFiltro.length ? respF.nomesFiltro : [SENTINEL_NOME]);
      const { data, error } = await q;
      if (error) throw error;
      return (data ?? []) as any[];
    },
  });
  const ocIds = useMemo(() => ocs.map((o) => o.id), [ocs]);
  const { data: totals = {} } = useQuery({
    queryKey: ["ocs-insumo-totals", ocIds],
    enabled: ocIds.length > 0,
    queryFn: async () => {
      const { data } = await supabase.from("ocs_etiqueta_itens" as any).select("oc_etiqueta_id, quantidade_pedida, quantidade_recebida, preco, cancelado").in("oc_etiqueta_id", ocIds);
      const m: Record<string, { previsto: number; real: number }> = {};
      for (const r of (data ?? []) as any[]) {
        if (r.cancelado) continue;
        const e = (m[r.oc_etiqueta_id] ??= { previsto: 0, real: 0 });
        e.previsto += Number(r.quantidade_pedida ?? 0) * Number(r.preco ?? 0);
        e.real += Number(r.quantidade_recebida ?? r.quantidade_pedida ?? 0) * Number(r.preco ?? 0);
      }
      return m;
    },
  });

  const { data: empresas = [] } = useQuery({
    queryKey: ["empresas-options", "insumo"],
    queryFn: async () => {
      const { data } = await supabase.from("empresas").select("id,nome_fantasia,representantes(id, nome),empresa_categorias_fornecedor(categorias_fornecedor(nome))").eq("tipo", "material").order("nome_fantasia");
      return ((data ?? []) as any[]).filter((e) => empresaTemCategoria(e, ETIQUETA_TOKENS)).map((e) => ({ id: e.id, nome_fantasia: e.nome_fantasia, representantes: e.representantes ?? [] })) as EmpresaFornecedor[];
    },
  });
  const empresaMap = useMemo(() => Object.fromEntries(empresas.map((e) => [e.id, e.nome_fantasia])), [empresas]);

  const { data: etiquetas = [] } = useQuery({
    queryKey: ["etiquetas-oc-insumo"],
    queryFn: async () => {
      const { data } = await supabase.from("etiquetas" as any).select("id, nome, preco, formato_tamanho, variantes_etiqueta(id, tamanho, cor_id, preco, cor:cor_id(nome))").order("nome");
      return ((data ?? []) as any[]).map((e) => ({
        id: e.id, nome: e.nome, preco: e.preco, formato_tamanho: e.formato_tamanho ?? "ambos",
        variantes: (e.variantes_etiqueta ?? []).map((v: any) => ({ id: v.id, tamanho: v.tamanho, cor_id: v.cor_id, cor_nome: v.cor?.nome ?? null, preco: v.preco })),
      })) as EtqOpt[];
    },
  });

  const etqMapPag = useMemo(() => Object.fromEntries(etiquetas.map((e) => [e.id, e])), [etiquetas]);

  // Monta o documento imprimível de UMA OC de insumo (busca itens; resolve etiqueta/variante).
  const montarDocModeloInsumo = async (ocId: string): Promise<OcDocModelo> => {
    const { data: oc, error: e1 } = await supabase.from("ocs_etiqueta" as any).select("*").eq("id", ocId).maybeSingle();
    if (e1) throw e1;
    const { data: rows, error: e2 } = await supabase
      .from("ocs_etiqueta_itens" as any)
      .select("etiqueta_id, variante_etiqueta_id, quantidade_pedida, preco, cancelado")
      .eq("oc_etiqueta_id", ocId);
    if (e2) throw e2;
    const its = (rows ?? []).filter((r: any) => !r.cancelado);
    const o = oc as any;
    const empresa = o?.empresa_id ? empresas.find((e) => e.id === o.empresa_id) : null;
    const rep = empresa?.representantes?.find((r) => r.id === o?.representante_id)?.nome ?? null;
    let total = 0;
    const itens: OcDocItem[] = (its as any[]).map((r) => {
      const etq = etqMapPag[r.etiqueta_id];
      const vari = etq?.variantes.find((v) => v.id === r.variante_etiqueta_id);
      const preco = Number(r.preco ?? vari?.preco ?? etq?.preco ?? 0);
      const sub = preco * Number(r.quantidade_pedida ?? 0);
      total += sub;
      const lbl = vari ? rowLabel(vari as any, etq?.formato_tamanho ?? "ambos") : "—";
      return { nome: etq?.nome ?? "—", variante: lbl, qtd: `${r.quantidade_pedida} un`, preco: fmtMoney(preco), subtotal: fmtMoney(sub) };
    });
    return {
      numero: o?.numero_pedido || "—",
      familiaLabel: "Insumos",
      emitidoEm: fmtDate(new Date().toISOString()),
      fornecedor: [{ k: "Empresa", v: empresa?.nome_fantasia ?? "—" }, { k: "Representante", v: rep ?? "—" }],
      dados: [
        { k: "Responsável", v: o?.responsavel_nome || "—" },
        { k: "Data do pedido", v: o?.data_pedido ? fmtDate(o.data_pedido) : "—" },
        { k: "Entrega prevista", v: o?.data_prevista_entrega ? fmtDate(o.data_prevista_entrega) : "—" },
        { k: "Pagamento", v: o?.prazo_pagamento ? `${o.prazo_pagamento}${o?.quantidade_prazos ? ` · ${o.quantidade_prazos} parcela(s)` : ""}` : "—" },
      ],
      colunasItem: { nome: "Insumo", variante: "Cor / Tamanho", qtd: "Qtd pedida", preco: "Preço un.", subtotal: "Subtotal" },
      itens,
      totalPrevisto: fmtMoney(total),
    };
  };

  const invalidate = () => ["ocs_etiqueta", "ocs-insumo-totals", "parcelas", "sidebar-badges", "estoque-insumos"].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));

  const deleteMut = useMutation({
    mutationFn: async (oc: any) => { const { error } = await supabase.from("ocs_etiqueta" as any).delete().eq("id", oc.id); if (error) throw error; },
    onSuccess: () => { toast.success("OC excluída."); setDeleting(null); invalidate(); },
    onError: (e: any) => toast.error(mensagemErro(e, "Erro ao excluir.")),
  });

  const emptyMsg = tab === "encomendado" ? "Nenhuma OC encomendada." : "Nenhuma OC recebida.";

  return (
    <div className="container mx-auto p-3 sm:p-6 space-y-6 max-sm:pb-24">
      <header className="flex flex-col items-start gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-4">
        <div className="flex min-w-0 items-start gap-3">
          <Package className="h-7 w-7 text-primary mt-0.5 shrink-0" />
          <div className="min-w-0">
            <h1 className="font-display text-xl font-semibold tracking-tight truncate">OC Insumo</h1>
            <p className="text-sm text-muted-foreground mt-1">Ordens de compra de insumos (etiquetas/tags), por variante.</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          {tab === "estoque" ? (
            <>
              <SearchToggle value={estoque.search} onChange={estoque.setSearch} placeholder="Insumo ou cor" />
              <Button variant="outline" size="sm" className="hidden md:inline-flex" onClick={() => printWithImages()}>
                <Printer className="h-4 w-4 mr-1" /> Imprimir
              </Button>
              <FilterButton filters={estoque.filtros} />
            </>
          ) : (
            <FilterButton filters={[
              { label: "Fornecedor", value: filterEmpresa, onChange: setFilterEmpresa, options: empresas.map((e) => ({ id: e.id, nome: e.nome_fantasia })) },
              ...(tab === "encomendado" ? respF.filters : []),
            ]} />
          )}
          <Button className="max-sm:hidden" onClick={() => { setOpenId(null); setOpenNew(true); }} disabled={readOnly}><Plus className="h-4 w-4 mr-1" /> Nova OC</Button>
        </div>
      </header>

      <Tabs value={tab} onValueChange={(v) => setTab(v as OCStatus | "estoque")}>
        <TabsList>
          <TabsTrigger value="recebido">Recebidos</TabsTrigger>
          <TabsTrigger value="encomendado" className="relative">Encomendados<AtrasadasBadge chave="oc_etiqueta_atrasada" /></TabsTrigger>
          <TabsTrigger value="estoque">Estoque</TabsTrigger>
        </TabsList>

        {/* Lista de OCs compartilhada por encomendado/recebido (value = aba ativa). Em "estoque"
            usa um sentinela que nunca casa, p/ a lista de OCs NÃO renderizar (a aba Estoque tem conteúdo próprio). */}
        <TabsContent value={tab === "estoque" ? "__oc-list__" : tab} className="mt-4">
          {/* Mobile: cards */}
          <div className="space-y-2 sm:hidden">
            {ocs.length === 0 && <Card className="p-6 text-center text-sm text-muted-foreground">{emptyMsg}</Card>}
            {ocs.map((o) => (
              <Card key={o.id} className="p-3 cursor-pointer active:bg-muted/50" onClick={() => { setOpenNew(false); setOpenId(o.id); }}>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-medium">{o.numero_pedido ?? "—"}</span><BolinhaFaltaNota show={faltaNotaEntrada("etiqueta", o)} />
                    <OcPrazoBadge dataPrevista={o.data_prevista_entrega} dataEntrega={o.data_entrega} status={o.status} />
                  </div>
                  <div className="text-sm text-muted-foreground truncate mt-0.5">{o.empresa_id ? empresaMap[o.empresa_id] ?? "—" : "—"}</div>
                  <div className="text-xs text-muted-foreground mt-1">
                    {tab === "encomendado"
                      ? <>Prev. {fmtDate(o.data_prevista_entrega)} · {fmtMoney((totals as any)[o.id]?.previsto ?? 0)}</>
                      : <>Entrega {fmtDate(o.data_entrega)} · {fmtMoney((totals as any)[o.id]?.real ?? 0)}</>}
                  </div>
                </div>
              </Card>
            ))}
          </div>

          {/* Desktop: tabela */}
          <Card className="hidden sm:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Nº Pedido</TableHead>
                  <TableHead>Fornecedor</TableHead>
                  <TableHead>{tab === "encomendado" ? "Data Prevista" : "Data de Entrega"}</TableHead>
                  <TableHead>{tab === "encomendado" ? "Valor Previsto" : "Valor Real"}</TableHead>
                  <TableHead>Mensagem</TableHead>
                  <TableHead></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {ocs.length === 0 && (
                  <TableRow><TableCell colSpan={6} className="text-center text-muted-foreground py-8">{emptyMsg}</TableCell></TableRow>
                )}
                {ocs.map((o) => (
                  <TableRow key={o.id} className="cursor-pointer" onClick={() => { setOpenNew(false); setOpenId(o.id); }}>
                    <TableCell className="font-medium"><span className="inline-flex items-center gap-2">{o.numero_pedido ?? "—"}<BolinhaFaltaNota show={faltaNotaEntrada("etiqueta", o)} /></span></TableCell>
                    <TableCell>{o.empresa_id ? empresaMap[o.empresa_id] ?? "—" : "—"}</TableCell>
                    <TableCell>{fmtDate(tab === "encomendado" ? o.data_prevista_entrega : o.data_entrega)}</TableCell>
                    <TableCell>{fmtMoney((totals as any)[o.id]?.[tab === "encomendado" ? "previsto" : "real"] ?? 0)}</TableCell>
                    <TableCell><OcPrazoBadge dataPrevista={o.data_prevista_entrega} dataEntrega={o.data_entrega} status={o.status} /></TableCell>
                    <TableCell className="w-16 py-0 text-right">
                      <div className="flex items-center justify-end">
                      {o.status === "encomendado" && <OcImprimirLinhaButton ocId={o.id} montarModelo={montarDocModeloInsumo} />}
                      {o.status === "encomendado" && (
                        <Button size="iconSm" variant="ghost" className="text-muted-foreground hover:text-destructive" disabled={readOnly}
                          onClick={(e) => { e.stopPropagation(); setDeleting(o); }} aria-label="Excluir">
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      )}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>
        </TabsContent>

        <TabsContent value="estoque" className="mt-4">
          <EstoqueInsumosTable state={estoque} />
        </TabsContent>
      </Tabs>

      <MobileActionBar>
        <Button className="ml-auto" onClick={() => { setOpenId(null); setOpenNew(true); }} disabled={readOnly}><Plus className="h-4 w-4 mr-1" /> Nova OC</Button>
      </MobileActionBar>

      {(openNew || openId) && (
        <OcDialog
          ocId={openId}
          empresas={empresas}
          etiquetas={etiquetas}
          onClose={() => { setOpenNew(false); setOpenId(null); }}
          onSaved={() => { invalidate(); setOpenNew(false); setOpenId(null); }}
          onDelete={() => { const oc = ocs.find((o) => o.id === openId); setOpenId(null); setOpenNew(false); if (oc) setDeleting(oc); }}
        />
      )}

      <AlertDialog open={!!deleting} onOpenChange={(o) => !o && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir OC?</AlertDialogTitle>
            <AlertDialogDescription>Esta ação não pode ser desfeita. A OC "{deleting?.numero_pedido || "sem número"}" e seus itens serão removidos.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => deleting && deleteMut.mutate(deleting)}>Excluir</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

export function OcDialog({ ocId, empresas, etiquetas, onClose, onSaved, onDelete }: {
  ocId: string | null; empresas: EmpresaFornecedor[]; etiquetas: EtqOpt[];
  onClose: () => void; onSaved: () => void; onDelete: () => void;
}) {
  const readOnly = useReadOnly();
  const qc = useQueryClient();
  const isEdit = !!ocId;
  const validarNota = useValidarDataNota(); // D7 (decidido pelo dono 24/set; trava do pedido REVOGADA 25/set): só não futura
  const etqMap = useMemo(() => Object.fromEntries(etiquetas.map((e) => [e.id, e])), [etiquetas]);

  // ── Colaboração em tempo real (merge 3-vias, clone da OC Aviamento) ──────────
  // Presença por campo (ring) + merge de conflito (rev otimista + P0409). base = último visto do
  // servidor · touched(Ref/ItemIds) = o que EU editei · revRef = rev da OC · conflitos barram Salvar.
  // Cabeçalho em states SOLTOS → montado num DraftHead p/ o mergeDraft e redistribuído nos setters;
  // itens em `blocks` (2 níveis) → achatados via blocksToItens p/ o mergeLinhas (merge POR LINHA/id).
  const [campoFocadoColab, setCampoFocadoColab] = useState<string | null>(null);
  const colabScopeRef = useRef<HTMLDivElement>(null);
  const touchedRef = useRef<Set<string>>(new Set());
  const touchedItemIdsRef = useRef<Set<string>>(new Set());
  const baseRef = useRef<{ draft: DraftHead; items: ItemFlat[] } | null>(null);
  const revRef = useRef<number | null>(null);
  const [ultimoMerge, setUltimoMerge] = useState<{ atualizados: number; conflitos: Conflito[] } | null>(null);
  const [conflitos, setConflitos] = useState<Conflito[]>([]);
  const conflitosRef = useRef<Conflito[]>([]);

  const [numero, setNumero] = useState("");
  const [empresaId, setEmpresaId] = useState<string | null>(null);
  const [repId, setRepId] = useState<string | null>(null);
  const [respNome, setRespNome] = useState("");
  const [dataPedido, setDataPedido] = useState(format(new Date(), "yyyy-MM-dd"));
  const [dataPrevista, setDataPrevista] = useState("");
  const [dataNota, setDataNota] = useState(""); // Data da Nota de Entrada (ISO ou "")
  const [prazo, setPrazo] = useState("");
  const [qtdPrazos, setQtdPrazos] = useState(1);
  const [nfs, setNfs] = useState<{ url: string; data?: string }[]>([]);
  const [parcelas, setParcelas] = useState<ParcelaRec[]>([{ data: "", recebido: false }]);
  const [status, setStatus] = useState<OCStatus>("encomendado");
  const [blocks, setBlocks] = useState<Block[]>([]);
  const [addSel, setAddSel] = useState("");
  const [confirmUnmark, setConfirmUnmark] = useState(false);
  const [secAtiva, setSecAtiva] = useState("oci-sec-pedido");
  const savingRef = useRef(false);

  // Cabeçalho corrente montado no shape do mergeDraft (mesmas chaves do payload da OC).
  const draftHead: DraftHead = {
    numero_pedido: numero,
    responsavel_nome: respNome,
    empresa_id: empresaId,
    representante_id: repId,
    data_pedido: dataPedido,
    data_prevista_entrega: dataPrevista,
    data_nota_entrada: dataNota,
    prazo_pagamento: prazo,
    quantidade_prazos: qtdPrazos,
    nfs,
    parcelas_recebimento: parcelas,
  };
  // Distribui um DraftHead (resultado do merge) de volta nos setters soltos. Só chama o setter
  // quando o valor mudou de fato (evita re-render/loop desnecessário).
  const aplicarDraftHead = (d: DraftHead) => {
    if (d.numero_pedido !== numero) setNumero(d.numero_pedido);
    if (d.responsavel_nome !== respNome) setRespNome(d.responsavel_nome);
    if (d.empresa_id !== empresaId) setEmpresaId(d.empresa_id);
    if (d.representante_id !== repId) setRepId(d.representante_id);
    if (d.data_pedido !== dataPedido) setDataPedido(d.data_pedido);
    if (d.data_prevista_entrega !== dataPrevista) setDataPrevista(d.data_prevista_entrega);
    if (d.data_nota_entrada !== dataNota) setDataNota(d.data_nota_entrada);
    if (d.prazo_pagamento !== prazo) setPrazo(d.prazo_pagamento);
    if (d.quantidade_prazos !== qtdPrazos) setQtdPrazos(d.quantidade_prazos);
    if (d.nfs !== nfs) setNfs(d.nfs);
    if (d.parcelas_recebimento !== parcelas) setParcelas(d.parcelas_recebimento);
  };
  // Espelhos SEMPRE atualizados p/ o merge no onError do save (roda após um await; ler da closure
  // descartaria teclas digitadas na janela). Ver molde OC Aviamento (draftLiveRef/itemsLiveRef).
  const draftLiveRef = useRef(draftHead); draftLiveRef.current = draftHead;
  const blocksLiveRef = useRef(blocks); blocksLiveRef.current = blocks;

  // Canal colaborativo por-registro: presença + reagir a UPDATE alheio (re-busca → merge 3-vias).
  const { presentes: presentesColab } = useColabRegistro({
    canal: ocId ? `colab:oc-insumo:${ocId}` : null,
    tabela: "ocs_etiqueta",
    registroId: ocId ?? null,
    onMudancaServidor: () => qc.invalidateQueries({ queryKey: ["oc-insumo", ocId] }),
    campoFocado: campoFocadoColab,
  });

  // Marca um campo escalar do cabeçalho como tocado por MIM (p/ o merge de conflito).
  const marcarHeadTouched = (k: keyof DraftHead) => touchedRef.current.add(String(k));
  // Marca o itemId de uma VarRow persistida como tocado (edição/inclusão/exclusão passam por aqui).
  const marcarRowTouched = (r?: VarRow) => { if (r?.itemId) touchedItemIdsRef.current.add(r.itemId); };

  // Documento imprimível da OC (pedido pro fornecedor). Itens = rows incluídas dos blocos.
  const docModelo: OcDocModelo = useMemo(() => {
    const itens: OcDocItem[] = [];
    let total = 0;
    for (const bl of blocks) {
      const nomeInsumo = etqMap[bl.etiquetaId]?.nome ?? "—";
      for (const r of bl.rows.filter((x) => x.incluido)) {
        const preco = Number(r.preco ?? 0);
        const qtd = Number(r.qtdPedida ?? 0);
        const sub = preco * qtd;
        total += sub;
        itens.push({
          nome: nomeInsumo,
          variante: r.label || "—",
          qtd: `${qtd} un`,
          preco: fmtMoney(preco),
          subtotal: fmtMoney(sub),
        });
      }
    }
    const empresaSel = empresas.find((e) => e.id === empresaId);
    const repNome = empresaSel?.representantes?.find((r) => r.id === repId)?.nome ?? null;
    return {
      numero: numero || "—",
      familiaLabel: "Insumos",
      emitidoEm: fmtDate(new Date().toISOString()),
      fornecedor: [
        { k: "Empresa", v: empresaSel?.nome_fantasia ?? "—" },
        { k: "Representante", v: repNome ?? "—" },
      ],
      dados: [
        { k: "Responsável", v: respNome || "—" },
        { k: "Data do pedido", v: dataPedido ? fmtDate(dataPedido) : "—" },
        { k: "Entrega prevista", v: dataPrevista ? fmtDate(dataPrevista) : "—" },
        { k: "Pagamento", v: prazo ? `${prazo}${qtdPrazos ? ` · ${qtdPrazos} parcela(s)` : ""}` : "—" },
      ],
      colunasItem: { nome: "Insumo", variante: "Cor / Tamanho", qtd: "Qtd pedida", preco: "Preço un.", subtotal: "Subtotal" },
      itens,
      totalPrevisto: fmtMoney(total),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [blocks, etqMap, empresas, empresaId, repId, respNome, numero, dataPedido, dataPrevista, prazo, qtdPrazos]);

  // Preview ao vivo do Nº de Pedido (só em criação): fornecedor = empresa selecionada;
  // material = insumo (etiqueta) do 1º bloco. Hook NÃO é dono do estado — só aumenta
  // numero/setNumero já existentes.
  const { onNumeroChange, placeholder: numeroPlaceholder } = useNumeroPedidoAuto({
    tipo: "insumo",
    fornecedorId: empresaId,
    materialId: blocks[0]?.etiquetaId ?? null,
    numero,
    setNumero,
    ativo: !isEdit,
  });

  // Guarda de "alterações não salvas": snapshot de TODO o estado editável (cabeçalho +
  // parcelas + NFs + blocos de insumo). Re-baseline ao semear (query async) e após salvar.
  const formState = { numero, empresaId, repId, respNome, dataPedido, dataPrevista, dataNota, prazo, qtdPrazos, nfs, parcelas, blocks };
  const { dirty: changed, markClean, reset: resetBaseline } = useDirtySnapshot(formState);

  const canShowRecebimento = isEdit && (status === "encomendado" || status === "recebido");
  const isReadOnlyRecebimento = isEdit && status === "recebido";

  const mkBlock = (etq: EtqOpt): Block => ({
    etiquetaId: etq.id,
    selectedCores: [],
    rows: etq.variantes.length > 0
      ? etq.variantes.map((v) => ({ varianteId: v.id, corId: v.cor_id, corNome: v.cor_nome, tamanho: v.tamanho, label: rowLabel(v, etq.formato_tamanho), incluido: false, qtdPedida: null, qtdRecebida: null, preco: v.preco ?? etq.preco ?? null }))
      : [{ varianteId: null, corId: null, corNome: null, tamanho: null, label: "Único", incluido: true, qtdPedida: null, qtdRecebida: null, preco: etq.preco ?? null }],
  });

  // Monta os blocos (2 níveis) a partir dos itens do servidor — mesma projeção do seed original.
  // Extraída p/ ser reusada pelo merge/onError (rebuild de um bloco vindo do servidor). `etqMap` é
  // capturado da closure (mesmas etiquetas do cadastro).
  const buildBlocks = (its: any[]): Block[] => {
    const byEtq = new Map<string, any[]>();
    for (const it of its) { const a = byEtq.get(it.etiqueta_id) ?? []; a.push(it); byEtq.set(it.etiqueta_id, a); }
    const bs: Block[] = [];
    for (const [etqId, itsE] of byEtq) {
      const etq = etqMap[etqId];
      const rows: VarRow[] = [];
      const semVar = itsE.find((it) => !it.variante_etiqueta_id);
      if (semVar) rows.push({ itemId: semVar.id, varianteId: null, corId: null, corNome: null, tamanho: null, label: "Único", incluido: true, qtdPedida: semVar.quantidade_pedida, qtdRecebida: semVar.quantidade_recebida, preco: semVar.preco });
      for (const v of etq?.variantes ?? []) {
        const item = itsE.find((it) => it.variante_etiqueta_id === v.id);
        rows.push({ itemId: item?.id, varianteId: v.id, corId: v.cor_id, corNome: v.cor_nome, tamanho: v.tamanho, label: rowLabel(v, etq!.formato_tamanho), incluido: !!item, qtdPedida: item?.quantidade_pedida ?? null, qtdRecebida: item?.quantidade_recebida ?? null, preco: item?.preco ?? v.preco ?? etq?.preco ?? null });
      }
      const selectedCores = [...new Set(rows.filter((r) => r.incluido && r.corId).map((r) => r.corId as string))];
      bs.push({ etiquetaId: etqId, selectedCores, rows });
    }
    return bs;
  };

  // Objeto DraftHead a partir da linha crua da OC (mesma projeção do seed). Usado por seed e merge.
  const headFromOc = (oc: any): DraftHead => ({
    numero_pedido: oc.numero_pedido ?? "",
    responsavel_nome: oc.responsavel_nome ?? "",
    empresa_id: oc.empresa_id ?? null,
    representante_id: oc.representante_id ?? null,
    data_pedido: oc.data_pedido ?? "",
    data_prevista_entrega: oc.data_prevista_entrega ?? "",
    data_nota_entrada: oc.data_nota_entrada ?? "",
    prazo_pagamento: oc.prazo_pagamento ?? "",
    quantidade_prazos: oc.quantidade_prazos ?? 1,
    nfs: (oc.nfs ?? []) as { url: string; data?: string }[],
    parcelas_recebimento: (Array.isArray(oc.parcelas_recebimento) && oc.parcelas_recebimento.length > 0
      ? oc.parcelas_recebimento
      : [{ data: "", recebido: false }]) as ParcelaRec[],
  });

  // Aplica o resultado do mergeLinhas (itens achatados) de volta nos `blocks` (2 níveis), POR LINHA:
  // - cada item mergeado (com id) casa com a VarRow por (etiquetaId × varianteId) — o buildBlocks já
  //   cria UMA row por variante da etiqueta, então toda variante existente tem row (incluída ou não).
  // - row cujo item DESAPARECEU do merge (removido no servidor, não-tocado) volta a incluido:false.
  // - itens de uma etiqueta SEM bloco (o outro adicionou um insumo novo) viram um bloco novo.
  // - rows minhas SEM itemId (novas, não salvas) são preservadas intactas.
  const aplicarItensMerge = (bs: Block[], itens: ItemFlat[]): Block[] => {
    const porEtqVar = new Map<string, ItemFlat>();
    for (const it of itens) porEtqVar.set(`${it.etiqueta_id}::${it.variante_etiqueta_id ?? "unico"}`, it);
    const usados = new Set<string>();
    const out = bs.map((b) => {
      const rows = b.rows.map((r) => {
        const key = `${b.etiquetaId}::${r.varianteId ?? "unico"}`;
        const it = porEtqVar.get(key);
        if (it) {
          usados.add(key);
          return { ...r, itemId: it.id ?? undefined, incluido: true, qtdPedida: it.quantidade_pedida, qtdRecebida: it.quantidade_recebida, preco: it.preco };
        }
        // Sem item correspondente no merge: se a row estava persistida (tinha itemId), foi removida
        // no servidor → desmarca; rows minhas novas (sem itemId) ficam como estão.
        if (r.itemId) return { ...r, itemId: undefined, incluido: false, qtdPedida: null, qtdRecebida: null };
        return r;
      });
      const selectedCores = [...new Set(rows.filter((r) => r.incluido && r.corId).map((r) => r.corId as string))];
      return { ...b, rows, selectedCores };
    });
    // Itens de etiquetas SEM bloco atual (insumo novo adicionado por outra pessoa): monta bloco(s).
    const novos = itens.filter((it) => !usados.has(`${it.etiqueta_id}::${it.variante_etiqueta_id ?? "unico"}`));
    if (novos.length > 0) {
      const asRows = novos.map((it) => ({ etiqueta_id: it.etiqueta_id, id: it.id, variante_etiqueta_id: it.variante_etiqueta_id, quantidade_pedida: it.quantidade_pedida, quantidade_recebida: it.quantidade_recebida, preco: it.preco }));
      for (const nb of buildBlocks(asRows)) if (!out.some((b) => b.etiquetaId === nb.etiquetaId)) out.push(nb);
    }
    return out;
  };

  // A query só BUSCA (retorna oc+items+blocks); o seed/merge acontece no useEffect abaixo (padrão OC
  // Aviamento) p/ que um refetch alheio (Realtime) faça MERGE 3-vias em vez de sobrescrever às cegas.
  const { data: ocQueryData } = useQuery({
    queryKey: ["oc-insumo", ocId],
    enabled: !!ocId,
    queryFn: async () => {
      if (!ocId) return null;
      const oc = (await supabase.from("ocs_etiqueta" as any).select("*").eq("id", ocId).maybeSingle()).data as any;
      if (!oc) return null;
      const its = ((await supabase.from("ocs_etiqueta_itens" as any).select("*").eq("oc_etiqueta_id", ocId)).data ?? []) as any[];
      return { oc, its };
    },
  });

  // Seed (1ª carga) OU merge 3-vias (refetch alheio) — clone do padrão da OC Aviamento.
  useEffect(() => {
    if (!ocQueryData?.oc) return;
    const oc = ocQueryData.oc;
    const its = ocQueryData.its;
    const freshHead = headFromOc(oc);
    const freshItens = its.map((i: any) => ({
      id: i.id as string,
      etiqueta_id: i.etiqueta_id as string,
      variante_etiqueta_id: i.variante_etiqueta_id ?? null,
      quantidade_pedida: i.quantidade_pedida ?? null,
      quantidade_recebida: i.quantidade_recebida ?? null,
      preco: i.preco ?? null,
    })) as ItemFlat[];
    revRef.current = (oc as any).rev ?? null;

    if (!baseRef.current) {
      // 1ª carga: seed normal (distribui nos setters soltos + monta blocos).
      const bs = buildBlocks(its);
      baseRef.current = { draft: freshHead, items: freshItens };
      setNumero(freshHead.numero_pedido); setRespNome(freshHead.responsavel_nome);
      setEmpresaId(freshHead.empresa_id); setRepId(freshHead.representante_id);
      setDataPedido(freshHead.data_pedido); setDataPrevista(freshHead.data_prevista_entrega); setDataNota(freshHead.data_nota_entrada);
      setPrazo(freshHead.prazo_pagamento); setQtdPrazos(freshHead.quantidade_prazos);
      setNfs(freshHead.nfs); setParcelas(freshHead.parcelas_recebimento);
      setStatus((oc.status as OCStatus) ?? "encomendado");
      setBlocks(bs);
      touchedRef.current = new Set();
      touchedItemIdsRef.current = new Set();
      conflitosRef.current = [];
      setConflitos([]);
      // Re-baseline no MESMO tick com os valores semeados (estado recém-setado está stale).
      resetBaseline({
        numero: freshHead.numero_pedido, empresaId: freshHead.empresa_id, repId: freshHead.representante_id,
        respNome: freshHead.responsavel_nome, dataPedido: freshHead.data_pedido, dataPrevista: freshHead.data_prevista_entrega, dataNota: freshHead.data_nota_entrada,
        prazo: freshHead.prazo_pagamento, qtdPrazos: freshHead.quantidade_prazos, nfs: freshHead.nfs,
        parcelas: freshHead.parcelas_recebimento, blocks: bs,
      });
      return;
    }

    // [seg s6] (P-236 = D7 A) o STATUS nao e campo do rascunho: segue SEMPRE o do servidor (B recebeu enquanto A editava → A ve
    // "recebida"; o Salvar nunca a faz voltar — o servidor tambem recusa a regressao fora do "Desmarcar recebimento").
    setStatus((oc.status as OCStatus) ?? "encomendado");
    // Refetch: MERGE em vez de sobrescrever.
    const md = mergeDraft({ base: baseRef.current.draft, draft: draftLiveRef.current, fresh: freshHead, touched: touchedRef.current });
    const ml = mergeLinhas({ base: baseRef.current.items, draft: blocksToItens(blocksLiveRef.current), fresh: freshItens, touchedIds: touchedItemIdsRef.current, removidasIds: touchedItemIdsRef.current });
    const semResultado =
      md.atualizados.length === 0 && md.conflitos.length === 0 &&
      ml.atualizadas.length === 0 && ml.conflitos.length === 0;
    if (semResultado) {
      // No-op (inclui o refetch que o onError do save P0409 já processou): não tocar em nenhum state.
      // Merge SEM resultado: nenhum conflito de LINHA foi recalculado, logo nenhum vale mais (o servidor apagou a linha, ou a outra pessoa
      // reverteu): descarta-os — "usar o novo" neles ressuscitaria linha inexistente ou desfaria a reversão alheia.
      const restantes = semConflitosDeLinha(conflitosRef.current);
      if (restantes.length !== conflitosRef.current.length) {
        conflitosRef.current = restantes;
        setConflitos(restantes);
        setUltimoMerge((prev) => (prev ? { ...prev, conflitos: prev.conflitos.filter((c) => !c.path.startsWith("linha:")) } : prev));
      }
      baseRef.current = { draft: freshHead, items: freshItens };
      return;
    }
    if (md.atualizados.length > 0 || md.conflitos.length > 0) aplicarDraftHead(md.valor);
    if (ml.atualizadas.length > 0 || ml.conflitos.length > 0) setBlocks((bs) => aplicarItensMerge(bs, ml.linhas));
    // Conflitos ainda NÃO resolvidos continuam na lista (um eco de OUTRA linha não pode destravar o Salvar) e a base das linhas em
    // conflito NÃO avança — senão o próximo merge daria o conflito por resolvido e o Salvar apagaria a edição alheia.
    const todosConflitos = juntarConflitos(conflitosRef.current, [...md.conflitos, ...ml.conflitos]);
    conflitosRef.current = todosConflitos;
    setConflitos(todosConflitos);
    setUltimoMerge({ atualizados: md.atualizados.length + ml.atualizadas.length, conflitos: todosConflitos });
    baseRef.current = { draft: freshHead, items: baseSemAvancarEmConflito(baseRef.current.items, freshItens, todosConflitos) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ocQueryData]);

  // Resolução de conflito (ColabBanner): "usar o novo" grava o valor do servidor; "manter meu" só
  // remove o conflito. path escalar = nome do campo; path de item = `linha:${id}`. Espelha OC Aviamento.
  const ROTULO_CONFLITO_INS: Record<string, string> = {
    numero_pedido: "Número do Pedido", empresa_id: "Fornecedor", representante_id: "Representante",
    responsavel_nome: "Responsável", data_pedido: "Data do Pedido", data_prevista_entrega: "Data Prevista de Entrega",
    data_nota_entrada: ROTULO_DATA_NOTA, prazo_pagamento: "Prazo de Pagamento", quantidade_prazos: "Nº de parcelas",
    parcelas_recebimento: "Parcelas de recebimento", nfs: "Notas Fiscais",
  };
  const rotuloConflito = (path: string) =>
    path.startsWith("linha:") ? "Item (insumo)" : (ROTULO_CONFLITO_INS[path] ?? path);
  const resolverPorPath = (path: string, escolha: "meu" | "dele") => {
    const c = conflitosRef.current.find((x) => x.path === path);
    // A base dessa linha passa a ser o que o servidor tem (a base das linhas em conflito não avançou no merge): não reaparece como conflito.
    if (c && path.startsWith("linha:") && baseRef.current)
      baseRef.current = { ...baseRef.current, items: baseComLinhaResolvida(baseRef.current.items, path.slice("linha:".length), (c.dele ?? null) as ItemFlat | null) };
    if (c && escolha === "dele") {
      if (path.startsWith("linha:")) {
        const id = path.slice("linha:".length);
        // Aplica o valor do servidor p/ ESTA linha (ou a remoção) na row correspondente.
        const it = (c.dele ?? null) as ItemFlat | null;
        const ausente = !blocksLiveRef.current.some((b) => b.rows.some((r) => r.itemId === id));
        if (it && ausente && baseRef.current && draftLiveRef.current.empresa_id !== baseRef.current.draft.empresa_id) {
          // Eu o removera ao trocar de fornecedor: devolvê-lo misturaria insumos do fornecedor antigo na OC do novo.
          toast.warning("Este item era de outro fornecedor e não foi trazido de volta, porque a OC mudou. Adicione-o de novo, se ainda precisar.");
          // (o id segue "removido" — senão o próximo merge o traria de volta como "linha nova do servidor")
        } else {
          setBlocks((bs) => (it && !bs.some((b) => b.rows.some((r) => r.itemId === id)) ? restaurarItemRemovido(bs, it) : aplicarUmItem(bs, id, it)));
          touchedItemIdsRef.current.delete(id);
        }
      } else {
        const d = { ...draftLiveRef.current, [path]: c.dele } as DraftHead;
        aplicarDraftHead(d);
        touchedRef.current.delete(path);
      }
    }
    conflitosRef.current = conflitosRef.current.filter((x) => x.path !== path);
    setConflitos(conflitosRef.current);
    if (conflitosRef.current.length === 0) setUltimoMerge(null);
  };
  // Aplica o valor do servidor de UM item (por id) numa row específica dos blocos (resolução "usar o
  // novo" de um conflito de linha). `it==null` = o servidor removeu → desmarca a row.
  const aplicarUmItem = (bs: Block[], id: string, it: ItemFlat | null): Block[] =>
    bs.map((b) => ({
      ...b,
      rows: b.rows.map((r) => {
        if (r.itemId !== id) return r;
        if (!it) return { ...r, itemId: undefined, incluido: false, qtdPedida: null, qtdRecebida: null };
        return { ...r, incluido: true, qtdPedida: it.quantidade_pedida, qtdRecebida: it.quantidade_recebida, preco: it.preco };
      }),
    }));
  // "Usar o novo" num conflito de linha que EU removi (bloco/fornecedor): a row nem existe mais nos blocos — devolve o item do servidor
  // (na row da variante, se o bloco da etiqueta voltou a existir; senão num bloco novo).
  const restaurarItemRemovido = (bs: Block[], it: ItemFlat): Block[] => {
    let achou = false;
    const out = bs.map((b) => {
      if (b.etiquetaId !== it.etiqueta_id) return b;
      const rows = b.rows.map((r) => {
        if (achou || r.itemId || r.varianteId !== it.variante_etiqueta_id) return r;
        achou = true;
        return { ...r, itemId: it.id ?? undefined, incluido: true, qtdPedida: it.quantidade_pedida, qtdRecebida: it.quantidade_recebida, preco: it.preco };
      });
      return { ...b, rows, selectedCores: [...new Set(rows.filter((r) => r.incluido && r.corId).map((r) => r.corId as string))] };
    });
    if (achou) return out;
    const asRow = { etiqueta_id: it.etiqueta_id, id: it.id, variante_etiqueta_id: it.variante_etiqueta_id, quantidade_pedida: it.quantidade_pedida, quantidade_recebida: it.quantidade_recebida, preco: it.preco };
    const nb = buildBlocks([asRow])[0];
    if (!nb) return out;
    if (!out.some((b) => b.etiquetaId === it.etiqueta_id)) return [...out, nb];
    // o bloco da etiqueta já existe mas sem row desta variante (ex.: "Único"): acrescenta só a row restaurada
    return out.map((b) => {
      if (b.etiquetaId !== it.etiqueta_id) return b;
      const rows = [...b.rows, ...nb.rows.filter((r) => r.itemId === it.id)];
      return { ...b, rows, selectedCores: [...new Set(rows.filter((r) => r.incluido && r.corId).map((r) => r.corId as string))] };
    });
  };
  const temConflito = conflitos.length > 0;

  const addInsumo = (id: string) => {
    setAddSel("");
    if (!id || blocks.some((b) => b.etiquetaId === id)) return;
    const etq = etqMap[id];
    if (etq) setBlocks((bs) => [...bs, mkBlock(etq)]);
  };
  const rmBlock = (bi: number) =>
    setBlocks((bs) => {
      bs[bi]?.rows.forEach(marcarRowTouched); // um bloco removido apaga seus itens persistidos
      return bs.filter((_, j) => j !== bi);
    });
  const updRow = (bi: number, ri: number, patch: Partial<VarRow>) =>
    setBlocks((bs) => bs.map((b, j) => {
      if (j !== bi) return b;
      marcarRowTouched(b.rows[ri]);
      return { ...b, rows: b.rows.map((r, k) => (k === ri ? { ...r, ...patch } : r)) };
    }));
  const toggleCor = (bi: number, corId: string, checked: boolean) =>
    setBlocks((bs) => bs.map((b, j) => {
      if (j !== bi) return b;
      const etq = etqMap[b.etiquetaId];
      const sizes = hasTam(etq); // sem tamanho: selecionar a cor já inclui a variante única daquela cor
      b.rows.forEach((r) => { if (r.corId === corId) marcarRowTouched(r); }); // incluir/excluir toca os itens da cor
      const selectedCores = checked ? [...b.selectedCores, corId] : b.selectedCores.filter((c) => c !== corId);
      const rows = b.rows.map((r) => (r.corId === corId ? { ...r, incluido: checked ? (sizes ? r.incluido : true) : false } : r));
      return { ...b, selectedCores, rows };
    }));

  const disponiveis = etiquetas.filter((e) => !blocks.some((b) => b.etiquetaId === e.id));
  const derivedEntrega = parcelas.length > 0 ? ([...parcelas].map((p) => p.data).filter(Boolean).sort().slice(-1)[0] ?? "") : "";
  const todasParcelasOk = parcelas.length > 0 && parcelas.every((p) => !!p.data && p.recebido === true);

  const getMissing = () => {
    const m: string[] = [];
    if (parcelas.length === 0) m.push("Defina a quantidade de parcelas de recebimento");
    if (!parcelas.every((p) => !!p.data)) m.push("Preencha as datas de todas as parcelas de recebimento");
    if (!parcelas.every((p) => p.recebido === true)) m.push("Marque todas as parcelas como recebidas");
    if (!blocks.some((b) => b.rows.some((r) => r.incluido))) m.push("Selecione ao menos uma variante");
    return m;
  };

  // [camada C2 · P-262 A] Remover TODOS os insumos e Salvar apaga os itens no servidor: antes pergunta "Apagar todos os N itens da OC …?"
  // e só ao confirmar manda a marca explícita (`_oc._apagar_itens`; a trava da C1 recusa o Salvar vazio sem ela).
  const { pedir: pedirConfirmacao, dialog: dialogConfirmacao } = useConfirmacao();
  const apagarTudoRef = useRef(false);

  const save = useMutation({
    mutationFn: async (markReceived: boolean) => {
      // Guard SÍNCRONO contra salvar com conflito pendente (o `disabled={temConflito}` do botão é
      // state assíncrono — não barra um 2º mutate no mesmo tick). Sem isto, após um P0409 o revRef já
      // avançou p/ o rev fresco, então um save escapado bateria a trava e sobrescreveria em silêncio a
      // edição do outro no campo em conflito (lição da Onda 2, espelhada da OC Aviamento).
      if (conflitosRef.current.length > 0)
        throw new RecusaEsperadaError("Resolva os conflitos listados no aviso no topo antes de salvar.");
      { const erroNota = validarNota(dataNota, dataPedido); if (erroNota) throw new RecusaEsperadaError(erroNota); } // D7

      // OC Insumo RECEBIDA: caminho ESTREITO — grava SÓ a Data da Nota, sem remontar a OC a
      // partir da tela (ruling do controlador, 2026-09-25). O save completo (`salvar_oc_etiqueta`)
      // manda o payload inteiro reconstruído dos states soltos; numa OC recebida isso arrisca apagar
      // itens (ex.: se o Fornecedor foi trocado, `blocks` fica vazio) e refazer as parcelas não pagas
      // com dado estipulado pela tela (preço nulo→cadastro, `data_entrega` recalculada, `cancelado`
      // sempre false). O gatilho `trg_nota_entrada_recalc` do servidor já recalcula os vencimentos.
      if (isEdit && isReadOnlyRecebimento) {
        const { data: rows, error } = await supabase
          .from("ocs_etiqueta" as any)
          .update({ data_nota_entrada: payloadDataNota(dataNota) } as any)
          .eq("id", ocId as string)
          .eq("rev", revRef.current as any)
          .select("id, rev");
        if (error) throw error;
        if (!rows || rows.length === 0) {
          // 0 linhas = alguém salvou no meio (mesmo tratamento/mensagem do P0409 do save completo).
          const err: any = new Error("Outra pessoa salvou este registro agora há pouco.");
          err.code = "P0409";
          throw err;
        }
        revRef.current = (rows[0] as any).rev ?? revRef.current;
        return;
      }

      const finalStatus: OCStatus = markReceived ? "recebido" : status;
      const itens = blocks.flatMap((b) => {
        const etq = etqMap[b.etiquetaId];
        const noColors = coresOf(etq).length === 0;
        return b.rows
          .filter((r) => r.incluido && (noColors || r.corId == null || b.selectedCores.includes(r.corId)))
          .map((r) => ({
            id: r.itemId ?? null, etiqueta_id: b.etiquetaId, variante_etiqueta_id: r.varianteId,
            quantidade_pedida: r.qtdPedida, quantidade_recebida: markReceived ? (r.qtdRecebida ?? r.qtdPedida) : r.qtdRecebida,
            preco: r.preco, cancelado: false,
          }));
      });
      const lastDate = parcelas.map((p) => p.data).filter(Boolean).sort().slice(-1)[0] ?? null;
      const payload = {
        numero_pedido: numero || null, responsavel_nome: respNome || null, empresa_id: empresaId, representante_id: repId,
        data_pedido: dataPedido || null, data_prevista_entrega: dataPrevista || null,
        data_entrega: finalStatus === "recebido" ? lastDate : null,
        prazo_pagamento: prazo || null, quantidade_prazos: qtdPrazos, nf_url: nfs[0]?.url ?? null, nfs,
        data_nota_entrada: payloadDataNota(dataNota), // chave SEMPRE presente: "" limpa
        parcelas_recebimento: parcelas, status: finalStatus,
      };
      // [camada C2 · P-262 A] payload vazio + o servidor TEM itens (os que seriam apagados) => exige a confirmação.
      const apagarItens = exigirConfirmacaoApagarTudo({ nPayload: itens.length, nServidor: (qc.getQueryData<typeof ocQueryData>(["oc-insumo", ocId])?.its ?? ocQueryData?.its ?? []).length, confirmado: apagarTudoRef.current });
      const { error } = await supabase.rpc("salvar_oc_etiqueta" as any, {
        _oc_id: isEdit ? ocId : null, _oc: apagarItens ? { ...payload, [MARCA_APAGAR_TUDO_ITENS_OC]: true } : payload, _itens: itens,
        _rev_base: isEdit ? revRef.current : null, // P0409 se outra pessoa salvou no meio
      });
      if (error) throw error;
    },
    onSuccess: () => { apagarTudoRef.current = false; toast.success("OC salva"); markClean(); invalidarVencimentos(qc); onSaved(); },
    onError: async (e: any, markReceived: boolean) => {
      // [camada C2 · P-262 A] Salvar iria esvaziar a OC: abre o "Apagar todos os N itens da OC …?". Cancelar não grava nada (os itens
      // continuam removidos no rascunho); Confirmar salva de novo COM a marca.
      if (ehApagarTudoPendente(e)) {
        // Trocar o fornecedor esvazia os blocos sem a pessoa clicar em remover: o texto não pode dizer "Você removeu".
        const trocouFornecedor = ((ocQueryData?.oc as { empresa_id?: string | null } | null | undefined)?.empresa_id ?? null) !== (draftLiveRef.current.empresa_id ?? null);
        pedirConfirmacao({
          ...textoApagarTodosItensOc({ familia: "insumo", n: e.n, numeroOc: draftLiveRef.current.numero_pedido, motivo: trocouFornecedor ? "troca_fornecedor" : "removeu" }),
          onConfirmar: () => {
            if (savingRef.current) return;
            apagarTudoRef.current = true;
            savingRef.current = true;
            save.mutate(markReceived, { onSettled: () => { savingRef.current = false; } });
          },
        });
        return;
      }
      apagarTudoRef.current = false; // sem retry automático nesta tela: qualquer outra saída encerra a confirmação
      if (e?.code === "P0409") {
        // Alguém salvou no meio: recarrega o servidor e faz o merge 3-vias (mantém minhas edições,
        // sinaliza conflito onde EU e o servidor divergimos). O usuário resolve e salva de novo.
        toast.warning("Alguém salvou esta OC agora — confira os itens em conflito.");
        const oc = (await supabase.from("ocs_etiqueta" as any).select("*").eq("id", ocId!).maybeSingle()).data as any;
        if (!oc) return;
        setStatus((oc.status as OCStatus) ?? "encomendado"); // [seg s6] status sempre o do servidor
        const its = ((await supabase.from("ocs_etiqueta_itens" as any).select("*").eq("oc_etiqueta_id", ocId!)).data ?? []) as any[];
        const freshHead = headFromOc(oc);
        const freshItens = its.map((i: any) => ({
          id: i.id as string, etiqueta_id: i.etiqueta_id as string, variante_etiqueta_id: i.variante_etiqueta_id ?? null,
          quantidade_pedida: i.quantidade_pedida ?? null, quantidade_recebida: i.quantidade_recebida ?? null, preco: i.preco ?? null,
        })) as ItemFlat[];
        const base = baseRef.current ?? { draft: freshHead, items: freshItens };
        const md = mergeDraft({ base: base.draft, draft: draftLiveRef.current, fresh: freshHead, touched: touchedRef.current });
        const ml = mergeLinhas({ base: base.items, draft: blocksToItens(blocksLiveRef.current), fresh: freshItens, touchedIds: touchedItemIdsRef.current, removidasIds: touchedItemIdsRef.current });
        aplicarDraftHead(md.valor);
        setBlocks((bs) => aplicarItensMerge(bs, ml.linhas));
        const todos = juntarConflitos(conflitosRef.current, [...md.conflitos, ...ml.conflitos]);
        conflitosRef.current = todos;
        setConflitos(todos);
        setUltimoMerge({ atualizados: md.atualizados.length + ml.atualizadas.length, conflitos: todos });
        baseRef.current = { draft: freshHead, items: baseSemAvancarEmConflito(base.items, freshItens, todos) };
        revRef.current = (oc as any).rev ?? null;
      } else {
        // [seg s6] OC recebida por outra pessoa no meio: relê (o status passa a "recebida" na tela)
        if (String(e?.message ?? "").startsWith("oc_recebida_so_desmarcar:")) qc.invalidateQueries({ queryKey: ["oc-insumo", ocId] });
        toast.error(mensagemErro(e, "Erro ao salvar"));
      }
    },
  });
  const unmark = useMutation({
    mutationFn: async () => { const { error } = await supabase.rpc("desmarcar_recebimento_oc_etiqueta" as any, { _oc_id: ocId }); if (error) throw error; },
    onSuccess: () => { toast.success("OC voltou para Encomendado."); setConfirmUnmark(false); invalidarVencimentos(qc); onSaved(); },
    onError: (e: any) => toast.error(mensagemErro(e, "Erro")),
  });
  const doSave = (markReceived: boolean) => {
    if (savingRef.current || save.isPending) return;
    if (markReceived && !todasParcelasOk) {
      const miss = getMissing();
      toast.error("Não é possível marcar como recebido", { description: miss.length ? miss.join(" • ") : undefined });
      return;
    }
    savingRef.current = true;
    save.mutate(markReceived, { onSettled: () => { savingRef.current = false; } });
  };
  const setNumParcelas = (n: number) => {
    const q = Math.max(1, Math.min(24, n || 1));
    setParcelas((prev) => Array.from({ length: q }, (_, i) => prev[i] ?? { data: "", recebido: false }));
  };

  // O OcDialog só monta quando aberto; em modo somente-leitura os inputs ficam
  // desabilitados, então `changed` permanece falso naturalmente.
  const dirty = changed;

  // §O: seções numeradas + trilho de âncoras (espelha OC Tecido / OC P.Acabado).
  // Recebimento só existe após salvar → trancada (cadeado) na criação.
  const secoes: SecaoOc[] = [
    { id: "oci-sec-pedido", n: 1, label: "Pedido" },
    { id: "oci-sec-insumos", n: 2, label: "Insumos" },
    { id: "oci-sec-anexos", n: 3, label: "Anexos", locked: !isEdit },
    { id: "oci-sec-recebimento", n: 4, label: "Recebimento", locked: !isEdit },
  ];
  const irParaSecao = (id: string) => {
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
    setSecAtiva(id);
  };
  const onBodyScroll = (e: React.UIEvent<HTMLDivElement>) => {
    const topo = e.currentTarget.getBoundingClientRect().top;
    let atual = secoes[0]?.id ?? "oci-sec-pedido";
    for (const s of secoes) {
      if (s.locked) continue;
      const el = document.getElementById(s.id);
      if (el && el.getBoundingClientRect().top - topo <= 40) atual = s.id;
    }
    if (atual !== secAtiva) setSecAtiva(atual);
  };

  return (
    <>
    <OcModalShell isEdit={isEdit} onClose={onClose} dirty={dirty} discardMessage="Há alterações não salvas nesta OC de insumo.">
        <div className="shrink-0 space-y-1">
          <Breadcrumb items={[{ label: "Entrada & Saída" }, { label: "OC Insumo" }, { label: numero || "OC" }]} />
          <DialogHeader>
            <div className="flex items-center gap-2">
              <DialogTitle>{isEdit ? `OC ${numero || "Insumo"}` : "Nova OC de Insumo"}</DialogTitle>
              <UnsavedIndicator show={dirty} className="ml-auto shrink-0" />
            </div>
          </DialogHeader>
          {/* Banner de colaboração: presença + "alguém salvou agora" + resolução de conflito. */}
          <ColabBanner
            presentes={presentesColab}
            ultimoMerge={ultimoMerge}
            conflitos={conflitos}
            onResolver={resolverPorPath}
            rotulo={rotuloConflito}
          />
        </div>

        <div className="flex min-h-0 gap-4">
          <OcAnchorRail secoes={secoes} ativa={secAtiva} onIr={irParaSecao} />
          <div
            ref={colabScopeRef}
            className="min-w-0 flex-1 space-y-6 overflow-y-auto"
            onScroll={onBodyScroll}
            onFocusCapture={(e) => {
              const scope = colabScopeRef.current;
              setCampoFocadoColab(scope ? pathDoElemento(e.target as HTMLElement, scope) : null);
            }}
            onBlurCapture={() => setCampoFocadoColab(null)}
          >
          <ColabPresenceOverlay presentes={presentesColab} scopeRef={colabScopeRef} />
          <section id="oci-sec-pedido" className="scroll-mt-2 space-y-4">
          <OcSecTitle n={1}>Pedido</OcSecTitle>
          <AvisoFaltaNota show={faltaNotaEntrada("etiqueta", { status, data_nota_entrada: dataNota })} familia="etiqueta" ocId={ocId} />
          <div className="grid sm:grid-cols-2 gap-3">
            <div className="grid gap-1"><Label>Número do Pedido</Label><Input value={numero} onChange={(e) => { marcarHeadTouched("numero_pedido"); onNumeroChange(e.target.value); }} placeholder={numeroPlaceholder} disabled={readOnly || isReadOnlyRecebimento} /></div>
            <div className="grid gap-1"><Label>Fornecedor</Label>
              {/* Trocar de EMPRESA limpa os blocos (insumos são por empresa; itens de outra empresa
                  virariam órfãos). Trocar só o representante mantém os blocos. Travado com a OC
                  recebida (fix 2026-09-25): sem isso, o Salvar completo mandaria itens=[] e o servidor
                  apagaria os itens recebidos + as parcelas não pagas (não é mais alcançável de qualquer
                  forma agora que o Salvar da OC recebida usa o caminho estreito — trava mantida por
                  clareza e paridade com Aviamento). */}
              <FornecedorSelect empresas={empresas} empresaId={empresaId} representanteId={repId} onChange={(emp, rep) => { marcarHeadTouched("empresa_id"); marcarHeadTouched("representante_id"); if (emp !== empresaId) { blocks.forEach((b) => b.rows.forEach(marcarRowTouched)); setBlocks([]); } setEmpresaId(emp); setRepId(rep); }} disabled={readOnly || isReadOnlyRecebimento} placeholder="Sem fornecedor" />
            </div>
            <div className="grid gap-1"><Label>Responsável</Label>
              <ResponsavelSelect nome={respNome} onChange={(n) => { marcarHeadTouched("responsavel_nome"); setRespNome(n ?? ""); }} disabled={readOnly || isReadOnlyRecebimento} />
            </div>
            <div className="grid gap-1"><Label>Prazo de Pagamento</Label>
              <Input value={prazo} placeholder="ex. 30/60/90" disabled={readOnly || isReadOnlyRecebimento}
                onChange={(e) => { const v = e.target.value; const parts = v.split("/").map((s) => s.trim()).filter(Boolean); marcarHeadTouched("prazo_pagamento"); marcarHeadTouched("quantidade_prazos"); setPrazo(v); setQtdPrazos(Math.max(1, Math.min(6, parts.length || 1))); }} />
            </div>
            <div className="grid gap-1"><Label>Data do Pedido</Label><DateField value={dataPedido} onChange={(e) => { marcarHeadTouched("data_pedido"); setDataPedido(e.target.value); }} disabled={readOnly || isReadOnlyRecebimento} /></div>
            <div className="grid gap-1"><Label>Data Prevista de Entrega</Label><DateField value={dataPrevista} onChange={(e) => { marcarHeadTouched("data_prevista_entrega"); setDataPrevista(e.target.value); }} disabled={readOnly || isReadOnlyRecebimento} /></div>
            <div className="grid gap-1"><Label>Qtd. Parcelas de Recebimento</Label>
              <NumberInput type="number" integer min={1} max={24} value={parcelas.length || 1} onChange={(e) => { marcarHeadTouched("parcelas_recebimento"); setNumParcelas(parseInt(e.target.value, 10)); }} disabled={isReadOnlyRecebimento || readOnly} />
            </div>
          </div>
          </section>

          <section id="oci-sec-insumos" className="scroll-mt-2 space-y-4">
          <OcSecTitle
            n={2}
            right={!isReadOnlyRecebimento ? (
              <Select value={addSel} onValueChange={addInsumo} disabled={readOnly}>
                <SelectTrigger className="h-8 w-56 max-sm:w-44"><SelectValue placeholder="Adicionar insumo…" /></SelectTrigger>
                <SelectContent>
                  {disponiveis.length === 0 ? <div className="p-2 text-xs text-muted-foreground">Todos adicionados.</div>
                    : disponiveis.map((e) => <SelectItem key={e.id} value={e.id}>{e.nome}</SelectItem>)}
                </SelectContent>
              </Select>
            ) : undefined}
          >Insumos</OcSecTitle>

          {blocks.length === 0 ? (
            <p className="text-sm text-muted-foreground">Adicione um insumo, escolha as cores e marque as variantes desta OC.</p>
          ) : blocks.map((b, bi) => {
            const etq = etqMap[b.etiquetaId];
            const cores = coresOf(etq);
            const showQtdReceb = canShowRecebimento;
            const visibleRows = b.rows.map((r, ri) => ({ r, ri })).filter(({ r }) => cores.length === 0 || r.corId == null || b.selectedCores.includes(r.corId));
            return (
              <Card key={b.etiquetaId} className="p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-medium">{etq?.nome ?? "—"}</span>
                  {!isReadOnlyRecebimento && <Button size="iconSm" variant="ghost" onClick={() => rmBlock(bi)} aria-label="Remover insumo"><X className="h-4 w-4" /></Button>}
                </div>

                {cores.length > 0 && (
                  <div className="flex flex-wrap gap-x-4 gap-y-1.5">
                    <span className="text-xs text-muted-foreground self-center">Cores:</span>
                    {cores.map((c) => (
                      <label key={c.id} className="flex items-center gap-1.5 text-xs cursor-pointer">
                        <Checkbox checked={b.selectedCores.includes(c.id)} onCheckedChange={(v) => toggleCor(bi, c.id, !!v)} disabled={isReadOnlyRecebimento} />
                        {c.nome}
                      </label>
                    ))}
                  </div>
                )}

                {visibleRows.length === 0 ? (
                  <p className="text-xs text-muted-foreground">{cores.length > 0 ? "Selecione uma ou mais cores acima." : "—"}</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs border">
                      <thead className="bg-muted/50"><tr>
                        <th className="px-2 py-1 w-8"></th>
                        <th className="px-2 py-1 text-left">Variante</th>
                        <th className="px-2 py-1">Qtd Pedida</th>
                        {showQtdReceb && <th className="px-2 py-1">Qtd Recebida</th>}
                        <th className="px-2 py-1">Preço unit.</th>
                      </tr></thead>
                      <tbody>
                        {visibleRows.map(({ r, ri }) => (
                          <tr key={ri} className="border-t">
                            <td className="px-2 py-1 text-center">
                              <Checkbox checked={r.incluido} onCheckedChange={(v) => updRow(bi, ri, { incluido: !!v })} disabled={isReadOnlyRecebimento} />
                            </td>
                            <td className="px-2 py-1">{r.label}</td>
                            <td className="px-2 py-1">
                              <NumberInput type="number" className="max-md:w-24" placeholder="ex. 0,00" value={r.qtdPedida ?? ""} data-colab-path={`insumo-qtd-ped:${b.etiquetaId}:${r.varianteId ?? "unico"}`} onChange={(e) => updRow(bi, ri, { qtdPedida: e.target.value === "" ? null : Number(e.target.value) })} disabled={!r.incluido || isReadOnlyRecebimento} />
                            </td>
                            {showQtdReceb && (
                              <td className="px-2 py-1">
                                <NumberInput type="number" className="max-md:w-24" placeholder="ex. 0,00" value={r.qtdRecebida ?? ""} data-colab-path={`insumo-qtd-rec:${b.etiquetaId}:${r.varianteId ?? "unico"}`} onChange={(e) => updRow(bi, ri, { qtdRecebida: e.target.value === "" ? null : Number(e.target.value) })} disabled={!r.incluido || readOnly || isReadOnlyRecebimento} />
                              </td>
                            )}
                            <td className="px-2 py-1">
                              <NumberInput type="number" className="max-md:w-24" placeholder="ex. 0,00" value={r.preco ?? ""} data-colab-path={`insumo-preco:${b.etiquetaId}:${r.varianteId ?? "unico"}`} onChange={(e) => updRow(bi, ri, { preco: e.target.value === "" ? null : Number(e.target.value) })} disabled={!r.incluido || isReadOnlyRecebimento} />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </Card>
            );
          })}
          </section>

          {!isEdit && (
            <div className="flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-800 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-300">
              <span>Os <b>Anexos</b> e o <b>Recebimento</b> ficam disponíveis depois de salvar a OC (salvou → reabra e registre a chegada).</span>
            </div>
          )}

          {isEdit && (
            <section id="oci-sec-anexos" className="scroll-mt-2 space-y-4">
              <OcSecTitle n={3}>Anexos</OcSecTitle>
              <div className="grid gap-1.5">
                <Label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Notas Fiscais</Label>
                <NfList value={nfs} onChange={(v) => { marcarHeadTouched("nfs"); setNfs(v); }} uploadFn={(f) => uploadFile(f, "nf")} readOnly={readOnly || isReadOnlyRecebimento} />
              </div>
            </section>
          )}

          {isEdit && (
            <section id="oci-sec-recebimento" className="scroll-mt-2 space-y-4">
              <OcSecTitle n={4}>Recebimento</OcSecTitle>
              {/* Data da Nota de Entrada (spec 2026-09-24): topo do Recebimento — é
                  quando se recebe. `disabled` só por PERMISSÃO (`readOnly`) — NUNCA por
                  `isReadOnlyRecebimento`: na OC Insumo RECEBIDA este é o ÚNICO campo
                  editável (o resto do Recebimento trava por `isReadOnlyRecebimento`,
                  ver `disabled` das parcelas logo abaixo). */}
              <CampoDataNotaEntrada value={dataNota} onChange={(v) => { marcarHeadTouched("data_nota_entrada"); setDataNota(v); }} disabled={readOnly} />
              <div className="grid gap-2">
                <Label className="text-sm">Parcelas de Recebimento</Label>
                {parcelas.length === 0 ? (
                  <p className="text-xs text-muted-foreground">Defina a quantidade de parcelas no campo acima.</p>
                ) : (
                  <div className="space-y-2">
                    {parcelas.map((p, idx) => (
                      <div key={idx} className="flex items-center gap-3 rounded-md border p-2">
                        <span className="text-xs font-medium w-20">Parcela {idx + 1}</span>
                        <DateField className="flex-1 max-w-[200px]" value={p.data} disabled={isReadOnlyRecebimento}
                          data-colab-path={`insumo-parcela-data:${idx}`}
                          onChange={(e) => { marcarHeadTouched("parcelas_recebimento"); setParcelas((arr) => arr.map((x, j) => (j === idx ? { ...x, data: e.target.value } : x))); }} />
                        <label className="flex items-center gap-2 text-xs">
                          <Checkbox checked={p.recebido} disabled={isReadOnlyRecebimento}
                            onCheckedChange={(c) => { marcarHeadTouched("parcelas_recebimento"); setParcelas((arr) => arr.map((x, j) => (j === idx ? { ...x, recebido: !!c } : x))); }} />
                          Recebida
                        </label>
                      </div>
                    ))}
                  </div>
                )}
                <div className="text-sm"><OcPrazoBadge dataPrevista={dataPrevista} dataEntrega={derivedEntrega} status={status} /></div>
              </div>
            </section>
          )}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0 border-t bg-background -mx-6 -mb-6 px-6 py-3 max-md:-mx-4 max-md:-mb-4 max-md:px-4">
          <OcVoltarButton onClose={onClose} navegaNaLeitura />
          <Button variant="outline" onClick={() => printWithImages()} aria-label="Imprimir pedido"><Printer className="h-4 w-4 md:mr-1" /><span className="max-md:sr-only">Imprimir</span></Button>
          {isEdit && status === "encomendado" && !readOnly && (
            <Button variant="destructive" onClick={onDelete} aria-label="Excluir"><Trash2 className="h-4 w-4 md:mr-1" /><span className="max-md:sr-only">Excluir</span></Button>
          )}
          <div className="ml-auto flex gap-2">
            {canShowRecebimento && (
              isReadOnlyRecebimento
                ? <Button variant="outline" onClick={() => setConfirmUnmark(true)} disabled={unmark.isPending}>Desmarcar Recebido</Button>
                : <Button variant="secondary" onClick={() => doSave(true)} disabled={save.isPending || temConflito} title={temConflito ? "Resolva os conflitos antes de salvar" : undefined}>Marcar Recebido</Button>
            )}
            {/* Salvar sempre aparece, mesmo com a OC recebida — paridade com OC Tecido/Aviamento (achado S3 do
                QA da Task 12): sem ele, a Data da Nota de Entrada (que continua editável) não tinha como gravar
                depois de receber. Com a OC recebida, este botão roda o caminho ESTREITO (acima, no `save`):
                grava SÓ `data_nota_entrada`, sem remontar cabeçalho/itens/parcelas — todo o resto do
                formulário (inclusive a Qtd Recebida dos itens) já está `disabled` por `isReadOnlyRecebimento`. Com a OC NÃO recebida, roda o save
                completo de sempre. */}
            <Button onClick={() => doSave(false)} disabled={save.isPending || temConflito} title={temConflito ? "Resolva os conflitos antes de salvar" : undefined}>Salvar</Button>
          </div>
        </div>
        <OcDocumentoPrint modelo={docModelo} />
    </OcModalShell>

      {dialogConfirmacao}

      <AlertDialog open={confirmUnmark} onOpenChange={setConfirmUnmark}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Desmarcar recebimento?</AlertDialogTitle>
            <AlertDialogDescription>A OC volta para Encomendado e as parcelas não pagas são removidas.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={(e) => { e.preventDefault(); unmark.mutate(); }}>Desmarcar</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

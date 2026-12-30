import { useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { mensagemErro } from "@/lib/erro-mensagem";
import { supabase } from "@/integrations/supabase/client";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Button } from "@/components/ui/button";
import { ChevronRight, X, Clock, Home } from "lucide-react";
import { useArtigosTecido, type ArtigoTec } from "@/lib/plan-tecido/useArtigosTecido";
import { fmtMetros, type OcSituacaoResumo } from "@/lib/plan-tecido/calc";
import { OcAplicadaPicker } from "./OcAplicadaPicker";
import { cn } from "@/lib/utils";
import { CLASSE_OPCOES_NORMAIS, CLASSE_PLACEHOLDER } from "@/lib/placeholder";

type PaletaRow = { artigo_id: string; papel: string };

/** Linha "OCs que cobrem" da Paleta = a MESMA conta da "Situação por OC" (est #12 / P-189 A). */
export function linhasOcsPaleta(ocs: readonly OcSituacaoResumo[]) {
  return ocs.map((o) => ({ oc_tecido_id: o.oc_tecido_id, numero_pedido: o.numero, status: o.status, pedida: o.pedida, demanda: o.demanda }));
}

/**
 * "Insumos da coleção": tecidos e forros da coleção (adicionados à mão OU já usados pelos cards) +
 * as OCs da coleção, com status (encomendado × em casa).
 * ⚠️ Aposentada da tela desde a Fase 3.1 (9e4dd648, jul/2026) — o componente não é montado. Se voltar: est #12 /
 * P-189 A (dono 01/out) — as OCs NÃO vêm mais de `plan_tecido_cobertura_ocs` (2 fontes, pedida cheia): o pai passa
 * `ocs` = `resumoOcsColecao(...)` (calc.ts), a MESMA lista (união das 4 fontes da Situação) e os MESMOS metros
 * (Pedida e Demanda repartida pela prioridade do vínculo, D5; sem cards reprovados, P-198 A) da "Situação por OC".
 */
export function PaletaColecao({ colecaoId, emUso = [], ocs }: { colecaoId: string; emUso?: PaletaRow[]; ocs: readonly OcSituacaoResumo[] }) {
  const qc = useQueryClient();
  const { artigoMap, tecidoArtigos, forroArtigos } = useArtigosTecido();
  const [addTec, setAddTec] = useState("");
  const [addFor, setAddFor] = useState("");

  const { data: paleta = [] } = useQuery({
    queryKey: ["plan-tecido-paleta", colecaoId],
    queryFn: async () =>
      (((await supabase.from("plan_tecido_paleta" as any).select("artigo_id, papel").eq("colecao_id", colecaoId)).data ?? []) as unknown as PaletaRow[]),
  });

  // OCs da coleção = a MESMA lista/metros da "Situação por OC" (P-189 A) — vêm prontas do pai.
  const ocsCobertura = linhasOcsPaleta(ocs);

  const salvar = useMutation({
    mutationFn: async (itens: PaletaRow[]) => {
      const { error } = await supabase.rpc("plan_tecido_set_paleta" as any, { _colecao_id: colecaoId, _itens: itens });
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["plan-tecido-paleta", colecaoId] });
      qc.invalidateQueries({ queryKey: ["plan-tecido-paleta-papel", colecaoId] });
    },
    onError: (e) => toast.error(mensagemErro(e, "Não foi possível salvar a paleta.")),
  });

  const add = (artigoId: string, papel: "tecido" | "forro") => {
    if (!artigoId || paleta.some((p) => p.artigo_id === artigoId && p.papel === papel)) return;
    salvar.mutate([...paleta, { artigo_id: artigoId, papel }]);
  };
  const remove = (p: PaletaRow) =>
    salvar.mutate(paleta.filter((x) => !(x.artigo_id === p.artigo_id && x.papel === p.papel)));

  const manuais = (papel: string) => paleta.filter((p) => p.papel === papel);
  // "em uso" pelos cards, que NÃO estão na paleta manual (read-only)
  const usados = (papel: string) => {
    const man = new Set(manuais(papel).map((p) => p.artigo_id));
    return emUso.filter((p) => p.papel === papel && !man.has(p.artigo_id));
  };
  const nome = (id: string) => artigoMap.get(id)?.nome ?? "—";
  const totalItens = useMemo(() => {
    const s = new Set<string>();
    for (const p of [...paleta, ...emUso]) s.add(`${p.artigo_id}|${p.papel}`);
    return s.size;
  }, [paleta, emUso]);

  const linhaAdd = (label: string, papel: "tecido" | "forro", opcoes: ArtigoTec[], val: string, setVal: (s: string) => void) => {
    const jaTem = new Set([...manuais(papel), ...emUso.filter((p) => p.papel === papel)].map((p) => p.artigo_id));
    return (
      <div>
        <div className="mb-1 flex flex-wrap items-center gap-1">
          <span className="mr-1 text-[11px] font-medium text-muted-foreground">{label}</span>
          {manuais(papel).length === 0 && usados(papel).length === 0 && <span className="text-[11px] text-muted-foreground">nenhum</span>}
          {manuais(papel).map((p) => (
            <span key={`m-${p.artigo_id}`} className="inline-flex items-center gap-1 rounded-full border bg-muted/40 px-2 py-0.5 text-[11px]">
              <span className="max-w-[10rem] truncate">{nome(p.artigo_id)}</span>
              <button className="text-muted-foreground hover:text-foreground" onClick={() => remove(p)} title="Remover"><X className="h-3 w-3" /></button>
            </span>
          ))}
          {usados(papel).map((p) => (
            <span key={`u-${p.artigo_id}`} className="inline-flex items-center gap-1 rounded-full border border-dashed bg-background px-2 py-0.5 text-[11px] text-muted-foreground" title="Já usado por um card da coleção">
              <span className="max-w-[10rem] truncate">{nome(p.artigo_id)}</span>
              <span className="text-[9px]">em uso</span>
            </span>
          ))}
        </div>
        <div className="flex items-center gap-1">
          <select className={cn("min-w-0 flex-1 rounded border bg-background px-2 py-1 text-xs", !val && CLASSE_PLACEHOLDER, !val && CLASSE_OPCOES_NORMAIS)} value={val}
            onChange={(e) => { setVal(""); add(e.target.value, papel); }}>
            <option value="">Adicionar {papel}…</option>
            {opcoes.filter((a) => !jaTem.has(a.id)).map((a) => (
              <option key={a.id} value={a.id}>{a.nome}{a.unidade_medida === "kg" ? " [kg]" : ""}</option>
            ))}
          </select>
        </div>
      </div>
    );
  };

  return (
    <Collapsible defaultOpen className="rounded-lg border">
      <CollapsibleTrigger className="flex min-h-[44px] w-full items-center gap-2 px-3 text-sm font-medium [&[data-state=open]>svg]:rotate-90">
        <ChevronRight className="h-4 w-4 transition-transform" />
        Insumos da coleção
        <span className="ml-auto text-[10px] text-muted-foreground">{totalItens} item(ns)</span>
      </CollapsibleTrigger>
      <CollapsibleContent className="space-y-3 border-t p-3">
        {linhaAdd("Tecidos", "tecido", tecidoArtigos, addTec, setAddTec)}
        {linhaAdd("Forros", "forro", forroArtigos, addFor, setAddFor)}
        <div className="border-t pt-2">
          <div className="mb-1 text-[11px] font-medium text-muted-foreground">OCs</div>
          {/* OCs da coleção (acompanhamento), com status (encomendado × em casa) — Pedida e Demanda desta coleção,
              os mesmos números da "Situação por OC". */}
          {ocsCobertura.length === 0 && (
            <p className="mb-2 text-[11px] text-muted-foreground">Nenhuma OC na Situação por OC desta coleção.</p>
          )}
          {ocsCobertura.length > 0 && (
            <div className="mb-2 space-y-0.5">
              {ocsCobertura.map((o) => (
                <div key={o.oc_tecido_id} className="flex items-center gap-1 text-[11px]" title={`${o.status === "recebido" ? "Em casa (recebido)" : "Encomendado"} — Pedida ${fmtMetros(o.pedida)} m · Demanda desta coleção ${fmtMetros(o.demanda)} m`}>
                  {o.status === "recebido" ? <Home className="h-3 w-3 text-emerald-600" /> : <Clock className="h-3 w-3 text-amber-600" />}
                  <span className="flex-1 truncate">{o.numero_pedido || "OC"}</span>
                  <span className="shrink-0 tabular-nums text-muted-foreground">dem. {fmtMetros(o.demanda)} de {fmtMetros(o.pedida)} m · {o.status === "recebido" ? "em casa" : "encomendado"}</span>
                </div>
              ))}
            </div>
          )}
          <OcAplicadaPicker colecaoId={colecaoId} />
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}

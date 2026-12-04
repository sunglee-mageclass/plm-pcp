import { useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Pencil, Save, X } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { mensagemErro } from "@/lib/erro-mensagem";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { UnsavedIndicator } from "@/components/shared/UnsavedIndicator";
import { useReadOnly } from "@/components/RequirePermission";

type Linha = { id: string; nome: string; markup: number | null };

const mult = (v: number | null) => (v == null ? "—" : `${Number(v).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 2 })}×`);

/**
 * Aba "Configurações (markups-base por linha)" da tela de Markup Avançado.
 * Edita `linhas.markup` (o markup IDEAL da linha; −10%/+10%/média são derivados). Editar/Salvar
 * próprio (independente da matriz) — mesma coluna que o cadastro de Linha (`LinhasCard`) grava.
 */
export function MarkupConfigTab({ somenteLeitura }: { somenteLeitura: boolean }) {
  const qc = useQueryClient();
  const roCtx = useReadOnly();
  const bloqueado = somenteLeitura || roCtx;

  const { data: linhas = [], isLoading } = useQuery({
    queryKey: ["markup-config-linhas"],
    queryFn: async () => {
      const { data, error } = await supabase.from("linhas").select("id, nome, markup").order("nome");
      if (error) throw error;
      return (data ?? []) as Linha[];
    },
  });

  // contagem de produtos por linha (só exibição)
  const { data: porLinha = {} } = useQuery({
    queryKey: ["markup-config-contagem"],
    queryFn: async () => {
      const { data, error } = await supabase.from("modelos").select("linha_id").not("linha_id", "is", null);
      if (error) throw error;
      const m: Record<string, number> = {};
      for (const r of (data ?? []) as { linha_id: string | null }[]) {
        if (r.linha_id) m[r.linha_id] = (m[r.linha_id] ?? 0) + 1;
      }
      return m;
    },
  });

  const [editando, setEditando] = useState(false);
  const [rascunho, setRascunho] = useState<Record<string, string>>({});

  const baseStr = useMemo(() => JSON.stringify(linhas.map((l) => [l.id, l.markup])), [linhas]);
  const dirty = useMemo(() => {
    if (!editando) return false;
    return linhas.some((l) => {
      const r = rascunho[l.id];
      if (r === undefined) return false;
      const n = r.trim() === "" ? null : Number(r.replace(",", "."));
      return (n ?? null) !== (l.markup ?? null);
    });
  }, [editando, rascunho, linhas]);

  const salvar = useMutation({
    mutationFn: async () => {
      const updates = linhas
        .filter((l) => rascunho[l.id] !== undefined)
        .map((l) => {
          const raw = rascunho[l.id].trim().replace(",", ".");
          const n = raw === "" ? null : Number(raw);
          return { id: l.id, markup: n != null && Number.isFinite(n) && n > 0 ? n : null };
        })
        .filter((u) => u.markup !== (linhas.find((l) => l.id === u.id)?.markup ?? null));
      for (const u of updates) {
        const { error } = await supabase.from("linhas").update({ markup: u.markup }).eq("id", u.id);
        if (error) throw error;
      }
      return updates.length;
    },
    onSuccess: (n) => {
      toast.success(n ? "Markups-base salvos." : "Nada para salvar.");
      setEditando(false);
      setRascunho({});
      void qc.invalidateQueries({ queryKey: ["markup-config-linhas"] });
      void qc.invalidateQueries({ queryKey: ["markup-matriz"] });
    },
    onError: (e) => toast.error(mensagemErro(e, "Não foi possível salvar os markups-base.")),
  });

  const entrarEdicao = () => {
    setRascunho(Object.fromEntries(linhas.map((l) => [l.id, l.markup == null ? "" : String(l.markup)])));
    setEditando(true);
  };
  const cancelar = () => {
    setEditando(false);
    setRascunho({});
  };

  return (
    <div className="mx-auto max-w-3xl" key={baseStr}>
      <div className="mb-3 flex items-center justify-end gap-2">
        <UnsavedIndicator show={dirty} className="mr-auto" />
        {!editando ? (
          <Button variant="outline" size="sm" disabled={bloqueado} onClick={entrarEdicao}>
            <Pencil className="mr-1.5 h-3.5 w-3.5" /> Editar
          </Button>
        ) : (
          <>
            <Button variant="outline" size="sm" onClick={cancelar}>
              <X className="mr-1.5 h-3.5 w-3.5" /> Cancelar
            </Button>
            <Button size="sm" disabled={!dirty || salvar.isPending} onClick={() => salvar.mutate()}>
              <Save className="mr-1.5 h-3.5 w-3.5" /> Salvar
            </Button>
          </>
        )}
      </div>

      <div className="mb-4 rounded-md border border-primary/30 bg-primary/5 px-4 py-3 text-center text-sm text-primary">
        <b>Markups-base por linha.</b> A loja preseta o markup desejado por linha. <b>−10%</b>/<b>+10%</b> = margem de
        erro; <b>Média</b> = centro. No avançado é o ponto de partida que a combinação refina.
      </div>

      {isLoading ? (
        <div className="py-8 text-center text-sm text-muted-foreground">Carregando…</div>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Linha</TableHead>
              <TableHead className="text-center">−10% (mín)</TableHead>
              <TableHead className="text-center">Markup desejado</TableHead>
              <TableHead className="text-center">+10% (máx)</TableHead>
              <TableHead className="text-center">Média</TableHead>
              <TableHead className="text-center">Nº de produtos</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {linhas.map((l) => {
              const mkAtual = editando
                ? (() => {
                    const r = rascunho[l.id];
                    if (r === undefined || r.trim() === "") return l.markup;
                    const n = Number(r.replace(",", "."));
                    return Number.isFinite(n) ? n : l.markup;
                  })()
                : l.markup;
              const r10 = (v: number | null, f: number) => (v == null ? null : Math.round(v * f * 100) / 100);
              return (
                <TableRow key={l.id}>
                  <TableCell className="font-semibold">{l.nome}</TableCell>
                  <TableCell className="text-center text-destructive tabular-nums">{mult(r10(mkAtual, 0.9))}</TableCell>
                  <TableCell className="text-center">
                    {editando ? (
                      <Input
                        type="number"
                        step="0.1"
                        min="0"
                        className="mx-auto h-8 w-20 text-center tabular-nums"
                        value={rascunho[l.id] ?? ""}
                        onChange={(e) => setRascunho((s) => ({ ...s, [l.id]: e.target.value }))}
                      />
                    ) : (
                      <span className="font-bold text-primary tabular-nums">{mult(l.markup)}</span>
                    )}
                  </TableCell>
                  <TableCell className="text-center text-emerald-600 tabular-nums dark:text-emerald-400">{mult(r10(mkAtual, 1.1))}</TableCell>
                  <TableCell className="text-center tabular-nums">{mult(mkAtual)}</TableCell>
                  <TableCell className="text-center tabular-nums">{porLinha[l.id] ?? 0}</TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}
    </div>
  );
}

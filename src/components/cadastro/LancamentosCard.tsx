import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Pencil, Plus, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { mensagemErro } from "@/lib/erro-mensagem";
import { useActiveTenantId } from "@/hooks/useActiveTenantId";
import { chaveLancamentoOpcoes, useLancamentoOpcoes } from "@/hooks/useLancamentoOpcoes";
import { nomeEhOutroNumero, type LancamentoOpcao } from "@/lib/lancamentos-opcoes";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger,
} from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";

/**
 * Cadastro dedicado do LANÇAMENTO (Cadastro › Atributos › Lançamentos) — fora do AttributeTab genérico (a lista mora em
 * `lancamento_opcoes`, que só muda pelas RPCs). Cada item = NÚMERO interno fixo (é o que os cards guardam) + NOME editável (letra,
 * número ou palavra; não vazio nem repetido na loja). Renomear muda a exibição em todo lugar, sem regravar card nenhum. Adicionar =
 * próximo número da loja. Remover só se ninguém usa (RPC recusa `lancamento_em_uso: N`; a lixeira já vem desabilitada, com "em uso (N ocorrências)")
 * e nunca a ÚLTIMA opção (RPC recusa `lancamento_ultima_opcao`; a lixeira fica desabilitada quando só resta 1 linha). Só o banco SEM a tabela
 * (`tabelaAusente`) deixa o card só-leitura com o padrão 1..5; tabela vazia é editável ("Novo lançamento" visível).
 * Desenho: `docs/superpowers/specs/2026-12-11-lancamentos-atributo-design.md`.
 */

const chaveUso = (tenantId: string) => ["lancamento-opcoes-uso", tenantId] as const;

export function LancamentosCard({ readOnly, onChanged }: { readOnly?: boolean; onChanged?: () => void }) {
  const qc = useQueryClient();
  const tenantId = useActiveTenantId();
  const { lista, pronto, erro, ehPadrao, tabelaAusente, refetch } = useLancamentoOpcoes();

  // Uso por número (RPC): erro NÃO vira "sem uso" — sem a contagem a lixeira fica travada (não se apaga às cegas).
  const usoQ = useQuery({
    queryKey: chaveUso(tenantId),
    enabled: !!tenantId && !ehPadrao,
    retry: 1,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("lancamento_opcoes_uso" as any);
      if (error) throw error;
      const m = new Map<number, number>();
      for (const r of (Array.isArray(data) ? data : []) as { numero?: unknown; qtd?: unknown }[]) m.set(Number(r.numero), Number(r.qtd) || 0);
      return m;
    },
  });
  const uso = usoQ.data;

  const travado = !!readOnly || ehPadrao;
  const aposMudar = () => {
    qc.invalidateQueries({ queryKey: chaveLancamentoOpcoes(tenantId) });
    qc.invalidateQueries({ queryKey: chaveUso(tenantId) });
    onChanged?.();
  };

  // ── Adicionar ──────────────────────────────────────────
  const [novoOpen, setNovoOpen] = useState(false);
  const [novoNome, setNovoNome] = useState("");
  const criarMut = useMutation({
    mutationFn: async () => {
      const nome = novoNome.trim();
      if (!nome) throw new Error("Informe o nome do lançamento.");
      const { error } = await supabase.rpc("lancamento_opcao_salvar" as any, { _id: null, _nome: nome });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Lançamento adicionado.");
      setNovoOpen(false); setNovoNome("");
      aposMudar();
    },
    onError: (e: unknown) => toast.error(mensagemErro(e, "Erro ao adicionar o lançamento.")),
  });

  // ── Renomear (inline) ──────────────────────────────────
  const [editId, setEditId] = useState<string | null>(null);
  const [edNome, setEdNome] = useState("");
  const salvarMut = useMutation({
    mutationFn: async (id: string) => {
      const nome = edNome.trim();
      if (!nome) throw new Error("Informe o nome do lançamento.");
      const { error } = await supabase.rpc("lancamento_opcao_salvar" as any, { _id: id, _nome: nome });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Lançamento renomeado.");
      setEditId(null);
      aposMudar();
    },
    onError: (e: unknown) => toast.error(mensagemErro(e, "Erro ao renomear o lançamento.")),
  });

  // ── Remover ────────────────────────────────────────────
  const [delRow, setDelRow] = useState<LancamentoOpcao | null>(null);
  const excluirMut = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.rpc("lancamento_opcao_excluir" as any, { _id: id });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Lançamento removido.");
      setDelRow(null);
      aposMudar();
    },
    onError: (e: unknown) => { setDelRow(null); toast.error(mensagemErro(e, "Erro ao remover o lançamento.")); aposMudar(); },
  });

  const rows = useMemo(() => lista, [lista]);
  const emUso = (o: LancamentoOpcao): number | null => (uso ? (uso.get(o.numero) ?? 0) : null);

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          Cada lançamento tem um <strong>número interno fixo</strong> (é o que fica gravado nos produtos) e um <strong>nome</strong> que você pode trocar
          por número, letra ou palavra. Ao renomear, o nome muda em todo lugar onde o lançamento aparece.
        </p>
        <Dialog open={novoOpen} onOpenChange={(o) => { setNovoOpen(o); if (!o) setNovoNome(""); }}>
          {!travado && (
            <DialogTrigger asChild>
              <Button size="sm" className="shrink-0"><Plus className="h-4 w-4 sm:mr-1" /><span className="max-sm:sr-only">Novo lançamento</span></Button>
            </DialogTrigger>
          )}
          <DialogContent>
            <DialogHeader><DialogTitle>Novo lançamento</DialogTitle></DialogHeader>
            <div className="grid gap-1">
              <Label htmlFor="lancamento-novo-nome">Nome</Label>
              <Input
                id="lancamento-novo-nome" value={novoNome} autoFocus placeholder="ex.: A, Verão, 6"
                onChange={(e) => setNovoNome(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter" && novoNome.trim() && !criarMut.isPending) criarMut.mutate(); }}
              />
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setNovoOpen(false)}>Cancelar</Button>
              <Button onClick={() => criarMut.mutate()} disabled={criarMut.isPending || !novoNome.trim()}>Adicionar</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>

      {erro && (
        <p className="text-sm text-destructive">
          Não foi possível carregar os lançamentos.{" "}
          <button type="button" className="underline" onClick={() => void refetch()}>Tentar de novo</button>
        </p>
      )}
      {tabelaAusente && (
        <p className="text-xs text-muted-foreground">
          Esta loja ainda usa os lançamentos padrão (1 a 5). Para renomear, adicionar ou remover, o banco precisa ser atualizado.
        </p>
      )}
      {pronto && !ehPadrao && rows.length === 0 && (
        <p className="text-xs text-muted-foreground">
          Nenhum lançamento cadastrado. Use “Novo lançamento” para adicionar o primeiro.
        </p>
      )}

      <div className="rounded-md border max-md:border-0">
        <Table className="card-table">
          <TableHeader>
            <TableRow>
              <TableHead>Nome</TableHead>
              <TableHead className="w-28">Nº interno</TableHead>
              <TableHead className="w-32">Uso</TableHead>
              <TableHead className="w-24 text-right">Ações</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((o) => {
              const editing = editId === o.id;
              const n = emUso(o);
              const ultima = rows.length <= 1; // a loja nunca fica sem lançamento (o servidor recusa `lancamento_ultima_opcao`)
              const bloqueadoPorUso = n == null || n > 0;
              return (
                <TableRow key={o.id}>
                  <TableCell>
                    {editing
                      ? <Input
                          value={edNome} autoFocus className="h-8" aria-label="Nome do lançamento"
                          onChange={(e) => setEdNome(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" && edNome.trim() && !salvarMut.isPending) salvarMut.mutate(o.id);
                            if (e.key === "Escape") setEditId(null);
                          }}
                        />
                      : <span className="text-sm">{o.nome}</span>}
                    {!editing && nomeEhOutroNumero(o) && (
                      <p className="mt-0.5 text-xs text-amber-700 dark:text-amber-300">
                        O nome “{o.nome}” é um número diferente do nº interno ({o.numero}). Ao importar ou colar uma planilha, “{o.nome}” vale este
                        lançamento (o nome vale antes do número).
                      </p>
                    )}
                  </TableCell>
                  <TableCell data-label="Nº interno">
                    <span className="text-xs text-muted-foreground tabular-nums">{o.numero}</span>
                  </TableCell>
                  <TableCell data-label="Uso">
                    <span className="text-xs text-muted-foreground">
                      {ehPadrao ? "—" : n == null ? (usoQ.isError ? "não verificado" : "…") : n > 0 ? `em uso (${n} ${n === 1 ? "ocorrência" : "ocorrências"})` : "sem uso"}
                    </span>
                  </TableCell>
                  <TableCell data-label="Ações" className="text-right">
                    {travado ? (
                      <span className="text-xs text-muted-foreground">—</span>
                    ) : editing ? (
                      <div className="flex justify-end gap-1">
                        <Button size="iconSm" variant="ghost" title="Salvar" aria-label="Salvar nome" disabled={salvarMut.isPending || !edNome.trim()} onClick={() => salvarMut.mutate(o.id)}><Check className="h-4 w-4" /></Button>
                        <Button size="iconSm" variant="ghost" title="Cancelar" aria-label="Cancelar" onClick={() => setEditId(null)}><X className="h-4 w-4" /></Button>
                      </div>
                    ) : (
                      <div className="flex justify-end gap-1">
                        <Button size="iconSm" variant="ghost" title="Renomear" aria-label="Renomear" onClick={() => { setEditId(o.id); setEdNome(o.nome); }}><Pencil className="h-4 w-4" /></Button>
                        <Button
                          size="iconSm" variant="ghost" aria-label="Remover"
                          disabled={ultima || bloqueadoPorUso}
                          title={
                            ultima ? "A loja precisa ter pelo menos um lançamento — não pode remover o último"
                              : n == null ? "Verificando o uso…"
                              : n > 0 ? `Em uso (${n} ${n === 1 ? "ocorrência" : "ocorrências"}) — não pode ser removido`
                              : "Remover"
                          }
                          onClick={() => setDelRow(o)}
                        ><Trash2 className="h-4 w-4 text-destructive" /></Button>
                      </div>
                    )}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>

      <AlertDialog open={delRow != null} onOpenChange={(o) => { if (!o) setDelRow(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remover “{delRow?.nome}”?</AlertDialogTitle>
            <AlertDialogDescription>
              Nenhum registro usa este lançamento. Ele sai de todas as listas.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              disabled={excluirMut.isPending}
              onClick={() => delRow && excluirMut.mutate(delRow.id)}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Remover
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

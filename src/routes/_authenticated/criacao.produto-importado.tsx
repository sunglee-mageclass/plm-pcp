import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { Globe } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { ModuloDesligadoAviso } from "@/components/shared/ModuloDesligadoAviso";
import { useTenantModules } from "@/hooks/useTenantModules";
import { RequirePermission } from "@/components/RequirePermission";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { ArrowDownAZ, ArrowDownZA } from "lucide-react";
import { useSort } from "@/components/shared/sort";
import { SearchToggle } from "@/components/shared/filters";
import { ProdutosEncontradosPaPi } from "@/components/shared/ProdutosEncontradosPaPi";
import { TextoNenhumaColecao } from "@/components/shared/TextoNenhumaColecao";
import { useBuscaColecaoSub } from "@/hooks/useBuscaColecaoSub";
import { ProdutoImportadoSheet } from "@/components/produto-importado/ProdutoImportadoSheet";

// Coleção e subcoleção ABERTAS vivem na URL (?colecao=&sub=) — mesmo padrão de Produto
// Acabado / Plan. Tecido (F5/Voltar preservam onde o usuário estava; tela endereçável).
type ProdutoImportadoSearch = { colecao?: string; sub?: string; focoProduto?: string };

export const Route = createFileRoute("/_authenticated/criacao/produto-importado")({
  validateSearch: (s: Record<string, unknown>): ProdutoImportadoSearch => ({
    colecao: typeof s.colecao === "string" && s.colecao ? s.colecao : undefined,
    sub: typeof s.sub === "string" && s.sub ? s.sub : undefined,
    // Lupa de produto da lista: abre a coleção já focando este produto (o Sheet resolve a sub pelo nome dele e destaca o card).
    focoProduto: typeof s.focoProduto === "string" && s.focoProduto ? s.focoProduto : undefined,
  }),
  // O gate de módulo (PageDef.gate = produto_importado) é aplicado pelo `RequirePermission` (rota guardada, com `pronto`),
  // pela sidebar/hub e pelas RPCs (tenant_module_enabled) — [modularidade F1] a corrida da URL direta acabou.
  component: () => (
    <RequirePermission page="criacao_produto_importado">
      <ProdutoImportadoListPage />
    </RequirePermission>
  ),
});

type ColecaoRow = { id: string; nome: string; tipo: string | null; status: string | null; mes_id: string | null; ano_id: string | null };
type Opt = { id: string; nome: string };

function useOpts(table: string, key = "nome") {
  return useQuery({
    queryKey: ["opt", table, key],
    queryFn: async () => {
      const { data, error } = await supabase
        .from(table as any)
        .select(`id, ${key}`)
        .order(table === "meses" ? "ordem" : key);
      if (error) throw error;
      return (data ?? []).map((r: any) => ({ id: r.id, nome: r[key] })) as Opt[];
    },
  });
}

const TIPO_LABEL: Record<string, string> = { orcamento: "Orçamento", poder_venda: "Poder de venda" };

function ProdutoImportadoListPage() {
  const { isModuleEnabled, isLoading } = useTenantModules();
  const navigate = useNavigate({ from: Route.fullPath });
  const { colecao: openColecaoId, sub: subAberta, focoProduto } = Route.useSearch();

  const { data: colecoes = [] } = useQuery({
    queryKey: ["produto-importado-colecoes"],
    queryFn: async () =>
      ((await supabase.from("colecoes").select("id, nome, tipo, status, mes_id, ano_id").order("created_at", { ascending: false })).data ?? []) as ColecaoRow[],
  });
  const { data: contagens = {} } = useQuery({
    queryKey: ["produto-importado-contagem-por-colecao"],
    queryFn: async () => {
      const { data, error } = await supabase.from("produtos_importados" as any).select("colecao_id");
      if (error) throw error;
      const m: Record<string, number> = {};
      for (const r of (data ?? []) as unknown as { colecao_id: string | null }[]) if (r.colecao_id) m[r.colecao_id] = (m[r.colecao_id] ?? 0) + 1;
      return m;
    },
  });

  const { data: meses = [] } = useOpts("meses", "mes");
  const { data: anos = [] } = useOpts("anos", "ano");

  const [fMes, setFMes] = useState("all");
  const [fAno, setFAno] = useState("all");
  const [search, setSearch] = useState("");
  const { matchColecao } = useBuscaColecaoSub(); // busca por nome de coleção OU de subcoleção contida

  const filtered = useMemo(() => {
    return colecoes.filter((c) => {
      if (fMes !== "all" && c.mes_id !== fMes) return false;
      if (fAno !== "all" && c.ano_id !== fAno) return false;
      if (!matchColecao(c.id, c.nome ?? "", search)) return false;
      return true;
    });
  }, [colecoes, fMes, fAno, search, matchColecao]);

  const sort = useSort(filtered, { key: "nome" });
  const nomeDe = (opts: Opt[], id: string | null) => opts.find((o) => o.id === id)?.nome ?? null;

  // O módulo Produto Importado é guardado pelo `RequirePermission` (PageDef.gate). O planejador também é organizado pelas
  // coleções do OTB (MODULE_DEPS): sem OTB, o aviso padrão.
  if (isLoading) return null;
  if (!isModuleEnabled("otb")) return <ModuloDesligadoAviso modulos={["otb"]} />;

  return (
    <div className="p-4 sm:p-6">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <Globe className="mt-0.5 h-7 w-7 shrink-0 text-primary" />
          <div className="min-w-0">
            <h1 className="font-display text-xl font-semibold tracking-tight">Produto Importado</h1>
            <p className="mt-0.5 text-sm text-muted-foreground">Escolha uma coleção para planejar produtos importados (compra do exterior).</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <SearchToggle value={search} onChange={setSearch} placeholder="Buscar coleção ou subcoleção…" />
          <Button variant="outline" size="sm" className="gap-1" onClick={() => sort.toggle("nome")} title="Ordenar por nome">
            {sort.sortDir === "asc" ? <ArrowDownAZ className="h-4 w-4" /> : <ArrowDownZA className="h-4 w-4" />}
            <span className="hidden sm:inline">{sort.sortDir === "asc" ? "A–Z" : "Z–A"}</span>
          </Button>
        </div>
      </div>
      <div className="mb-4 flex flex-wrap gap-2">
        <select className="h-9 rounded-md border bg-background px-2 text-sm" value={fMes} onChange={(e) => setFMes(e.target.value)}>
          <option value="all">Todos os meses</option>
          {meses.map((m) => <option key={m.id} value={m.id}>{m.nome}</option>)}
        </select>
        <select className="h-9 rounded-md border bg-background px-2 text-sm" value={fAno} onChange={(e) => setFAno(e.target.value)}>
          <option value="all">Todos os anos</option>
          {anos.map((a) => <option key={a.id} value={a.id}>{a.nome}</option>)}
        </select>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {sort.sorted.map((c) => (
          <button
            key={c.id}
            type="button"
            onClick={() => navigate({ search: { colecao: c.id }, resetScroll: false })}
            className="flex flex-col gap-2 rounded-lg border bg-card p-4 text-left shadow-sm transition-all hover:-translate-y-0.5 hover:border-primary hover:shadow-md"
          >
            <span className="flex w-full items-center gap-2">
              <span className="min-w-0 flex-1 truncate text-base font-semibold tracking-tight">{c.nome}</span>
              {c.tipo && <StatusBadge tone="info" className="shrink-0">{TIPO_LABEL[c.tipo] ?? c.tipo}</StatusBadge>}
            </span>
            <span className="flex w-full flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
              {(nomeDe(meses, c.mes_id) || nomeDe(anos, c.ano_id)) && (
                <span>{[nomeDe(meses, c.mes_id), nomeDe(anos, c.ano_id)].filter(Boolean).join(" · ")}</span>
              )}
              {c.status === "confirmada" ? <StatusBadge tone="success">Confirmada</StatusBadge> : <StatusBadge tone="warning">Rascunho</StatusBadge>}
            </span>
            <span className="flex w-full items-center gap-2 border-t border-dashed pt-2 text-xs text-muted-foreground">
              <span>{contagens[c.id] ?? 0} produto(s)</span>
              <span className="ml-auto shrink-0 font-medium text-primary">abrir →</span>
            </span>
          </button>
        ))}
        {filtered.length === 0 && (
          <div className="text-sm text-muted-foreground">
            {colecoes.length === 0 ? (
              <>Nenhuma coleção ainda — <a href="/otb" className="font-medium text-primary underline">crie no OTB</a>.</>
            ) : (
              <TextoNenhumaColecao tela="produto-importado" termo={search} colecoes={colecoes} />
            )}
          </div>
        )}
      </div>

      {/* Lupa de produto (D10): com 2+ caracteres no campo de busca, os produtos da loja que casam (até em OUTRA coleção). */}
      <ProdutosEncontradosPaPi
        tela="produto-importado"
        termo={search}
        colecoes={colecoes}
        onAbrir={(destino) => navigate({ search: destino, resetScroll: false })}
      />

      {openColecaoId && (
        <ProdutoImportadoSheet
          colecaoId={openColecaoId}
          subInicial={subAberta ?? null}
          focoProduto={focoProduto ?? null}
          onSubChange={(subId) => navigate({ search: { colecao: openColecaoId, sub: subId ?? undefined }, replace: true, resetScroll: false })}
          onClose={() => navigate({ search: {}, resetScroll: false })}
        />
      )}
    </div>
  );
}

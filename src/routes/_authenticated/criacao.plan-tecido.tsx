import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useFilterState } from "@/hooks/useFilterState";
import { RequirePermission } from "@/components/RequirePermission";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { ArrowDownAZ, ArrowDownZA, Layers } from "lucide-react";
import { FilterButton, SearchToggle } from "@/components/shared/filters";
import { useBuscaColecaoSub } from "@/hooks/useBuscaColecaoSub";
import { useSort } from "@/components/shared/sort";
import { useOrcamento } from "@/components/otb/orcamento";
import { PlanTecidoSheet } from "@/components/plan-tecido/PlanTecidoSheet";
import { ProdutosEncontrados } from "@/components/plan-tecido/ProdutosEncontrados";
import { TextoNenhumaColecao } from "@/components/shared/TextoNenhumaColecao";
import { fmtMetros } from "@/lib/plan-tecido/calc";
import { cn } from "@/lib/utils";

// Coleção e subcoleção ABERTAS vivem na URL (?colecao=&sub=) — F5 e Voltar do navegador
// preservam onde o usuário estava, e a tela vira endereçável ("olha a R2"). Laudo das
// 3 lentes, jul/2026: antes era useState e o Back descartava as 3 etapas de uma vez.
// `modo=plano` + `focoModelo=<id>`: deep-link do dialog da OC (Modo Plano) → abre a coleção/sub do
// modelo, força o Modo Plano e destaca a faixa/card daquele modelo (as demais faixas recolhidas).
type PlanTecidoSearch = { colecao?: string; sub?: string; modo?: "plano"; focoModelo?: string };

export const Route = createFileRoute("/_authenticated/criacao/plan-tecido")({
  validateSearch: (s: Record<string, unknown>): PlanTecidoSearch => ({
    colecao: typeof s.colecao === "string" && s.colecao ? s.colecao : undefined,
    sub: typeof s.sub === "string" && s.sub ? s.sub : undefined,
    modo: s.modo === "plano" ? "plano" : undefined,
    focoModelo: typeof s.focoModelo === "string" && s.focoModelo ? s.focoModelo : undefined,
  }),
  component: () => (
    <RequirePermission page="criacao_plan_tecido">
      <PlanTecidoListPage />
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

/** "a comprar" da coleção no card — mesma conta do Fazer pedido (prévia salva no servidor).
 *  Query própria por card (poucas coleções por loja) com staleTime alto; silencioso enquanto carrega. */
function AComprarChip({ colecaoId }: { colecaoId: string }) {
  const { data } = useQuery({
    queryKey: ["plan-tecido-previa", colecaoId],
    staleTime: 5 * 60_000,
    queryFn: async () => ((await supabase.rpc("plan_tecido_previa_pedido" as any, { _colecao_id: colecaoId })).data ?? null) as any,
  });
  const info = useMemo(() => {
    if (!data) return null;
    let deficit = 0;
    for (const f of data.fornecedores ?? []) for (const it of f.itens ?? []) deficit += Number(it.deficit_m) || 0;
    // necessidade total (chave 'cobertura' = TODAS as linhas da conta): déficit 0 SEM necessidade
    // nenhuma = plano vazio, não "coberto" — 0/0 lia como verde (dono, jul/2026).
    let nec = 0;
    for (const c of (data.cobertura ?? []) as { nec_m: number }[]) nec += Number(c.nec_m) || 0;
    return { deficit, nec };
  }, [data]);
  if (info == null) return null;
  if (info.nec <= 0) return <span className="text-muted-foreground">sem plano de tecido</span>;
  return info.deficit > 0 ? (
    <span className="font-medium text-red-700">a comprar {fmtMetros(info.deficit)} m</span>
  ) : (
    <span className="font-medium text-emerald-700">tecido coberto</span>
  );
}

/** Altura (px) do header sticky do layout (`_authenticated.tsx`, `h-14`): a barra fixa gruda logo abaixo dele. */
const ALTURA_HEADER_LAYOUT_PX = 56;

/** Ancestral que de fato ROLA (overflow auto/scroll E conteúdo maior que a caixa), senão `null` (= a janela).
 *  Atenção: o `<main>` do layout tem `overflow-y-auto` mas cresce com o conteúdo e não rola — por isso o
 *  `scrollHeight > clientHeight` (só `overflow-y` não basta). */
function acharScrollContainer(el: HTMLElement): HTMLElement | null {
  for (let p = el.parentElement; p && p !== document.body && p !== document.documentElement; p = p.parentElement) {
    const oy = getComputedStyle(p).overflowY;
    if ((oy === "auto" || oy === "scroll") && p.scrollHeight > p.clientHeight + 1) return p;
  }
  return null;
}

/**
 * Barra de título + FILTROS que fica FIXA (logo abaixo do header sticky do layout) quando a página rola —
 * dono, nov/2026: "poder filtrar a qualquer momento".
 *
 * Por que NÃO é `position: sticky`: o `<main>` do layout tem `overflow-x-hidden overflow-y-auto`, o que o torna o
 * "scrollport" do sticky; como ele não rola sozinho (cresce com o conteúdo), um sticky dentro dele nunca gruda.
 * Aqui o bloco vira `position: fixed` (ignora o overflow dos ancestrais) quando uma SENTINELA (div de altura 0
 * logo antes do slot) sai da área visível por cima do header. O slot mantém a altura original (sem pulo).
 *
 * Por que IntersectionObserver e não scroll-listener + getBoundingClientRect: a 1ª versão (scroll listener na
 * janela) não comutou na tela real. O IO dispara independente de QUEM rola (janela ou um ancestral com overflow):
 * a interseção é calculada com o recorte de cada ancestral. `root` = o scroll container REAL (acharScrollContainer)
 * ou `null` (viewport); `rootMargin` negativo desconta o que o header cobre (56px menos o topo do root). Decisão:
 * sentinela NÃO intersecta E está acima do topo do root (`boundingClientRect.top < rootBounds.top`) -> gruda;
 * se estiver abaixo (ainda não chegou / página no topo) -> solta. `left/width` vêm do `<main>` (+ ResizeObserver
 * p/ a sidebar abrir/fechar). Ao grudar, só os controles ficam (título some, p/ não gastar altura).
 * Lógica dos filtros intocada — só apresentação.
 */
function BarraTopoFixa({ titulo, children }: { titulo: ReactNode; children: ReactNode }) {
  const sentinelaRef = useRef<HTMLDivElement>(null);
  const slotRef = useRef<HTMLDivElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const [fixa, setFixa] = useState<{ left: number; width: number; altura: number } | null>(null);

  useEffect(() => {
    const sentinela = sentinelaRef.current;
    const slot = slotRef.current;
    const bar = barRef.current;
    if (!sentinela || !slot || !bar) return;
    const main = slot.closest("main") ?? document.body;

    const geometria = () => {
      const m = main.getBoundingClientRect();
      return { left: m.left, width: m.width };
    };
    let io: IntersectionObserver | null = null;
    let rootAtual: HTMLElement | null | undefined;

    const armar = () => {
      const root = acharScrollContainer(sentinela);
      if (io && root === rootAtual) return; // mesmo scroll container: não recria
      io?.disconnect();
      rootAtual = root;
      const topoRoot = root ? root.getBoundingClientRect().top : 0;
      const descontar = Math.max(0, ALTURA_HEADER_LAYOUT_PX - topoRoot);
      io = new IntersectionObserver(
        ([entry]) => {
          const acima = entry.boundingClientRect.top < (entry.rootBounds?.top ?? ALTURA_HEADER_LAYOUT_PX);
          const grudar = !entry.isIntersecting && acima;
          setFixa((prev) => {
            if (!grudar) return prev === null ? prev : null;
            // altura "solta" capturada no instante em que gruda (a barra ainda tem o título); depois fica a mesma.
            return { ...geometria(), altura: prev?.altura ?? bar.offsetHeight };
          });
        },
        { root, rootMargin: `-${descontar}px 0px 0px 0px`, threshold: 0 },
      );
      io.observe(sentinela);
    };
    armar();

    // `main` mudou de tamanho (sidebar abrindo/fechando, conteúdo carregando): reajusta left/width e reavalia o root.
    const reajustar = () => {
      setFixa((prev) => {
        if (!prev) return prev;
        const g = geometria();
        return g.left === prev.left && g.width === prev.width ? prev : { ...prev, ...g };
      });
      armar();
    };
    const ro = new ResizeObserver(reajustar);
    ro.observe(main);
    window.addEventListener("resize", reajustar);
    return () => {
      io?.disconnect();
      ro.disconnect();
      window.removeEventListener("resize", reajustar);
    };
  }, []);

  return (
    <>
      {/* Sentinela: altura 0, invisível, no fluxo logo antes da barra. */}
      <div ref={sentinelaRef} aria-hidden className="pointer-events-none h-0" />
      <div ref={slotRef} className="mb-5" style={fixa ? { height: fixa.altura } : undefined}>
        <div
          ref={barRef}
          className={cn(
            "flex flex-wrap items-end justify-between gap-3",
            // z-20: acima da lista, abaixo do header do layout (z-30), da barra mobile (z-40) e de modais/Sheets (z-50).
            // bg-background: sem ele a lista que rola apareceria POR TRÁS dos filtros.
            fixa && "fixed top-14 z-20 items-center justify-end border-b bg-background px-4 py-2 shadow-sm sm:px-6",
          )}
          style={fixa ? { left: fixa.left, width: fixa.width } : undefined}
        >
          <div className={cn("min-w-0", fixa && "hidden")}>{titulo}</div>
          <div className="flex items-center gap-2">{children}</div>
        </div>
      </div>
    </>
  );
}

function PlanTecidoListPage() {
  const navigate = useNavigate({ from: Route.fullPath });
  const { colecao: openColecaoId, sub: subAberta, modo, focoModelo } = Route.useSearch();

  const { data: colecoes = [] } = useQuery({
    queryKey: ["plan-tecido-colecoes"],
    queryFn: async () =>
      ((await supabase.from("colecoes").select("id, nome, tipo, status, mes_id, ano_id").order("created_at", { ascending: false })).data ?? []) as ColecaoRow[],
  });

  const { data: meses = [] } = useOpts("meses", "mes");
  const { data: anos = [] } = useOpts("anos", "ano");
  const orc = useOrcamento();

  const [fMes, setFMes] = useFilterState("plan-tecido", "Mês", []);
  const [fAno, setFAno] = useFilterState("plan-tecido", "Ano", []);
  const [fStatus, setFStatus] = useFilterState("plan-tecido", "Status", []);
  const [fTipo, setFTipo] = useFilterState("plan-tecido", "Tipo", []);
  const [search, setSearch] = useState("");
  const { matchColecao } = useBuscaColecaoSub(); // busca por nome de coleção OU de subcoleção contida

  const filtered = useMemo(() => {
    return colecoes.filter((c) => {
      if (fMes.length && !fMes.includes(c.mes_id ?? "")) return false;
      if (fAno.length && !fAno.includes(c.ano_id ?? "")) return false;
      if (fStatus.length && !fStatus.includes(c.status ?? "")) return false;
      if (fTipo.length && !fTipo.includes(c.tipo ?? "")) return false;
      if (!matchColecao(c.id, c.nome ?? "", search)) return false;
      return true;
    });
  }, [colecoes, fMes, fAno, fStatus, fTipo, search, matchColecao]);

  const sort = useSort(filtered, { key: "nome" });
  const nomeDe = (opts: Opt[], id: string | null) => opts.find((o) => o.id === id)?.nome ?? null;

  // Módulo OTB: guardado pelo `RequirePermission` (PageDef.gate = otb, P-253 A — rota guardada, sem piscar).

  return (
    <div className="p-4 sm:p-6">
      <BarraTopoFixa
        titulo={
          <>
        {/* Ícone ao lado do título (Layers = mesmo ícone da nav do Plan. Tecido), como nas demais
            telas (dono, jul/2026). Sem o eyebrow "Estilo & Engenharia": era a ÚNICA tela que
            repetia a seção no título — a seção já aparece no header sticky e no hub. */}
        <div className="flex min-w-0 items-start gap-3">
          <Layers className="mt-0.5 h-7 w-7 shrink-0 text-primary" />
          <div className="min-w-0">
            <h1 className="font-display text-xl font-semibold tracking-tight">Planejamento de Tecido</h1>
            <p className="mt-0.5 text-sm text-muted-foreground">Escolha uma coleção para planejar os tecidos.</p>
          </div>
        </div>
          </>
        }
      >
          <SearchToggle value={search} onChange={setSearch} placeholder="Buscar coleção ou subcoleção…" />
          <Button
            variant="outline"
            size="sm"
            className="gap-1"
            onClick={() => sort.toggle("nome")}
            title="Ordenar por nome"
          >
            {sort.sortDir === "asc" ? <ArrowDownAZ className="h-4 w-4" /> : <ArrowDownZA className="h-4 w-4" />}
            <span className="hidden sm:inline">{sort.sortDir === "asc" ? "A–Z" : "Z–A"}</span>
          </Button>
          <FilterButton
            screen="plan-tecido"
            filters={[
              { label: "Mês", value: fMes, onChange: setFMes, options: meses },
              { label: "Ano", value: fAno, onChange: setFAno, options: anos },
              {
                label: "Status",
                value: fStatus,
                onChange: setFStatus,
                options: [
                  { id: "rascunho", nome: "Rascunho" },
                  { id: "confirmada", nome: "Confirmada" },
                ],
              },
              {
                label: "Tipo",
                value: fTipo,
                onChange: setFTipo,
                options: [
                  { id: "orcamento", nome: "Orçamento" },
                  { id: "poder_venda", nome: "Poder de Venda" },
                ],
              },
            ]}
          />
      </BarraTopoFixa>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {sort.sorted.map((c) => {
          const bucket = orc.colecao(c.id);
          return (
            <button
              key={c.id}
              type="button"
              onClick={() => navigate({ search: { colecao: c.id }, resetScroll: false })}
              className="flex flex-col gap-2 rounded-lg border bg-card p-4 text-left shadow-sm transition-all hover:-translate-y-0.5 hover:border-primary hover:shadow-md"
            >
              <span className="flex w-full items-center gap-2">
                <span className="min-w-0 flex-1 truncate text-base font-semibold tracking-tight">{c.nome}</span>
                {/* StatusBadge (mesmo componente do OTB) — a mesma coleção tinha "cara" diferente
                    entre OTB e Plan. Tecido (laudo de consistência jul/2026). */}
                {c.tipo && <StatusBadge tone="info" className="shrink-0">{TIPO_LABEL[c.tipo] ?? c.tipo}</StatusBadge>}
              </span>
              {/* metadados que os FILTROS usam, visíveis no card (laudo: reconhecimento > evocação) */}
              <span className="flex w-full flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                {(nomeDe(meses, c.mes_id) || nomeDe(anos, c.ano_id)) && (
                  <span>{[nomeDe(meses, c.mes_id), nomeDe(anos, c.ano_id)].filter(Boolean).join(" · ")}</span>
                )}
                {c.status === "confirmada"
                  ? <StatusBadge tone="success">Confirmada</StatusBadge>
                  : <StatusBadge tone="warning">Rascunho</StatusBadge>}
              </span>
              <span className="flex w-full items-center gap-2 border-t border-dashed pt-2 text-xs text-muted-foreground">
                {/* 0/0 não é informação — coleção ainda em planejamento diz isso com todas as letras */}
                {bucket && (bucket.total > 0 || bucket.realizado > 0)
                  ? <span>{bucket.realizado}/{bucket.total} modelos</span>
                  : <span>sem modelos ainda</span>}
                <AComprarChip colecaoId={c.id} />
                <span className="ml-auto shrink-0 font-medium text-primary">abrir →</span>
              </span>
            </button>
          );
        })}
        {filtered.length === 0 && (
          <div className="text-sm text-muted-foreground">
            {colecoes.length === 0 ? (
              <>Nenhuma coleção ainda — <a href="/otb" className="font-medium text-primary underline">crie no OTB</a>.</>
            ) : (
              <TextoNenhumaColecao tela="plan-tecido" termo={search} colecoes={colecoes} />
            )}
          </div>
        )}
      </div>

      {/* Lupa de produto (D10): com 2+ caracteres no campo de busca, os produtos da loja que casam (até em OUTRA coleção). */}
      <ProdutosEncontrados
        termo={search}
        colecoes={colecoes}
        onAbrir={(destino) => navigate({ search: destino, resetScroll: false })}
      />

      {openColecaoId && (
        <PlanTecidoSheet
          colecaoId={openColecaoId}
          subInicial={subAberta ?? null}
          modoInicial={modo}
          focoModelo={focoModelo}
          onSubChange={(subId) => navigate({ search: { colecao: openColecaoId, sub: subId ?? undefined }, replace: true, resetScroll: false })}
          onClose={() => navigate({ search: {}, resetScroll: false })}
        />
      )}
    </div>
  );
}

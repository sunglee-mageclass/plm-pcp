import type React from "react";
import { HoverCard, HoverCardContent, HoverCardTrigger } from "@/components/ui/hover-card";
import { sugestaoInteligente } from "@/lib/markup/sugestao";
import { useSignedUrlBucket } from "@/components/planejamento/modelo-shared";
import { cn } from "@/lib/utils";
import { fotoDoModelo, type ModeloCombo } from "@/components/cadastro/markup/markup-data";

const brl = (v: number | null | undefined) =>
  v == null || !Number.isFinite(Number(v)) ? "—" : `R$ ${Number(v).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const brl0 = (v: number) => Number(v).toLocaleString("pt-BR", { maximumFractionDigits: 0 });
const mult = (v: number | null | undefined) =>
  v == null || !Number.isFinite(Number(v)) ? "—" : `${Number(v).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 2 })}×`;

/**
 * Bloco de produtos de UMA combinação (expandido ao clicar na linha da matriz).
 * Consome `combinacao.modelos` (que já vem na matriz, T3 estendida) — NÃO faz query própria:
 * os modelos vêm CERTOS por combinação (a lógica de cat.tecido é a do servidor) e o custo já vem
 * POR MODELO. Por produto: custo, preço base (custo × markup), preço atual e as faixas sugeridas
 * CLICÁVEIS (markup ±10%; ★ recomendada; fora-da-margem com % de desvio). Fiel ao mockup — clica/
 * edita, nunca automático. Ao passar o MOUSE sobre o nome do produto aparece a FOTO do modelo
 * (ou o desenho, fallback) via HoverCard (lazy). custo==null (sem permissão) = "sem custo"/sem sugestão.
 */
export function MarkupProdutos({
  modelos,
  markup,
  faixas,
  precoMin,
  precoMax,
  larguraVisivel,
}: {
  modelos: readonly ModeloCombo[];
  markup: number | null;
  faixas: readonly number[];
  precoMin: number | null;
  precoMax: number | null;
  /**
   * Largura (px) da ÁREA VISÍVEL do container de scroll da matriz. O bloco expandido fica
   * `sticky left-0` com ESTA largura (não a largura total da matriz) — assim ele acompanha o
   * scroll horizontal grudado à esquerda, sem esticar nem ser coberto pelas colunas congeladas
   * do header-pai. `undefined`/0 = ainda não medido → cai em 100% (comportamento antigo).
   */
  larguraVisivel?: number;
}) {
  const mk = markup ?? 0;
  const comCusto = modelos.filter((m) => (m.custo ?? 0) > 0).length;

  // O conteúdo fica grudado à esquerda (sticky left-0) numa largura = viewport do scroll da matriz.
  // bg OPACO: a área por trás (colunas da matriz) não pode transparecer sob o bloco.
  const wrapStyle: React.CSSProperties = larguraVisivel && larguraVisivel > 0
    ? { position: "sticky", left: 0, width: larguraVisivel, maxWidth: larguraVisivel }
    : { position: "sticky", left: 0, width: "100%" };

  return (
    <div style={wrapStyle} className="bg-muted/40 px-5 py-3 text-xs">
      <div className="mb-2 font-semibold uppercase tracking-wide text-muted-foreground">
        {modelos.length} produto(s){comCusto < modelos.length && ` · ${comCusto} com custo`}
        {mk > 0 && ` · markup ideal ${mult(mk)} (margem ${mult(mk * 0.9)}–${mult(mk * 1.1)})`}
        {precoMin != null && precoMax != null && ` · faixa-alvo ${brl0(precoMin)}–${brl0(precoMax)}`}
      </div>

      {modelos.length === 0 ? (
        <div className="italic text-muted-foreground">Nenhum produto nesta combinação.</div>
      ) : (
        // scroll PRÓPRIO quando a tabela interna passar da área visível — não empurra a matriz-pai.
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] border-collapse">
            <thead>
              <tr className="text-[10px] uppercase tracking-wide text-muted-foreground">
                {/* Produto congelado à esquerda dentro do bloco (bg opaco p/ não transparecer) */}
                <th className="sticky left-0 z-10 bg-muted/40 px-1.5 py-1 text-left font-bold">Produto</th>
                <th className="px-1.5 py-1 text-right font-bold">Custo</th>
                <th className="px-1.5 py-1 text-right font-bold">Preço base</th>
                <th className="px-1.5 py-1 text-right font-bold">Preço atual</th>
                <th className="px-1.5 py-1 text-left font-bold">Faixas sugeridas</th>
              </tr>
            </thead>
            <tbody>
              {modelos.map((m) => {
                const custo = (m.custo ?? 0) > 0 ? (m.custo as number) : 0;
                const s = sugestaoInteligente(custo, mk, faixas);
                return (
                  <tr key={m.id} className="border-t border-border/60">
                    <td className="sticky left-0 z-10 bg-muted/40 px-1.5 py-1.5">
                      <ProdutoNomeHover modelo={m} />
                    </td>
                    <td className="px-1.5 py-1.5 text-right tabular-nums">
                      {custo > 0 ? brl(custo) : <span className="italic text-muted-foreground">sem custo</span>}
                    </td>
                    <td className="px-1.5 py-1.5 text-right tabular-nums">
                      {s ? <b>{brl(s.base)}</b> : <span className="text-muted-foreground">—</span>}
                    </td>
                    <td className="px-1.5 py-1.5 text-right font-bold tabular-nums">{m.preco ? brl(m.preco) : "—"}</td>
                    <td className="px-1.5 py-1.5">
                      <SugestoesFaixa s={s} custo={custo} precoMin={precoMin} precoMax={precoMax} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function ProdutoNomeHover({ modelo }: { modelo: ModeloCombo }) {
  const foto = fotoDoModelo(modelo);
  const nome = modelo.nome || "Sem nome";
  if (!foto) return <span>{nome}</span>;
  return (
    <HoverCard openDelay={120} closeDelay={60}>
      <HoverCardTrigger asChild>
        <span className="cursor-default underline decoration-dotted underline-offset-2">{nome}</span>
      </HoverCardTrigger>
      <HoverCardContent side="right" className="w-auto p-1">
        <FotoModelo path={foto} alt={nome} />
      </HoverCardContent>
    </HoverCard>
  );
}

function FotoModelo({ path, alt }: { path: string; alt: string }) {
  const url = useSignedUrlBucket(path);
  if (!url) return <div className="flex h-40 w-40 items-center justify-center text-xs text-muted-foreground">carregando…</div>;
  return <img src={url} alt={alt} className="max-h-56 max-w-56 rounded object-contain" loading="lazy" />;
}

function SugestoesFaixa({
  s, custo, precoMin, precoMax,
}: {
  s: ReturnType<typeof sugestaoInteligente>;
  custo: number;
  precoMin: number | null;
  precoMax: number | null;
}) {
  if (s == null) return <span className="italic text-muted-foreground">sem custo</span>;
  if (s.foraMargem) {
    if (s.recomendadaFora == null) return <span className="italic text-muted-foreground">sem faixa compatível</span>;
    const sinal = s.desvioPct < 0 ? `${s.desvioPct}%` : `+${s.desvioPct}%`;
    return (
      <span className="inline-flex flex-wrap items-center gap-1.5">
        <span className="inline-flex items-center gap-1 rounded-full border border-amber-500 px-2.5 py-0.5 font-bold tabular-nums text-amber-700 dark:text-amber-300">
          {brl0(s.recomendadaFora)} <span className="text-[10px] opacity-80">{sinal}</span>
        </span>
        <span className="text-amber-700 dark:text-amber-300">fora da margem ±10% — crie uma faixa intermediária ou ajuste</span>
      </span>
    );
  }
  return (
    <span className="inline-flex flex-wrap gap-1.5">
      {s.candidatas.map((v) => {
        const dest = v === s.recomendada;
        const noAlvo = precoMin == null || (v >= precoMin && v <= (precoMax ?? precoMin));
        return (
          <span
            key={v}
            title={`markup neste preço: ${mult(custo > 0 ? v / custo : null)}${dest ? " · recomendada" : ""}`}
            className={cn(
              "rounded-full border border-border px-2.5 py-0.5 font-bold tabular-nums text-primary",
              dest && "border-primary ring-2 ring-primary/20",
              !noAlvo && precoMin != null && "border-amber-500 text-amber-700 dark:text-amber-300",
            )}
          >
            {brl0(v)}
            {dest && <span className="ml-0.5 text-[10px]">★</span>}
          </span>
        );
      })}
    </span>
  );
}

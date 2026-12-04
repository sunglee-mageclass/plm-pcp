import { HoverCard, HoverCardContent, HoverCardTrigger } from "@/components/ui/hover-card";
import { sugestaoInteligente } from "@/lib/markup/sugestao";
import { useSignedUrlBucket } from "@/components/planejamento/modelo-shared";
import { cn } from "@/lib/utils";
import {
  useModelosDaCombinacao, fotoDoModelo, type EscopoSel, type ModeloCombo,
} from "@/components/cadastro/markup/markup-data";

const brl = (v: number | null | undefined) =>
  v == null || !Number.isFinite(Number(v)) ? "—" : `R$ ${Number(v).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const brl0 = (v: number) => Number(v).toLocaleString("pt-BR", { maximumFractionDigits: 0 });
const mult = (v: number | null | undefined) =>
  v == null || !Number.isFinite(Number(v)) ? "—" : `${Number(v).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 2 })}×`;

/**
 * Bloco de produtos de UMA combinação (expandido ao clicar na linha da matriz).
 * Por produto: custo, preço base (custo × markup), preço atual e as faixas sugeridas CLICÁVEIS
 * (markup ±10%; ★ recomendada; fora-da-margem com % de desvio). Fiel ao mockup — clica/edita,
 * nunca automático. Ao passar o MOUSE sobre o nome do produto aparece a FOTO do modelo (ou o
 * desenho, como fallback) via HoverCard (lazy — só carrega ao abrir).
 *
 * Os custos individuais vêm do `markup_matriz` (array `custos`, paralelo aos modelos ordenados por
 * id); se o usuário não pode ver custos, `custos` vem vazio e a sugestão fica sem custo ("sem
 * custo"). Nome/foto vêm de uma query própria da combinação (`useModelosDaCombinacao`).
 */
export function MarkupProdutos({
  escopo,
  dimsCombo,
  custos,
  markup,
  faixas,
  precoMin,
  precoMax,
  aberta,
}: {
  escopo: EscopoSel;
  dimsCombo: { linha_id: string | null; categoria_id: string | null; subcategoria1_id: string | null };
  custos: readonly number[];
  markup: number | null;
  faixas: readonly number[];
  precoMin: number | null;
  precoMax: number | null;
  aberta: boolean;
}) {
  const { data: modelos = [], isLoading } = useModelosDaCombinacao(escopo, dimsCombo, aberta);
  const mk = markup ?? 0;

  // custos[] vem ordenado por modelo_id no banco; casamos por índice sobre os modelos ordenados por id.
  const modelosPorId = [...modelos].sort((a, b) => a.id.localeCompare(b.id));
  const custoDe = (idx: number): number => (custos[idx] != null && custos[idx] > 0 ? custos[idx] : 0);

  return (
    <div className="bg-muted/40 px-5 py-3 text-xs">
      <div className="mb-2 font-semibold uppercase tracking-wide text-muted-foreground">
        {modelos.length} produto(s)
        {mk > 0 && ` · markup ideal ${mult(mk)} (margem ${mult(mk * 0.9)}–${mult(mk * 1.1)})`}
        {precoMin != null && precoMax != null && ` · faixa-alvo ${brl0(precoMin)}–${brl0(precoMax)}`}
      </div>

      {isLoading ? (
        <div className="py-2 text-muted-foreground">Carregando produtos…</div>
      ) : modelos.length === 0 ? (
        <div className="italic text-muted-foreground">Nenhum produto nesta combinação.</div>
      ) : (
        <table className="w-full border-collapse">
          <thead>
            <tr className="text-[10px] uppercase tracking-wide text-muted-foreground">
              <th className="px-2 py-1 text-left font-bold">Produto</th>
              <th className="px-2 py-1 text-right font-bold">Custo</th>
              <th className="px-2 py-1 text-right font-bold">Preço base</th>
              <th className="px-2 py-1 text-right font-bold">Preço atual</th>
              <th className="px-2 py-1 text-left font-bold">Faixas sugeridas</th>
            </tr>
          </thead>
          <tbody>
            {modelosPorId.map((m, idx) => {
              const custo = custoDe(idx);
              const s = sugestaoInteligente(custo, mk, faixas);
              return (
                <tr key={m.id} className="border-t border-border/60">
                  <td className="px-2 py-1.5">
                    <ProdutoNomeHover modelo={m} />
                  </td>
                  <td className="px-2 py-1.5 text-right tabular-nums">
                    {custo > 0 ? brl(custo) : <span className="italic text-muted-foreground">sem custo</span>}
                  </td>
                  <td className="px-2 py-1.5 text-right tabular-nums">
                    {s ? <b>{brl(s.base)}</b> : <span className="text-muted-foreground">—</span>}
                  </td>
                  <td className="px-2 py-1.5 text-right font-bold tabular-nums">{m.preco_venda ? brl(m.preco_venda) : "—"}</td>
                  <td className="px-2 py-1.5">
                    <SugestoesFaixa s={s} custo={custo} precoMin={precoMin} precoMax={precoMax} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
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

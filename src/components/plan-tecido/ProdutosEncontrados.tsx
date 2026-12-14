import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { useBuscaProdutos, LIMITE_BUSCA_PRODUTOS } from "@/hooks/useBuscaProdutos";
import { useBuscaColecaoSub } from "@/hooks/useBuscaColecaoSub";

/** O que a lista de coleções do Plan. Tecido navega ao abrir um produto achado (a URL do Sheet: `?colecao=&sub=&modo=plano&focoModelo=`). */
export type AbrirProdutoPlanTecido = { colecao: string; sub: string; modo: "plano"; focoModelo: string };

/**
 * Bloco "Produtos" da LISTA de coleções do Plan. Tecido (lupa, D10): com 2+ caracteres no campo de busca, mostra abaixo da grade os
 * produtos da LOJA cujo nome/REF casa (até 30) — nome · REF · coleção · subcoleção — para achar um produto que está em OUTRA coleção
 * sem abrir uma por uma. A busca de coleção/subcoleção de cima continua como era; este bloco só ACRESCENTA. Escolher abre a coleção
 * já na subcoleção do produto, no Modo Plano, com o card destacado (o Sheet cuida do resto: filtros e faixa).
 *
 * `sub` do link = uuid da subcoleção NA MESMA coleção (`subIdDe`), ou "none" quando o produto não tem subcoleção casando por nome — o
 * Sheet usa o `focoModelo` para achar a sub real do card, então o `sub` é só a dica de onde abrir.
 */
export function ProdutosEncontrados({
  termo, colecoes, onAbrir,
}: {
  termo: string;
  /** TODAS as coleções da loja (não só as que passam nos filtros da lista): dão o nome da coleção de cada produto. */
  colecoes: { id: string; nome: string | null }[];
  onAbrir: (search: AbrirProdutoPlanTecido) => void;
}) {
  const qc = useQueryClient();
  const { itens, carregando, erro } = useBuscaProdutos("plan-tecido", termo);
  const { subIdDe } = useBuscaColecaoSub();
  const [tentando, setTentando] = useState(false);
  if (termo.trim().length < 2) return null;

  const nomeDaColecao = new Map(colecoes.map((c) => [c.id, c.nome ?? ""]));
  // Produto sem coleção (ou de coleção que a loja não lista) não tem onde abrir no Plan. Tecido.
  const abriveis = itens.filter((i) => i.colecaoId && nomeDaColecao.has(i.colecaoId));

  const tentarDeNovo = async () => {
    setTentando(true);
    try { await qc.invalidateQueries({ queryKey: ["busca-produtos", "plan-tecido"] }); } finally { setTentando(false); }
  };

  return (
    <section aria-label="Produtos" className="mt-6">
      <h2 className="mb-2 font-display text-sm font-semibold tracking-tight">Produtos</h2>
      {carregando ? (
        <p role="status" className="text-sm text-muted-foreground">Buscando produtos…</p>
      ) : erro ? (
        <div role="alert" className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          <span>Não foi possível buscar produtos —</span>
          <Button type="button" size="sm" variant="outline" disabled={tentando} onClick={() => void tentarDeNovo()}>
            {tentando ? "Tentando…" : "Tentar de novo"}
          </Button>
        </div>
      ) : abriveis.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nenhum produto com esse nome ou REF.</p>
      ) : (
        <>
          <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {abriveis.map((i) => {
              const colecaoId = i.colecaoId as string;
              return (
                <li key={i.id}>
                  <button
                    type="button"
                    data-testid="produto-encontrado"
                    onClick={() => onAbrir({ colecao: colecaoId, sub: subIdDe(colecaoId, i.sub), modo: "plano", focoModelo: i.id })}
                    className="flex w-full flex-col gap-1 rounded-lg border bg-card p-3 text-left shadow-sm transition-all hover:border-primary hover:shadow-md"
                  >
                    <span className="flex w-full items-center gap-2">
                      <span className="min-w-0 flex-1 truncate text-sm font-medium">{i.nome || "—"}</span>
                      {i.reprovado && <StatusBadge tone="danger" className="shrink-0">Reprovado</StatusBadge>}
                    </span>
                    <span className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
                      <span className="shrink-0 font-mono text-primary">{i.ref || "—"}</span>
                      <span className="truncate">· {nomeDaColecao.get(colecaoId) || "Coleção"}</span>
                      {i.sub && <span className="truncate">› {i.sub}</span>}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
          {itens.length >= LIMITE_BUSCA_PRODUTOS && (
            <p className="mt-2 text-xs text-muted-foreground">Mostrando os primeiros {LIMITE_BUSCA_PRODUTOS} — digite mais para refinar.</p>
          )}
        </>
      )}
    </section>
  );
}

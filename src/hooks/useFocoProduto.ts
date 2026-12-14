import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import {
  DURACAO_FOCO_MS,
  filtrosQueEscondemProduto,
  resolverSubDoProduto,
  rolarAteCard,
  textoFiltroSolto,
  type DraftFoco,
} from "@/lib/produto-foco";

/**
 * Foco de produto no canvas de Produto Acabado e Produto Importado (lupa dentro do Sheet + `?focoProduto=` da URL) — a ORQUESTRAÇÃO,
 * igual nas duas telas (as regras puras moram em `src/lib/produto-foco.ts`; cada Sheet só diz como achar o rascunho e como mexer no
 * próprio estado).
 *
 * A lupa LOCALIZA e DESTACA (nunca esconde): `focarProduto(id)` troca a subcoleção, solta SÓ o filtro de Status que esconderia o card (com aviso), abre a
 * seção recolhida e o card e destaca o wrapper `#produto-card-<id>` (anel por 10 s + rolagem, no efeito abaixo — o card só existe na tela DEPOIS da
 * renderização).
 * - COM guarda (Produto Acabado: `requestAction` + `reverterDrafts` + `dirty`): a troca de sub vai pelo caminho guardado ("Descartar alterações?"); tudo vai DENTRO da
 *   ação guardada — "Continuar editando" deixa a tela exatamente como estava (nem o filtro é solto) e "Descartar" reverte os rascunhos antes de trocar.
 * - SEM guarda (Produto Importado, R20 da revisão final do lote 61): os 3 ficam de fora e a troca é DIRETA, sem pergunta e sem reverter nada — como o clique no
 *   card da subcoleção, os rascunhos de várias subs ficam até o Salvar.
 */
export function useFocoProduto<D extends DraftFoco>({
  focoProduto,
  pronto,
  achar,
  subList,
  view,
  subAtual,
  filtroStatus,
  dirty,
  requestAction,
  reverterDrafts,
  abrirCanvasDe,
  soltarStatus,
  abrirSecao,
  abrirCard,
}: {
  /** `?focoProduto=<id>` da URL (null = sem pedido). */
  focoProduto: string | null;
  /** Produtos E subcoleções já carregaram (a sub do produto é resolvida pelo NOME; sem a lista o `?sub=` iria como "none"). */
  pronto: boolean;
  /** O rascunho do produto com esse id (só os que têm id: um rascunho local sem id não tem âncora `#produto-card-<id>`). */
  achar: (id: string) => (D & { id: string }) | undefined;
  subList: readonly { id: string; nome: string }[];
  view: "subcolecoes" | "canvas";
  subAtual: { id: string | null; nome: string | null } | null;
  filtroStatus: "todos" | "sem_reprovado";
  /** Há rascunho não salvo? (só então "Descartar" precisa reverter). Só vale com `reverterDrafts`. */
  dirty?: boolean;
  /** `requestAction` do `useUnsavedGuard`: roda a ação direto se limpo; senão pergunta "Descartar alterações?" antes. AUSENTE = a troca de sub é direta, sem perguntar. */
  requestAction?: (acao: () => void) => void;
  /** Volta os rascunhos ao último salvo (só é chamada com `dirty`). AUSENTE = nada é revertido na troca de sub. */
  reverterDrafts?: () => unknown;
  abrirCanvasDe: (sub: { id: string | null; nome: string | null }) => void;
  /** Solta o filtro de Status ("Todos"). */
  soltarStatus: () => void;
  /** Abre a seção (lane) recolhida em que o produto está. */
  abrirSecao: (d: D) => void;
  abrirCard: (id: string) => void;
}) {
  // `seq` sobe a cada pedido — escolher o MESMO produto 2× seguidas é um objeto novo e rola de novo.
  const [focoDestaque, setFocoDestaque] = useState<{ id: string; seq: number } | null>(null);

  const focarProduto = (id: string) => {
    const d = achar(id);
    if (!d) {
      toast.warning("Este produto não está mais nesta coleção.");
      return;
    }
    const sub = resolverSubDoProduto(subList, d.subcolecao);
    const soltos = filtrosQueEscondemProduto(d, { filtroStatus });
    const destacar = () => {
      if (soltos.length > 0) {
        soltarStatus();
        toast.info(textoFiltroSolto(soltos));
      }
      abrirSecao(d);
      abrirCard(d.id);
      setFocoDestaque((f) => ({ id: d.id, seq: (f?.seq ?? 0) + 1 }));
    };
    if (view === "canvas" && subAtual != null && (subAtual.nome ?? null) === sub.nome) {
      destacar();
      return;
    }
    const trocarEDestacar = () => { if (dirty && reverterDrafts) void reverterDrafts(); abrirCanvasDe(sub); destacar(); };
    if (requestAction) requestAction(trocarEDestacar);
    else trocarEDestacar();
  };

  // O anel dura 10 s e a rolagem roda a cada pedido (efeito keyed no objeto: o MESMO produto 2× é um objeto novo → rola de novo).
  useEffect(() => {
    if (!focoDestaque) return;
    rolarAteCard(focoDestaque.id);
    const t = setTimeout(() => setFocoDestaque(null), DURACAO_FOCO_MS);
    return () => clearTimeout(t);
  }, [focoDestaque]);

  // `?focoProduto=` da URL: 1× por id (um id NOVO rearma), só depois de os produtos E as subcoleções carregarem.
  const focoUrlAplicadoRef = useRef<string | null>(null);
  useEffect(() => {
    if (!focoProduto || !pronto) return;
    if (focoUrlAplicadoRef.current === focoProduto) return;
    focoUrlAplicadoRef.current = focoProduto;
    focarProduto(focoProduto);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focoProduto, pronto]);

  return { focoDestaque, focarProduto };
}

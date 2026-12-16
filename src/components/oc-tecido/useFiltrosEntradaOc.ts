import { useFilterState } from "@/hooks/useFilterState";
import type { FilterConfigMulti } from "@/components/shared/filters";
import { useOpcoesEntradaOc } from "@/components/oc-tecido/useOpcoesEntradaOc";
import { opcoesFiltroEntrada } from "@/lib/entrada-sugestoes";

/**
 * OC Tecido › LISTA de OCs — os 4 filtros da Entrada ("Entrada · Coleção", "Entrada · Subcoleção", "Entrada · Mês", "Entrada · Ano"), em UM hook.
 *
 * Cada filtro é um `useFilterState("oc-tecido", …)` (a seleção é por usuário e por tela, guardada no banco). As OPÇÕES vêm das sugestões do servidor
 * (`useOpcoesEntradaOc`, a mesma query do campo Entrada do Sheet — um só cache) pela regra pura `opcoesFiltroEntrada`: sem as opções (carregando ou
 * erro) as listas ficam vazias e a seleção já guardada continua valendo. Mês e ano filtram no servidor (ids = `String(ordem)` / o próprio ano);
 * coleção e subcoleção no cliente (`filtrarOcsPorEntrada`), por nome.
 *
 * Mora FORA da rota de propósito: a rota tem a lista E o Sheet da OC, e o Sheet (Salvar) nunca pode depender das opções (R9) — só este hook as lê na lista.
 */
export function useFiltrosEntradaOc(): {
  colecoes: string[];
  subcolecoes: string[];
  meses: string[];
  anos: string[];
  /** Os 4 filtros para o `FilterButton` das abas Encomendadas/Recebidas, na ordem Coleção · Subcoleção · Mês · Ano. */
  filtros: FilterConfigMulti[];
} {
  const [colecoes, setColecoes] = useFilterState("oc-tecido", "Entrada · Coleção", []);
  const [subcolecoes, setSubcolecoes] = useFilterState("oc-tecido", "Entrada · Subcoleção", []);
  const [meses, setMeses] = useFilterState("oc-tecido", "Entrada · Mês", []);
  const [anos, setAnos] = useFilterState("oc-tecido", "Entrada · Ano", []);
  const { opcoes } = useOpcoesEntradaOc();
  const op = opcoesFiltroEntrada(opcoes);
  return {
    colecoes,
    subcolecoes,
    meses,
    anos,
    filtros: [
      { label: "Entrada · Coleção", value: colecoes, onChange: setColecoes, options: op.colecoes },
      { label: "Entrada · Subcoleção", value: subcolecoes, onChange: setSubcolecoes, options: op.subcolecoes },
      { label: "Entrada · Mês", value: meses, onChange: setMeses, options: op.meses },
      { label: "Entrada · Ano", value: anos, onChange: setAnos, options: op.anos },
    ],
  };
}

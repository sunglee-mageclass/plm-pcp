import { useCallback, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useActiveTenant } from "@/hooks/useActiveTenantId";
import { buscarMural, montarEntradaMural, type ClienteMural, type FiltroMural } from "@/lib/mural/consulta";
import { organizarMural } from "@/lib/mural/organizar";
import type { EntradaMural, FaixaMural } from "@/lib/mural/tipos";

/**
 * queryKey ÚNICA da leitura do Mural (o token `"mural-dados"` está em `BUSINESS_KEY_TOKENS` de `modelos` e `colecoes`: outra pessoa salvar um card
 * ou mexer na coleção refaz a leitura ao vivo). Ids e textos em ORDEM: a mesma seleção marcada em outra ordem é o mesmo cache. "Mostrar reprovados"
 * NÃO entra na key — é só uma forma de organizar os mesmos dados.
 */
export const chaveMuralDados = (tenantId: string, filtro: FiltroMural) =>
  ["mural-dados", tenantId, [...filtro.colecaoIds].sort(), [...filtro.textos].sort()] as const;

export type MuralDados = {
  /** O quadro organizado. `[]` NÃO quer dizer "sem peças": só vale com `entrada !== null` (carregou). Carregando, com erro ou sem filtro, é `[]` e `entrada` é `null`. */
  faixas: FaixaMural[];
  /** O que alimentou o quadro (cards, subcoleções, artigos, lançamentos). `null` = ainda não há dado desta seleção. */
  entrada: EntradaMural | null;
  /** 1ª carga em andamento (loja ainda resolvendo OU leitura sem dado). Sem filtro, não há o que carregar: `false`. */
  carregando: boolean;
  /** A 1ª carga falhou (sem dado anterior): a tela mostra o erro + "Tentar de novo", nunca um quadro vazio. Falha de REFETCH mantém o último quadro bom. */
  erro: boolean;
  tentarDeNovo: () => void;
};

/**
 * O Mural lê as coleções do filtro (`colecaoIds` = cadastradas; `textos` = rótulos das que existem só em texto). Só consulta com loja resolvida E filtro
 * não vazio. O erro SOBE no `queryFn` (padrão Backend F1: refetch que falha mantém o último valor bom; 1ª carga com erro vira `erro`). `entrada` e
 * `faixas` saem de `useMemo` sobre o dado lido: alternar `mostrarReprovados` só reorganiza, não relê.
 *
 * `mesmaVista` (a chave da vista, `chaveDaVista`): enquanto ela e a loja não mudam, uma leitura com chave nova (apareceu uma coleção nova em "todas") MANTÉM o desenho
 * anterior até a nova chegar (`placeholderData`), sem voltar a "carregando" nem desmontar o quadro (tela cheia e painel da peça continuam). Trocar a seleção de coleções
 * (outra chave de vista) ou a loja NÃO mantém nada: o desenho de outra seleção nunca aparece sob o título desta. Sem `mesmaVista`, nada é mantido (a 1ª carga sempre carrega).
 * O desenho antigo vale SÓ enquanto a PRIMEIRA leitura da chave nova anda: se ela falhar, vira o erro de sempre com "Tentar de novo" e o erro NÃO some durante a nova
 * tentativa (o TanStack não oferece o dado mantido depois de um erro; o teste "a leitura nova FALHA" trava isso) — nunca um quadro velho calado.
 */
export function useMuralDados(filtro: FiltroMural, mostrarReprovados: boolean, mesmaVista?: string): MuralDados {
  const loja = useActiveTenant();
  const temFiltro = filtro.colecaoIds.some((id) => id.trim() !== "") || filtro.textos.some((t) => t.trim() !== "");
  const habilitado = !!loja.tenantId && temFiltro;

  const q = useQuery({
    queryKey: chaveMuralDados(loja.tenantId, filtro),
    enabled: habilitado,
    retry: 1, // ~1 s até o erro (em vez dos 3 retries padrão, ~7 s): a tela não fica em branco esperando o aviso
    meta: { mesmaVista },
    placeholderData: (anterior, queryAnterior) =>
      mesmaVista !== undefined && queryAnterior?.queryKey[1] === loja.tenantId && queryAnterior.meta?.mesmaVista === mesmaVista ? anterior : undefined,
    queryFn: () => buscarMural(supabase as unknown as ClienteMural, filtro),
  });

  const entrada = useMemo<EntradaMural | null>(() => (q.data ? montarEntradaMural(q.data, mostrarReprovados) : null), [q.data, mostrarReprovados]);
  const faixas = useMemo<FaixaMural[]>(() => (entrada ? organizarMural(entrada) : []), [entrada]);

  // `errorUpdateCount > 0` (e não `isError`): durante o "Tentar de novo" o status volta a "pending" (sem dado), mas o erro NÃO some da tela.
  const falhouALeitura = habilitado && q.data === undefined && q.errorUpdateCount > 0;
  const erro = loja.erro || falhouALeitura;
  // loja ainda resolvendo = "ainda não sei" (não "sem loja"); resolvida e sem loja = não há o que carregar
  const carregando = temFiltro && !loja.erro && (!loja.resolvido || (habilitado && q.data === undefined && !falhouALeitura));

  const refetch = q.refetch;
  const tentarDeNovoLoja = loja.tentarDeNovo;
  const tentarDeNovo = useCallback(() => {
    if (loja.erro) tentarDeNovoLoja();
    else void refetch();
  }, [loja.erro, tentarDeNovoLoja, refetch]);

  return { faixas, entrada, carregando, erro, tentarDeNovo };
}

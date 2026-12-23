import { useCallback, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useActiveTenant } from "@/hooks/useActiveTenantId";
import { buscarMural, montarEntradaMural, type ClienteMural, type FiltroMural } from "@/lib/mural/consulta";
import { organizarMural } from "@/lib/mural/organizar";
import type { EntradaMural, FaixaMural, MuralAdesivo, MuralAparencia, MuralArranjoReferencias, MuralReferencia } from "@/lib/mural/tipos";
import { SEM_PEDIDOS, SEM_RESULTADOS_POR_MODELO, pedidosPorModelo, resultadosPorModelo, type PedidoTroca, type ResultadosPorModelo } from "@/lib/mural/troca";

/**
 * queryKey ÚNICA da leitura do Mural (o token `"mural-dados"` está em `BUSINESS_KEY_TOKENS` de `modelos` e `colecoes`: outra pessoa salvar um card
 * ou mexer na coleção refaz a leitura ao vivo). Ids e textos em ORDEM: a mesma seleção marcada em outra ordem é o mesmo cache. "Mostrar reprovados"
 * NÃO entra na key — é só uma forma de organizar os mesmos dados.
 */
export const chaveMuralDados = (tenantId: string, filtro: FiltroMural) =>
  ["mural-dados", tenantId, [...filtro.colecaoIds].sort(), [...filtro.textos].sort()] as const;

/** A MESMA lista vazia de adesivos enquanto não há dado: a camada dos adesivos depende da referência. */
const SEM_ADESIVOS: MuralAdesivo[] = [];
/** As MESMAS listas vazias de fotos de referência subidas e de arranjos enquanto não há dado: o mapa dos painéis do quadro depende da referência. */
const SEM_REFERENCIAS: MuralReferencia[] = [];
const SEM_ARRANJOS: MuralArranjoReferencias[] = [];
/** A MESMA lista vazia de aparências enquanto não há dado: o `<style>` do quadro depende da referência. */
const SEM_APARENCIAS: MuralAparencia[] = [];

export type MuralDados = {
  /** O quadro organizado. `[]` NÃO quer dizer "sem peças": só vale com `entrada !== null` (carregou). Carregando, com erro ou sem filtro, é `[]` e `entrada` é `null`. */
  faixas: FaixaMural[];
  /** O que alimentou o quadro (cards, subcoleções, artigos, lançamentos). `null` = ainda não há dado desta seleção. */
  entrada: EntradaMural | null;
  /**
   * Os pedidos de troca de lançamento PENDENTES da loja, por `modelo_id` do card (a peça com pedido ganha o contorno amarelo). Fica FORA da `EntradaMural`. `{}` enquanto não carregou (sempre
   * o MESMO objeto) e a referência só muda quando a leitura muda: o contexto do quadro depende dela. Nunca quer dizer "sem pedidos" sozinho: vale junto de `entrada !== null`.
   */
  pedidosPendentes: Readonly<Record<string, PedidoTroca>>;
  /**
   * Os RESULTADOS de troca ainda NÃO confirmados da loja (aprovado ou recusado e `visto_em` nulo), por `modelo_id` do card, TODOS, do mais recente ao mais antigo (a troca nova de OUTRA pessoa não confirma o
   * resultado de quem pediu antes: os dois ficam à mostra até cada um confirmar o seu). A peça fica verde (aprovado) ou vermelha (recusado) pelo MAIS RECENTE e o painel mostra um bloco por resultado. Mesmas
   * regras de `pedidosPendentes`: `{}` (sempre o MESMO objeto) enquanto não carregou, referência nova só quando a leitura muda, e só vale junto de `entrada !== null`.
   */
  resultadosTroca: ResultadosPorModelo;
  /**
   * Os adesivos das coleções do filtro (Task 12), do mais antigo ao mais novo. Ficam FORA da `EntradaMural` (a função pura de organização não os usa). `[]` (sempre o MESMO objeto) enquanto não carregou; a
   * referência só muda quando a leitura muda. Só vale junto de `entrada !== null`.
   */
  adesivos: MuralAdesivo[];
  /**
   * As fotos de referência SUBIDAS no Mural das coleções do filtro (Task 12B), da mais antiga à mais nova, e o ARRANJO (ordem, escondidas e `rev`) de cada painel. Ficam FORA da `EntradaMural` (só `colecoesComFotoSolta` entra nela).
   * `[]` (sempre o MESMO objeto) enquanto não carregou; a referência só muda quando a leitura muda. Só valem junto de `entrada !== null`.
   */
  referencias: MuralReferencia[];
  arranjos: MuralArranjoReferencias[];
  /**
   * A aparência (cores e letra do título) das faixas e dos painéis das coleções cadastradas do filtro (Task 12C). Fica FORA da `EntradaMural` e da `faixas`: mudar a aparência troca só esta lista (e o `<style>` do quadro), nunca as ~300 peças.
   * `[]` (sempre o MESMO objeto) enquanto não carregou ou num cache no formato antigo. Só vale junto de `entrada !== null`.
   */
  aparencias: MuralAparencia[];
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
 * tentativa. Ao apertar "Tentar de novo" o TanStack volta a query a "pending" e o `placeholderData` voltaria a oferecer o desenho antigo; por isso o dado mantido
 * (`isPlaceholderData`) é descartado quando essa chave já falhou (`errorUpdateCount > 0`) — o teste "a leitura nova FALHA" trava isso. Nunca um quadro velho calado.
 * `errorUpdateCount` é da QUERY (chave) e não zera em sucesso, mas isso não atrapalha: com leitura boa o dado é real (`isPlaceholderData` falso), e uma chave nova
 * começa com 0, então "todas → todas com coleção nova" volta a manter o desenho depois de uma recuperação (testado).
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

  // O dado que vale para a tela: o dado mantido de outra chave (`isPlaceholderData`) só serve enquanto ESTA chave ainda não falhou. Depois de uma falha
  // (`errorUpdateCount > 0`), o "Tentar de novo" volta a query a "pending" e o `placeholderData` reapareceria: aqui ele é descartado (nunca quadro velho calado).
  const dado = q.isPlaceholderData && q.errorUpdateCount > 0 ? undefined : q.data;
  // M9 (Task 12R): a `entrada` depende SÓ dos pedaços do bruto que `montarEntradaMural` lê. Mover, editar ou redimensionar um adesivo (e cada evento do Realtime de `mural_adesivos`, e o pedido de troca) troca `dado`
  // por um objeto novo mas deixa estes pedaços com a mesma referência: sem isto cada gravação de adesivo refaria `organizarMural`, redesenharia as ~300 peças e mediria as âncoras de novo.
  const entrada = useMemo<EntradaMural | null>(
    () => (dado ? montarEntradaMural(dado, mostrarReprovados) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [dado?.colecoes, dado?.textos, dado?.subcolecoes, dado?.semanasSoltas, dado?.modelos, dado?.artigos, dado?.lancamentos, dado?.vagas, dado?.referencias, dado === undefined, mostrarReprovados],
  );
  const faixas = useMemo<FaixaMural[]>(() => (entrada ? organizarMural(entrada) : []), [entrada]);

  // Os pedidos pendentes por card. `dado.pedidos` pode faltar num cache no formato antigo (a prévia recarrega este arquivo por HMR sem refazer o cache do TanStack): vale `{}` até a próxima leitura.
  const pedidos = dado?.pedidos;
  const pedidosPendentes = useMemo<Readonly<Record<string, PedidoTroca>>>(() => (pedidos ? pedidosPorModelo(pedidos) : SEM_PEDIDOS), [pedidos]);
  // Idem os resultados não confirmados (`dado.resultados` também pode faltar no cache antigo).
  const resultados = dado?.resultados;
  const resultadosTroca = useMemo<ResultadosPorModelo>(() => (resultados ? resultadosPorModelo(resultados) : SEM_RESULTADOS_POR_MODELO), [resultados]);

  // Os adesivos: `dado.adesivos` também pode faltar num cache no formato antigo (idem): vale a lista vazia até a próxima leitura.
  const adesivos = dado?.adesivos ?? SEM_ADESIVOS;
  // As fotos de referência subidas e o arranjo: idem (cache no formato antigo = listas vazias até a próxima leitura). Reordenar as fotos troca só `arranjos`: a `entrada` (e as ~300 peças) não se refaz; subir ou excluir uma foto troca `referencias`
  // (a `entrada` leva `colecoesComFotoSolta`), o que é raro.
  const referencias = dado?.referencias ?? SEM_REFERENCIAS;
  const arranjos = dado?.arranjos ?? SEM_ARRANJOS;
  // A aparência: idem. NÃO entra nas dependências da `entrada` acima (a organização do quadro não a usa).
  const aparencias = dado?.aparencias ?? SEM_APARENCIAS;

  // `errorUpdateCount > 0` (e não `isError`): durante o "Tentar de novo" o status volta a "pending" (sem dado), mas o erro NÃO some da tela.
  const falhouALeitura = habilitado && dado === undefined && q.errorUpdateCount > 0;
  const erro = loja.erro || falhouALeitura;
  // loja ainda resolvendo = "ainda não sei" (não "sem loja"); resolvida e sem loja = não há o que carregar
  const carregando = temFiltro && !loja.erro && (!loja.resolvido || (habilitado && dado === undefined && !falhouALeitura));

  const refetch = q.refetch;
  const tentarDeNovoLoja = loja.tentarDeNovo;
  const tentarDeNovo = useCallback(() => {
    if (loja.erro) tentarDeNovoLoja();
    else void refetch();
  }, [loja.erro, tentarDeNovoLoja, refetch]);

  return { faixas, entrada, pedidosPendentes, resultadosTroca, adesivos, referencias, arranjos, aparencias, carregando, erro, tentarDeNovo };
}

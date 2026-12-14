// Driver "tecido" do Exportar dados: recorte = Categoria (categorias_tecido da loja; "Todas" explícito) e a RPC `exportar_tecidos`.
// 2 níveis (cabeçalho / até variante = cor + apelido). Prefs por tipo: `useUserPref("export","tecido", categoria|colunas|niveis)`.
// O filtro é o ID da categoria (a RPC valida: não-uuid ou de outra loja = `exportar_filtro_invalido`); sentinela/vazio = null (todas).
// MODO POR MÊS (nível 2 + Mês + Ano + Recebido/A receber; `@/lib/exportar/tecido-por-mes`): o servidor devolve as linhas de mês (e de pedido); o `prepararArquivo` plugado
// aqui põe, SÓ no arquivo, os subtotais por Tipo + Total geral (em negrito) e pinta a variante que tem meses; a prévia mostra as linhas sem totais e avisa disso.
import { useUserPref } from "@/hooks/useUiPrefs";
import { catalogoDoTipo } from "@/lib/exportar/campos-por-tipo";
import { estilosTecidoPorMes, modoPorMes, modoPorPedido } from "@/lib/exportar/tecido-por-mes";
import { chamarRpcExport, FiltroSelect, useOpcoesLoja } from "./compartilhado";
import { idParaRpc, nomeBaseArquivo, valorFiltroValido, type DriverRecorte, type NivelExport, type RecorteAtivo } from "./tipos";

export const NIVEIS_TECIDO: NivelExport[] = [
  { valor: "1", rotulo: "1. Cabeçalho", ajuda: "1 linha por tecido" },
  { valor: "2", rotulo: "2. Até variante", ajuda: "o cabeçalho e 1 linha por variante (cor + apelido)" },
];
export const NOME_ABA_TECIDO: Record<string, string> = { "1": "Cabeçalho", "2": "Até variante" };

/** Aviso da prévia do tecido: no modo por mês, que os subtotais/Total geral só existem no arquivo; com o Nº do pedido marcado fora do modo por pedido, por que a coluna
 *  sairia vazia (ela só tem valor no nível "Até variante", com Recebido e/ou A receber marcados). Os dois nunca valem juntos (um exige o nível 2, o outro o ausenta). */
export const AVISO_PREVIA_TECIDO_MES = "Os subtotais por Tipo e o Total geral aparecem só no arquivo baixado (a prévia é paginada por tecido).";
export const AVISO_PEDIDO_SO_NIVEL_2 = "O Nº do pedido aparece só no nível Até variante.";
export const AVISO_PEDIDO_SEM_MEDIDA = "O Nº do pedido só aparece com Recebido e/ou A receber marcados.";
export function avisoPreviaTecido(colunas: string[], niveis: string[]): string | null {
  if (modoPorMes(colunas, niveis)) return AVISO_PREVIA_TECIDO_MES;
  if (colunas.includes("oc_numero_pedido") && !modoPorPedido(colunas, niveis)) {
    return niveis.includes("2") ? AVISO_PEDIDO_SEM_MEDIDA : AVISO_PEDIDO_SO_NIVEL_2;
  }
  return null;
}

/** Argumentos da RPC `exportar_tecidos` (puro): filtro vazio/sentinela vira null = todas as categorias. */
export function argsRpcTecido(filtros: { categoria: string | null }, campos: string[], niveis: string[], limite: number | null) {
  return { _categoria: idParaRpc(filtros.categoria), _campos: campos, _niveis: niveis, _limite: limite };
}

function useRecorteTecido(): RecorteAtivo {
  const [catPref, setCatPref] = useUserPref("export", "tecido", "categoria", []);
  const catQ = useOpcoesLoja("categorias_tecido");
  const categoria = valorFiltroValido(catPref, catQ.data ?? []); // null = nada escolhido (vazio/id que sumiu)

  const filtros = (
    <div className="grid gap-4 sm:grid-cols-2">
      <FiltroSelect
        id="exportar-tecido-categoria"
        rotulo="Categoria"
        placeholder="Escolha uma categoria"
        rotuloTodos="Todas as categorias"
        value={categoria ?? undefined}
        opcoes={catQ.data}
        carregando={catQ.isPending}
        erro={catQ.isError}
        onRetry={() => void catQ.refetch()}
        onChange={(v) => setCatPref([v])}
        textoErro="Não foi possível carregar as categorias."
        textoVazio="Esta loja ainda não tem categorias de tecido."
      />
    </div>
  );

  return {
    filtros,
    escolhido: categoria !== null,
    pronta: true,
    chave: ["tecido", categoria],
    avisoSemRecorte: "Escolha uma categoria (ou “Todas as categorias”) para ver a prévia.",
    avisoDependenciaErro: null,
    chamarRpc: (campos, niveis, limite) => chamarRpcExport("exportar_tecidos", argsRpcTecido({ categoria }, campos, niveis, limite)),
    nomeBaseArquivo: () => nomeBaseArquivo("tecido", { categoria }),
    avisoPrevia: avisoPreviaTecido,
    // Modo por mês (nível 2 + Mês + Ano + Recebido/A receber): o arquivo ganha subtotais por Tipo, Total geral, variante pintada e totais em negrito. A cor só existe em
    // Excel e o tecido NÃO força .xlsx (`forcarXlsx: false`): com 1 nível sai .csv — sem cor, mas com as mesmas linhas de mês e de total. Fora do modo, o arquivo de sempre.
    prepararArquivo: async ({ dados, niveisSel, colunas }) =>
      modoPorMes(colunas, niveisSel) ? { dados, estilos: estilosTecidoPorMes(colunas), forcarXlsx: false } : { dados },
  };
}

export const driverTecido: DriverRecorte = {
  tipo: "tecido",
  catalogo: catalogoDoTipo("tecido"),
  niveis: NIVEIS_TECIDO,
  nomeAba: NOME_ABA_TECIDO,
  prefScreen: "tecido",
  item: { um: "tecido", varios: "tecidos" },
  avisoVariante: "Campos de variante: só têm valor nas linhas de variante (ficam vazios no cabeçalho).",
  useRecorte: useRecorteTecido,
};

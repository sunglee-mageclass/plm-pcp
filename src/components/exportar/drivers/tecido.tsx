// Driver "tecido" do Exportar dados: recorte = Categoria (categorias_tecido da loja; "Todas" explícito) + filtro de Entrada (SÓ quando o nível "3" Base plana está marcado) e a RPC `exportar_tecidos`.
// 3 níveis: "1" Cabeçalho (1 linha por tecido), "2" Até variante (cabeçalho + 1 linha por variante), "3" Base plana (por pedido: 1 linha por variante × OC, sem pai/mês/subtotal, sem Estoque).
// Prefs por tipo: `useUserPref("export","tecido", categoria|entrada|colunas|niveis)`.
// O filtro de categoria é o ID da categoria (a RPC valida: não-uuid ou de outra loja = `exportar_filtro_invalido`); sentinela/vazio = null (todas).
// MODO POR MÊS (nível 2 + Mês + Ano + Recebido/A receber; `@/lib/exportar/tecido-por-mes`): o servidor devolve as linhas de mês (e de pedido); o `prepararArquivo` plugado
// aqui põe, no arquivo, os subtotais por Tipo + Total geral (cinza claro + negrito) e pinta de azul a variante que tem meses — nunca na aba "3" Base plana.
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { InfoHover } from "@/components/shared/InfoHover";
import { supabase } from "@/integrations/supabase/client";
import { useActiveTenantId } from "@/hooks/useActiveTenantId";
import { useUserPref } from "@/hooks/useUiPrefs";
import { catalogoDoTipo } from "@/lib/exportar/campos-por-tipo";
import { normNomeImport } from "@/lib/import/nome-norm";
import { avisoPreviaTecido, ehLinhaDeTotal, estilosTecidoPorMes, linhasDaPreviaTecido, modoPorMes } from "@/lib/exportar/tecido-por-mes";
import { chamarRpcExport, FiltroSelect, useOpcoesLoja } from "./compartilhado";
import { idParaRpc, nomeBaseArquivo, valorFiltroValido, type DriverRecorte, type NivelExport, type RecorteAtivo } from "./tipos";

export const NIVEIS_TECIDO: NivelExport[] = [
  { valor: "1", rotulo: "1. Cabeçalho", ajuda: "1 linha por tecido" },
  { valor: "2", rotulo: "2. Até variante", ajuda: "o cabeçalho e 1 linha por variante (cor + apelido)" },
  { valor: "3", rotulo: "3. Base plana (por pedido)", ajuda: "1 linha por pedido (OC) de cada variante — pronta para Tabela Dinâmica, sem pai nem subtotal" },
];
export const NOME_ABA_TECIDO: Record<string, string> = { "1": "Cabeçalho", "2": "Até variante", "3": "Base plana" };

// Os avisos da prévia (puros) moram em `@/lib/exportar/tecido-por-mes`; reexportados daqui para quem importa do driver.
export {
  AVISO_MES_PREVIA_CABECALHO, AVISO_MES_SO_EXCEL, AVISO_PEDIDO_SEM_MEDIDA, AVISO_PEDIDO_SO_NIVEL_2, avisoPreviaTecido, avisoTotaisParciaisPrevia,
} from "@/lib/exportar/tecido-por-mes";

const ORDEM_ENTRADA = new Intl.Collator("pt-BR", { numeric: true, sensitivity: "base" });

/**
 * Opções distintas de Entrada existentes nas OCs de tecido da loja (puro, testável): junta texto livre (`entrada`), coleção, subcoleção e ano,
 * sem repetir (comparação sem acento/caixa), em ordem alfabética natural.
 */
export function extrairOpcoesEntrada(
  rows: readonly { entrada?: string | null; entrada_colecao?: string | null; entrada_subcolecao?: string | null; entrada_ano?: string | null }[],
): string[] {
  const vistos = new Set<string>();
  const out: string[] = [];
  const add = (v: string | null | undefined) => {
    if (typeof v !== "string") return;
    const limpo = v.trim();
    if (!limpo) return;
    const norm = normNomeImport(limpo);
    if (!norm || vistos.has(norm)) return;
    vistos.add(norm);
    out.push(limpo);
  };
  for (const r of rows) {
    add(r.entrada);
    add(r.entrada_colecao);
    add(r.entrada_subcolecao);
    add(r.entrada_ano);
  }
  return out.sort((a, b) => ORDEM_ENTRADA.compare(a, b));
}

/** Argumentos da RPC `exportar_tecidos` (puro): filtro vazio/sentinela vira null; `_entrada` só vai quando o nível "3" (Base plana) está ativo e há texto. */
export function argsRpcTecido(
  filtros: { categoria: string | null; entrada?: string | null },
  campos: string[],
  niveis: string[],
  limite: number | null,
) {
  const entrada = niveis.includes("3") ? (filtros.entrada?.trim() || null) : null;
  const base = { _categoria: idParaRpc(filtros.categoria), _campos: campos, _niveis: niveis, _limite: limite };
  return entrada !== null ? { ...base, _entrada: entrada } : base;
}

/** Entradas existentes nas OCs de tecido da loja ativa (carregadas só quando a Base plana está marcada). */
function useEntradasTecido(ativo: boolean) {
  const tenantId = useActiveTenantId();
  return useQuery({
    queryKey: ["exportar-tecido-entradas", tenantId],
    enabled: !!tenantId && ativo,
    retry: 1,
    queryFn: async (): Promise<string[]> => {
      const { data, error } = await (supabase as any)
        .from("ocs_tecido")
        .select("entrada, entrada_colecao, entrada_subcolecao, entrada_ano")
        .eq("tenant_id", tenantId)
        .order("entrada");
      if (error) throw error;
      return extrairOpcoesEntrada((data ?? []) as { entrada?: string | null; entrada_colecao?: string | null; entrada_subcolecao?: string | null; entrada_ano?: string | null }[]);
    },
  });
}

function useRecorteTecido(niveisSel: string[] = []): RecorteAtivo {
  const [catPref, setCatPref] = useUserPref("export", "tecido", "categoria", []);
  const [entradaPref, setEntradaPref] = useUserPref("export", "tecido", "entrada", []);
  const catQ = useOpcoesLoja("categorias_tecido");
  const categoria = valorFiltroValido(catPref, catQ.data ?? []); // null = nada escolhido (vazio/id que sumiu)
  const basePlanaAtiva = niveisSel.includes("3");
  const entradaTexto = entradaPref[0] ?? "";
  const entradaParaRpc = basePlanaAtiva ? (entradaTexto.trim() || null) : null;
  const entradasQ = useEntradasTecido(basePlanaAtiva);
  const entradasOpcoes = useMemo(() => entradasQ.data ?? [], [entradasQ.data]);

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
      {basePlanaAtiva && (
        <div className="grid gap-1" data-testid="filtro-entrada-base-plana">
          <div className="flex items-center gap-1.5">
            <Label htmlFor="exportar-tecido-entrada">Entrada (Base plana)</Label>
            <InfoHover ariaLabel="Sobre o filtro de Entrada">
              Filtra só o nível “Base plana” pela Entrada da OC (coleção, subcoleção, mês, ano ou texto livre). Não altera os níveis Cabeçalho nem Até variante.
            </InfoHover>
          </div>
          <div className="flex items-center gap-1.5">
            <Input
              id="exportar-tecido-entrada"
              list={entradasOpcoes.length > 0 ? "exportar-tecido-entrada-opcoes" : undefined}
              value={entradaTexto}
              onChange={(e) => setEntradaPref(e.target.value ? [e.target.value] : [])}
              placeholder="Todas (coleção, subcoleção, mês, ano ou texto)"
              className="min-w-0"
            />
            {entradaTexto.trim() !== "" && (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                aria-label="Limpar filtro de Entrada"
                onClick={() => setEntradaPref([])}
              >
                Limpar
              </Button>
            )}
          </div>
          {entradasOpcoes.length > 0 && (
            <datalist id="exportar-tecido-entrada-opcoes">
              {entradasOpcoes.map((opt) => (
                <option key={opt} value={opt} />
              ))}
            </datalist>
          )}
        </div>
      )}
    </div>
  );

  return {
    filtros,
    escolhido: categoria !== null,
    pronta: true,
    chave: ["tecido", categoria, ...(basePlanaAtiva ? [entradaParaRpc] : [])],
    avisoSemRecorte: "Escolha uma categoria (ou “Todas as categorias”) para ver a prévia.",
    avisoDependenciaErro: null,
    chamarRpc: (campos, niveis, limite) =>
      chamarRpcExport("exportar_tecidos", argsRpcTecido({ categoria, entrada: entradaTexto }, campos, niveis, limite)),
    nomeBaseArquivo: (tz) => nomeBaseArquivo("tecido", { categoria }, undefined, tz),
    avisoPrevia: avisoPreviaTecido,
    // Prévia no modo por mês: as linhas do servidor + os totais (mesma conta do arquivo), com as linhas de total destacadas (fundo neutro do tema + negrito). Nunca na Base plana ("3").
    linhasDaPrevia: linhasDaPreviaTecido,
    destaqueLinha: ehLinhaDeTotal,
    // Modo por mês (nível 2 + Mês + Ano + Recebido/A receber): o arquivo ganha subtotais por Tipo, Total geral (cinza claro + negrito) e a variante pintada de azul. A aba "3" (Base plana) nunca recebe totais nem estilos.
    prepararArquivo: async ({ dados, niveisSel: ns, colunas }) =>
      modoPorMes(colunas, ns) ? { dados, estilos: estilosTecidoPorMes(colunas), forcarXlsx: false } : { dados },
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

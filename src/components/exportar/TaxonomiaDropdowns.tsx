// Células de TAXONOMIA da prévia editável do Exportar dados › Produto (categoria, subcategoria 1/2, coleção, linha).
//
// ⚠️ DESCASAMENTO leitura × escrita: a prévia (`exportar_produtos`) entrega a taxonomia como NOME (chaves `categoria`,
// `subcategoria1`, `subcategoria2`, `colecao`, `linha`), mas a RPC `exportar_salvar_produtos` grava por ID, em lista fechada
// (`categoria_principal_id`, `subcategoria1_id`, `subcategoria2_id`, `colecao_id`, `linha_id`). Então o dropdown MOSTRA o nome da
// linha e, ao escolher, grava o ID sob a chave de ESCRITA em `sujas` (nunca sob a de leitura). A prévia não traz o id atual:
// a opção pré-selecionada é a que casa com o NOME exibido (só se for ÚNICA; senão nenhuma fica marcada e o nome atual vira o
// rótulo). Escolher grava o id novo mesmo assim. Nenhum id é inventado.
import { useCallback, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useActiveTenantId } from "@/hooks/useActiveTenantId";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  conferirCategoriaAcessorioPedido,
  textoBloqueioCategoriaCard,
  type ClienteLeitura,
} from "@/lib/categoria-card-produto";

export type CampoTaxonomia = "categoria" | "subcategoria1" | "subcategoria2" | "colecao" | "linha";

/** Chave de LEITURA (coluna da prévia) → chave de ESCRITA (id aceito por `exportar_salvar_produtos`). */
export const CHAVE_ESCRITA_TAXONOMIA: Readonly<Record<CampoTaxonomia, string>> = {
  categoria: "categoria_principal_id",
  subcategoria1: "subcategoria1_id",
  subcategoria2: "subcategoria2_id",
  colecao: "colecao_id",
  linha: "linha_id",
};

/** Mapa leitura→escrita (puro). `null` = a coluna não é de taxonomia dropdown. */
export function chaveEscritaTaxonomia(chaveLeitura: string): string | null {
  return Object.prototype.hasOwnProperty.call(CHAVE_ESCRITA_TAXONOMIA, chaveLeitura)
    ? CHAVE_ESCRITA_TAXONOMIA[chaveLeitura as CampoTaxonomia]
    : null;
}

export const ehCampoTaxonomia = (k: string): k is CampoTaxonomia => chaveEscritaTaxonomia(k) !== null;

export type OpcaoTaxonomia = { id: string; nome: string; categoria_id?: string | null };

const norm = (s: unknown) => String(s ?? "").trim().toLowerCase();

/** Pré-seleção sem id: a opção cujo NOME casa (trim/caixa) com o nome exibido — só se houver exatamente UMA. */
export function casarOpcaoPorNome(opcoes: readonly OpcaoTaxonomia[], nome: unknown): OpcaoTaxonomia | null {
  const n = norm(nome);
  if (!n) return null;
  const achadas = opcoes.filter((o) => norm(o.nome) === n);
  return achadas.length === 1 ? achadas[0] : null;
}

const TABELA: Record<CampoTaxonomia, { tabela: string; colunas: string }> = {
  categoria: { tabela: "categorias_produto", colunas: "id, nome" },
  subcategoria1: { tabela: "subcategorias1_produto", colunas: "id, nome, categoria_id" },
  subcategoria2: { tabela: "subcategorias2_produto", colunas: "id, nome, categoria_id" },
  colecao: { tabela: "colecoes", colunas: "id, nome" },
  linha: { tabela: "linhas", colunas: "id, nome" },
};

/** Opções {id, nome} da loja para um campo. QueryKey própria por campo+loja (cache compartilhado entre as células da tabela). */
export function useOpcoesTaxonomia(campo: CampoTaxonomia) {
  const tenantId = useActiveTenantId();
  return useQuery({
    queryKey: ["exportar-taxonomia-opcoes", campo, tenantId],
    enabled: !!tenantId,
    staleTime: 60_000,
    queryFn: async (): Promise<OpcaoTaxonomia[]> => {
      const { tabela, colunas } = TABELA[campo];
      const { data, error } = await (supabase as any).from(tabela).select(colunas).eq("tenant_id", tenantId).order("nome");
      if (error) throw error;
      return (data ?? []) as OpcaoTaxonomia[];
    },
  });
}

interface Props {
  campo: CampoTaxonomia;
  modeloId: string;
  rotulo: string;
  /** Nome exibido na linha (texto da prévia). */
  nomeAtual: string;
  /** Id já escolhido nesta sessão (em `sujas`, sob a chave de ESCRITA), se houver. */
  idEscolhido?: string | null;
  /** Só subcategoria: nome/id da categoria da linha, para filtrar as opções (desconhecido = lista todas). */
  categoriaNome?: string | null;
  categoriaIdEscolhida?: string | null;
  /** Só coleção sem coleções cadastradas: texto livre (grava a chave `colecao`). */
  textoColecao?: string;
  onEditar: (modeloId: string, key: string, valor: unknown) => void;
  /** Pré-checagem da categoria (injetável nos testes). Devolve true se há bloqueio. */
  conferirCategoria?: typeof conferirCategoriaAcessorioPedido;
}

export function CelulaTaxonomia({
  campo,
  modeloId,
  rotulo,
  nomeAtual,
  idEscolhido,
  categoriaNome,
  categoriaIdEscolhida,
  textoColecao,
  onEditar,
  conferirCategoria = conferirCategoriaAcessorioPedido,
}: Props) {
  const opcoesQ = useOpcoesTaxonomia(campo);
  const categoriasQ = useOpcoesTaxonomia("categoria");
  const [conferindo, setConferindo] = useState(false);

  const opcoes = useMemo(() => {
    const todas = opcoesQ.data ?? [];
    if (campo !== "subcategoria1" && campo !== "subcategoria2") return todas;
    const catId = categoriaIdEscolhida || casarOpcaoPorNome(categoriasQ.data ?? [], categoriaNome)?.id || null;
    return catId ? todas.filter((o) => o.categoria_id === catId) : todas;
  }, [opcoesQ.data, categoriasQ.data, campo, categoriaIdEscolhida, categoriaNome]);

  const chave = CHAVE_ESCRITA_TAXONOMIA[campo];
  const atual = idEscolhido || casarOpcaoPorNome(opcoesQ.data ?? [], nomeAtual)?.id || "";

  const aoEscolher = useCallback(
    async (id: string) => {
      if (campo === "categoria") {
        setConferindo(true);
        try {
          const bloqueios = await conferirCategoria(supabase as unknown as ClienteLeitura, {
            modeloIds: [modeloId],
            categoriaNova: id,
          });
          if (bloqueios.length > 0) {
            toast.warning(textoBloqueioCategoriaCard(bloqueios[0]));
            return; // não grava o id que o servidor recusaria
          }
        } catch {
          // Falha da pré-checagem (rede etc.): conservador — não barra; o servidor recusa se for o caso.
        } finally {
          setConferindo(false);
        }
      }
      onEditar(modeloId, chave, id);
    },
    [campo, chave, conferirCategoria, modeloId, onEditar],
  );

  // Carregando / erro / loja ainda sem opções: texto puro (nunca um dropdown vazio que pareceria "sem opção").
  if (opcoesQ.isLoading || opcoesQ.isError) return <>{nomeAtual}</>;

  // Coleção: loja sem coleções cadastradas (sem OTB) = texto livre, grava `colecao` (texto), como as outras células de texto.
  if (campo === "colecao" && (opcoesQ.data ?? []).length === 0) {
    return (
      <Input
        type="text"
        value={textoColecao ?? nomeAtual}
        aria-label={`${rotulo} (editar)`}
        className="h-7 px-1.5 text-sm"
        onChange={(e) => onEditar(modeloId, "colecao", e.target.value)}
      />
    );
  }

  return (
    <Select value={atual} disabled={conferindo} onValueChange={(v) => void aoEscolher(v)}>
      <SelectTrigger aria-label={`${rotulo} (editar)`} className="h-7 px-1.5 text-sm max-md:h-8">
        <SelectValue placeholder={nomeAtual || "—"} />
      </SelectTrigger>
      <SelectContent>
        {opcoes.map((o) => (
          <SelectItem key={o.id} value={o.id}>
            {o.nome}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

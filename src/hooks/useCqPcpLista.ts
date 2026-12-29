// Carga da lista PCP › CQ (`/pcp/cq`) — Deploy F, Tarefa 13. A regra de quem entra, filtra e agrupa é PURA e mora em `@/lib/cq-pcp` (Tarefa 9); aqui só:
//  • UMA consulta em `modelos` (a única queryKey da tela; o mapa de realtime a conhece pelo mesmo nome) que já traz, embutido, tudo o que a lista e a ficha (Tarefa 14) leem — foto, molde,
//    proporção, grade real, recebimento confirmado na Expedição, serviços, o registro do CQ do PCP, o tecido e o nome das cores (nunca 2 consultas cruzadas);
//  • a config da loja (os 4 interruptores `cq_pcp_*`) lida de `tenant_config` por uma key própria `["tenant_config", "cq_pcp", loja]` — o mapa de realtime já
//    refaz `tenant_config` sozinho, então ligar/desligar na Config da Loja atualiza a lista ao vivo;
//  • as funções puras linha crua → `CqPcpItem` (`montarItemCq`), quem entra (`itensDoCq`) e a config (`lerConfigCqPcp`), exportadas para teste.
// Regra do dono: erro de carga NUNCA vira lista vazia (docs/regras/colaboracao-e-carga.md): `erro` preenchido quando a 1ª carga de QUALQUER das leituras falhou
// (um refetch que falha depois de uma carga boa mantém o último dado, sem aviso); `carregando` enquanto falta dado e não há erro (inclui a loja ainda não resolvida).
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useActiveTenant } from "@/hooks/useActiveTenantId";
import { buscarTodas } from "@/lib/buscar-todas";
import { rotuloColecaoDoModelo } from "@/lib/colecao-rotulo";
import { COLUNAS_CQ_PCP, normalizarCqPcp } from "@/lib/config-loja-colab";
import { entraNoCqPcp, familiaDaOrigem, type CqPcpConfig, type CqPcpItem, type CqPcpLinha, type CqPcpRegistro } from "@/lib/cq-pcp";
import type { FontesFoto } from "@/lib/foto-principal";
import { ehGrupoAcessorio } from "@/lib/produto-acabado";

// ── A consulta ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// Nomes de tecido e de cor (decisão de leitura, Tarefa 13 — os arquivos citados no brief NÃO trazem esses embeds):
//  • interno (PP): o "Tecido Principal" = `cad_tecidos` com `tipo = 'tecido'` e `numero = 1`, nome pelo artigo (`artigos:artigo_id(nome)`; mesmo embed de
//    `useFichaData.ts`); as cores da Grade Real = `cad_tecido_variantes → variantes_tecido` (cópia exata do embed de `expedicao.cq.$modeloId.tsx`, que também é o
//    de `expedicao.lancamentos.tsx`). A escolha do Tecido 1 é no cliente (um bloco só serve o tecido e as cores).
//  • comprado (PA/PI): o produto vinculado ao card (`produtos_acabados` / `produtos_importados`, FK única `modelo_id`): categoria do tecido OU material do aviamento
//    (as 2 chaves do `CategoriaTecidoField`) e as variantes (`ordem` = o `variante_numero` da grade; o mesmo embed de `useGradeComprado.ts` e da tela de recebimento da Expedição).
const EMBED_VARIANTE_COMPRADO = "ordem, cor:cor_id(nome), apelido:cor_apelido_id(nome)";
const EMBED_PRODUTO_COMPRADO = "categorias_tecido:categoria_tecido_id(nome), materiais_aviamento:material_aviamento_id(nome), ";

/** O `select` da lista (exportado para o teste conferir). `producao_cq_pcp` chega como LISTA (`x?.[0]`): a FK `modelo_id` não é UNIQUE (1:1 por gatilho). */
export const SELECT_CQ_PCP_LISTA =
  "id, ref, versao, nome, molde, origem, tamanho_tipo, proporcoes, colecao, colecoes(nome), subcolecao, semana, fotos_modelo, desenho_tecnico_url, croqui_url, fotos_referencia, " +
  "categorias_produto:categoria_principal_id(nome, grupos_produto(nome)), subcategorias1_produto:subcategoria1_id(nome), " +
  "cad(id, cad_grades(variante_numero, grades_reais, grade_total_real), controle_qualidade(status, status_pos), producao_terceirizados(ativo, categorias_terceirizado(etapa)), " +
  "cad_tecidos(tipo, numero, artigos:artigo_id(nome), cad_tecido_variantes(ordem, variante_tecido_id, variantes_tecido:variante_tecido_id(nome_variante, cor:cor_id(nome), apelido:cor_apelido_id(nome))))), " +
  "producao_cq_pcp(id, status, linhas, rev, confirmado_em, confirmado_por_nome, reaberto_em, reaberto_por_nome), " +
  `produtos_acabados(${EMBED_PRODUTO_COMPRADO}produto_acabado_variantes(${EMBED_VARIANTE_COMPRADO})), ` +
  `produtos_importados(${EMBED_PRODUTO_COMPRADO}produto_importado_variantes(${EMBED_VARIANTE_COMPRADO}))`;

/** A queryKey da lista (a ÚNICA vez que ela é escrita; o mapa de realtime a conhece pelo mesmo nome). Quem grava (o Sheet da ficha) invalida por esta constante, nunca por um texto próprio. */
export const CHAVE_LISTA_CQ_PCP = ["pcp-cq-list"] as const;

/** Mesmo filtro de entrada da Expedição (`expedicao.cq.index.tsx`): o interno entra por `enviado_cad`; revenda e importado nunca passam pelo Desenvolvimento/CAD. */
const FILTRO_ENTRADA = "enviado_cad.eq.true,origem.eq.revenda,origem.eq.importado";

// ── Tipos da linha crua ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────
/** Um embed to-one chega como objeto ou como lista de 1 (depende do cliente). */
type Um<T> = T | T[] | null | undefined;
type NomeEmbed = Um<{ nome?: string | null }>;
type VarianteComprado = { ordem: number | null; cor?: Um<{ nome?: string | null }>; apelido?: Um<{ nome?: string | null }> };
type ProdutoComprado = { categorias_tecido?: NomeEmbed; materiais_aviamento?: NomeEmbed; produto_acabado_variantes?: VarianteComprado[] | null; produto_importado_variantes?: VarianteComprado[] | null };
type CadTecidoCru = {
  tipo: string | null;
  numero: number | null;
  artigos?: NomeEmbed;
  cad_tecido_variantes?: { ordem: number | null; variante_tecido_id: string | null; variantes_tecido?: unknown }[] | null;
};
type CadCru = {
  id: string;
  cad_grades?: { variante_numero: number | null; grades_reais: Record<string, number> | null; grade_total_real: number | string | null }[] | null;
  controle_qualidade?: { status?: string | null; status_pos?: string | null }[] | { status?: string | null; status_pos?: string | null } | null;
  producao_terceirizados?: { ativo?: boolean | null; categorias_terceirizado?: { etapa?: string | null } | null }[] | null;
  cad_tecidos?: CadTecidoCru[] | null;
};
export type RegistroCru = {
  id: string; status: string | null; linhas: unknown; rev: number | string | null;
  confirmado_em: string | null; confirmado_por_nome: string | null; reaberto_em: string | null; reaberto_por_nome: string | null;
};

/** A linha CRUA de `modelos` com o `select` acima: a lista monta o `CqPcpItem` dela, e a ficha (Tarefa 14) lê foto, molde, proporção, `tamanho_tipo` e grade real daqui. */
export type ModeloDoCq = FontesFoto & {
  id: string;
  ref: string | null;
  versao: number | null;
  nome: string | null;
  molde: string | null;
  origem: string | null;
  tamanho_tipo: string | null;
  proporcoes: unknown;
  colecao: string | null;
  colecoes?: unknown;
  subcolecao: string | null;
  semana: string | null;
  categorias_produto?: Um<{ nome?: string | null; grupos_produto?: NomeEmbed }>;
  subcategorias1_produto?: NomeEmbed;
  cad?: Um<CadCru>;
  producao_cq_pcp?: Um<RegistroCru>;
  produtos_acabados?: Um<ProdutoComprado>;
  produtos_importados?: Um<ProdutoComprado>;
};

// ── Funções puras (linha crua → item) ───────────────────────────────────────────────────────────────────────────────────────────────────
function um<T>(x: Um<T>): T | null {
  return Array.isArray(x) ? (x[0] ?? null) : (x ?? null);
}
/** Texto aparado; vazio, só espaço ou tipo torto = `null` (nunca "null" na tela, nunca opção de filtro vazia). */
function textoOuNull(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const t = v.trim();
  return t === "" ? null : t;
}
const nomeDe = (x: NomeEmbed): string | null => textoOuNull(um(x)?.nome);

/** O nome do GRUPO da categoria principal (a decisão de "é acessório" — mesma regra do servidor); sem categoria = `null` = roupa. */
function grupoDoModelo(m: ModeloDoCq): string | null {
  return nomeDe(um(m.categorias_produto)?.grupos_produto);
}

/** O tecido da linha da lista. PP: o nome do artigo do Tecido 1. PA/PI: decide o GRUPO (acessório = material do aviamento; senão categoria do tecido) — a chave do outro
 *  grupo pode ficar gravada no produto (o `CategoriaTecidoField` não a apaga) e NÃO vale. Sem o dado = `null` (a lista agrupa em "Sem tecido — Comprado"). */
function tecidoDoModelo(m: ModeloDoCq, grupoNome: string | null): string | null {
  const familia = familiaDaOrigem(m.origem);
  if (familia === "pp") {
    const tecido1 = (um(m.cad)?.cad_tecidos ?? []).find((t) => t?.tipo === "tecido" && Number(t.numero) === 1);
    return nomeDe(tecido1?.artigos);
  }
  const produto = um(familia === "pa" ? m.produtos_acabados : m.produtos_importados);
  return nomeDe(ehGrupoAcessorio(grupoNome) ? produto?.materiais_aviamento : produto?.categorias_tecido);
}

/** O registro do CQ do PCP: a linha crua da lista, o `select` direto da tabela ou o retorno de `salvar_cq_pcp`/`reabrir_cq_pcp` (mesmos campos). */
export function montarRegistro(modeloId: string, r: RegistroCru): CqPcpRegistro {
  return {
    id: r.id,
    modelo_id: modeloId,
    status: r.status === "confirmado" ? "confirmado" : "pendente",
    linhas: Array.isArray(r.linhas) ? (r.linhas as CqPcpLinha[]) : [],
    rev: Number(r.rev) || 0,
    confirmado_em: r.confirmado_em ?? null,
    confirmado_por_nome: r.confirmado_por_nome ?? null,
    reaberto_em: r.reaberto_em ?? null,
    reaberto_por_nome: r.reaberto_por_nome ?? null,
  };
}

/** A linha crua da consulta → o `CqPcpItem` da lista. Sem linha em `producao_cq_pcp` = `status "pendente"` e `registro null`. O nome nunca é `null` (a busca usa `semAcento(nome)`). */
export function montarItemCq(m: ModeloDoCq): CqPcpItem {
  const grupoNome = grupoDoModelo(m);
  const cru = um(m.producao_cq_pcp);
  const registro = cru ? montarRegistro(m.id, cru) : null;
  return {
    modeloId: m.id,
    ref: textoOuNull(m.ref),
    versao: typeof m.versao === "number" ? m.versao : null,
    nome: m.nome ?? "",
    origem: m.origem ?? null,
    colecao: rotuloColecaoDoModelo(m),
    subcolecao: textoOuNull(m.subcolecao),
    lancamento: textoOuNull(m.semana),
    categoria: nomeDe(m.categorias_produto),
    subcategoria: nomeDe(m.subcategorias1_produto),
    grupoNome,
    tecido: tecidoDoModelo(m, grupoNome),
    status: registro?.status ?? "pendente",
    registro,
  };
}

/** Quem aparece na lista (`entraNoCqPcp`: recebimento confirmado na Expedição + interruptor da família + o dos acessórios) e a linha crua de cada um pelo id. Mantém a ordem de entrada. */
export function itensDoCq(rows: ModeloDoCq[], cfg: CqPcpConfig): { itens: CqPcpItem[]; modelos: Map<string, ModeloDoCq> } {
  const itens: CqPcpItem[] = [];
  const modelos = new Map<string, ModeloDoCq>();
  for (const m of rows) {
    if (!entraNoCqPcp({ origem: m.origem, grupoNome: grupoDoModelo(m), cad: m.cad }, cfg)) continue;
    itens.push(montarItemCq(m));
    modelos.set(m.id, m);
  }
  return { itens, modelos };
}

/** `tenant_config.cq_pcp_*` → a config da lista. Loja SEM linha de config (`null`), coluna nula ou de tipo torto = o padrão de fábrica da coluna (PP/PA/PI ligados, Acessórios desligado). */
export function lerConfigCqPcp(linha: Record<string, unknown> | null | undefined): CqPcpConfig {
  const l = linha ?? {};
  return {
    cq_pcp_pp: normalizarCqPcp("cq_pcp_pp", l.cq_pcp_pp),
    cq_pcp_pa: normalizarCqPcp("cq_pcp_pa", l.cq_pcp_pa),
    cq_pcp_pi: normalizarCqPcp("cq_pcp_pi", l.cq_pcp_pi),
    cq_pcp_acessorios: normalizarCqPcp("cq_pcp_acessorios", l.cq_pcp_acessorios),
  };
}

// ── O hook ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
export type CqPcpListaEstado = {
  itens: CqPcpItem[];
  /** A linha crua de cada item da lista (só os que entram), pelo id do modelo. */
  modelos: Map<string, ModeloDoCq>;
  /** Falta dado e não há erro (inclui a loja ainda não resolvida): a tela mostra "Carregando…", nunca "lista vazia". */
  carregando: boolean;
  /** A 1ª carga de alguma leitura falhou (sem dado): a tela mostra o aviso + "Tentar de novo", nunca "lista vazia". `null` quando está tudo bem. */
  erro: unknown;
  /** Há erro e uma nova tentativa em andamento ("Tentando…"). */
  recarregando: boolean;
  recarregar: () => void;
};

/** O erro "de reserva" enquanto a nova tentativa roda (o RQ já zerou o erro de verdade): ASCII, sem texto próprio (a tela cai no texto de reserva). */
const ERRO_NOVA_TENTATIVA = new Error("cq_pcp_lista_nova_tentativa");
const SEM_ITENS: CqPcpItem[] = [];
const SEM_MODELOS = new Map<string, ModeloDoCq>();

export function useCqPcpLista(): CqPcpListaEstado {
  const { tenantId, erro: erroLoja, tentarDeNovo } = useActiveTenant();

  const lista = useQuery({
    queryKey: CHAVE_LISTA_CQ_PCP,
    retry: 1, // erro aparece em ~1 s (não os ~7 s dos 3 retries padrão)
    queryFn: async () =>
      // `buscarTodas`: o PostgREST corta em 1.000 linhas sem avisar; ordem estável (data, depois id) para as páginas não repetirem nem perderem linha.
      buscarTodas<ModeloDoCq>((de, ate) =>
        (supabase.from("modelos") as any)
          .select(SELECT_CQ_PCP_LISTA)
          .or(FILTRO_ENTRADA)
          .order("created_at", { ascending: false })
          .order("id")
          .range(de, ate),
      ),
  });

  const config = useQuery({
    queryKey: ["tenant_config", "cq_pcp", tenantId],
    enabled: !!tenantId,
    retry: 1,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("tenant_config")
        .select(COLUNAS_CQ_PCP.join(", "))
        .eq("tenant_id", tenantId)
        .maybeSingle();
      if (error) throw error;
      return lerConfigCqPcp(data as unknown as Record<string, unknown> | null); // loja sem linha de config = o padrão de fábrica
    },
  });

  // `errorUpdateCount` (e não `status === "error"`): durante o "Tentar de novo" o RQ volta o status para "pending" E zera `query.error`, então o erro que a leitura
  // devolve fica `null` até a nova tentativa terminar — sem o `??`, o aviso sumia (virava "Carregando…") e o "Tentando…" nunca aparecia. Na nova tentativa vale o erro
  // genérico (a tela mostra o texto de reserva dela; o motivo de verdade volta se a tentativa falhar de novo).
  const falhou = (q: { data: unknown; errorUpdateCount: number }) => q.data === undefined && q.errorUpdateCount > 0;
  const erro: unknown = falhou(lista)
    ? (lista.error ?? ERRO_NOVA_TENTATIVA)
    : falhou(config)
      ? (config.error ?? ERRO_NOVA_TENTATIVA)
      : erroLoja
        ? new Error("Não foi possível identificar a loja ativa.")
        : null;
  const semDado = lista.data === undefined || config.data === undefined;

  const calculado = useMemo(
    () => (lista.data !== undefined && config.data !== undefined ? itensDoCq(lista.data, config.data) : null),
    [lista.data, config.data],
  );

  const recarregar = () => {
    if (erroLoja) tentarDeNovo();
    void lista.refetch();
    if (tenantId) void config.refetch();
  };

  return {
    itens: erro ? SEM_ITENS : (calculado?.itens ?? SEM_ITENS),
    modelos: erro ? SEM_MODELOS : (calculado?.modelos ?? SEM_MODELOS),
    carregando: !erro && semDado,
    erro,
    recarregando: !!erro && (lista.isFetching || config.isFetching),
    recarregar,
  };
}

// Descritor de importação — MODELO INTERNO (produção interna), Fase 4 final.
// Decisão do dono: a importação cria APENAS O CARD no Planejamento (cabeçalho + grade opcional),
// não o BOM. O BOM (tecidos/aviamentos/insumos/serviços) o usuário monta depois no Desenvolvimento,
// no fluxo normal — igual a revenda/importado, que também nascem só como card. Assim a planilha é
// 1 linha por modelo (flat, sem linhas-filhas) e a importação não "joga no Desenvolvimento".
//
// origem='interno' (INSERT direto em `modelos`), ordem_criacao_enviada=false (entra no Dev depois,
// e aí ganha REF pelo fluxo ref_auto da invariante 11). Importar duplicatas (Task 4): identifica o modelo já cadastrado por
// nome, REF (`ref` e `ref_auto`) e SKU; escolhido um existente, a RPC COMPLEMENTA (nunca troca o nome).

import type { SupabaseClient } from "@supabase/supabase-js";
import { normalizeCat } from "@/lib/fornecedor-categoria";
import { parseNumeroBR, parseGrade } from "../parse";
import { argsDaDecisao, decisaoParaEnvio, resultadoDaRpc } from "../decisao";
import { cabecalhoParaEnvio } from "../comparar";
import { aplicarIdentificacao, valoresDaColuna, type ItemCadastroImport } from "../identificacao";
import { lerSkusPorModelo, lerTabela } from "../leitura-cadastro";
import type {
  CampoComparavel,
  EntidadeAgregada,
  EntityImportDescriptor,
  LookupMaps,
  Problema,
  RawRow,
  ResolvedRow,
  ResultadoRpc,
} from "../types";

const parseNum = parseNumeroBR;

function look(maps: LookupMaps, id: string, nome: string | undefined): string | null {
  const key = normalizeCat(nome);
  if (!key) return null;
  return (maps[id] as Map<string, string> | undefined)?.get(key) ?? null;
}

/** Keywords sem valor próprio (vazia ou igual ao padrão da loja que o resolve leva em `_keywords_padrao`) = herda → não compara/não envia. */
const keywordsPropria = (cab: Record<string, unknown>): string | null => {
  const kw = String(cab.keywords ?? "").trim();
  return kw && kw !== String(cab._keywords_padrao ?? "").trim() ? kw : null;
};

/** Campos que a comparação antes→depois confronta no modelo interno (Fase B): preços e Keywords (EFETIVO = próprio ?? padrão da loja). */
export const COMPARAR_MODELO: CampoComparavel[] = [
  { campo: "preco_venda", rotulo: "Preço varejo", tipo: "numero", casas: 2, zeroVazio: true, soSeDifere: true },
  { campo: "preco_atacado", rotulo: "Preço atacado", tipo: "numero", casas: 2, zeroVazio: true, soSeDifere: true },
  { campo: "keywords", rotulo: "Keywords", tipo: "texto", para: keywordsPropria, soSeDifere: true, heranca: true },
];

export const modeloDescriptor: EntityImportDescriptor = {
  entidade: "modelo",
  sheetName: "Modelo",
  label: "Modelos (produção interna)",
  nomeCampo: "nome",
  temVariante: false,
  temFoto: false,
  criarNovo: true, // importar_modelo_linha(_criar_novo): modelo pode repetir nome (sem UNIQUE)
  comparar: COMPARAR_MODELO,

  colunas: [
    { key: "nome", header: "Nome do modelo", required: true, exemplo: "Camisa Alfaiataria" },
    { key: "ref", header: "REF", hint: "só para achar o modelo já cadastrado; não altera a REF", exemplo: "CAMI00000012" },
    { key: "sku", header: "SKU", hint: "só para achar o modelo já cadastrado; não altera o SKU" },
    { key: "categoria", header: "Categoria", required: true, hint: "categoria do produto (deve existir)", exemplo: "Camisa" },
    { key: "subcategoria1", header: "Subcategoria 1", hint: "opcional" },
    { key: "subcategoria2", header: "Subcategoria 2", hint: "opcional" },
    { key: "colecao", header: "Coleção", hint: "opcional" },
    { key: "subcolecao", header: "Subcoleção", hint: "texto livre" },
    { key: "linha", header: "Linha", hint: "linha de produto (opcional)" },
    // Lançamento (o cabeçalho "Semana" fica: planilha antiga continua entrando). Aceita o NOME ou o NÚMERO do lançamento (Cadastro › Atributos › Lançamentos) e grava o NÚMERO.
    { key: "semana", header: "Semana", hint: "opcional — nome ou número do lançamento (Cadastro › Atributos)" },
    { key: "mes", header: "Mês", hint: "opcional" },
    { key: "ano", header: "Ano", hint: "opcional" },
    { key: "grade", header: "Grade", hint: 'proporção "P:16, M:16, G:8" (vazio = sem grade)' },
    { key: "preco_venda", header: "Preço varejo", hint: "R$" },
    { key: "preco_atacado", header: "Preço atacado", hint: "R$" },
    { key: "keywords", header: "Keywords", hint: "opcional — palavras-chave do modelo; vazia não apaga; igual ao padrão da loja = herda", exemplo: "camisa, alfaiataria" },
  ],

  lookups: [
    { id: "categorias", table: "categorias_produto" },
    { id: "sub1", table: "subcategorias1_produto" },
    { id: "sub2", table: "subcategorias2_produto" },
    { id: "colecoes", table: "colecoes" },
    { id: "linhas", table: "linhas" },
    { id: "lancamentos", table: "lancamento_opcoes", lancamentos: true }, // nome OU número → número (`modelos.semana`)
    { id: "meses", table: "meses", nameCol: "mes" }, // a tabela meses tem coluna `mes`, não `nome` (sem isto: "column meses.nome does not exist")
    { id: "anos", table: "anos", nameCol: "ano" },
    { id: "tamanhos", table: "__grade__", gradeTamanhos: true },
    { id: "keywords_padrao", table: "tenant_config", tenantConfigCol: "keywords" }, // Keywords padrão da loja (igual = herda)
  ],

  gridColunas: [
    { rotulo: "Categoria", escopo: "cabecalho", tipo: "lookup", campoId: "categoria_principal_id", digitadoKey: "categoria", lookupId: "categorias", obrigatorio: true },
    { rotulo: "Subcat. 1", escopo: "cabecalho", tipo: "lookup", campoId: "subcategoria1_id", digitadoKey: "subcategoria1", lookupId: "sub1" },
    { rotulo: "Coleção", escopo: "cabecalho", tipo: "lookup", campoId: "colecao_id", digitadoKey: "colecao", lookupId: "colecoes" },
    { rotulo: "Linha", escopo: "cabecalho", tipo: "lookup", campoId: "linha_id", digitadoKey: "linha", lookupId: "linhas" },
    { rotulo: "Preço varejo", escopo: "cabecalho", tipo: "num", campoId: "preco_venda", moeda: true },
    { rotulo: "Keywords", escopo: "cabecalho", tipo: "texto", campoId: "keywords", wide: true },
    { rotulo: "Grade", escopo: "cabecalho", tipo: "texto", campoId: "_gradeResumo", readonly: true, narrow: true },
  ],

  chaveNatural: (row) => normalizeCat(row.nome),

  resolve(row: RawRow, maps: LookupMaps): ResolvedRow {
    const problemas: Problema[] = [];
    const nome = (row.nome ?? "").trim();
    if (!nome) problemas.push({ nivel: "erro", campo: "nome", mensagem: "Nome do modelo é obrigatório." });

    const categoria = look(maps, "categorias", row.categoria);
    if (!categoria) problemas.push({ nivel: "erro", campo: "categoria", mensagem: `Categoria "${row.categoria}" não encontrada no cadastro.` });
    const sub1 = look(maps, "sub1", row.subcategoria1);
    if (row.subcategoria1?.trim() && !sub1) problemas.push({ nivel: "aviso", campo: "subcategoria1", mensagem: `Subcategoria 1 "${row.subcategoria1}" não encontrada.` });
    const sub2 = look(maps, "sub2", row.subcategoria2);
    if (row.subcategoria2?.trim() && !sub2) problemas.push({ nivel: "aviso", campo: "subcategoria2", mensagem: `Subcategoria 2 "${row.subcategoria2}" não encontrada.` });
    const colecao = look(maps, "colecoes", row.colecao);
    if (row.colecao?.trim() && !colecao) problemas.push({ nivel: "aviso", campo: "colecao", mensagem: `Coleção "${row.colecao}" não encontrada.` });
    const linha = look(maps, "linhas", row.linha);
    if (row.linha?.trim() && !linha) problemas.push({ nivel: "aviso", campo: "linha", mensagem: `Linha "${row.linha}" não encontrada.` });

    // Lançamento: nome OU número do cadastro → grava o NÚMERO; nome desconhecido = ERRO da linha (nunca grava texto solto).
    const lancTxt = (row.semana ?? "").trim();
    let semana: string | null = null;
    if (lancTxt) {
      semana = look(maps, "lancamentos", lancTxt) ?? (/^\d+$/.test(lancTxt) ? look(maps, "lancamentos", String(Number(lancTxt))) : null);
      if (!semana) problemas.push({ nivel: "erro", campo: "semana", mensagem: `Lançamento "${lancTxt}" não encontrado no cadastro (Cadastro › Atributos › Lançamentos).` });
    }

    // grade (proporção por tamanho) → 1 linha de grade na variante 1
    const grade = parseGrade(row.grade, maps["tamanhos"] as Map<string, string> | undefined, problemas);
    const total = Object.values(grade).reduce((a, b) => a + b, 0);
    const grades = total > 0 ? [{ variante_numero: 1, grades: grade, grade_total: total }] : [];

    const cabecalho: Record<string, unknown> = {
      nome,
      categoria_principal_id: categoria,
      subcategoria1_id: sub1,
      subcategoria2_id: sub2,
      colecao_id: colecao,
      subcolecao: (row.subcolecao ?? "").trim() || null,
      linha_id: linha,
      semana,
      mes_id: look(maps, "meses", row.mes),
      ano_id: look(maps, "anos", row.ano),
      preco_venda: parseNum(row.preco_venda),
      preco_atacado: parseNum(row.preco_atacado),
      // Keywords: vazia não apaga; igual ao padrão da loja herda (balde "_" não vai ao banco; ver `cabecalhoParaRpc`).
      keywords: (row.keywords ?? "").trim() || null,
      _keywords_padrao: ((maps["keywords_padrao"] as Map<string, string> | undefined)?.get("valor") ?? "").trim() || null,
      // baldes de cliente (prefixo "_") não vão ao banco; guardam a grade + o resumo exibível.
      _grades: grades,
      _gradeResumo: total > 0 ? `${total} un` : "—",
    };

    return { raw: row, cabecalho, variantes: [], fotoNome: null, problemas, chave: normalizeCat(nome) };
  },

  revalidar(ent: EntidadeAgregada): Problema[] {
    const out: Problema[] = [];
    if (!String(ent.cabecalho.nome ?? "").trim()) out.push({ nivel: "erro", campo: "nome", mensagem: "Nome do modelo é obrigatório." });
    if (!ent.cabecalho.categoria_principal_id) out.push({ nivel: "erro", campo: "categoria", mensagem: "Categoria não resolvida." });
    return out;
  },

  // Identificação de duplicatas (Importar duplicatas, Task 4): nome, REF (`ref` e a sombra `ref_auto`) e SKU (`modelo_skus`)
  // contra os modelos INTERNOS da loja (blocos de 1.000; SKUs em lote). Falha de leitura LANÇA.
  async analisarBanco(sb: SupabaseClient, entidades: EntidadeAgregada[]): Promise<void> {
    type MRow = {
      id: string; nome: string; ref: string | null; ref_auto: string | null;
      preco_venda: number | string | null; preco_atacado: number | string | null; keywords: string | null;
    };
    const rows = await lerTabela<MRow>(sb, "modelos", "id, nome, ref, ref_auto, preco_venda, preco_atacado, keywords", (q) => q.eq("origem", "interno"));
    const skus = await lerSkusPorModelo(sb, rows.map((m) => m.id));
    // Fase B: valores ATUAIS p/ a comparação antes→depois. Keywords EFETIVA = própria ?? padrão da loja (o do cabeçalho resolvido).
    const kwPadrao = entidades.map((e) => String(e.cabecalho._keywords_padrao ?? "").trim()).find((k) => !!k) ?? "";
    const numOuNull = (v: number | string | null | undefined) => (v == null || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));
    const itens: ItemCadastroImport[] = rows.map((m) => ({
      atual: {
        preco_venda: { valor: numOuNull(m.preco_venda) },
        preco_atacado: { valor: numOuNull(m.preco_atacado) },
        keywords: { valor: String(m.keywords ?? "").trim() || kwPadrao || null },
      },
      id: m.id,
      rotulo: m.nome,
      detalhe: m.ref ? `REF ${m.ref}` : undefined,
      nome: m.nome,
      ref: m.ref ?? undefined,
      refsAlternativas: m.ref_auto ? [m.ref_auto] : undefined,
      skus: skus.get(m.id),
    }));
    aplicarIdentificacao(entidades, {
      itensPorGrupo: { "": itens },
      identsDe: (e) => ({
        nome: String(e.cabecalho.nome ?? ""),
        ref: valoresDaColuna(e, "ref")[0],
        skus: valoresDaColuna(e, "sku"),
      }),
      comVariantes: false,
    });
  },

  async rpc(sb: SupabaseClient, ent: EntidadeAgregada): Promise<ResultadoRpc | void> {
    const env = decisaoParaEnvio(ent, modeloDescriptor);
    if (!env.enviar) throw new Error(env.motivo);
    const cab = ent.cabecalho;
    // cabeçalho "puro" (sem baldes/flags "_"; keywords vazia/igual ao padrão fica de fora) + a grade.
    // Item que CASA: preços/keywords só vão se REALMENTE diferem do atual/efetivo (Ruling R3); item novo: tudo o que veio.
    const dec = env.decisao;
    const alvo = dec.tipo === "complementar" ? ent.itensCitados?.find((i) => i.id === dec.alvoId) : undefined;
    const cabecalho = cabecalhoParaEnvio(ent, alvo, modeloDescriptor);
    const grades = Array.isArray(cab._grades) ? cab._grades : [];

    const { data, error } = await sb.rpc("importar_modelo_linha" as never, {
      _cabecalho: cabecalho as never,
      _grades: grades as never,
      ...argsDaDecisao(env.decisao, "_alvo_id", { aceitaCriarNovo: true }),
    });
    if (error) throw error;
    return resultadoDaRpc(data, ["criado", "complementado", "inalterado"], "modelo_id");
  },
};

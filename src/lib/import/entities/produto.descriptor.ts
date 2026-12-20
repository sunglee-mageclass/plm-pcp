// Descritor de importação — PRODUTO (Fase 4): REVENDA (produto acabado) + IMPORTADO.
// Aba ÚNICA com coluna `tipo` (revenda|importado). São gêmeos estruturais — mesmo núcleo de
// identidade/fornecedor/grade/variantes; só o bloco de preço difere (BRL vs câmbio). O `resolve`
// ramifica o cabeçalho por `tipo`; o `rpc` chama importar_produto_linha(_cabecalho,_variantes,_tipo)
// que cria o produto + o card-espelho em modelos (origem revenda/importado). Modelo interno com
// BOM fica p/ fase posterior (referencia tecidos/aviamentos já cadastrados).
//
// Diferenças do tecido/aviamento:
//  • variante = 1 linha por COR (cor base + apelido + peso + qtd), agregada por nome.
//  • grade = coluna "Grade" texto "tam:peso" (ex.: "P:1, M:2, G:1"), casada TOLERANTE contra a
//    grade da loja (número OU letra → chave "34|PPP"); acessório dispensa (usa só qtd total).
//  • foto POR ITEM (modo entidade), bucket "modelos".
//  • identificação de duplicatas (Task 4): nome, REF, Ref. fornecedor e SKU contra a tabela DO TIPO (revenda/importado).
//  • moeda (importado) = texto validado contra a lista fixa MOEDAS (não é lookup de banco).

import type { SupabaseClient } from "@supabase/supabase-js";
import { normalizeCat } from "@/lib/fornecedor-categoria";
import { ncmDaPlanilha } from "@/lib/ncm";
import { ehGrupoAcessorio } from "@/lib/produto-acabado";
import { MOEDAS } from "@/lib/moeda";
import { parseNumeroBR, parseGrade } from "../parse";
import { assinaturaVariante } from "../aggregate";
import { isoData } from "../data-iso";
import { argsDaDecisao, decisaoParaEnvio, resultadoDaRpc } from "../decisao";
import { aplicarIdentificacao, valoresDaColuna, type ItemCadastroImport } from "../identificacao";
import { lerPorIds, lerShootingPorModelo, lerSkusPorModelo, lerTabela, lerVersaoAnterior } from "../leitura-cadastro";
import { cabecalhoParaEnvio, shootingImportDaEntidade } from "../comparar";
import { atualDoProduto, COLUNAS_CARD_ATUAL, type AutomaticoDoCard, type CardAtualRow, type ProdutoAtualRow } from "../atual-produto";
import type {
  AtualDoItem,
  CampoComparavel,
  EntidadeAgregada,
  EntityImportDescriptor,
  LookupMaps,
  Problema,
  RawRow,
  ResolvedRow,
  ResultadoRpc,
  ShootingPorOrdem,
} from "../types";

const parseNum = parseNumeroBR;

const TIPOS = new Set(["revenda", "importado"]);
const CODES_MOEDA = new Set(MOEDAS.map((m) => m.code.toLowerCase()));

function look(maps: LookupMaps, id: string, nome: string | undefined): string | null {
  const key = normalizeCat(nome);
  if (!key) return null;
  return (maps[id] as Map<string, string> | undefined)?.get(key) ?? null;
}
function lookForn(maps: LookupMaps, nome: string | undefined): { id: string | null; ambiguo: boolean } {
  const key = normalizeCat(nome);
  if (!key) return { id: null, ambiguo: false };
  const arr = (maps["fornecedores"] as Map<string, string[]> | undefined)?.get(key);
  if (!arr || arr.length === 0) return { id: null, ambiguo: false };
  return { id: arr[0], ambiguo: arr.length > 1 };
}

/** "Tamanho em" digitado → 'letra' | 'numero'. Vazio → `vazio` (NÃO é erro nem aviso: não é mandado ao servidor, que mantém
 *  o do item existente e usa 'letra' ao CRIAR); valor inválido → `invalido` (vira aviso). */
function resolverTamanhoTipo(txt: string | undefined): "letra" | "numero" | "vazio" | "invalido" {
  const t = normalizeCat(txt);
  if (!t) return "vazio";
  if (t === "letra" || t === "letras") return "letra";
  if (t === "numero" || t === "numeros" || t === "num" || t === "n") return "numero";
  return "invalido";
}

/** Moeda digitada → code canônico (BRL/USD/RMB/PYG…). Aceita o code OU o nome ("dólar"→USD). */
function resolverMoeda(txt: string | undefined): string | null {
  const t = (txt ?? "").trim();
  if (!t) return null;
  const up = t.toUpperCase();
  if (CODES_MOEDA.has(up.toLowerCase())) return up;
  const porNome = MOEDAS.find((m) => normalizeCat(m.nome) === normalizeCat(t));
  return porNome ? porNome.code : up; // code livre permitido (o banco aceita texto)
}

/** Padrão da loja que o resolve leva no cabeçalho (`_keywords_padrao`): keywords vazia ou igual a ele = sem valor próprio (herda). */
const keywordsPropria = (cab: Record<string, unknown>): string | null => {
  const kw = String(cab.keywords ?? "").trim();
  return kw && kw !== String(cab._keywords_padrao ?? "").trim() ? kw : null;
};

/**
 * Campos que a comparação antes→depois confronta (Fase B). `soSeDifere`: os campos de catálogo do card só vão à RPC quando REALMENTE
 * mudam (item que casa); `heranca` (título, preço anterior, keywords): o `de` é o EFETIVO e, sem ele, o campo nunca vai (Ruling R3).
 * Nome NUNCA muda (fora da lista); grupo/categoria seguem indo sempre (a RPC os exige) — aqui só entram p/ MOSTRAR a diferença.
 */
export const COMPARAR_PRODUTO: CampoComparavel[] = [
  { campo: "grupo_id", rotulo: "Grupo", tipo: "id", textoKey: "grupo" },
  { campo: "categoria_id", rotulo: "Categoria", tipo: "id", textoKey: "categoria" },
  { campo: "subcategoria1_id", rotulo: "Subcategoria 1", tipo: "id", textoKey: "subcategoria1" },
  { campo: "subcategoria2_id", rotulo: "Subcategoria 2", tipo: "id", textoKey: "subcategoria2" },
  { campo: "linha_id", rotulo: "Linha", tipo: "id", textoKey: "linha" },
  { campo: "categoria_tecido_id", rotulo: "Categoria do Tecido", tipo: "id", textoKey: "categoria_tecido" },
  { campo: "material_aviamento_id", rotulo: "Material do Aviamento", tipo: "id", textoKey: "material_aviamento" },
  { campo: "colecao_id", rotulo: "Coleção", tipo: "id", textoKey: "colecao" },
  { campo: "subcolecao", rotulo: "Subcoleção", tipo: "texto" },
  { campo: "empresa_id", rotulo: "Fornecedor", tipo: "id", textoKey: "fornecedor" },
  { campo: "ref_fornecedor", rotulo: "Ref. fornecedor", tipo: "texto" },
  { campo: "composicao", rotulo: "Composição", tipo: "texto" },
  { campo: "tamanho_tipo", rotulo: "Tamanho em", tipo: "texto" },
  { campo: "ncm", rotulo: "NCM", tipo: "texto", soSeDifere: true },
  { campo: "keywords", rotulo: "Keywords", tipo: "texto", para: keywordsPropria, soSeDifere: true, heranca: true },
  { campo: "preco_varejo", rotulo: "Preço de venda", tipo: "numero", casas: 2, zeroVazio: true, soSeDifere: true },
  { campo: "preco_atacado", rotulo: "Preço de atacado", tipo: "numero", casas: 2, zeroVazio: true, soSeDifere: true },
  { campo: "preco_anterior", rotulo: "Preço anterior", tipo: "numero", casas: 2, soSeDifere: true, heranca: true },
  { campo: "modelo_peso_kg", rotulo: "Peso do produto (kg)", tipo: "numero", casas: 3, soSeDifere: true },
  { campo: "comprimento_cm", rotulo: "Comprimento (cm)", tipo: "numero", soSeDifere: true },
  { campo: "largura_cm", rotulo: "Largura (cm)", tipo: "numero", soSeDifere: true },
  { campo: "altura_cm", rotulo: "Altura (cm)", tipo: "numero", soSeDifere: true },
  { campo: "titulo_pagina", rotulo: "Título para a página", tipo: "texto", soSeDifere: true, heranca: true },
  { campo: "descricao_produto", rotulo: "Descrição", tipo: "texto", soSeDifere: true },
];

/** Tabelas de cadastro cujo rótulo (`nome`) aparece no `de` da comparação, por campo do cabeçalho. */
const TABELAS_ROTULO: Record<string, string> = {
  grupo_id: "grupos_produto", categoria_id: "categorias_produto", subcategoria1_id: "subcategorias1_produto",
  subcategoria2_id: "subcategorias2_produto", colecao_id: "colecoes", linha_id: "linhas",
  categoria_tecido_id: "categorias_tecido", material_aviamento_id: "materiais_aviamento",
};

export const produtoDescriptor: EntityImportDescriptor = {
  entidade: "produto",
  sheetName: "Produto",
  label: "Produtos",
  nomeCampo: "nome",
  temVariante: true,
  temFoto: true,
  criarNovo: true, // importar_produto_linha(_criar_novo): produto pode repetir nome (sem UNIQUE)
  comparar: COMPARAR_PRODUTO,
  fotoModo: "entidade",
  bucket: "modelos",
  fotoPrefix: "importacao",

  colunas: [
    { key: "tipo", header: "Tipo", required: true, opcoes: ["Revenda", "Importado"], hint: "revenda ou importado", exemplo: "revenda" },
    { key: "nome", header: "Nome", required: true, exemplo: "Camisa Social" },
    { key: "ref", header: "REF", hint: "só para achar o item já cadastrado; não altera a REF", exemplo: "PRVE00000012" },
    { key: "sku", header: "SKU", hint: "só para achar o item já cadastrado; não altera o SKU" },
    { key: "grupo", header: "Grupo", required: true, hint: "grupo do produto (deve existir)", exemplo: "Roupas" },
    { key: "categoria", header: "Categoria", required: true, hint: "categoria do produto (deve existir)", exemplo: "Camisa" },
    { key: "subcategoria1", header: "Subcategoria 1", hint: "opcional (escondida p/ Acessórios)", exemplo: "Manga Longa" },
    { key: "subcategoria2", header: "Subcategoria 2", hint: "opcional" },
    // campos informativos (todos OPCIONAIS — vazio não trava, não encontrado = aviso e fica null)
    { key: "linha", header: "Linha", hint: "opcional (deve existir no cadastro)", exemplo: "Básica" },
    { key: "ncm", header: "NCM", hint: "opcional — 8 números, sem ponto", exemplo: "61091000" },
    { key: "keywords", header: "Keywords", hint: "opcional — palavras-chave do produto; vazia não apaga; igual ao padrão da loja = herda", exemplo: "camisa, social, algodão" },
    { key: "tamanho_em", header: "Tamanho em", opcoes: ["Letra", "Número"], hint: "opcional — Letra ou Número (vazio mantém o do item; item novo = Letra); ignorado p/ Acessórios", exemplo: "Letra" },
    { key: "categoria_tecido", header: "Categoria do Tecido", hint: "opcional (não-acessório; deve existir)", exemplo: "Malha" },
    { key: "material_aviamento", header: "Material do Aviamento", hint: "opcional (acessório; deve existir)", exemplo: "Metal" },
    { key: "colecao", header: "Coleção", hint: "opcional (deve existir)" },
    { key: "subcolecao", header: "Subcoleção", hint: "texto livre" },
    { key: "fornecedor", header: "Fornecedor", hint: "empresa ou representante" },
    { key: "ref_fornecedor", header: "Ref. fornecedor", hint: "código do fornecedor" },
    { key: "composicao", header: "Composição" },
    { key: "grade", header: "Grade", hint: 'proporção "tam:peso" (ex.: P:1, M:2, G:1); vazio p/ acessório' },
    { key: "qtd_total", header: "Qtd total", hint: "quantidade total do produto" },
    // preço/dimensões/SEO do produto (todos OPCIONAIS — vazio NÃO apaga; o servidor mantém o que já está gravado)
    { key: "preco_varejo", header: "Preço de venda", hint: "opcional — preço de venda do produto; na revenda/importado vira preço FIXO (varejo)", exemplo: "199,90" },
    { key: "preco_atacado", header: "Preço de atacado", hint: "opcional — na revenda/importado vira preço FIXO (atacado)" },
    { key: "preco_anterior", header: "Preço anterior", hint: "opcional — preço anterior (\"de\") do produto" },
    // ⚠️ "Peso (kg)" (abaixo, IMPORTADO) já é o peso unitário do frete; este é o peso do PRODUTO (card) → header e chave distintos.
    { key: "modelo_peso_kg", header: "Peso do produto (kg)", hint: "opcional — peso do produto em kg (não é o peso da cor na grade)" },
    { key: "comprimento_cm", header: "Comprimento (cm)", hint: "opcional" },
    { key: "largura_cm", header: "Largura (cm)", hint: "opcional" },
    { key: "altura_cm", header: "Altura (cm)", hint: "opcional" },
    { key: "titulo_pagina", header: "Título para a página", hint: "opcional — título do produto na página/e-commerce" },
    { key: "descricao_produto", header: "Descrição", hint: "opcional — descrição do produto" },
    // variante (1 linha por cor)
    { key: "cor_base", header: "Cor base", hint: "cor base (deve existir)", exemplo: "Azul" },
    { key: "cor_apelido", header: "Cor apelido", hint: "opcional (pertence à cor base)" },
    { key: "peso", header: "Peso", hint: "peso da cor na grade (proporção)" },
    { key: "qtd", header: "Qtd cor", hint: "quantidade desta cor" },
    // REVENDA (BRL)
    { key: "valor_unitario", header: "Valor unitário", hint: "REVENDA: custo unitário (R$)" },
    { key: "desconto_pct", header: "Desconto %", hint: "desconto sobre o custo" },
    { key: "markup_atacado", header: "Markup atacado" },
    { key: "markup_varejo", header: "Markup varejo" },
    // IMPORTADO (câmbio)
    { key: "moeda_compra", header: "Moeda compra", opcoes: ["BRL", "USD", "RMB", "PYG"], hint: "IMPORTADO: moeda de compra", exemplo: "USD" },
    { key: "moeda_intermediaria", header: "Moeda intermediária", hint: "opcional (cadeia M1→M2)" },
    { key: "valor_unitario_m1", header: "Valor unit. (moeda)", hint: "custo unitário na moeda de compra" },
    { key: "cotacao_ref", header: "Cotação ref." },
    { key: "cotacao_final", header: "Cotação final" },
    { key: "peso_kg", header: "Peso (kg)" },
    { key: "transporte_m2", header: "Transporte" },
    { key: "data_pedido", header: "Data pedido", hint: "dd/mm/aaaa" },
    { key: "data_prevista", header: "Data prevista", hint: "dd/mm/aaaa" },
    { key: "data_entrega", header: "Data entrega", hint: "dd/mm/aaaa" },
  ],

  lookups: [
    { id: "grupos", table: "grupos_produto" },
    { id: "categorias", table: "categorias_produto" },
    { id: "sub1", table: "subcategorias1_produto" },
    { id: "sub2", table: "subcategorias2_produto" },
    { id: "colecoes", table: "colecoes" },
    { id: "linhas", table: "linhas" },
    { id: "categorias_tecido", table: "categorias_tecido" },
    { id: "materiais_aviamento", table: "materiais_aviamento" },
    { id: "cores", table: "cores" },
    { id: "apelidos", table: "cores_apelido", extraCols: ["cor_base_id"], apelidoDeCorBase: true },
    { id: "fornecedores", table: "empresas", nameCol: "nome_fantasia", semUnique: true },
    { id: "representantes", table: "representantes", semUnique: true },
    { id: "tamanhos", table: "__grade__", gradeTamanhos: true },
    { id: "keywords_padrao", table: "tenant_config", tenantConfigCol: "keywords" }, // Keywords padrão da loja (igual = herda)
  ],

  gridColunas: [
    { rotulo: "Tipo", escopo: "cabecalho", tipo: "texto", campoId: "tipo", narrow: true, readonly: true },
    { rotulo: "Grupo", escopo: "cabecalho", tipo: "lookup", campoId: "grupo_id", digitadoKey: "grupo", lookupId: "grupos", obrigatorio: true },
    { rotulo: "Categoria", escopo: "cabecalho", tipo: "lookup", campoId: "categoria_id", digitadoKey: "categoria", lookupId: "categorias", obrigatorio: true },
    { rotulo: "Subcat. 1", escopo: "cabecalho", tipo: "lookup", campoId: "subcategoria1_id", digitadoKey: "subcategoria1", lookupId: "sub1" },
    { rotulo: "Subcat. 2", escopo: "cabecalho", tipo: "lookup", campoId: "subcategoria2_id", digitadoKey: "subcategoria2", lookupId: "sub2" },
    { rotulo: "Linha", escopo: "cabecalho", tipo: "lookup", campoId: "linha_id", digitadoKey: "linha", lookupId: "linhas" },
    { rotulo: "NCM", escopo: "cabecalho", tipo: "texto", campoId: "ncm", narrow: true },
    { rotulo: "Keywords", escopo: "cabecalho", tipo: "texto", campoId: "keywords", wide: true },
    { rotulo: "Tamanho em", escopo: "cabecalho", tipo: "texto", campoId: "tamanho_tipo", colKey: "tamanho_em", narrow: true },
    { rotulo: "Cat. Tecido", escopo: "cabecalho", tipo: "lookup", campoId: "categoria_tecido_id", digitadoKey: "categoria_tecido", lookupId: "categorias_tecido" },
    { rotulo: "Material Avi.", escopo: "cabecalho", tipo: "lookup", campoId: "material_aviamento_id", digitadoKey: "material_aviamento", lookupId: "materiais_aviamento" },
    { rotulo: "Coleção", escopo: "cabecalho", tipo: "lookup", campoId: "colecao_id", digitadoKey: "colecao", lookupId: "colecoes" },
    { rotulo: "Subcoleção", escopo: "cabecalho", tipo: "texto", campoId: "subcolecao" },
    { rotulo: "Fornecedor", escopo: "cabecalho", tipo: "lookup", campoId: "empresa_id", digitadoKey: "fornecedor", lookupId: "fornecedores", cadastroTipo: "fornecedor" },
    { rotulo: "Composição", escopo: "cabecalho", tipo: "texto", campoId: "composicao", wide: true },
    { rotulo: "Qtd total", escopo: "cabecalho", tipo: "num", campoId: "qtd_total", narrow: true },
    { rotulo: "Valor unit.", escopo: "cabecalho", tipo: "num", campoId: "valor_unitario", moeda: true },
    { rotulo: "Markup varejo", escopo: "cabecalho", tipo: "num", campoId: "markup_varejo", narrow: true },
    { rotulo: "Moeda", escopo: "cabecalho", tipo: "texto", campoId: "moeda_compra", narrow: true },
    { rotulo: "Peso", escopo: "variante", tipo: "num", campoId: "peso", narrow: true },
    { rotulo: "Qtd cor", escopo: "variante", tipo: "num", campoId: "qtd", narrow: true },
  ],

  // Chave natural inclui o TIPO: dois produtos de mesmo nome mas tipos diferentes (revenda "X" e
  // importado "X") são entidades SEPARADAS — sem o tipo, o aggregate os fundiria numa só e o 2º
  // se perderia (achado da revisão). Espelhada no `chave` do resolve e no `.get()` do analisarBanco.
  chaveNatural: (row) => `${normalizeCat(row.tipo)}::${normalizeCat(row.nome)}`,

  resolve(row: RawRow, maps: LookupMaps): ResolvedRow {
    const problemas: Problema[] = [];
    const nome = (row.nome ?? "").trim();
    if (!nome) problemas.push({ nivel: "erro", campo: "nome", mensagem: "Nome do produto é obrigatório." });

    // tipo (revenda|importado)
    const tipoDigitado = normalizeCat(row.tipo);
    let tipo = tipoDigitado;
    if (!TIPOS.has(tipo)) {
      problemas.push({ nivel: "erro", campo: "tipo", mensagem: `Tipo "${row.tipo}" inválido — use "revenda" ou "importado".` });
      tipo = "revenda"; // fallback só p/ ramificar o resolve (campos de revenda); a linha fica com erro bloqueante
    }

    const grupo_id = look(maps, "grupos", row.grupo);
    if (!grupo_id) problemas.push({ nivel: "erro", campo: "grupo", mensagem: `Grupo "${row.grupo}" não encontrado no cadastro.` });
    const categoria_id = look(maps, "categorias", row.categoria);
    if (!categoria_id) problemas.push({ nivel: "erro", campo: "categoria", mensagem: `Categoria "${row.categoria}" não encontrada no cadastro.` });
    const subcategoria1_id = look(maps, "sub1", row.subcategoria1);
    if (row.subcategoria1?.trim() && !subcategoria1_id) problemas.push({ nivel: "aviso", campo: "subcategoria1", mensagem: `Subcategoria 1 "${row.subcategoria1}" não encontrada.` });
    const subcategoria2_id = look(maps, "sub2", row.subcategoria2);
    if (row.subcategoria2?.trim() && !subcategoria2_id) problemas.push({ nivel: "aviso", campo: "subcategoria2", mensagem: `Subcategoria 2 "${row.subcategoria2}" não encontrada.` });
    const colecao_id = look(maps, "colecoes", row.colecao);
    if (row.colecao?.trim() && !colecao_id) problemas.push({ nivel: "aviso", campo: "colecao", mensagem: `Coleção "${row.colecao}" não encontrada.` });

    // ------- campos informativos (todos OPCIONAIS → não encontrado = aviso, campo fica null) -------
    const ehAcessorio = ehGrupoAcessorio(row.grupo);

    // Linha (opcional)
    const linha_id = look(maps, "linhas", row.linha);
    if (row.linha?.trim() && !linha_id) problemas.push({ nivel: "aviso", campo: "linha", mensagem: `Linha "${row.linha}" não encontrada — ficará em branco.` });

    // NCM só com 8 números (dono, 11/12): "6109.10.00" → "61091000"; texto que não fecha 8 (ex.: "abc", 7 números) = ERRO da linha — nada vai ao
    // servidor e o NCM existente nunca é apagado. Vazio = null (a decisão "complementar" não apaga o do cadastro).
    const lidoNcm = ncmDaPlanilha(row.ncm);
    if (lidoNcm.erro) problemas.push({ nivel: "erro", campo: "ncm", mensagem: lidoNcm.erro });
    const ncm = lidoNcm.ncm;

    // Categoria do Tecido (não-acessório) × Material do Aviamento (acessório) — espelha a tela
    const categoria_tecido_id = look(maps, "categorias_tecido", row.categoria_tecido);
    if (!ehAcessorio && row.categoria_tecido?.trim() && !categoria_tecido_id) problemas.push({ nivel: "aviso", campo: "categoria_tecido", mensagem: `Categoria do Tecido "${row.categoria_tecido}" não encontrada — ficará em branco.` });
    const material_aviamento_id = look(maps, "materiais_aviamento", row.material_aviamento);
    if (ehAcessorio && row.material_aviamento?.trim() && !material_aviamento_id) problemas.push({ nivel: "aviso", campo: "material_aviamento", mensagem: `Material do Aviamento "${row.material_aviamento}" não encontrado — ficará em branco.` });

    // Tamanho em: Letra/Número → letra/numero; default letra; acessório = grade UN (omite)
    let tamanho_tipo: "letra" | "numero" | null = null;
    if (!ehAcessorio) {
      const tt = resolverTamanhoTipo(row.tamanho_em);
      if (tt === "invalido") problemas.push({ nivel: "aviso", campo: "tamanho_em", mensagem: `Tamanho em "${row.tamanho_em}" inválido — use "Letra" ou "Número".` });
      tamanho_tipo = tt === "letra" || tt === "numero" ? tt : null; // vazio/inválido = não muda o item (null não é enviado)
    }

    const forn = lookForn(maps, row.fornecedor);
    if (row.fornecedor?.trim() && !forn.id) problemas.push({ nivel: "aviso", campo: "fornecedor", mensagem: `Fornecedor "${row.fornecedor}" não encontrado — ficará em branco.` });
    if (forn.ambiguo) problemas.push({ nivel: "aviso", campo: "fornecedor", mensagem: `Mais de um fornecedor "${row.fornecedor}" — usando o primeiro.` });
    const representante_id = (maps["representantes"] as Map<string, string[]>)?.get(normalizeCat(row.representante))?.[0] ?? null;

    // cor base (obrigatória p/ ter variante) + apelido opcional
    const cor_id = look(maps, "cores", row.cor_base);
    if (!cor_id && row.cor_base?.trim()) problemas.push({ nivel: "erro", campo: "cor_base", mensagem: `Cor base "${row.cor_base}" não encontrada no cadastro.` });
    let cor_apelido_id: string | null = null;
    if (row.cor_apelido?.trim() && cor_id) {
      cor_apelido_id = (maps["apelidos"] as Map<string, string>)?.get(`${cor_id}::${normalizeCat(row.cor_apelido)}`) ?? null;
      if (!cor_apelido_id) problemas.push({ nivel: "erro", campo: "cor_apelido", mensagem: `Apelido "${row.cor_apelido}" não pertence à cor "${row.cor_base}".` });
    }

    // grade (proporção por tamanho)
    const grade_proporcao = parseGrade(row.grade, maps["tamanhos"] as Map<string, string> | undefined, problemas);

    // cabeçalho comum + ramo por tipo
    const cabecalho: Record<string, unknown> = {
      // [R12] o cabeçalho guarda o tipo DIGITADO (válido ou não): o fallback "revenda" acima é só do ramo do resolve. Com o
      // fallback aqui, o `revalidar` (que roda a cada edição de célula) enxergava "revenda" e o erro de tipo sumia — linha
      // inválida/sem módulo importaria como revenda.
      tipo: tipoDigitado,
      nome,
      grupo_id, categoria_id, subcategoria1_id, subcategoria2_id, colecao_id,
      subcolecao: (row.subcolecao ?? "").trim() || null,
      empresa_id: forn.id, representante_id,
      ref_fornecedor: (row.ref_fornecedor ?? "").trim() || null,
      composicao: (row.composicao ?? "").trim() || null,
      grade_proporcao,
      qtd_total: parseNum(row.qtd_total),
      // campos informativos (todos opcionais)
      linha_id,
      ncm,
      // Keywords (Importar duplicatas): vazia não apaga; igual ao padrão da loja herda (não é mandada). O padrão da loja
      // viaja no cabeçalho como balde "_" (não vai ao banco) p/ a comparação valer também depois de edição na grade.
      keywords: (row.keywords ?? "").trim() || null,
      _keywords_padrao: ((maps["keywords_padrao"] as Map<string, string> | undefined)?.get("valor") ?? "").trim() || null,
      // regra do grupo (espelha a tela): acessório usa Material do Aviamento, demais usam Categoria do Tecido
      categoria_tecido_id: ehAcessorio ? null : categoria_tecido_id,
      material_aviamento_id: ehAcessorio ? material_aviamento_id : null,
      // "Tamanho em": acessório = grade UN (sem tamanho), então omite (null); demais = letra/numero (default letra)
      tamanho_tipo,
    };
    // preço/dimensões/título/descrição: só entram no cabeçalho quando PREENCHIDOS (vazio = ausente = o servidor mantém; nunca apaga).
    // Números ficam `number` (JSON serializa com PONTO decimal — o banco não converte vírgula); texto não-numérico vira aviso e é ignorado.
    const camposNumericos: [string, string, string][] = [
      ["preco_varejo", "Preço de venda", "preco_varejo"], ["preco_atacado", "Preço de atacado", "preco_atacado"],
      ["preco_anterior", "Preço anterior", "preco_anterior"], ["modelo_peso_kg", "Peso do produto (kg)", "modelo_peso_kg"],
      ["comprimento_cm", "Comprimento (cm)", "comprimento_cm"], ["largura_cm", "Largura (cm)", "largura_cm"], ["altura_cm", "Altura (cm)", "altura_cm"],
    ];
    for (const [key, rotulo, campo] of camposNumericos) {
      const txt = (row[key] ?? "").trim();
      if (!txt) continue;
      const n = parseNum(txt);
      if (n === null) { problemas.push({ nivel: "aviso", campo, mensagem: `${rotulo} "${txt}" não é um número — ignorado.` }); continue; }
      if (n < 0) { problemas.push({ nivel: "aviso", campo, mensagem: `${rotulo} "${txt}" é negativo — ignorado.` }); continue; }
      cabecalho[key] = n;
    }
    for (const key of ["titulo_pagina", "descricao_produto"]) {
      const txt = (row[key] ?? "").trim();
      if (txt) cabecalho[key] = txt;
    }
    if (tipo === "revenda") {
      cabecalho.valor_unitario = parseNum(row.valor_unitario);
      cabecalho.desconto_pct = parseNum(row.desconto_pct);
      cabecalho.markup_atacado = parseNum(row.markup_atacado);
      cabecalho.markup_varejo = parseNum(row.markup_varejo);
    } else {
      cabecalho.moeda_compra = resolverMoeda(row.moeda_compra);
      cabecalho.moeda_intermediaria = resolverMoeda(row.moeda_intermediaria);
      cabecalho.valor_unitario_m1 = parseNum(row.valor_unitario_m1);
      cabecalho.cotacao_ref = parseNum(row.cotacao_ref);
      cabecalho.cotacao_final = parseNum(row.cotacao_final);
      cabecalho.peso_kg = parseNum(row.peso_kg);
      cabecalho.transporte_m2 = parseNum(row.transporte_m2);
      cabecalho.desconto_pct = parseNum(row.desconto_pct);
      cabecalho.markup_atacado = parseNum(row.markup_atacado);
      cabecalho.markup_varejo = parseNum(row.markup_varejo);
      cabecalho.data_pedido = isoData(row.data_pedido);
      cabecalho.data_prevista = isoData(row.data_prevista);
      cabecalho.data_entrega = isoData(row.data_entrega);
    }

    // variante (só quando há cor)
    const variantes: Record<string, unknown>[] = [];
    if (cor_id) {
      variantes.push({
        ordem: 0, cor_id, cor_apelido_id,
        peso: parseNum(row.peso) ?? 1,
        qtd: parseNum(row.qtd) ?? 0,
        _corNome: (row.cor_base ?? "").trim(),
        _apelidoNome: (row.cor_apelido ?? "").trim(),
      });
    }

    return { raw: row, cabecalho, variantes, fotoNome: nome, problemas,
      // [R12/I1] tipo inválido = entidade PRÓPRIA (chave com o tipo digitado, igual ao `chaveNatural`): uma linha inválida do mesmo
      // nome não pode fundir numa entidade `revenda` válida (o cabeçalho seria o da 1ª linha e o erro sumiria na 1ª edição de célula).
      chave: `${tipoDigitado}::${normalizeCat(nome)}` };
  },

  revalidar(ent: EntidadeAgregada): Problema[] {
    const out: Problema[] = [];
    if (!String(ent.cabecalho.nome ?? "").trim()) out.push({ nivel: "erro", campo: "nome", mensagem: "Nome do produto é obrigatório." });
    if (!TIPOS.has(String(ent.cabecalho.tipo ?? ""))) out.push({ nivel: "erro", campo: "tipo", mensagem: "Tipo inválido (revenda ou importado)." });
    if (!ent.cabecalho.grupo_id) out.push({ nivel: "erro", campo: "grupo", mensagem: "Grupo não resolvido." });
    if (!ent.cabecalho.categoria_id) out.push({ nivel: "erro", campo: "categoria", mensagem: "Categoria não resolvida." });
    const ncmRev = ncmDaPlanilha(ent.cabecalho.ncm);
    if (ncmRev.erro) out.push({ nivel: "erro", campo: "ncm", mensagem: ncmRev.erro });
    ent.variantes.forEach((v, i) => { if (v && v.cor_id === null) out.push({ nivel: "erro", campo: "cor_base", mensagem: `Cor base da variante ${i + 1} não resolvida.` }); });
    const editaveis = new Set(["nome", "cor_base", "cor_apelido", "fornecedor", "grupo", "categoria"]);
    for (const p of ent.problemas) if (p.nivel === "aviso" && !editaveis.has(p.campo ?? "")) out.push(p);
    return out;
  },

  // Identificação de duplicatas (Importar duplicatas, Task 4): nome, REF, Ref. fornecedor e SKU do card contra a tabela DO
  // TIPO da entidade (revenda → produtos_acabados, importado → produtos_importados). SKUs vêm de `modelo_skus` do card
  // (`modelo_id`) lidos em lote. Leituras em blocos de 1.000; falha LANÇA.
  async analisarBanco(sb: SupabaseClient, entidades: EntidadeAgregada[]): Promise<void> {
    type PRow = { ref: string | null } & ProdutoAtualRow & Record<string, unknown>;
    const COLS =
      "id, tenant_id, nome, ref, ref_fornecedor, modelo_id, empresa_id, empresas(nome_fantasia), " +
      "grupo_id, categoria_id, subcategoria1_id, subcategoria2_id, colecao_id, subcolecao, composicao, " +
      "linha_id, categoria_tecido_id, material_aviamento_id, tamanho_tipo";
    const [pas, pis] = await Promise.all([
      lerTabela<PRow>(sb, "produtos_acabados", `${COLS}, produto_acabado_variantes(cor_id, cor_apelido_id, ordem)`),
      lerTabela<PRow>(sb, "produtos_importados", `${COLS}, produto_importado_variantes(cor_id, cor_apelido_id, ordem)`),
    ]);
    const skus = await lerSkusPorModelo(sb, [...pas, ...pis].map((p) => p.modelo_id).filter((x): x is string => !!x));
    const montar = (rows: PRow[], varKey: string): ItemCadastroImport[] =>
      rows.map((p) => {
        const forn = p.empresas?.nome_fantasia ?? null;
        const vars = ((p[varKey] as { cor_id: string | null; cor_apelido_id: string | null; ordem?: number | null }[] | undefined) ?? []);
        // Fase C: cor (cor+apelido) → `ordem` da variante do produto no cadastro (a 1ª, se a mesma cor repetir). Shooting é por `ordem`.
        const ordemPorSig: Record<string, number> = {};
        for (const v of vars) {
          const sig = assinaturaVariante(v);
          if (typeof v.ordem === "number" && !(sig in ordemPorSig)) ordemPorSig[sig] = v.ordem;
        }
        return {
          id: p.id,
          rotulo: p.nome,
          detalhe: [p.ref ? `REF ${p.ref}` : null, forn ? `Fornecedor ${forn}` : null].filter(Boolean).join(" · ") || undefined,
          nome: p.nome,
          fornecedorNome: forn,
          ref: p.ref ?? undefined,
          refFornecedor: p.ref_fornecedor ?? undefined,
          skus: p.modelo_id ? skus.get(p.modelo_id) : undefined,
          variantes: vars.map((v) => ({ corId: v.cor_id, corApelidoId: v.cor_apelido_id })),
          varsBanco: vars.map((v) => ({ sig: assinaturaVariante(v) })),
          ordemPorSig,
        };
      });
    aplicarIdentificacao(entidades, {
      itensPorGrupo: { revenda: montar(pas, "produto_acabado_variantes"), importado: montar(pis, "produto_importado_variantes") },
      // tipo inválido (erro bloqueante) → grupo sem itens
      grupoDe: (e) => (TIPOS.has(String(e.cabecalho.tipo ?? "")) ? String(e.cabecalho.tipo) : "invalido"),
      // fornecedor NÃO entra na identidade do produto: o nome casa sozinho (fornecedorId ausente).
      identsDe: (e) => ({
        nome: String(e.cabecalho.nome ?? ""),
        ref: valoresDaColuna(e, "ref")[0],
        refFornecedor: (e.cabecalho.ref_fornecedor as string | null) || undefined,
        skus: valoresDaColuna(e, "sku"),
      }),
      comVariantes: true,
    });
    // Fase B: valores ATUAIS/EFETIVOS dos itens citados (o `de` da comparação antes→depois). Padrão de Keywords da loja: o que o
    // resolve levou no cabeçalho (`_keywords_padrao`; é o mesmo p/ toda a planilha — mesma loja).
    const kwPadrao = entidades.map((e) => e.cabecalho._keywords_padrao as string | null | undefined).find((k) => !!k) ?? null;
    const porId = new Map([...pas, ...pis].map((p) => [p.id, p as ProdutoAtualRow]));
    await completarAtualProduto(sb, entidades, porId, kwPadrao);
    // Fase C: shooting ATUAL do CQ dos itens citados (só quando a planilha traz shooting).
    await completarShootingProduto(sb, entidades, porId);
  },

  async rpc(sb: SupabaseClient, ent: EntidadeAgregada): Promise<ResultadoRpc | void> {
    const env = decisaoParaEnvio(ent, produtoDescriptor);
    if (!env.enviar) throw new Error(env.motivo);
    // Item que CASA: só vai à RPC o que REALMENTE difere do atual/efetivo (Ruling R3 — título/preço anterior/keywords herdados nunca
    // viram literal). Item novo: tudo o que veio preenchido, como sempre.
    const dec = env.decisao;
    const alvo = dec.tipo === "complementar" ? ent.itensCitados?.find((i) => i.id === dec.alvoId) : undefined;
    const cabecalho = cabecalhoParaEnvio(ent, alvo, produtoDescriptor);
    if (ent.fotoPath) cabecalho.foto_url = ent.fotoPath;
    const tipo = String(cabecalho.tipo ?? "");
    // [R12] defesa em profundidade: nunca importa com tipo inválido (antes caía em "revenda" por padrão)
    if (!TIPOS.has(tipo)) throw new Error(`Tipo "${tipo}" inválido — use "revenda" ou "importado".`);
    // remove auxiliares de cliente das variantes (o banco não os conhece).
    const variantes = ent.variantes.map((v) => {
      const { _corNome, _apelidoNome, ...limpa } = v as Record<string, unknown>;
      void _corNome; void _apelidoNome;
      return limpa;
    });
    const { data, error } = await sb.rpc("importar_produto_linha" as never, {
      _cabecalho: cabecalho as never,
      _variantes: variantes as never,
      _tipo: tipo as never,
      // produto: a chave do alvo só vai quando há alvo (complementar); `_criar_novo` só quando forçado
      ...argsDaDecisao(env.decisao, "_alvo_id", { aceitaCriarNovo: true }),
    });
    if (error) throw error;
    return resultadoDaRpc(data, ["criado", "complementado", "inalterado"], "produto_id");
  },
};

/**
 * Fase C: preenche `ItemCitado.shootingAtual` (o `shooting_variantes` do CQ do card) dos itens citados das entidades cuja planilha traz
 * shooting. UMA leitura em lote (`lerShootingPorModelo`: `cad` + `controle_qualidade` embutido, blocos de 100 cards — sem N+1) e nenhuma se
 * ninguém traz shooting / não há item citado. Produto sem card ou card sem CQ = `null` ("sem Controle de Qualidade"). Falha na leitura NÃO
 * derruba a análise: `shootingAtual` fica `undefined` e a comparação lista o shooting como não-alterável (nunca envia às cegas).
 */
async function completarShootingProduto(sb: SupabaseClient, entidades: EntidadeAgregada[], porId: Map<string, ProdutoAtualRow>): Promise<void> {
  const citados = entidades
    .filter((e) => Object.keys(shootingImportDaEntidade(e)).length > 0)
    .flatMap((e) => e.itensCitados ?? []);
  if (citados.length === 0) return;
  const modeloDe = (id: string): string | null => porId.get(id)?.modelo_id ?? null;
  for (const c of citados) c.modeloId = modeloDe(c.id); // o engine usa o card como `_modelo_id` do `shooting_definir`
  let sh: Map<string, ShootingPorOrdem>;
  try {
    sh = await lerShootingPorModelo(sb, citados.map((c) => modeloDe(c.id)).filter((x): x is string => !!x));
  } catch {
    return; // shootingAtual = undefined → "indisponível" (não alterável)
  }
  for (const c of citados) {
    const m = modeloDe(c.id);
    c.shootingAtual = m ? (sh.get(m) ?? null) : null;
  }
}

/**
 * Preenche `ItemCitado.atual` dos itens citados pela identificação (candidatos + parecidos): valores atuais do produto + do card
 * espelho + o EFETIVO de título/preço anterior/keywords (ver `atual-produto.ts`). Leitura em lote (1 consulta por tabela, só se há
 * citados). Falha nas leituras do cadastro LANÇA (como a identificação); falha no AUTOMÁTICO (RPC de versão anterior / nome da loja)
 * NÃO derruba a análise: título e preço anterior ficam `indisponivel` (listados como não-alteráveis e nunca enviados).
 */
async function completarAtualProduto(
  sb: SupabaseClient,
  entidades: EntidadeAgregada[],
  porId: Map<string, ProdutoAtualRow>,
  kwPadrao: string | null,
): Promise<void> {
  const citados = entidades.flatMap((e) => e.itensCitados ?? []);
  const prods = [...new Set(citados.map((c) => c.id))].map((id) => porId.get(id)).filter((p): p is ProdutoAtualRow => !!p);
  if (prods.length === 0) return;

  const modeloIds = prods.map((p) => p.modelo_id).filter((x): x is string => !!x);
  const [cardsArr, tabelas] = await Promise.all([
    lerPorIds<CardAtualRow>(sb, "modelos", COLUNAS_CARD_ATUAL, modeloIds),
    Promise.all(
      Object.entries(TABELAS_ROTULO).map(async ([campo, tabela]) => {
        const rows = await lerTabela<{ id: string; nome: string | null }>(sb, tabela, "id, nome");
        return [campo, new Map(rows.map((r) => [r.id, r.nome]))] as const;
      }),
    ),
  ]);
  const cards = new Map(cardsArr.map((c) => [c.id, c]));
  const rotulos = new Map(tabelas);
  const rotulo = (campo: string, id: string) => rotulos.get(campo)?.get(id) ?? null;

  // AUTOMÁTICO (título/preço anterior): versão anterior de TODOS os cards citados numa chamada + nome da loja. Degrada, não derruba.
  let versao: Awaited<ReturnType<typeof lerVersaoAnterior>> | null = null;
  try { versao = await lerVersaoAnterior(sb, cards.keys()); } catch { versao = null; }
  let lojas: Map<string, string | null> | null = null;
  try {
    const tids = new Set<string>();
    for (const p of prods) if (p.tenant_id) tids.add(p.tenant_id);
    lojas = new Map((await lerPorIds<{ id: string; nome: string | null }>(sb, "tenants", "id, nome", tids)).map((t) => [t.id, t.nome]));
  } catch { lojas = null; }

  const atualDoId = new Map<string, AtualDoItem>();
  for (const p of prods) {
    const card = p.modelo_id ? cards.get(p.modelo_id) : undefined;
    const loja = p.tenant_id && lojas?.has(p.tenant_id) ? lojas.get(p.tenant_id) : undefined;
    let auto: AutomaticoDoCard | undefined;
    if (!p.modelo_id) auto = { info: null, loja }; // sem card: nasce v1 (automático = o calculado do nome)
    else if (card && versao) {
      if (versao.semRpc) auto = { info: null, loja };
      else if (versao.mapa.has(card.id)) auto = { info: versao.mapa.get(card.id) ?? null, loja };
    }
    atualDoId.set(p.id, atualDoProduto(p, card, auto, kwPadrao, rotulo));
  }
  for (const c of citados) {
    const a = atualDoId.get(c.id);
    if (a) c.atual = a;
  }
}

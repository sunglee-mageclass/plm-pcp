// Importar — Fase B: adaptador da planilha do EXPORTAR (produto) → `RawRow[]` que o pipeline do descritor de PRODUTO já consome
// (`agregar` → `produtoDescriptor.resolve` → `analisarBanco`/`identificar` → RPC `importar_produto_linha`). PURO (sem React/Supabase).
//
// ASSINATURA: `adaptarExportProduto(fonte)` recebe o workbook do SheetJS (o `wb` que `lerWorkbook` devolve) OU um objeto
// `{ aba: matriz }` (testes) — a mesma `FonteAbas` do `detectarFormato`. `adaptarExportProdutoDetalhado` devolve também os avisos/contagens
// (internos ignorados, colunas desconhecidas…) que a Task 2 mostra; `adaptarExportProduto` é só `.linhas`.
//
// SHAPE DE SAÍDA (= o que `parseAba` produz): `RawRow` = objeto plano `{ __linha, <ColumnSpec.key>: texto, … }`. As chaves são as `key` do
// `produtoDescriptor.colunas` (`tipo`, `nome`, `ref`, `grupo`, `categoria`, `cor_base`…), valores sempre TEXTO (o `resolve` faz os lookups/parse).
//
// COMO O EXPORT É (conferido em `_exportar_produtos_core` + `NOME_ABA_PRODUTO`):
//   • aba "SKU"    = nível 1: 1 linha por PRODUTO; "REF / SKU" = a REF do produto; sem cor/tamanho.
//   • aba "Até cor"= nível 2: a linha-PAI do produto (cor vazia; "REF / SKU" = a REF) + 1 linha POR COR logo depois (cor base/apelido
//                    preenchidos, os campos do produto REPETIDOS, e "REF / SKU" = o SKU até a cor — NÃO a REF).
//   Por isso a REF vem SEMPRE da linha-pai (a linha sem cor); na linha de cor, "REF / SKU" é só-leitura ("SKU da cor").
//   Saída: 1 RawRow por COR (campos do produto da linha-pai + a cor); produto sem cor = 1 RawRow só com a linha-pai.
//   A coluna "Grade" (texto "P:1, M:2") fica VAZIA: grade não grava nesta fase (Ruling R2) — as colunas `gplan__*`/`greal__*` (se vierem)
//   também NÃO viram "Grade"; vão para `_exportSoLeitura`.
//   • "Origem" = revenda | importado | interno. Interno é DESCARTADO (o Export de modelo interno não entra nesta fase).
//
// NÃO-GRAVA: tudo o que o descritor não tem coluna (preço de custo, metatag, custo, fluxo, SKU, serviços, shooting, tecido, grade)
// vai em `RawRow._exportSoLeitura` (rótulo do arquivo → texto) p/ a comparação antes→depois marcar "não alterável".

import { normalizeCat } from "@/lib/fornecedor-categoria";
import { ehGrupoAcessorio } from "@/lib/produto-acabado";
import { CAMPOS_EXPORT } from "@/lib/integracao/campos-export";
import { abaDoExport, normRotulo, type FonteAbas } from "./formato";
import type { RawRow } from "./types";

/**
 * Rótulo do Export → `ColumnSpec.key` do descritor de PRODUTO (`null` = só-leitura: o Importar não grava). Cobre TODO rótulo de
 * `CAMPOS_EXPORT` (o teste anti-drift falha se o Export ganhar coluna sem decisão aqui).
 *  • "REF / SKU"→`ref`: só da linha-PAI (na linha de cor é o SKU da cor → `_exportSoLeitura["SKU da cor"]`).
 *  • "Origem"→`tipo`: interno é descartado antes (nunca chega ao descritor).
 *  • "Categoria do Tecido Principal"→`categoria_tecido`; em produto de grupo ACESSÓRIO o valor é o Material do aviamento
 *    (invariante 14, `_integracao_extras`) e vai para `material_aviamento`.
 *  • Preço de venda/atacado/anterior, Peso, Comprimento/Largura/Altura, Título e Descrição GRAVAM (Fase B, Task 0/2b: colunas do
 *    descritor, vão no `_cabecalho`). O "Peso" do Export é o do PRODUTO (`modelo_peso_kg`), outra coisa que o "Peso" da COR na
 *    grade (`peso`). Preço de custo, Metatag, custo, fluxo, serviços, shooting, tecido e grade seguem só-leitura.
 */
export const MAPA_EXPORT: Readonly<Record<string, string | null>> = {
  // identidade
  "Nome": "nome",
  "REF / SKU": "ref",
  "Origem": "tipo",
  // preço — gravam (Fase B, Task 0/2b): no comprado venda/atacado viram preço FIXO; "Preço anterior" vai ao card
  "Preço de venda": "preco_varejo",
  "Preço de atacado": "preco_atacado",
  "Preço anterior": "preco_anterior",
  "Preço de custo": null,
  // cor
  "Cor base": "cor_base",
  "Cor apelido": "cor_apelido",
  "Tamanho": null,
  // taxonomia
  "Grupo": "grupo",
  "Categoria": "categoria",
  "Subcategoria 1": "subcategoria1",
  "Subcategoria 2": "subcategoria2",
  "Categoria do Tecido Principal": "categoria_tecido",
  "Tecido": null,
  "Coleção": "colecao",
  "Subcoleção": "subcolecao",
  "Linha": "linha",
  // resto
  "NCM": "ncm",
  "Peso": "modelo_peso_kg", // peso do PRODUTO/card (kg) — NÃO é o "Peso" da COR na grade do descritor (chave `peso`)
  "Comprimento": "comprimento_cm",
  "Largura": "largura_cm",
  "Altura": "altura_cm",
  "Título para a página": "titulo_pagina",
  "Descrição": "descricao_produto",
  "Keywords": "keywords",
  "Metatag Description": null,
  // serviços
  "Serviços": null,
  "Serviços e fornecedores": null,
  "Status por serviço": null,
  "Status geral dos serviços": null,
  "Total serviços (R$)": null,
  "Serviço": null,
  "Serviço — fornecedor": null,
  "Serviço — valor (R$)": null,
  "Serviço — status": null,
  // fluxo
  "Etapa (kanban)": null,
  "Lançado": null,
  "Status CQ": null,
  "Direcionamento": null,
  "Data do desenho técnico": null,
  "Data do piloto": null,
  "Data de aprovação": null,
  "Data de lançamento": null,
  // custo
  "Custo previsto (peça)": null,
  "Custo real (peça)": null,
  "Mão de obra total": null,
  // shooting / grade (mestres; as colunas dinâmicas gplan__/greal__ são tratadas por `ehColunaGradeExport`)
  "Shooting": null,
  "Data de shooting": null,
  "Quantidade planejada (por tamanho)": null,
  "Quantidade real (por tamanho)": null,
};

/** Rótulos do Export que o Importar NÃO grava (mapa `null`), na ordem do catálogo. As colunas dinâmicas de grade entram por `ehColunaGradeExport`. */
export const COLUNAS_EXPORT_SO_LEITURA: readonly string[] = Object.entries(MAPA_EXPORT).filter(([, v]) => v === null).map(([k]) => k);

/** Chave de `_exportSoLeitura` para o "REF / SKU" da linha de COR (é o SKU até a cor, não a REF). */
export const ROTULO_SKU_DA_COR = "SKU da cor";

/** Coluna dinâmica de grade do Export: `gplan__<tam>` / `greal__<tam>` (chave crua) ou "<tam> (plan)" / "<tam> (real)" (rótulo da prévia). */
export function ehColunaGradeExport(cabecalho: string): boolean {
  const h = String(cabecalho ?? "").trim();
  return /^(gplan|greal)__/i.test(h) || /\((plan|real)\)\s*$/i.test(h);
}

/** Rótulo normalizado → rótulo canônico do `MAPA_EXPORT` (aceita sem acento, maiúscula/minúscula, espaços extras). */
const ROTULO_CANONICO: ReadonlyMap<string, string> = new Map(CAMPOS_EXPORT.map((c) => [normRotulo(c.rotulo), c.rotulo]));

/** Lê o `_exportSoLeitura` de uma linha (vazio se a linha não veio do Export). */
export function soLeituraDaLinha(row: RawRow): Record<string, string> {
  return row._exportSoLeitura ?? {};
}

export type ResultadoAdaptacao = {
  /** 1 `RawRow` por cor (ou 1 por produto sem cor), na ordem do arquivo. [] se não é Export. */
  linhas: RawRow[];
  /** Qual aba foi lida; `null` = o arquivo não é Export. */
  aba: string | null;
  /** Produtos de Origem "interno" descartados (o Export de modelo interno não entra nesta fase). */
  ignoradosInternos: number;
  /** Cabeçalhos do arquivo que não são do Export (nem grade) — ignorados. */
  colunasDesconhecidas: string[];
  /** Mensagens p/ a pessoa (PT-BR), já prontas. */
  avisos: string[];
};

type LinhaLida = {
  n: number; // nº da linha na planilha (1 = cabeçalho)
  campos: Record<string, string>; // chave do descritor → texto
  soLeitura: Record<string, string>; // rótulo do arquivo → texto (só colunas que não gravam)
  refSku: string; // célula "REF / SKU" crua
  interno: boolean;
};
type Produto = { chave: string; pai: LinhaLida | null; cores: LinhaLida[] };

/** Célula → texto: desfaz o apóstrofo que o Export põe contra fórmula (`'=…`, `'+…`, `'-…`, `'@…`) e apara. */
function celula(v: unknown): string {
  const t = String(v ?? "").replace(/^'(?=[=+\-@\t\r])/, "");
  return t.trim();
}

const EXEMPLO_RE = /^\s*\(exemplo\)/i;

function chaveProduto(c: Record<string, string>): string {
  return `${normalizeCat(c.tipo)}::${normalizeCat(c.nome)}`;
}

/**
 * Planilha do Exportar (produto) → linhas cruas do descritor de PRODUTO. Ver o cabeçalho do arquivo para o desenho.
 * Não é Export (ou vazio) → `linhas: []` (use `detectarFormato` antes).
 */
export function adaptarExportProdutoDetalhado(fonte: FonteAbas): ResultadoAdaptacao {
  const vazio: ResultadoAdaptacao = { linhas: [], aba: null, ignoradosInternos: 0, colunasDesconhecidas: [], avisos: [] };
  const aba = abaDoExport(fonte);
  if (!aba) return vazio;

  // ---- cabeçalho: coluna → { descritor | só-leitura | desconhecida } ----
  type Col = { idx: number; header: string; rotulo: string | null; key: string | null; grade: boolean };
  const cols: Col[] = [];
  const desconhecidas: string[] = [];
  const jaVisto = new Set<string>();
  (aba.matriz[0] ?? []).forEach((h, idx) => {
    const header = celula(h);
    if (!header) return;
    if (ehColunaGradeExport(header)) { cols.push({ idx, header, rotulo: null, key: null, grade: true }); return; }
    const rotulo = ROTULO_CANONICO.get(normRotulo(header)) ?? null;
    if (!rotulo) { desconhecidas.push(header); return; }
    if (jaVisto.has(rotulo)) return; // rótulo repetido: vale a 1ª coluna
    jaVisto.add(rotulo);
    cols.push({ idx, header, rotulo, key: MAPA_EXPORT[rotulo] ?? null, grade: false });
  });
  const temCol = (rotulo: string) => jaVisto.has(rotulo);

  // ---- linhas ----
  const lidas: LinhaLida[] = [];
  for (let i = 1; i < aba.matriz.length; i++) {
    const cells = aba.matriz[i] ?? [];
    const campos: Record<string, string> = {};
    const soLeitura: Record<string, string> = {};
    let refSku = "";
    let vazia = true;
    for (const c of cols) {
      const v = celula(cells[c.idx]);
      if (v) vazia = false;
      if (c.rotulo === "REF / SKU") { refSku = v; continue; }
      if (c.key) campos[c.key] = v;
      else if (v) soLeitura[c.header] = v; // só-leitura: guarda só o que veio preenchido (a comparação lê "veio X")
    }
    if (vazia) continue;
    if (EXEMPLO_RE.test(campos.nome ?? "")) continue;
    const origem = normalizeCat(campos.tipo);
    if (campos.tipo !== undefined) campos.tipo = origem === "revenda" || origem === "importado" || origem === "interno" ? origem : campos.tipo;
    lidas.push({ n: i + 1, campos, soLeitura, refSku, interno: origem === "interno" });
  }

  // ---- agrupa em produtos: linha-PAI (sem cor) abre um produto; linha de COR gruda no último pai de mesmo (origem, nome) ----
  const temCor = temCol("Cor base");
  // "Até cor" SEM a coluna Cor base: pai e linhas de cor ficam indistinguíveis → junta as linhas do mesmo (origem, nome), vale a 1ª.
  const juntarMesmoNome = aba.nivel === "ate_cor" && !temCor;
  const produtos: Produto[] = [];
  const ultimoPorChave = new Map<string, Produto>();
  const primeiroPorChave = new Map<string, Produto>();
  const coresSoltas: LinhaLida[] = []; // cor antes de qualquer pai do mesmo produto (arquivo reordenado)
  let linhasJuntadas = 0;

  for (const l of lidas) {
    const chave = chaveProduto(l.campos);
    const ehCor = normalizeCat(l.campos.cor_base) !== "";
    if (ehCor) {
      const alvo = ultimoPorChave.get(chave);
      if (alvo) alvo.cores.push(l);
      else coresSoltas.push(l);
      continue;
    }
    if (juntarMesmoNome && ultimoPorChave.has(chave)) { linhasJuntadas++; continue; }
    const p: Produto = { chave, pai: l, cores: [] };
    produtos.push(p);
    ultimoPorChave.set(chave, p);
    if (!primeiroPorChave.has(chave)) primeiroPorChave.set(chave, p);
  }
  let orfaos = 0;
  for (const l of coresSoltas) {
    const chave = chaveProduto(l.campos);
    const alvo = primeiroPorChave.get(chave);
    if (alvo) { alvo.cores.push(l); continue; }
    // sem linha-pai em lugar nenhum: o produto nasce da própria linha de cor (REF desconhecida)
    const p: Produto = { chave, pai: null, cores: [l] };
    produtos.push(p);
    primeiroPorChave.set(chave, p);
    ultimoPorChave.set(chave, p);
    orfaos++;
  }

  // ---- emissão ----
  const linhas: RawRow[] = [];
  let ignoradosInternos = 0;
  let semRef = 0;
  for (const p of produtos) {
    const fonteCampos = (p.pai ?? p.cores[0]).campos;
    const interno = (p.pai ?? p.cores[0]).interno;
    if (interno) { ignoradosInternos++; continue; }

    const base: Record<string, string> = { ...fonteCampos };
    delete base.cor_base;
    delete base.cor_apelido;
    base.ref = p.pai?.refSku ?? "";
    if (!base.ref) semRef++;
    // Categoria do Tecido Principal de produto ACESSÓRIO = Material do aviamento (a taxonomia do descritor é por grupo).
    if (base.categoria_tecido && ehGrupoAcessorio(base.grupo)) {
      base.material_aviamento = base.categoria_tecido;
      base.categoria_tecido = "";
    }

    const emitir = (n: number, extra: Record<string, string>, ro: Record<string, string>) => {
      const r = { __linha: n, ...base, ...extra } as RawRow;
      r._exportSoLeitura = ro;
      linhas.push(r);
    };

    if (p.cores.length === 0) {
      emitir((p.pai as LinhaLida).n, {}, { ...(p.pai as LinhaLida).soLeitura });
      continue;
    }
    const vistas = new Set<string>();
    p.cores.sort((a, b) => a.n - b.n); // cor reordenada no arquivo (veio antes do pai) volta à ordem da planilha
    for (const c of p.cores) {
      const sig = `${normalizeCat(c.campos.cor_base)}::${normalizeCat(c.campos.cor_apelido)}`;
      if (vistas.has(sig)) continue; // cor×tamanho: a mesma cor repete por tamanho → 1 linha por cor
      vistas.add(sig);
      const ro = { ...c.soLeitura };
      if (c.refSku) ro[ROTULO_SKU_DA_COR] = c.refSku;
      emitir(c.n, { cor_base: c.campos.cor_base ?? "", cor_apelido: c.campos.cor_apelido ?? "" }, ro);
    }
  }

  // ---- avisos ----
  const avisos: string[] = [];
  if (!temCol("Origem")) avisos.push('A planilha não tem a coluna "Origem": não dá para saber se cada produto é revenda ou importado.');
  if (!temCol("Nome")) avisos.push('A planilha não tem a coluna "Nome": os produtos não podem ser identificados.');
  if (ignoradosInternos > 0) {
    avisos.push(`${ignoradosInternos} ${ignoradosInternos === 1 ? "produto interno ignorado" : "produtos internos ignorados"} (o Importar atualiza só revenda e importado).`);
  }
  if (semRef > 0 && linhas.length > 0) {
    avisos.push(`${semRef} ${semRef === 1 ? "produto sem REF" : "produtos sem REF"} na planilha: ${semRef === 1 ? "será tratado" : "serão tratados"} como novo ou parecido, não como o item já cadastrado.`);
  }
  if (orfaos > 0) avisos.push(`${orfaos} ${orfaos === 1 ? "linha de cor" : "linhas de cor"} sem a linha do produto: a REF não veio.`);
  if (linhasJuntadas > 0) avisos.push(`${linhasJuntadas} ${linhasJuntadas === 1 ? "linha repetida do mesmo produto foi juntada" : "linhas repetidas do mesmo produto foram juntadas"} (a planilha não tem a coluna "Cor base").`);
  if (desconhecidas.length > 0) avisos.push(`Colunas não reconhecidas (ignoradas): ${desconhecidas.join(", ")}.`);

  return { linhas, aba: aba.nome, ignoradosInternos, colunasDesconhecidas: desconhecidas, avisos };
}

/** Planilha do Exportar (produto) → `RawRow[]` do descritor de PRODUTO. `[]` se o arquivo não é um Export. */
export function adaptarExportProduto(fonte: FonteAbas): RawRow[] {
  return adaptarExportProdutoDetalhado(fonte).linhas;
}

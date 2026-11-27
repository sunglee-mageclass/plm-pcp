// Planilha dos itens que FICARAM DE FORA da importação (Importar duplicatas, Task 6; spec §4.6).
//
// Puro (sem rede, sem DOM): monta, por aba, o cabeçalho do MODELO (`headerCell` do template, + "Motivo" no fim) e as linhas
// dos itens que não foram gravados, no formato que o `parseAba` relê — a planilha volta à importação sem mexer (o "Motivo"
// é cabeçalho desconhecido e é ignorado).
//
// Quem entra (por entidade):
//   • `pulado` ("Você marcou Não importar", "Pendência não resolvida: …", erro bloqueante, duplicata) → todas as linhas;
//   • `erro` ("Recusado pelo sistema: <mensagem>") → todas as linhas;
//   • gravado em parte (`variantesRecusadas`) → SÓ as linhas das cores recusadas, com o motivo de cada uma;
//   • tipos ignorados por módulo desligado → todas as linhas da aba, "Módulo desligado na loja".
//   `criado`/`complementado`/`so_foto`/`inalterado` NÃO entram (inalterado = o servidor conferiu: está gravado).
//
// Valores: a linha ORIGINAL da planilha (texto cru de cada coluna) com as EDIÇÕES INLINE da análise por cima — só nas colunas
// que a grade de análise edita (`gridColunas`, ligadas ao `ColumnSpec` por `colKey ?? digitadoKey ?? campoId`; cor base/apelido
// pelas colunas fixas da grade). Lookup volta como o NOME (nunca o id); número em pt-BR (vírgula decimal; `moeda` = 2 casas);
// categorias separadas por vírgula; "Tamanho em" como Letra/Número; tamanho de insumo como sigla/número/chave conforme o
// formato do insumo. Valor que a pessoa limpou na grade sai vazio; texto que não casou com o cadastro (fornecedor inexistente…)
// é mantido como estava, p/ a pessoa ver o que digitou.
//
// Linhas: item com variantes = 1 linha por variante (cor) — o cabeçalho do item se repete (na leitura vale o da 1ª linha);
// insumo (cor × tamanho) = 1 linha por variante, com o tamanho dela; item sem variantes (modelo, aviamento sem cor) = 1 linha
// por linha original.

import { normalizeCat } from "@/lib/fornecedor-categoria";
import { parseNumeroBR } from "./parse";
import { headerCell } from "./template";
import type { OpcoesLookup } from "./lookup";
import type { EntidadeAgregada, EntityImportDescriptor, GridColuna, ImportReportItem, RawRow } from "./types";

export const MOTIVO_MODULO_DESLIGADO = "Módulo desligado na loja";
const COLUNA_MOTIVO = "Motivo";

export type CelulaFora = string | number | null;
export type AbaFora = { nome: string; cabecalhos: string[]; linhas: CelulaFora[][] };

export type EntradaTipoFora = {
  /** `desc.entidade` ("tecido"…), p/ conferência. */
  tipo: string;
  /** descritor COMO A LOJA O VÊ (colunas/opções do modelo que ela baixou). */
  descritor: EntityImportDescriptor;
  /** entidades da análise (com `linhas` originais, edições inline e `decisao`). */
  entidades: EntidadeAgregada[];
  /** listas dos dropdowns (id → nome) usadas na análise. */
  opcoes: OpcoesLookup;
  /** resultado por entidade (do engine): `Map` por `chave` ou a lista de `ImportReportItem`. */
  resultado: Map<string, ImportReportItem> | ImportReportItem[];
};

export type EntradaTipoIgnorado = {
  descritor: EntityImportDescriptor;
  /** linhas CRUAS da aba (chave da coluna → texto). */
  linhas: RawRow[];
};

export type EntradaFora = { porTipo: EntradaTipoFora[]; tiposIgnorados: EntradaTipoIgnorado[] };

// ---------------------------------------------------------------------------
// formatação de células
// ---------------------------------------------------------------------------

/** Número em pt-BR (vírgula decimal, SEM milhar). `moeda` = sempre 2 casas; senão casas naturais. Igual ao `fmt` da análise. */
export function numeroParaCelula(n: number, moeda?: boolean): string {
  return n.toLocaleString("pt-BR", {
    useGrouping: false,
    minimumFractionDigits: moeda ? 2 : 0,
    maximumFractionDigits: moeda ? 2 : 6,
  });
}

type Indice = { nomePorId: Map<string, string>; nomesNorm: Set<string> };

/** Colunas da grade que a análise edita, ligadas à coluna do modelo. */
type Overlay = { key: string; grid: GridColuna };

function overlaysDe(desc: EntityImportDescriptor): { cab: Map<string, Overlay>; variante: Map<string, Overlay> } {
  const chaves = new Set(desc.colunas.map((c) => c.key));
  const cab = new Map<string, Overlay>();
  const variante = new Map<string, Overlay>();
  for (const g of desc.gridColunas ?? []) {
    if (g.readonly) continue;
    const key = g.colKey ?? g.digitadoKey ?? g.campoId;
    if (!chaves.has(key)) continue;
    (g.escopo === "variante" ? variante : cab).set(key, { key, grid: g });
  }
  // cor base / apelido: colunas FIXAS da grade (não estão em `gridColunas`).
  if (desc.temVariante) {
    if (chaves.has("cor_base")) {
      variante.set("cor_base", { key: "cor_base", grid: { rotulo: "Cor base", escopo: "variante", tipo: "lookup", campoId: "cor_id", lookupId: "cores" } });
    }
    if (chaves.has("cor_apelido")) {
      variante.set("cor_apelido", { key: "cor_apelido", grid: { rotulo: "Cor apelido", escopo: "variante", tipo: "lookup", campoId: "cor_apelido_id", lookupId: "apelidos" } });
    }
  }
  return { cab, variante };
}

function indiceDe(opcoes: OpcoesLookup, lookupId: string | undefined, cache: Map<string, Indice>): Indice {
  const vazio: Indice = { nomePorId: new Map(), nomesNorm: new Set() };
  if (!lookupId) return vazio;
  let ix = cache.get(lookupId);
  if (!ix) {
    ix = { nomePorId: new Map(), nomesNorm: new Set() };
    for (const o of opcoes[lookupId] ?? []) {
      ix.nomePorId.set(o.id, o.nome);
      ix.nomesNorm.add(normalizeCat(o.nome));
    }
    cache.set(lookupId, ix);
  }
  return ix;
}

type Ctx = { desc: EntityImportDescriptor; opcoes: OpcoesLookup; cache: Map<string, Indice> };

function celulaLookup(valor: unknown, g: GridColuna, raw: string, ctx: Ctx): string {
  const ix = indiceDe(ctx.opcoes, g.lookupId, ctx.cache);
  if (typeof valor === "string" && valor) return ix.nomePorId.get(valor) ?? raw;
  // sem id: texto que NÃO casa com nenhuma opção = o que a pessoa digitou (mantém); casa = ela limpou o campo na grade.
  return raw && !ix.nomesNorm.has(normalizeCat(raw)) ? raw : "";
}

function celulaCategorias(ids: string[], g: GridColuna, raw: string, ctx: Ctx): string {
  const ix = indiceDe(ctx.opcoes, g.lookupId, ctx.cache);
  const nomes = ids.map((id) => ix.nomePorId.get(id)).filter((n): n is string => !!n);
  // categorias digitadas que não existem no cadastro (o resolve as ignora) continuam visíveis p/ a pessoa.
  const naoCasadas = raw.split(",").map((s) => s.trim()).filter((t) => t && !ix.nomesNorm.has(normalizeCat(t)));
  return [...nomes, ...naoCasadas].join(", ");
}

function celulaNumero(valor: unknown, g: GridColuna, raw: string): string {
  const n = typeof valor === "number" ? valor : valor == null || valor === "" ? null : parseNumeroBR(String(valor));
  if (n != null && Number.isFinite(n)) return numeroParaCelula(n, g.moeda);
  // sem número: texto que não é número = o que a pessoa digitou (mantém); era número = ela limpou.
  return raw && parseNumeroBR(raw) == null ? raw : "";
}

function celulaTamanho(chave: unknown, formato: unknown): string {
  if (typeof chave !== "string" || !chave) return "";
  const [num, sigla] = chave.split("|");
  const f = String(formato ?? "ambos");
  if (f === "letra" && sigla) return sigla;
  if (f === "numero" && num) return num;
  return chave;
}

function celulaDe(ov: Overlay, valor: unknown, raw: string, ctx: Ctx, ent: EntidadeAgregada): string {
  const g = ov.grid;
  switch (g.tipo) {
    case "lookup":
      return celulaLookup(valor, g, raw, ctx);
    case "multi-lookup":
      return celulaCategorias(ent.categoriaIds ?? [], g, raw, ctx);
    case "num":
      return celulaNumero(valor, g, raw);
    case "tamanho":
      return celulaTamanho(valor, ent.cabecalho.formato_tamanho);
    case "unidade":
      return valor == null || valor === "" ? raw : String(valor);
    case "texto": {
      if (g.campoId === "tamanho_tipo") {
        // "Tamanho em": letra/numero → Letra/Número. Valor inválido digitado (resolve deixa null) é mantido.
        if (valor === "letra") return "Letra";
        if (valor === "numero") return "Número";
        const t = normalizeCat(raw);
        return raw && !["letra", "letras", "numero", "numeros", "num", "n"].includes(t) ? raw : "";
      }
      return valor == null ? "" : String(valor);
    }
  }
}

// ---------------------------------------------------------------------------
// linhas de uma entidade
// ---------------------------------------------------------------------------

type LinhaSaida = { celulas: CelulaFora[]; motivo: string };

function linhasDaEntidade(
  ent: EntidadeAgregada,
  ctx: Ctx,
  ov: ReturnType<typeof overlaysDe>,
  motivoGeral: string,
  recusadas: Map<number, string> | null,
): LinhaSaida[] {
  const { desc } = ctx;
  const origem: RawRow[] = ent.linhas && ent.linhas.length > 0 ? ent.linhas : [ent.raw];
  const rawCab = origem[0];
  const nVar = ent.variantes.length;

  const montar = (rawLinha: RawRow, v: Record<string, unknown> | null): CelulaFora[] =>
    desc.colunas.map((col) => {
      const cru = String(rawLinha[col.key] ?? "");
      const oc = ov.cab.get(col.key);
      const ova = v ? ov.variante.get(col.key) : undefined;
      if (ova && v) return celulaDe(ova, v[ova.grid.campoId], cru, ctx, ent);
      if (oc) {
        const valor = oc.grid.tipo === "multi-lookup" ? undefined : ent.cabecalho[oc.grid.campoId];
        return celulaDe(oc, valor, String(rawCab[col.key] ?? ""), ctx, ent);
      }
      return cru;
    });

  const saida: LinhaSaida[] = [];
  if (nVar === 0) {
    // sem variantes (modelo, aviamento sem cor): 1 linha por linha original; recusadas não se aplicam (não há índice de cor).
    if (recusadas) return saida;
    for (const l of origem) saida.push({ celulas: montar(l, null), motivo: motivoGeral });
    return saida;
  }
  ent.variantes.forEach((v, j) => {
    if (recusadas && !recusadas.has(j)) return;
    const motivo = recusadas ? (recusadas.get(j) as string) : motivoGeral;
    saida.push({ celulas: montar(origem[Math.min(j, origem.length - 1)], v as Record<string, unknown>), motivo });
  });
  return saida;
}

function motivoDoItem(it: ImportReportItem): string {
  if (it.status === "erro") return `Recusado pelo sistema: ${(it.motivo ?? "").trim() || "motivo não informado"}`;
  return (it.motivo ?? "").trim() || "Não importado";
}

/** Monta a planilha dos itens que ficaram de fora. `total` = nº de ENTIDADES de fora (0 ⇒ nada a baixar). */
export function montarPlanilhaFora(entrada: EntradaFora): { abas: AbaFora[]; total: number } {
  const abas: AbaFora[] = [];
  let total = 0;

  for (const t of entrada.porTipo) {
    const resultado = t.resultado instanceof Map ? t.resultado : new Map(t.resultado.map((i) => [i.chave, i]));
    const ctx: Ctx = { desc: t.descritor, opcoes: t.opcoes, cache: new Map() };
    const ov = overlaysDe(t.descritor);
    const linhas: CelulaFora[][] = [];
    for (const ent of t.entidades) {
      const it = resultado.get(ent.chave);
      if (!it) continue; // sem resultado = não passou pelo motor (nada a reportar)
      let saida: LinhaSaida[] = [];
      if (it.status === "pulado" || it.status === "erro") {
        saida = linhasDaEntidade(ent, ctx, ov, motivoDoItem(it), null);
      } else if (it.variantesRecusadas && it.variantesRecusadas.length > 0) {
        const mapa = new Map<number, string>();
        for (const r of it.variantesRecusadas) {
          mapa.set(r.indiceLinha, `Recusado pelo sistema: ${(r.motivo ?? "").trim() || "motivo não informado"}`);
        }
        saida = linhasDaEntidade(ent, ctx, ov, "", mapa);
      }
      if (saida.length === 0) continue;
      total++;
      for (const l of saida) linhas.push([...l.celulas, l.motivo]);
    }
    if (linhas.length > 0) abas.push({ nome: t.descritor.sheetName, cabecalhos: [...t.descritor.colunas.map(headerCell), COLUNA_MOTIVO], linhas });
  }

  for (const ig of entrada.tiposIgnorados) {
    if (ig.linhas.length === 0) continue;
    const chaves = new Set(ig.linhas.map((r) => ig.descritor.chaveNatural(r)));
    total += chaves.size;
    abas.push({
      nome: ig.descritor.sheetName,
      cabecalhos: [...ig.descritor.colunas.map(headerCell), COLUNA_MOTIVO],
      linhas: ig.linhas.map((r) => [...ig.descritor.colunas.map((c) => String(r[c.key] ?? "")), MOTIVO_MODULO_DESLIGADO]),
    });
  }

  return { abas, total };
}

/** Nome do arquivo: `importacao-nao-importados-aaaa-mm-dd-HHmm.xlsx` (hora local de quem baixa). */
export function nomeArquivoFora(agora: Date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `importacao-nao-importados-${agora.getFullYear()}-${p(agora.getMonth() + 1)}-${p(agora.getDate())}-${p(agora.getHours())}${p(agora.getMinutes())}.xlsx`;
}

// O que a TELA de análise da Importação mostra sobre a identificação de duplicatas (spec
// docs/superpowers/specs/2026-11-27-importar-duplicatas-design.md §4.5). PURO (sem React/Supabase), para ser testado e
// reusado pela coluna "Identificação", pelos contadores e pelo relatório final:
//   - selo (Novo / Já existe / Conflito / Parecido) + "Duplicado na planilha";
//   - tooltip "Casou por X e Y com <item> (<detalhe>)" — mapa ÚNICO de identificador → rótulo PT;
//   - opções de decisão por entidade (Complementar / Usar … / Criar novo / Seguir como novo / Criar / Não importar);
//   - contadores do topo e rótulo do item usado no relatório.
// A decisão em si (padrão, patch, envio) mora em `decisao.ts`; aqui só se decide o que OFERECER e como DESCREVER.
import { decisaoPadrao, MOTIVO_DUPLICADO_PLANILHA } from "./decisao";
import type { EstadoIdentificacao, TipoIdentificador } from "./identificar";
import type { DecisaoEntidade, EntidadeAgregada, EntityImportDescriptor, ItemCitado } from "./types";

/** Tom do selo (mesmos nomes do `StatusBadge`). */
export type TomSelo = "success" | "warning" | "danger" | "info" | "neutral";

// ───────────────────────── rótulos ─────────────────────────

/** Mapa ÚNICO identificador → rótulo PT (tooltip "casou por …"). */
export const ROTULO_IDENTIFICADOR: Record<TipoIdentificador, string> = {
  nome: "Nome",
  codigo: "Código",
  ref: "REF",
  ref_fornecedor: "Ref. do fornecedor",
  sku: "SKU",
  codigo_variante: "Código da variante",
};

/** "a", "a e b", "a, b e c". */
export function listaPtBr(itens: string[]): string {
  if (itens.length <= 1) return itens.join("");
  return `${itens.slice(0, -1).join(", ")} e ${itens[itens.length - 1]}`;
}

/** `["nome","sku"]` → "Nome e SKU". */
export function rotuloPorQuais(porQuais: readonly TipoIdentificador[]): string {
  return listaPtBr(porQuais.map((q) => ROTULO_IDENTIFICADOR[q] ?? q));
}

const SELO: Record<EstadoIdentificacao, { rotulo: string; tom: TomSelo }> = {
  novo: { rotulo: "Novo", tom: "success" },
  existe: { rotulo: "Já existe", tom: "info" },
  conflito: { rotulo: "Conflito", tom: "danger" },
  parecido: { rotulo: "Parecido", tom: "warning" },
};
export const ROTULO_DUPLICADO = "Duplicado na planilha";

/** Estado da identificação (entidade que não passou pela análise = "novo"). */
export function estadoDe(ent: EntidadeAgregada): EstadoIdentificacao {
  return ent.identificacao?.estado ?? "novo";
}

export function seloDe(ent: EntidadeAgregada): { estado: EstadoIdentificacao; rotulo: string; tom: TomSelo } {
  const estado = estadoDe(ent);
  return { estado, ...SELO[estado] };
}

// ───────────────────────── itens citados ─────────────────────────

const citado = (ent: EntidadeAgregada, id: string): ItemCitado | undefined => ent.itensCitados?.find((i) => i.id === id);

/** "Rótulo (detalhe)". */
export function textoItem(i: Pick<ItemCitado, "rotulo" | "detalhe">): string {
  return i.detalhe ? `${i.rotulo} (${i.detalhe})` : i.rotulo;
}

/** Itens do cadastro que CASARAM (candidatos), na ordem da identificação. */
export function candidatosDe(ent: EntidadeAgregada): ItemCitado[] {
  return (ent.identificacao?.candidatos ?? []).map((c) => citado(ent, c.id)).filter((x): x is ItemCitado => !!x);
}

/** Itens do cadastro de nome PARECIDO (só no estado `parecido`). */
export function parecidosDe(ent: EntidadeAgregada): ItemCitado[] {
  return (ent.identificacao?.parecidos ?? []).map((id) => citado(ent, id)).filter((x): x is ItemCitado => !!x);
}

/** Rótulo do item do cadastro usado na decisão/relatório ("Rótulo (detalhe)"); `undefined` se não está entre os citados. */
export function rotuloDoAlvo(ent: EntidadeAgregada | undefined, alvoId: string | undefined): string | undefined {
  if (!ent || !alvoId) return undefined;
  const c = citado(ent, alvoId);
  return c ? textoItem(c) : undefined;
}

// ───────────────────────── tooltip ─────────────────────────

/** Linhas do tooltip da identificação. Vazio = nada a explicar (novo e sem duplicado). */
export function linhasTooltip(ent: EntidadeAgregada): string[] {
  const linhas: string[] = [];
  const est = estadoDe(ent);
  if (est === "existe") {
    const cands = candidatosDe(ent);
    const c = cands[0] ?? ent.itensCitados?.[0];
    const por = ent.identificacao?.candidatos[0]?.porQuais ?? c?.porQuais ?? [];
    if (c) linhas.push(`Casou por ${rotuloPorQuais(por)} com ${textoItem(c)}.`);
  } else if (est === "conflito") {
    linhas.push("Mais de um cadastro casou:");
    for (const c of ent.identificacao?.candidatos ?? []) {
      const it = citado(ent, c.id);
      if (it) linhas.push(`• ${textoItem(it)} — por ${rotuloPorQuais(c.porQuais)}`);
    }
  } else if (est === "parecido") {
    linhas.push("Nome parecido com item já cadastrado:");
    for (const p of parecidosDe(ent)) linhas.push(`• ${textoItem(p)}`);
  }
  if (ent.duplicadoNaPlanilha) linhas.push(`${MOTIVO_DUPLICADO_PLANILHA}.`);
  return linhas;
}

// ───────────────────────── decisões oferecidas ─────────────────────────

export type OpcaoDecisao = {
  /** estável por botão (chave React e seletor de teste). */
  id: string;
  rotulo: string;
  decisao: DecisaoEntidade;
  /** é a decisão vigente da entidade? */
  ativa: boolean;
  /** "Não importar" ganha outro destaque. */
  tipo: "normal" | "pular";
};

export type OpcoesDecisao = {
  opcoes: OpcaoDecisao[];
  /** aviamento/insumo (nome único no banco): no lugar de "criar novo", o texto "Renomeie na planilha para criar outro". */
  avisoRenomeie: boolean;
};

/** Duas decisões são a mesma escolha? (o motivo da pendência não conta). */
export function mesmaDecisao(a: DecisaoEntidade | undefined, b: DecisaoEntidade | undefined): boolean {
  if (!a || !b || a.tipo !== b.tipo) return false;
  if (a.tipo === "complementar" && b.tipo === "complementar") return a.alvoId === b.alvoId;
  return true;
}

/** Decisão vigente (entidade sem decisão = criar, igual ao motor). */
export const decisaoVigente = (ent: EntidadeAgregada): DecisaoEntidade => ent.decisao ?? { tipo: "criar" };

/**
 * Botões de decisão da entidade (spec §4.5):
 *   novo     → [Criar] · [Não importar]
 *   existe   → [Complementar este] · [Não é o mesmo → criar novo] · [Não importar]
 *              (só casou pelo código da variante: [Complementar <item>] — a pessoa confirma)
 *   conflito → um [Usar <item>] por candidato · [Criar novo] · [Não importar]
 *   parecido → [Usar este <item>] por parecido · [Seguir como novo] · [Não importar]
 * "Criar novo" só onde o banco aceita nome igual (`desc.criarNovo`: tecido/produto/modelo); em aviamento/insumo sai o
 * aviso "Renomeie na planilha para criar outro". "Não importar" existe em TODAS.
 */
export function opcoesDecisao(ent: EntidadeAgregada, desc: Pick<EntityImportDescriptor, "criarNovo">): OpcoesDecisao {
  const atual = decisaoVigente(ent);
  const estado = estadoDe(ent);
  const opcoes: OpcaoDecisao[] = [];
  const add = (id: string, rotulo: string, decisao: DecisaoEntidade, tipo: OpcaoDecisao["tipo"] = "normal") =>
    opcoes.push({ id, rotulo, decisao, ativa: mesmaDecisao(atual, decisao), tipo });
  let avisoRenomeie = false;

  const criarNovo = () => {
    if (desc.criarNovo) add("criar_novo", estado === "existe" ? "Não é o mesmo → criar novo" : "Criar novo", { tipo: "criar_novo" });
    else avisoRenomeie = true;
  };

  if (estado === "existe" || estado === "conflito") {
    const cands = candidatosDe(ent);
    const soCodigoVariante = (c: ItemCitado) => c.porQuais.length === 1 && c.porQuais[0] === "codigo_variante";
    for (const c of cands) {
      const rotulo = estado === "conflito" ? `Usar ${c.rotulo}` : soCodigoVariante(c) ? `Complementar ${c.rotulo}` : "Complementar este";
      add(`alvo:${c.id}`, rotulo, { tipo: "complementar", alvoId: c.id });
    }
    criarNovo();
  } else if (estado === "parecido") {
    for (const p of parecidosDe(ent)) add(`alvo:${p.id}`, `Usar este ${p.rotulo}`, { tipo: "complementar", alvoId: p.id });
    add("criar", "Seguir como novo", { tipo: "criar" });
  } else {
    add("criar", ent.duplicadoNaPlanilha ? "Criar mesmo assim" : "Criar", { tipo: "criar" });
  }
  add("pular", "Não importar", { tipo: "pular" }, "pular");
  return { opcoes, avisoRenomeie };
}

/**
 * A decisão que um clique produz. Clicar em "Não importar" estando ativo DESFAZ: volta à decisão padrão da análise
 * (um conflito volta a ser pendência); qualquer outro botão aplica a própria decisão.
 */
export function decisaoDoClique(ent: EntidadeAgregada, opcao: OpcaoDecisao): DecisaoEntidade {
  if (opcao.tipo === "pular" && opcao.ativa) {
    return ent.identificacao ? decisaoPadrao(ent.identificacao, !!ent.duplicadoNaPlanilha) : { tipo: "criar" };
  }
  return opcao.decisao;
}

/** Aviso fixo dos nomes únicos (aviamento/insumo), no lugar do botão "criar novo". */
export const TEXTO_RENOMEIE = "Renomeie na planilha para criar outro";

// ───────────────────────── contadores ─────────────────────────

export type ContagemAnalise = {
  novos: number;
  jaExistem: number;
  conflitos: number;
  parecidos: number;
  duplicados: number;
  naoImportar: number;
};

/**
 * Contadores do topo da aba. CADA entidade cai em UM balde só: "Não importar" (decisão da pessoa) > duplicado na
 * planilha > estado da identificação. Soma = nº de entidades. (Pendência é outra conta — `contarPendencias`.)
 */
export function contarAnalise(entidades: EntidadeAgregada[]): ContagemAnalise {
  const c: ContagemAnalise = { novos: 0, jaExistem: 0, conflitos: 0, parecidos: 0, duplicados: 0, naoImportar: 0 };
  for (const e of entidades) {
    if (e.decisao?.tipo === "pular") c.naoImportar++;
    else if (e.duplicadoNaPlanilha) c.duplicados++;
    else {
      const est = estadoDe(e);
      if (est === "novo") c.novos++;
      else if (est === "existe") c.jaExistem++;
      else if (est === "conflito") c.conflitos++;
      else c.parecidos++;
    }
  }
  return c;
}

const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

/** Textos dos contadores com n > 0 ("3 novos", "1 já existe", "2 conflitos"…), na ordem da spec. */
export function textosContagem(c: ContagemAnalise): { chave: keyof ContagemAnalise; texto: string }[] {
  const t: { chave: keyof ContagemAnalise; texto: string }[] = [];
  if (c.novos) t.push({ chave: "novos", texto: plural(c.novos, "novo", "novos") });
  if (c.jaExistem) t.push({ chave: "jaExistem", texto: plural(c.jaExistem, "já existe", "já existem") });
  if (c.conflitos) t.push({ chave: "conflitos", texto: plural(c.conflitos, "conflito", "conflitos") });
  if (c.parecidos) t.push({ chave: "parecidos", texto: plural(c.parecidos, "parecido", "parecidos") });
  if (c.duplicados) t.push({ chave: "duplicados", texto: plural(c.duplicados, "duplicado na planilha", "duplicados na planilha") });
  if (c.naoImportar) t.push({ chave: "naoImportar", texto: `${c.naoImportar} não importar` });
  return t;
}

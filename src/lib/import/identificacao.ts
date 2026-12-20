// Liga o motor puro (`identificar.ts`) às entidades agregadas da Importação: é o que cada `analisarBanco` chama depois de
// ler o cadastro da loja. Para cada entidade: identifica contra o índice, marca duplicado-na-planilha, guarda os itens
// citados (rótulo/detalhe p/ a tela) e aplica a decisão PADRÃO (`decisao.ts`).
import {
  duplicadosNaPlanilha,
  identificar,
  montarIndice,
  type IndiceCadastro,
  type Identificadores,
  type ItemCadastro,
} from "./identificar";
import { aplicarDecisao, decisaoPadrao, varianteIdentDe } from "./decisao";
import type { AtualDoItem, EntidadeAgregada, ItemCitado } from "./types";

/** Item do cadastro + o que só a Importação precisa (fornecedor p/ exibir, variantes do banco, foto). */
export type ItemCadastroImport = ItemCadastro & {
  fornecedorNome?: string | null;
  /** assinaturas das variantes do banco (`assinaturaVariante`) e se já têm foto (só tecido). */
  varsBanco?: { sig: string; temFoto?: boolean }[];
  /** (aviamento) o item já tem foto? */
  temFotoItem?: boolean;
  /** (Fase B) valores atuais/efetivos dos campos comparáveis — ver `ItemCitado.atual`. */
  atual?: AtualDoItem;
  /** (Fase C, só produto) `ordem` de cada variante do item por assinatura de cor+apelido — ver `ItemCitado.ordemPorSig`. */
  ordemPorSig?: Record<string, number>;
};

export type OpcoesIdentificacao = {
  /** Itens do cadastro por GRUPO (produto: um grupo por tipo; os demais: tudo em ""). */
  itensPorGrupo: Record<string, ItemCadastroImport[]>;
  /** Grupo da entidade (default ""). Grupo sem itens = identifica contra cadastro vazio. */
  grupoDe?: (ent: EntidadeAgregada) => string;
  /** Identificadores da entidade SEM as variantes (nome, fornecedor, código, REF, ref. fornecedor, SKUs). */
  identsDe: (ent: EntidadeAgregada) => Identificadores;
  /** As variantes (cor/apelido/código da variante) entram na identificação e na classificação? (insumo: não) */
  comVariantes: boolean;
};

/** Linhas ORIGINAIS da entidade (cai em `[raw]` p/ entidade que não passou pelo `agregar`). */
export function linhasDe(ent: EntidadeAgregada) {
  return ent.linhas && ent.linhas.length > 0 ? ent.linhas : [ent.raw];
}

/** Valores NÃO vazios (aparados, sem repetir) de uma coluna crua em todas as linhas da entidade. */
export function valoresDaColuna(ent: EntidadeAgregada, key: string): string[] {
  const out: string[] = [];
  for (const l of linhasDe(ent)) {
    const v = String((l as Record<string, unknown>)[key] ?? "").trim();
    if (v && !out.includes(v)) out.push(v);
  }
  return out;
}

function citar(item: ItemCadastroImport, porQuais: ItemCitado["porQuais"]): ItemCitado {
  return {
    id: item.id,
    rotulo: item.rotulo,
    detalhe: item.detalhe,
    nome: item.nome ?? item.rotulo,
    fornecedorId: item.fornecedorId,
    fornecedorNome: item.fornecedorNome ?? null,
    porQuais,
    variantes: item.variantes,
    varsBanco: item.varsBanco,
    temFotoItem: item.temFotoItem,
    atual: item.atual,
    ordemPorSig: item.ordemPorSig,
  };
}

/** Identifica TODAS as entidades contra o cadastro e aplica a decisão padrão. MUTA as entidades. */
export function aplicarIdentificacao(entidades: EntidadeAgregada[], op: OpcoesIdentificacao): void {
  const indices = new Map<string, IndiceCadastro>();
  const indiceDe = (g: string): IndiceCadastro => {
    let ix = indices.get(g);
    if (!ix) indices.set(g, (ix = montarIndice(op.itensPorGrupo[g] ?? [])));
    return ix;
  };

  const idents: Identificadores[] = entidades.map((e) => ({
    ...op.identsDe(e),
    variantes: op.comVariantes ? e.variantes.map(varianteIdentDe) : undefined,
  }));
  const dups = duplicadosNaPlanilha(idents);

  entidades.forEach((e, i) => {
    const ix = indiceDe(op.grupoDe?.(e) ?? "");
    const ident = identificar(idents[i], ix, { fuzzy: true });
    const duplicado = dups.has(i);
    const citados: ItemCitado[] = [];
    for (const c of ident.candidatos) {
      const it = ix.porId.get(c.id) as ItemCadastroImport | undefined;
      if (it) citados.push(citar(it, c.porQuais));
    }
    for (const id of ident.parecidos) {
      const it = ix.porId.get(id) as ItemCadastroImport | undefined;
      if (it) citados.push(citar(it, []));
    }
    e.linhas = linhasDe(e);
    e.linhasJuntadas = e.linhas.length;
    e.identificacao = ident;
    e.itensCitados = citados;
    e.duplicadoNaPlanilha = duplicado;
    Object.assign(e, aplicarDecisao(e, decisaoPadrao(ident, duplicado)));
  });
}

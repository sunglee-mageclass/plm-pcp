// Decisão por entidade da Importação em massa (spec docs/superpowers/specs/2026-11-27-importar-duplicatas-design.md §4.1/4.5).
// PURO (sem React/Supabase): decisão PADRÃO a partir da identificação, `aplicarDecisao` (o que a tela chama ao trocar a
// decisão: recalcula variantes e o estado derivado) e `decisaoParaEnvio` (o que o motor faz de verdade na confirmação).
//
// Decisão padrão (Rulings R5/R6 do ledger):
//   duplicado na planilha            → pendente
//   conflito (2+ cadastros)          → pendente
//   existe, casou SÓ pelo código da variante → pendente (loja pequena: código único pode ser coincidência)
//   existe, mas uma variante conflita        → pendente
//   existe                           → complementar o candidato
//   parecido                         → criar (seguir como novo; o aviso fica visível na tela)
//   novo                             → criar
import { normNomeImport } from "./nome-norm";
import {
  classificarVariantes,
  type EstadoVariante,
  type ResultadoIdentificacao,
  type VarianteIdent,
} from "./identificar";
import { assinaturaVariante } from "./aggregate";
import type {
  AcaoImport,
  DecisaoEntidade,
  EntidadeAgregada,
  EntityImportDescriptor,
  EstadoEntidade,
  ItemCitado,
  ResultadoRpc,
} from "./types";

export const MOTIVO_SO_CODIGO_VARIANTE = "Casou só pelo código da variante — confirme";
export const MOTIVO_DUPLICADO_PLANILHA = "Duplicado na planilha — o mesmo REF, SKU ou código aparece em outro item";
export const MOTIVO_CONFLITO = "Mais de um cadastro casou — escolha qual usar";
export const MOTIVO_CONFLITO_VARIANTE = "O código de uma variante é de outra cor do item cadastrado — confira";
export const MOTIVO_RENOMEIE = "Renomeie na planilha para criar outro com o mesmo nome";
export const MOTIVO_NAO_IMPORTAR = "Você marcou Não importar";

const str = (v: unknown): string | undefined => {
  const t = v == null ? "" : String(v).trim();
  return t || undefined;
};

/** Variante da planilha → identificadores p/ casar com as do cadastro (cor + apelido + código). */
export function varianteIdentDe(v: Record<string, unknown>): VarianteIdent {
  return {
    codigoVariante: str(v.codigo_variante),
    corId: (v.cor_id as string | null | undefined) ?? null,
    corApelidoId: (v.cor_apelido_id as string | null | undefined) ?? null,
  };
}

/** Decisão padrão (ver cabeçalho). */
export function decisaoPadrao(ident: ResultadoIdentificacao, duplicado: boolean): DecisaoEntidade {
  if (duplicado) return { tipo: "pendente", motivo: MOTIVO_DUPLICADO_PLANILHA };
  if (ident.estado === "conflito") return { tipo: "pendente", motivo: MOTIVO_CONFLITO };
  if (ident.estado === "existe") {
    const c = ident.candidatos[0];
    if (c.porQuais.length === 1 && c.porQuais[0] === "codigo_variante") {
      return { tipo: "pendente", motivo: MOTIVO_SO_CODIGO_VARIANTE };
    }
    if (ident.variantes.includes("conflito")) return { tipo: "pendente", motivo: MOTIVO_CONFLITO_VARIANTE };
    return { tipo: "complementar", alvoId: c.id };
  }
  return { tipo: "criar" };
}

/**
 * Aplica uma decisão à entidade e devolve o PATCH completo (decisão + o que depende dela):
 * estado das variantes contra o item alvo, `varianteExiste`/`varianteTemFoto` e os campos DERIVADOS de compatibilidade
 * com a tela antiga (`estado`, `artigoAlvoId`, `fornecedorExistenteNome`). A tela chama isto a cada clique de decisão;
 * a análise chama com a decisão padrão. Escolher "Usar B" de um conflito = `{tipo:"complementar", alvoId:B}` (B tem de
 * estar em `itensCitados`).
 */
export function aplicarDecisao(ent: EntidadeAgregada, decisao: DecisaoEntidade): Partial<EntidadeAgregada> {
  const alvo: ItemCitado | undefined =
    decisao.tipo === "complementar" ? ent.itensCitados?.find((i) => i.id === decisao.alvoId) : undefined;

  const n = ent.variantes.length;
  let variantesEstado: EstadoVariante[] | undefined;
  let varianteExiste: boolean[] = new Array(n).fill(false);
  let varianteTemFoto: boolean[] = new Array(n).fill(false);
  let temNova = false;
  let completaFoto = false;

  if (alvo) {
    // por cor/apelido/código (só quando o item do cadastro traz variantes com identificadores)
    variantesEstado = alvo.variantes ? classificarVariantes(ent.variantes.map(varianteIdentDe), alvo.variantes) : undefined;
    const doBanco = new Map((alvo.varsBanco ?? []).map((b) => [b.sig, b]));
    varianteExiste = ent.variantes.map((v, i) => {
      const b = doBanco.get(assinaturaVariante(v));
      return !!b || variantesEstado?.[i] === "existe";
    });
    varianteTemFoto = ent.variantes.map((v) => !!doBanco.get(assinaturaVariante(v))?.temFoto);
    temNova = varianteExiste.some((x) => !x);
    completaFoto = ent.variantes.some((v, i) => varianteExiste[i] && doBanco.get(assinaturaVariante(v))?.temFoto === false);
  }

  let estado: EstadoEntidade = "novo";
  if (decisao.tipo === "pendente") estado = "conflito_fornecedor";
  else if (alvo) {
    estado = !temNova && (completaFoto || (alvo.temFotoItem === false && !!ent.fotoNome)) ? "so_foto" : "complementar";
  }

  // [compat tela antiga] alvo "sugerido" também na pendência (os botões Sim/Não da tela antiga usam artigoAlvoId)
  const sugerido =
    decisao.tipo === "pendente"
      ? ent.identificacao?.candidatos[0]?.id ?? ent.identificacao?.parecidos[0] ?? null
      : null;
  const artigoAlvoId = decisao.tipo === "complementar" ? decisao.alvoId : sugerido;
  const citadoSugerido = sugerido ? ent.itensCitados?.find((i) => i.id === sugerido) : undefined;

  return {
    decisao,
    estado,
    artigoAlvoId,
    fornecedorExistenteNome: (alvo ?? citadoSugerido)?.fornecedorNome ?? null,
    variantesEstado,
    varianteExiste,
    varianteTemFoto,
  };
}

export type ParaEnvio =
  | { enviar: true; decisao: DecisaoEntidade }
  | { enviar: false; motivo: string };

/**
 * O que o motor faz com a entidade na confirmação. Devolve a decisão EFETIVA (a que vira argumento da RPC) ou o
 * motivo de NÃO enviar (pular / pendência). Regras:
 *  - sem `decisao` (entidade que não passou pela identificação): deriva do `estado` antigo (complementar/so_foto com
 *    `artigoAlvoId` → complementar; senão criar);
 *  - [compat tela antiga] pendência resolvida pelos botões Sim/Não (`mesmoTecidoConfirmado`): Sim → complementar o
 *    `artigoAlvoId`; Não → criar_novo;
 *  - `criar_novo` onde o banco não permite nome igual (aviamento/insumo): se o nome colide com o de um item citado
 *    (mesmo fornecedor, no aviamento) vira pendência "renomeie na planilha"; sem colisão o nome já é diferente e
 *    segue como `criar`.
 */
export function decisaoParaEnvio(
  ent: EntidadeAgregada,
  desc: Pick<EntityImportDescriptor, "criarNovo" | "unicidadeNome" | "nomeCampo">,
): ParaEnvio {
  let d: DecisaoEntidade =
    ent.decisao ??
    ((ent.estado === "complementar" || ent.estado === "so_foto") && ent.artigoAlvoId
      ? { tipo: "complementar", alvoId: ent.artigoAlvoId }
      : { tipo: "criar" });

  if (d.tipo === "pendente") {
    if (ent.mesmoTecidoConfirmado === true && ent.artigoAlvoId) d = { tipo: "complementar", alvoId: ent.artigoAlvoId };
    else if (ent.mesmoTecidoConfirmado === false) d = { tipo: "criar_novo" };
  }

  if (d.tipo === "pular") return { enviar: false, motivo: MOTIVO_NAO_IMPORTAR };
  if (d.tipo === "pendente") return { enviar: false, motivo: `Pendência não resolvida: ${d.motivo}` };

  if (d.tipo === "criar_novo" && !desc.criarNovo) {
    const nome = normNomeImport(String(ent.cabecalho[desc.nomeCampo ?? "nome"] ?? ""));
    const forn = (ent.cabecalho.empresa_id as string | null | undefined) ?? null;
    const colide = (ent.itensCitados ?? []).some(
      (i) =>
        normNomeImport(i.nome) === nome &&
        (desc.unicidadeNome !== "nome_fornecedor" || (i.fornecedorId ?? null) === forn),
    );
    if (colide) return { enviar: false, motivo: `Pendência não resolvida: ${MOTIVO_RENOMEIE}` };
    d = { tipo: "criar" };
  }
  return { enviar: true, decisao: d };
}

/** Pendência aberta? (decisão pendente ainda não resolvida — nem pela tela nova nem pelos botões Sim/Não antigos). */
export function temPendenciaDeDecisao(ent: EntidadeAgregada): boolean {
  if (ent.decisao?.tipo !== "pendente") return false;
  return ent.mesmoTecidoConfirmado == null;
}

/**
 * Argumentos de decisão da RPC: `chaveAlvo` (ex.: `_artigo_alvo_id`) com o id do alvo quando complementa;
 * `_criar_novo: true` só quando a decisão é criar_novo e a RPC aceita. `sempreAlvo` mantém a chave com `null` (RPCs de
 * tecido/aviamento/insumo sempre mandaram) — produto/modelo só mandam a chave quando há alvo.
 */
export function argsDaDecisao(
  d: DecisaoEntidade,
  chaveAlvo: string,
  opts: { aceitaCriarNovo: boolean; sempreAlvo?: boolean },
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (d.tipo === "complementar") out[chaveAlvo] = d.alvoId;
  else if (opts.sempreAlvo) out[chaveAlvo] = null;
  if (d.tipo === "criar_novo" && opts.aceitaCriarNovo) out._criar_novo = true;
  return out;
}

/** Ação da RPC (`acao` do jsonb) + id do item, quando o servidor devolve. */
export function resultadoDaRpc(
  data: unknown,
  aceitas: readonly string[],
  chaveId: string,
): ResultadoRpc | void {
  const d = data as Record<string, unknown> | null;
  const acao = d?.acao as string | undefined;
  if (!acao || !aceitas.includes(acao)) return;
  const id = d?.[chaveId];
  const rec = d?.variantes_recusadas;
  const variantesRecusadas = Array.isArray(rec)
    ? (rec as { indice?: number; indiceLinha?: number; motivo?: string }[]).map((r) => ({
        indiceLinha: Number(r.indiceLinha ?? r.indice ?? 0),
        motivo: String(r.motivo ?? ""),
      }))
    : undefined;
  return {
    acao: acao as AcaoImport,
    ...(typeof id === "string" ? { alvoId: id } : {}),
    ...(variantesRecusadas && variantesRecusadas.length > 0 ? { variantesRecusadas } : {}),
  };
}

/**
 * Cabeçalho que vai à RPC (Produto e Modelo): sem baldes "_" (não são colunas) e SEM os campos que, vazios, não podem
 * apagar nem sobrescrever o item — NCM e "Tamanho em" (null não é mandado) e Keywords (vazia ou igual ao padrão da loja,
 * aparado: herda). O padrão da loja viaja no próprio cabeçalho como `_keywords_padrao`.
 */
export function cabecalhoParaRpc(cab: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(cab)) if (!k.startsWith("_")) out[k] = v;
  for (const k of ["ncm", "tamanho_tipo"]) if (out[k] == null || out[k] === "") delete out[k];
  const kw = String(out.keywords ?? "").trim();
  const padrao = String(cab._keywords_padrao ?? "").trim();
  if (!kw || kw === padrao) delete out.keywords;
  else out.keywords = kw;
  return out;
}

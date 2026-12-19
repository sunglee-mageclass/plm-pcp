// Textos e formatação da Auditoria global: título e resumo do grupo, nome da pessoa, aviso de linhas não mostradas, descrição e valores de cada campo.
// Lê os tipos de `leitor.ts` (nunca o formato cru do banco). Puro: sem React, sem Supabase.
import { TEXTO_VALOR_OCULTO, campoLabel, ehCampoOculto, valLegivel } from "@/lib/audit-legivel";
import type { GrupoAuditoria, LinhaAuditoria, OrigemAuditoria, PessoaAuditoria } from "@/lib/auditoria/leitor";
import { rotuloVerbo } from "@/lib/auditoria/verbos";

const SEPARADOR_DESCRICAO = " — ";
const NUMERO = new Intl.NumberFormat("pt-BR");

const plural = (n: number, um: string, varios: string) => `${NUMERO.format(n)} ${n === 1 ? um : varios}`;

/** Título do grupo: o texto do verbo ("Enviou para PCP"). Verbo desconhecido = "Outra ação". */
export function tituloDoGrupo(g: Pick<GrupoAuditoria, "verbo">): string {
  return rotuloVerbo(g.verbo);
}

/** "1 alteração" / "14 alterações" / "1.234 alterações". */
export function resumoDoGrupo(g: Pick<GrupoAuditoria, "qtd">): string {
  return plural(g.qtd, "alteração", "alterações");
}

export const TEXTO_PESSOA_DESCONHECIDA = "Pessoa não identificada";

/**
 * Quem fez. O banco já manda o texto pronto em `pessoa.nome` ("Maria", "Sistema (manutenção)"); sem nome, a origem decide:
 * sistema = "Sistema (motivo)" ou "Sistema (não identificado)"; qualquer outra coisa = "Pessoa não identificada". Nunca inventa uma pessoa.
 */
export function nomeDaPessoa(g: Pick<GrupoAuditoria, "pessoa" | "origem" | "motivo">): string {
  const nome = g.pessoa.nome?.trim();
  if (nome) return nome;
  if (g.origem === "sistema") {
    const motivo = g.motivo?.trim();
    return `Sistema (${motivo || "não identificado"})`;
  }
  return TEXTO_PESSOA_DESCONHECIDA;
}

/** O nome com a marca "(removida)" quando a pessoa já saiu do cadastro. */
export function rotuloPessoa(g: Pick<GrupoAuditoria, "pessoa" | "origem" | "motivo">): string {
  const nome = nomeDaPessoa(g);
  return g.pessoa.removida ? `${nome} (removida)` : nome;
}

export function rotuloOrigem(origem: OrigemAuditoria | string | null | undefined): string {
  if (origem === "pessoa") return "Pessoa";
  if (origem === "sistema") return "Sistema";
  return "Origem não identificada";
}

/**
 * Aviso de que o grupo tem mais alterações do que as mostradas (o banco manda até 500 linhas por grupo e 5.000 por página). `null` = mostra tudo.
 * Conta pelo número de linhas que CHEGOU e também pela marca `linhasTruncadas`: se a página cortou, o aviso aparece do mesmo jeito (sem número quando
 * a contagem do banco não passa das linhas mostradas, porque aí não dá para dizer "X de Y").
 */
export function avisoLinhasNaoMostradas(g: Pick<GrupoAuditoria, "qtd" | "linhas" | "linhasTruncadas">): string | null {
  const mostradas = g.linhas.length;
  if (g.qtd > mostradas) return `Mostrando ${NUMERO.format(mostradas)} de ${plural(g.qtd, "alteração", "alterações")}. Para ver as outras, refine o filtro.`;
  if (g.linhasTruncadas) return `Algumas alterações deste grupo não aparecem aqui (mostrando ${plural(mostradas, "alteração", "alterações")}). Para ver as outras, refine o filtro.`;
  return null;
}

/**
 * A descrição que o banco gravou, separada no PRIMEIRO " — ": o começo ("Editou Usuário") e o detalhe depois do travessão ("Trocou a senha de Maria").
 * O detalhe é guardado como veio (inclusive outros travessões): juntar `inicio + " — " + detalhe` devolve o texto original. Sem " — " = só o começo.
 */
export function partesDaDescricao(descricao: string | null | undefined): { inicio: string; detalhe: string | null } {
  const d = typeof descricao === "string" ? descricao : "";
  const i = d.indexOf(SEPARADOR_DESCRICAO);
  if (i < 0) return { inicio: d, detalhe: null };
  return { inicio: d.slice(0, i), detalhe: d.slice(i + SEPARADOR_DESCRICAO.length) };
}

export interface ParDaLinha {
  campo: string;
  /** nome do campo para a tela */
  rotulo: string;
  /** valor de antes em texto; `null` = a linha só traz um valor (nada "de") */
  de: string | null;
  /** valor de depois em texto */
  para: string;
  /** o banco escondeu o valor (sem permissão para ver custos): `de` e `para` já são o texto de aviso */
  oculto: boolean;
}

export interface ContextoDeValores {
  /** UUID → nome (RPC `audit_resolver_referencias`) */
  nomes: Record<string, string>;
  /** fuso da loja (`useStoreTimezone`) */
  fuso: string;
}

/**
 * Os campos de uma linha prontos para a tela: nome legível + valor de antes/depois em texto. Esconde os campos técnicos (`rev`, `*_at`…). O campo que o banco
 * escondeu sai com `oculto: true` e o texto "sem permissão para ver valores" nos dois lados — nunca "—", que diria "vazio".
 */
export function paresDaLinha(linha: Pick<LinhaAuditoria, "dados">, ctx: ContextoDeValores): ParDaLinha[] {
  const out: ParDaLinha[] = [];
  for (const [campo, dado] of Object.entries(linha.dados)) {
    if (ehCampoOculto(campo)) continue;
    const rotulo = campoLabel(campo);
    if (dado.tipo === "oculto") {
      out.push({ campo, rotulo, de: TEXTO_VALOR_OCULTO, para: TEXTO_VALOR_OCULTO, oculto: true });
    } else if (dado.tipo === "troca") {
      out.push({ campo, rotulo, de: valLegivel(campo, dado.de, ctx.nomes, ctx.fuso), para: valLegivel(campo, dado.para, ctx.nomes, ctx.fuso), oculto: false });
    } else {
      out.push({ campo, rotulo, de: null, para: valLegivel(campo, dado.valor, ctx.nomes, ctx.fuso), oculto: false });
    }
  }
  return out;
}

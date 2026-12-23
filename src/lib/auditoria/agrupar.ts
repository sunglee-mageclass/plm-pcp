// Textos e formatação da Auditoria global: título e resumo do grupo, nome da pessoa, aviso de linhas não mostradas, descrição e valores de cada campo.
// Lê os tipos de `leitor.ts` (nunca o formato cru do banco). Puro: sem React, sem Supabase.
import { TEXTO_VALOR_OCULTO, campoLabel, campoNaLinha, descricaoLegivel, ehCampoOculto, fmtDataHoraFuso, valLegivel } from "@/lib/audit-legivel";
import { rotuloArea } from "@/lib/auditoria/areas";
import { lerDado, type DadoAuditoria, type GrupoAuditoria, type LinhaAuditoria, type OrigemAuditoria, type PessoaAuditoria } from "@/lib/auditoria/leitor";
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
  // tabela do Mural escrita pelo banco ("Criou mural_adesivos") vira o nome que a pessoa entende ("Criou Adesivo do Mural"), e a frase fixa do Mural sem acento ganha o acento ("Aparência do Mural alterada")
  const d = typeof descricao === "string" ? descricaoLegivel(descricao) : "";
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

/** Formata o objeto `Filtros usados` gravado por `auditoria_registrar_exportacao` (§12.1) em português legível, sem virar "N item(s)". */
function formatarFiltrosExportacao(v: unknown, ctx: ContextoDeValores): string | null {
  if (v === null || typeof v !== "object" || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  const chaves = Object.keys(o);
  if (chaves.length === 0) return "Nenhum filtro";
  const partes: string[] = [];
  for (const [k, val] of Object.entries(o)) {
    if (k === "busca" && typeof val === "string") partes.push(`Busca: ${val}`);
    else if (k === "modelo_id" && typeof val === "string") partes.push(`Produto: ${ctx.nomes[val] ?? val}`);
    else if (k === "user_id" && typeof val === "string") partes.push(`Pessoa: ${val === "sistema" ? "Sistema (ações automáticas)" : (ctx.nomes[val] ?? val)}`);
    else if (k === "de" && typeof val === "string") partes.push(`De: ${fmtDataHoraFuso(val, ctx.fuso) || val}`);
    else if (k === "ate" && typeof val === "string") partes.push(`Até: ${fmtDataHoraFuso(val, ctx.fuso) || val}`);
    else if (k === "verbos" && Array.isArray(val)) partes.push(`Ação: ${val.map((x) => rotuloVerbo(String(x))).join(", ")}`);
    else if (k === "areas" && Array.isArray(val)) partes.push(`Área: ${val.map((x) => rotuloArea(String(x))).join(", ")}`);
    else if (k === "tenant_id" && typeof val === "string") partes.push(`Loja: ${ctx.nomes[val] ?? val}`);
    else if (k === "mostrar_sistema" && typeof val === "boolean") partes.push(`Mostrar automáticos: ${val ? "Sim" : "Não"}`);
    else if (val && typeof val === "object" && !Array.isArray(val) && (val as Record<string, unknown>).oculto === true) partes.push(`${k}: ${TEXTO_VALOR_OCULTO}`);
    else partes.push(`${k}: ${typeof val === "object" ? JSON.stringify(val) : String(val)}`);
  }
  return partes.join(" · ");
}

type Retrato = Record<string, unknown>;
const NAO_E_RETRATO = Symbol("nao-e-retrato");

/**
 * O lado "de" ou "para" de uma linha do Mural (pedido de troca, aparência) é um RETRATO: um objeto chato ("Coleção", "Subcoleção", "Lançamento" / "cor_fundo", "fonte_titulo"…), não um
 * valor só. Lado ausente ou `null` (primeira vez, ou nada a mostrar) conta como retrato vazio; qualquer outra coisa (texto, número, lista, valor escondido) não é retrato.
 */
function lerRetrato(dado: DadoAuditoria | undefined): Retrato | typeof NAO_E_RETRATO {
  if (dado === undefined) return {};
  if (dado.tipo !== "valor") return NAO_E_RETRATO;
  const v = dado.valor;
  if (v === null) return {};
  return typeof v === "object" && !Array.isArray(v) ? (v as Retrato) : NAO_E_RETRATO;
}

/**
 * Desdobra o "de" e o "para" em um campo por chave ("Lançamento": 1 → —), na união das chaves dos dois lados: o banco tira as chaves vazias do retrato (o "Sem lançamento" chega sem a
 * chave "Lançamento"), e o lado sem a chave sai "—". Devolve `null` quando a linha não tem esse desenho (então o "de" e o "para" seguem como campos comuns).
 */
function camposDoRetrato(dados: LinhaAuditoria["dados"]): [string, DadoAuditoria][] | null {
  if (!("de" in dados) && !("para" in dados)) return null;
  const de = lerRetrato(dados.de);
  const para = lerRetrato(dados.para);
  if (de === NAO_E_RETRATO || para === NAO_E_RETRATO) return null;
  const chaves = [...new Set([...Object.keys(de), ...Object.keys(para)])].filter((k) => !ehCampoOculto(k));
  if (chaves.length === 0) return null;
  return chaves.map((k): [string, DadoAuditoria] => [k, { tipo: "troca", de: de[k], para: para[k] }]);
}

/** Um campo da linha pronto para a tela (`null` = campo técnico, não aparece). */
function parDoCampo(campo: string, dado: DadoAuditoria, ctx: ContextoDeValores): ParDaLinha | null {
  if (ehCampoOculto(campo)) return null;
  const rotulo = campoLabel(campo);
  const ehFiltros = campo === "Filtros usados";
  if (dado.tipo === "oculto") return { campo, rotulo, de: TEXTO_VALOR_OCULTO, para: TEXTO_VALOR_OCULTO, oculto: true };
  if (dado.tipo === "troca") {
    const de = (ehFiltros ? formatarFiltrosExportacao(dado.de, ctx) : null) ?? valLegivel(campo, dado.de, ctx.nomes, ctx.fuso);
    const para = (ehFiltros ? formatarFiltrosExportacao(dado.para, ctx) : null) ?? valLegivel(campo, dado.para, ctx.nomes, ctx.fuso);
    return { campo, rotulo, de, para, oculto: false };
  }
  const para = (ehFiltros ? formatarFiltrosExportacao(dado.valor, ctx) : null) ?? valLegivel(campo, dado.valor, ctx.nomes, ctx.fuso);
  return { campo, rotulo, de: null, para, oculto: false };
}

/**
 * Os campos de uma linha prontos para a tela: nome legível + valor de antes/depois em texto. Esconde os campos técnicos (`rev`, `*_at`…). O campo que o banco
 * escondeu sai com `oculto: true` e o texto "sem permissão para ver valores" nos dois lados — nunca "—", que diria "vazio".
 * Linha do Mural com "de" e "para" em forma de retrato: um campo por chave no lugar do primeiro dos dois (`camposDoRetrato`); o resto da linha segue na ordem de sempre.
 */
export function paresDaLinha(linha: Pick<LinhaAuditoria, "dados">, ctx: ContextoDeValores): ParDaLinha[] {
  const retrato = camposDoRetrato(linha.dados);
  const chaves = Object.keys(linha.dados);
  const entradas: [string, DadoAuditoria][] = [];
  let retratoFeito = false;
  for (const e of Object.entries(linha.dados)) {
    if (retrato && (e[0] === "de" || e[0] === "para")) {
      if (!retratoFeito) entradas.push(...retrato);
      retratoFeito = true;
    } else entradas.push(e);
  }
  const out: ParDaLinha[] = [];
  for (const [campo, dado] of entradas) {
    const par = parDoCampo(campoNaLinha(campo, chaves), dado, ctx);
    if (par) out.push(par);
  }
  return out;
}

/**
 * O mesmo desdobramento do retrato (`camposDoRetrato`, o da Auditoria) para o HISTÓRICO DO PRODUTO do card, que recebe o `dados` cru de `historico_modelo` como pares `[campo, valor]`
 * (valor = `{de, para}` nas linhas de campo; solto nas linhas de ação). A troca de lançamento do Mural chega ali como `de` e `para` em forma de retrato: no lugar do primeiro dos dois
 * entra UM par `{de, para}` por chave ("Lançamento": 3 → 5, lado sem a chave = `undefined` = "—") e o segundo some; o resto da linha segue na ordem de sempre. Linha sem esse desenho (campo
 * comum, valor escondido, texto, lista) volta igual, na mesma ordem. Só desdobra e não decide sobre custo: quem mostra aplica a máscara a cada par, como já fazia.
 */
export function desdobrarRetratoDoHistorico<V>(campos: readonly (readonly [string, V])[]): [string, V | { de: unknown; para: unknown }][] {
  const dados: LinhaAuditoria["dados"] = {};
  for (const [campo, v] of campos) dados[campo] = lerDado(v);
  const retrato = camposDoRetrato(dados);
  // O Histórico lê campo a campo e o nome do campo vem só da chave: aqui, com a linha inteira à mão, o `mesma_pessoa` do "Confirmar" ganha o nome certo (`campoNaLinha`), como na Auditoria. Linha sem retrato volta igual, na mesma ordem.
  const chaves = campos.map(([campo]) => campo);
  if (!retrato) return campos.map(([campo, v]) => [campoNaLinha(campo, chaves), v]);
  const saida: [string, V | { de: unknown; para: unknown }][] = [];
  let retratoFeito = false;
  for (const [campo, v] of campos) {
    if (campo !== "de" && campo !== "para") saida.push([campoNaLinha(campo, chaves), v]);
    else if (!retratoFeito) {
      for (const [k, d] of retrato) saida.push([k, d.tipo === "troca" ? { de: d.de, para: d.para } : { de: undefined, para: undefined }]);
      retratoFeito = true;
    }
  }
  return saida;
}

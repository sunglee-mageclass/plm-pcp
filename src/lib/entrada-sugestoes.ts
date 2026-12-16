/**
 * OC Tecido › campo "Entrada" — lógica PURA (sem React, sem Supabase) das sugestões.
 *
 * O campo é um texto livre de uma linha. Enquanto se digita, o sistema SUGERE coleção, subcoleção, mês e ano; só o que a pessoa ESCOLHE na
 * lista vira dado (`EntradaDado.colecao_id/colecao/subcolecao/mes/ano`, gravado nas 6 colunas `entrada*` de `ocs_tecido` pelo Salvar);
 * palavra digitada à mão, mesmo igual a um nome da lista, fica só texto. Apagar do texto a palavra que veio da sugestão tira o dado
 * (`podarDado`) e o × do chip tira só o dado e deixa o texto (`tirarDado`). Desenho: docs/superpowers/specs/2026-12-16-oc-tecido-campo-entrada-design.md §3.4–3.5.
 *
 * Comparação "sem acento e sem caixa" = `normNomeImport` (src/lib/import/nome-norm.ts), o ESPELHO anti-drift do SQL `_import_nome_norm` — a mesma
 * função com que o servidor junta, em `opcoes_entrada_oc_tecido()`, a coleção do OTB e o texto livre dos cards e agrupa as subcoleções por nome.
 * Não há normalizador novo aqui. Posições (início/fim do trecho) são SEMPRE do texto ORIGINAL; a normalização só entra para comparar.
 */
import { normNomeImport } from "@/lib/import/nome-norm";
import { nomeMesPt } from "@/lib/meses-pt";
import { rotuloColecao } from "@/lib/colecao-rotulo";

// ---------------------------------------------------------------------------------------------------------------------------------------
// Tipos
// ---------------------------------------------------------------------------------------------------------------------------------------

/** Forma do JSON da RPC `opcoes_entrada_oc_tecido()` (loja ativa): coleções do OTB + texto livre dos cards, meses da loja por ordem, anos. */
export type OpcoesEntrada = {
  colecoes: { id: string | null; nome: string; subcolecoes: string[] }[];
  meses: { ordem: number; rotulo: string }[];
  anos: string[];
};

/** A Entrada no rascunho (UMA chave do `Draft`, para o merge colaborativo tratá-la como um campo só). Espelha as 6 colunas `entrada*`. */
export type EntradaDado = {
  texto: string;
  colecao_id: string | null;
  colecao: string | null;
  subcolecao: string | null;
  /** `meses.ordem` (1..12) — nunca o nome, que é rótulo editável da loja. */
  mes: number | null;
  ano: string | null;
};

/** Entrada vazia: texto `""`, resto `null`. A MESMA forma de `entradaDeOc` de uma OC sem Entrada (senão o "há mudanças" acende sozinho). */
export const ENTRADA_VAZIA: Readonly<EntradaDado> = Object.freeze({
  texto: "",
  colecao_id: null,
  colecao: null,
  subcolecao: null,
  mes: null,
  ano: null,
});

export type GrupoEntrada = "colecao" | "subcolecao" | "mes" | "ano";

/**
 * Uma linha da lista de sugestões. `rotulo` = o que a lista mostra (mês de loja numérica: "11 (Novembro)"); `escrever` = o que entra no texto
 * (o rótulo da loja); `valor` = o dado que a escolha grava (coleção: `{id, nome}`; subcoleção: `{nome}`; mês: `{ordem}`; ano: `{ano}`).
 */
export type Sugestao = {
  grupo: GrupoEntrada;
  rotulo: string;
  escrever: string;
  valor: { id?: string | null; nome?: string; ordem?: number; ano?: string };
};

/** O payload do `_oc` do `salvar_oc_tecido`: as 6 chaves SEMPRE presentes (`null` limpa; chave ausente = o servidor mantém). */
export type PayloadEntrada = {
  entrada: string | null;
  entrada_colecao_id: string | null;
  entrada_colecao: string | null;
  entrada_subcolecao: string | null;
  entrada_mes: number | null;
  entrada_ano: string | null;
};

// ---------------------------------------------------------------------------------------------------------------------------------------
// Texto: palavras, fronteiras e casamento (tudo sobre texto já normalizado)
// ---------------------------------------------------------------------------------------------------------------------------------------

/** "Palavra" = sequência de letra/dígito (+ marca combinante). `\b` do JS é só ASCII e não serve para "março"/"verão". */
const RE_PALAVRA = /[\p{L}\p{N}\p{M}]+/gu;
const RE_TERMINA_EM_PALAVRA = /[\p{L}\p{N}\p{M}]$/u;
const RE_COMECA_EM_PALAVRA = /^[\p{L}\p{N}\p{M}]/u;

const tem = (s: string | null | undefined): s is string => typeof s === "string" && s.trim() !== "";
const norm = (s: string): string => normNomeImport(s);

/** O rótulo do mês como a pessoa o vê: o da loja ("Novembro"); se a loja o escreve de outro jeito (numérico: "11"), com o nome em português ("11 (Novembro)"). */
function rotuloDoMes(m: { ordem: number; rotulo: string }, pt: string): string {
  return norm(pt) === norm(m.rotulo) ? m.rotulo : `${m.rotulo} (${pt})`;
}

function inicioDasPalavras(s: string): number[] {
  return Array.from(s.matchAll(RE_PALAVRA), (m) => m.index as number);
}

/** O termo digitado (`t`, já normalizado) é o começo do nome normalizado `c` OU o começo de alguma palavra dele ("27" acha "resort 27")? */
function casa(t: string, c: string): boolean {
  if (t === "" || c === "") return false;
  if (c.startsWith(t)) return true;
  for (const i of inicioDasPalavras(c)) if (c.startsWith(t, i)) return true;
  return false;
}

/** `valor` aparece em `texto` (ambos normalizados) como palavra INTEIRA — "r1" não está em "r10", "2027" não está em "20270"; nome de várias palavras vale por inteiro. */
function contemPalavraInteira(textoNorm: string, valorNorm: string): boolean {
  if (valorNorm === "") return false;
  const iniciaEmPalavra = RE_COMECA_EM_PALAVRA.test(valorNorm);
  const terminaEmPalavra = RE_TERMINA_EM_PALAVRA.test(valorNorm);
  let i = textoNorm.indexOf(valorNorm);
  while (i !== -1) {
    const okAntes = !iniciaEmPalavra || !RE_TERMINA_EM_PALAVRA.test(textoNorm.slice(0, i));
    const okDepois = !terminaEmPalavra || !RE_COMECA_EM_PALAVRA.test(textoNorm.slice(i + valorNorm.length));
    if (okAntes && okDepois) return true;
    i = textoNorm.indexOf(valorNorm, i + 1);
  }
  return false;
}

const limitaCursor = (texto: string, cursor: number): number =>
  Number.isFinite(cursor) ? Math.max(0, Math.min(texto.length, Math.trunc(cursor))) : texto.length;

/** O maior final (até 3 palavras) de `texto[0..cursor]` que casa com algum candidato JÁ normalizado; devolve também o termo normalizado (`t`). */
function trechoNormalizado(
  texto: string,
  cursor: number,
  candidatosNorm: readonly string[],
): { inicio: number; fim: number; termo: string; t: string } | null {
  const fim = limitaCursor(texto, cursor);
  const antes = texto.slice(0, fim);
  // cursor logo depois de espaço/pontuação (ou no começo): a palavra terminou — sem trecho. É também o estado depois de `aplicarSugestao`
  // (escreve o nome + espaço): a lista não reabre sozinha com o que acabou de ser escolhido.
  if (!RE_TERMINA_EM_PALAVRA.test(antes)) return null;
  const inicios = inicioDasPalavras(antes).slice(-3);
  // do mais longo (3 palavras) para o mais curto: vale o MAIOR final que casa
  for (const inicio of inicios) {
    const termo = antes.slice(inicio);
    const t = norm(termo);
    if (t !== "" && candidatosNorm.some((c) => casa(t, c))) return { inicio, fim, termo, t };
  }
  return null;
}

/**
 * O trecho que a pessoa está digitando: o MAIOR final do texto até o cursor (até 3 palavras, começando em início de palavra) que é o começo — sem
 * acento e sem caixa — de algum candidato OU do começo de qualquer palavra dele ("27" acha "Resort 27"). Vazio/nenhum casamento/cursor logo
 * depois de espaço = `null`. `termo` é o trecho como foi digitado (do texto original); `inicio`/`fim` são posições do texto original.
 */
export function trechoAtual(
  texto: string,
  cursor: number,
  candidatos: readonly string[],
): { inicio: number; fim: number; termo: string } | null {
  const r = trechoNormalizado(texto, cursor, candidatos.map(norm));
  return r && { inicio: r.inicio, fim: r.fim, termo: r.termo };
}

// ---------------------------------------------------------------------------------------------------------------------------------------
// Sugestões
// ---------------------------------------------------------------------------------------------------------------------------------------

type Candidato = { sug: Sugestao; normas: string[] };

/** A coleção das opções a que o dado se refere: pelo `colecao_id`; sem id (texto livre) — ou id que sumiu das opções — pelo nome normalizado. */
function colecaoDasOpcoes(opcoes: OpcoesEntrada, dado: EntradaDado): OpcoesEntrada["colecoes"][number] | undefined {
  const colecoes = opcoes.colecoes ?? [];
  if (dado.colecao_id != null) {
    const porId = colecoes.find((c) => c.id === dado.colecao_id);
    if (porId) return porId;
  }
  if (tem(dado.colecao)) {
    const n = norm(dado.colecao);
    return colecoes.find((c) => norm(c.nome) === n);
  }
  return undefined;
}

function montarCandidatos(opcoes: OpcoesEntrada, dado: EntradaDado): Candidato[] {
  const out: Candidato[] = [];
  const add = (sug: Sugestao, textos: string[]) => out.push({ sug, normas: textos.map(norm) });
  // 1) Coleção — as do OTB e as de texto livre (o servidor já juntou por nome sem acento/caixa)
  for (const c of opcoes.colecoes ?? []) {
    if (!tem(c.nome)) continue;
    add({ grupo: "colecao", rotulo: c.nome, escrever: c.nome, valor: { id: c.id, nome: c.nome } }, [c.nome]);
  }
  // 2) Subcoleção — SÓ as da coleção já escolhida (nada antes dela)
  for (const nome of colecaoDasOpcoes(opcoes, dado)?.subcolecoes ?? []) {
    if (!tem(nome)) continue;
    add({ grupo: "subcolecao", rotulo: nome, escrever: nome, valor: { nome } }, [nome]);
  }
  // 3) Mês — casa pelo rótulo da loja E pelo nome em português da ordem; escreve o rótulo da loja
  for (const m of [...(opcoes.meses ?? [])].sort((a, b) => a.ordem - b.ordem)) {
    const pt = nomeMesPt(m.ordem);
    if (pt === null || !tem(m.rotulo)) continue; // ordem fora de 1..12 não pode virar dado (CHECK da coluna)
    add({ grupo: "mes", rotulo: rotuloDoMes(m, pt), escrever: m.rotulo, valor: { ordem: m.ordem } }, [m.rotulo, pt]);
  }
  // 4) Ano
  for (const ano of opcoes.anos ?? []) {
    if (!tem(ano)) continue;
    add({ grupo: "ano", rotulo: ano, escrever: ano, valor: { ano } }, [ano]);
  }
  return out;
}

/**
 * As sugestões para o que está sendo digitado, na ordem Coleção · Subcoleção · Mês · Ano (até `limite`, no total). O trecho é calculado UMA vez
 * sobre a união de todos os candidatos (o maior final do texto que casa com qualquer um) e cada grupo é filtrado pelo MESMO termo. Subcoleção
 * só da coleção de `dado` (por `colecao_id`, senão pelo nome normalizado); mês casa pelo rótulo da loja E pelo nome em português da ordem.
 */
export function sugestoes(
  texto: string,
  cursor: number,
  opcoes: OpcoesEntrada | null | undefined,
  dado: EntradaDado,
  limite = 8,
): Sugestao[] {
  if (!opcoes || limite <= 0) return [];
  const candidatos = montarCandidatos(opcoes, dado);
  const trecho = trechoNormalizado(texto, cursor, candidatos.flatMap((c) => c.normas));
  if (!trecho) return [];
  return candidatos
    .filter((c) => c.normas.some((n) => casa(trecho.t, n)))
    .map((c) => c.sug)
    .slice(0, limite);
}

/** A sugestão aponta para a MESMA coleção que o dado já tem (por id, senão por nome normalizado)? */
function mesmaColecao(dado: EntradaDado, valor: Sugestao["valor"]): boolean {
  if (valor.id != null && valor.id === dado.colecao_id) return true;
  return tem(dado.colecao) && tem(valor.nome) && norm(dado.colecao) === norm(valor.nome);
}

/**
 * Escolheu uma sugestão: troca o trecho digitado por `escrever + " "`, grava o dado do tipo escolhido e devolve o texto, o cursor (logo depois do
 * espaço) e o dado novo (com o mesmo `texto`). A última escolha de cada tipo vale; coleção NOVA (diferente da atual) limpa a subcoleção — escolher
 * de novo a mesma coleção a mantém. O trecho trocado é o mesmo que a lista usou: o maior final que casa com a própria sugestão.
 */
export function aplicarSugestao(
  texto: string,
  cursor: number,
  s: Sugestao,
  dado: EntradaDado,
): { texto: string; cursor: number; dado: EntradaDado } {
  const pos = limitaCursor(texto, cursor);
  const textos = [s.escrever, s.rotulo];
  if (s.grupo === "mes") {
    const pt = nomeMesPt(s.valor.ordem);
    if (pt) textos.push(pt);
  }
  const trecho = trechoNormalizado(texto, pos, textos.map(norm));
  // texto mudou desde a lista (não há trecho): escreve no cursor, separando da palavra que vem antes
  const inicio = trecho ? trecho.inicio : pos;
  const separador = !trecho && RE_TERMINA_EM_PALAVRA.test(texto.slice(0, pos)) ? " " : "";
  const escrito = `${separador}${s.escrever} `;
  const novoTexto = texto.slice(0, inicio) + escrito + texto.slice(pos);
  const novoCursor = inicio + escrito.length;

  let novo: EntradaDado = { ...dado, texto: novoTexto };
  switch (s.grupo) {
    case "colecao":
      novo = {
        ...novo,
        colecao_id: s.valor.id ?? null,
        colecao: s.valor.nome ?? s.escrever,
        subcolecao: mesmaColecao(dado, s.valor) ? dado.subcolecao : null,
      };
      break;
    case "subcolecao":
      novo = { ...novo, subcolecao: s.valor.nome ?? s.escrever };
      break;
    case "mes":
      novo = { ...novo, mes: s.valor.ordem ?? dado.mes };
      break;
    case "ano":
      novo = { ...novo, ano: s.valor.ano ?? s.escrever };
      break;
  }
  return { texto: novoTexto, cursor: novoCursor, dado: novo };
}

// ---------------------------------------------------------------------------------------------------------------------------------------
// Apagar a palavra tira o dado · chips · ×
// ---------------------------------------------------------------------------------------------------------------------------------------

/**
 * Chame a cada mudança do texto. Para cada dado escolhido, o texto ainda contém o valor ESCRITO (o nome guardado, não o atual do OTB) como palavra
 * inteira, sem acento/caixa? Senão o dado sai. Sem coleção não há subcoleção. O mês confere o rótulo da loja DAQUELA ordem (vem de `opcoes`): sem
 * `opcoes` (ainda carregando/erro) ou sem rótulo para a ordem, não há como conferir e o mês fica; mês fora de 1..12 nunca passa. Só TIRA dado —
 * nunca cria (dado só nasce de `aplicarSugestao`). Devolve o mesmo objeto quando nada mudou.
 */
export function podarDado(dado: EntradaDado, opcoes: OpcoesEntrada | null | undefined): EntradaDado {
  const texto = norm(dado.texto ?? "");
  const escrito = (valor: string | null) => tem(valor) && contemPalavraInteira(texto, norm(valor));

  const colecaoFica = escrito(dado.colecao);
  const colecao = colecaoFica ? dado.colecao : null;
  const colecao_id = colecaoFica ? dado.colecao_id : null;
  const subcolecao = colecaoFica && escrito(dado.subcolecao) ? dado.subcolecao : null;
  const ano = escrito(dado.ano) ? dado.ano : null;

  let mes = dado.mes;
  if (mes != null) {
    if (!Number.isInteger(mes) || mes < 1 || mes > 12) mes = null;
    else if (opcoes) {
      const rotulo = (opcoes.meses ?? []).find((m) => m.ordem === mes)?.rotulo;
      if (tem(rotulo) && !escrito(rotulo)) mes = null;
    }
  }

  if (colecao === dado.colecao && colecao_id === dado.colecao_id && subcolecao === dado.subcolecao && ano === dado.ano && mes === dado.mes) return dado;
  return { ...dado, colecao_id, colecao, subcolecao, mes, ano };
}

/**
 * Os chips de confirmação (o que vai virar filtro), sempre na ordem Coleção · Subcoleção · Mês · Ano. Coleção: nome ATUAL do OTB pelo `colecao_id`
 * quando as opções o têm (renomear no OTB acompanha), senão o texto guardado. Mês: rótulo da loja daquela ordem, senão o nome em português.
 */
export function chipsEntrada(
  dado: EntradaDado,
  opcoes: OpcoesEntrada | null | undefined,
): { grupo: GrupoEntrada; rotulo: string }[] {
  const chips: { grupo: GrupoEntrada; rotulo: string }[] = [];
  const nomeAtual = dado.colecao_id != null ? (opcoes?.colecoes ?? []).find((c) => c.id === dado.colecao_id)?.nome : undefined;
  const colecao = tem(nomeAtual) ? nomeAtual : dado.colecao;
  if (tem(colecao)) chips.push({ grupo: "colecao", rotulo: `Coleção: ${colecao}` });
  if (tem(dado.subcolecao)) chips.push({ grupo: "subcolecao", rotulo: `Subcoleção: ${dado.subcolecao}` });
  if (dado.mes != null) {
    const daLoja = (opcoes?.meses ?? []).find((m) => m.ordem === dado.mes)?.rotulo;
    const mes = tem(daLoja) ? daLoja : nomeMesPt(dado.mes);
    if (tem(mes)) chips.push({ grupo: "mes", rotulo: `Mês: ${mes}` });
  }
  if (tem(dado.ano)) chips.push({ grupo: "ano", rotulo: `Ano: ${dado.ano}` });
  return chips;
}

/** O × do chip: tira SÓ aquele dado e deixa o texto (a coleção leva a subcoleção junto). */
export function tirarDado(dado: EntradaDado, grupo: GrupoEntrada): EntradaDado {
  switch (grupo) {
    case "colecao":
      return { ...dado, colecao_id: null, colecao: null, subcolecao: null };
    case "subcolecao":
      return { ...dado, subcolecao: null };
    case "mes":
      return { ...dado, mes: null };
    case "ano":
      return { ...dado, ano: null };
  }
}

// ---------------------------------------------------------------------------------------------------------------------------------------
// Payload do Salvar · rascunho a partir da OC · resumo do banner
// ---------------------------------------------------------------------------------------------------------------------------------------

const aparado = (s: string | null | undefined): string | null => (typeof s === "string" && s.trim() !== "" ? s.trim() : null);

/** As 6 chaves do `_oc` (SEMPRE as 6: `null` limpa a coluna; chave ausente faria o servidor MANTER). Textos aparados, `""`/só espaços → `null`. */
export function payloadEntrada(dado: EntradaDado): PayloadEntrada {
  return {
    entrada: aparado(dado.texto),
    entrada_colecao_id: aparado(dado.colecao_id),
    entrada_colecao: aparado(dado.colecao),
    entrada_subcolecao: aparado(dado.subcolecao),
    entrada_mes: dado.mes ?? null,
    entrada_ano: aparado(dado.ano),
  };
}

/**
 * O `EntradaDado` de uma OC carregada (colunas `entrada*`). NULL do banco → `""`/`null`, EXATAMENTE a forma de `ENTRADA_VAZIA` (`igual()` do merge
 * trata null≈undefined mas `""` ≠ null: com `texto: null` o "há mudanças" acenderia sozinho). Objeto novo a cada chamada.
 */
export function entradaDeOc(oc: Record<string, unknown>): EntradaDado {
  const texto = (v: unknown): string | null => (typeof v === "string" && v.trim() !== "" ? v : null);
  const n = oc.entrada_mes;
  const ordem = typeof n === "number" ? n : typeof n === "string" && n.trim() !== "" ? Number(n) : NaN;
  const ano = oc.entrada_ano;
  return {
    texto: typeof oc.entrada === "string" ? oc.entrada : "",
    colecao_id: texto(oc.entrada_colecao_id),
    colecao: texto(oc.entrada_colecao),
    subcolecao: texto(oc.entrada_subcolecao),
    mes: Number.isInteger(ordem) && ordem >= 1 && ordem <= 12 ? ordem : null,
    ano: typeof ano === "number" ? String(ano) : texto(ano),
  };
}

/** O valor da Entrada no banner de conflito (`ColabBanner.resumir`): o TEXTO truncado em 48 (como o `resumoValor` do banner); vazio = "—". */
export function resumoEntrada(v: unknown): string {
  const texto =
    typeof v === "string" ? v : v != null && typeof v === "object" && typeof (v as { texto?: unknown }).texto === "string" ? (v as { texto: string }).texto : "";
  const s = texto.trim();
  if (s === "") return "—";
  return s.length > 48 ? s.slice(0, 48) + "…" : s;
}

// ---------------------------------------------------------------------------------------------------------------------------------------
// Lista de OCs (filtros) · impressão da OC
// ---------------------------------------------------------------------------------------------------------------------------------------

/**
 * Embed PostgREST da coleção escolhida na Entrada (`ocs_tecido.entrada_colecao_id` → `colecoes.nome`, da mesma loja pelo RLS), com o alias
 * `entrada_col`: dá o nome ATUAL do OTB (renomear a coleção acompanha). Entra no `select` da lista das 2 abas, junto das colunas `entrada*`.
 */
export const EMBED_ENTRADA_COLECAO = "entrada_col:colecoes!entrada_colecao_id(nome)";

type OcComEntrada = { entrada_colecao?: string | null; entrada_col?: unknown; entrada_subcolecao?: string | null };

/**
 * A coleção da Entrada de uma OC carregada da lista: o nome ATUAL da coleção do OTB (embed `entrada_col`), senão o texto guardado
 * (`entrada_colecao`, com trim); vazio = `null`. É a MESMA regra do rótulo da coleção de um card (`rotuloColecao`).
 */
export function rotuloEntradaColecao(oc: OcComEntrada | null | undefined): string | null {
  const c = oc?.entrada_col as { nome?: string | null } | { nome?: string | null }[] | null | undefined;
  const nome = Array.isArray(c) ? c[0]?.nome : c?.nome;
  return rotuloColecao({ colecao: oc?.entrada_colecao, colecaoNome: nome });
}

/**
 * Filtros Coleção/Subcoleção da lista de OCs (no cliente — mês e ano filtram no servidor). Compara por `normNomeImport` (sem acento/caixa, espaços
 * juntados) e pelo NOME inteiro: a coleção pelo rótulo atual (`rotuloEntradaColecao`), a subcoleção pelo texto guardado. Vários nomes no mesmo
 * filtro = OU; coleção E subcoleção = E; lista vazia = não filtra (devolve a própria lista). OC sem o dado some assim que o filtro está ativo.
 */
export function filtrarOcsPorEntrada<T extends OcComEntrada>(ocs: T[], f: { colecoes: string[]; subcolecoes: string[] }): T[] {
  const conjunto = (nomes: readonly string[]) => new Set(nomes.map(norm).filter((n) => n !== ""));
  const colecoes = conjunto(f.colecoes);
  const subcolecoes = conjunto(f.subcolecoes);
  if (colecoes.size === 0 && subcolecoes.size === 0) return ocs;
  return ocs.filter((oc) => {
    if (colecoes.size > 0 && !colecoes.has(norm(rotuloEntradaColecao(oc) ?? ""))) return false;
    if (subcolecoes.size > 0 && !subcolecoes.has(norm(oc.entrada_subcolecao ?? ""))) return false;
    return true;
  });
}

/** Opção de um filtro da lista (o formato `{ id, nome }` do `FilterButton`). */
export type OpcaoFiltroEntrada = { id: string; nome: string };

const ORDEM_NOMES = new Intl.Collator("pt-BR", { numeric: true, sensitivity: "base" });

/** Nomes distintos (sem acento/caixa; vale o 1º escrito), em ordem alfabética ("Semana 2" antes de "Semana 10"); `id` = o próprio nome (o filtro compara por nome). */
function opcoesPorNome(nomes: Iterable<string>): OpcaoFiltroEntrada[] {
  const vistos = new Set<string>();
  const out: OpcaoFiltroEntrada[] = [];
  for (const bruto of nomes) {
    const nome = tem(bruto) ? bruto.trim() : "";
    const n = norm(nome);
    if (n === "" || vistos.has(n)) continue;
    vistos.add(n);
    out.push({ id: nome, nome });
  }
  return out.sort((a, b) => ORDEM_NOMES.compare(a.nome, b.nome));
}

/**
 * As opções dos 4 filtros da lista de OCs a partir das opções do servidor. Coleção: as do OTB e as de texto livre, sem repetir nome. Subcoleção
 * (R10): TODAS as subcoleções de todas as coleções, distintas por nome — não depende do filtro de coleção. Mês: `id = String(ordem)` (identidade
 * do mês; o nome é rótulo da loja), na ordem do ano. Ano: na ordem do servidor. Sem `opcoes` (carregando/erro) = 4 listas vazias.
 */
export function opcoesFiltroEntrada(opcoes: OpcoesEntrada | null | undefined): {
  colecoes: OpcaoFiltroEntrada[];
  subcolecoes: OpcaoFiltroEntrada[];
  meses: OpcaoFiltroEntrada[];
  anos: OpcaoFiltroEntrada[];
} {
  if (!opcoes) return { colecoes: [], subcolecoes: [], meses: [], anos: [] };
  const colecoes = opcoes.colecoes ?? [];
  const meses: OpcaoFiltroEntrada[] = [];
  for (const m of [...(opcoes.meses ?? [])].sort((a, b) => a.ordem - b.ordem)) {
    const pt = nomeMesPt(m.ordem);
    if (pt === null || !tem(m.rotulo)) continue; // ordem fora de 1..12 não existe como dado (CHECK da coluna)
    meses.push({ id: String(m.ordem), nome: rotuloDoMes(m, pt) });
  }
  return {
    colecoes: opcoesPorNome(colecoes.map((c) => c.nome)),
    subcolecoes: opcoesPorNome(colecoes.flatMap((c) => c.subcolecoes ?? [])),
    meses,
    anos: (opcoes.anos ?? []).filter((a) => tem(a)).map((a) => a.trim()).filter((a, i, l) => l.indexOf(a) === i).map((a) => ({ id: a, nome: a })),
  };
}

/**
 * Os blocos de observação do documento impresso da OC (`OcDocModelo.observacoes`): a Entrada (texto aparado) ANTES de "Observações de entrega".
 * Entrada vazia = o bloco nem entra (e o `OcDocumentoPrint` já pula `texto` vazio das observações). Os 2 montadores da OC de Tecido (a lista e o
 * Sheet) usam esta função.
 */
export function blocosObservacoesOc(
  entradaTexto: string | null | undefined,
  observacoesEntrega: string | null | undefined,
): { titulo: string; texto: string | null | undefined }[] {
  const entrada = aparado(entradaTexto);
  return [...(entrada != null ? [{ titulo: "Entrada", texto: entrada }] : []), { titulo: "Observações de entrega", texto: observacoesEntrega }];
}

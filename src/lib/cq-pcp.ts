// CQ do PCP ("Medidas da Peça") — regra PURA da tela: sem React, sem Supabase, sem I/O (Deploy F, Tarefa 9).
// Plano: docs/superpowers/plans/2026-12-28-cq-pcp.md · Spec: docs/superpowers/specs/2026-12-28-cq-pcp-design.md.
//
// O SERVIDOR é a autoridade (`_salvar_cq_pcp_core`, migration 20261231999900): o que está aqui só impede o navegador de mandar o que ele recusaria
// e diz a mesma coisa que ele (limites de cm, rótulo repetido, chave da linha manual, o que é acessório). Cada regra cita de onde vem.
// Quem usa: a lista (Tarefa 13: `entraNoCqPcp`, `filtrar`, `agrupar`) e o Sheet "Medidas da Peça" (Tarefa 14: o resto).
import { semAcento } from "@/lib/busca";
import { RecusaEsperadaError } from "@/lib/categoria-card-produto";
import { cqLiberado } from "@/lib/cq-status";
import { ehGrupoAcessorio } from "@/lib/produto-acabado";
import { parseTamanho } from "@/lib/tamanho";
import { rotuloDoTamanho, tipoEfetivo } from "@/lib/tamanho-exibicao";

/** As 5 linhas padrão de uma peça que NÃO é acessório, nesta ordem. Chave e rótulo são os do servidor (o rótulo canônico é regravado por ele). */
export const CQ_PCP_LINHAS_PADRAO = [
  { chave: "ombro_a_ombro", rotulo: "OMBRO A OMBRO" },
  { chave: "busto", rotulo: "BUSTO" },
  { chave: "cintura", rotulo: "CINTURA" },
  { chave: "quadril", rotulo: "QUADRIL" },
  { chave: "comprimento_total", rotulo: "COMPRIMENTO TOTAL" },
] as const;
/** A única coluna de tamanho do acessório (grade única). */
export const CQ_PCP_TAM_UN = "UN";
/** Título do grupo dos itens sem tecido: o PP sem Tecido 1 e o PA/PI sem categoria de tecido nem material de aviamento (decisão do dono, Debugger S6: sem o "— Comprado", que só valia para PA/PI). */
export const CQ_PCP_SEM_TECIDO = "Sem tecido";
/** Decisão do dono: Confirmar sem NENHUMA medida é RECUSADO (o servidor recusa com `cq_pcp_sem_medida`; a tela desabilita o botão). */
export const CQ_PCP_CONFIRMAR_SEM_MEDIDA: "permitido" | "recusado" = "recusado";

/** `tam` = a chave CHEIA do tamanho como está na grade ("34|PPP"), ou "UN"; `cm` = 0 a 9999, até 2 casas. */
export type CqPcpMedida = { tam: string; cm: number };
export type CqPcpLinha = { chave: string; rotulo: string; manual: boolean; medidas: CqPcpMedida[] };
export type CqPcpStatus = "pendente" | "confirmado";
export type CqPcpRegistro = {
  id: string;
  modelo_id: string;
  status: CqPcpStatus;
  linhas: CqPcpLinha[];
  rev: number;
  confirmado_em: string | null;
  confirmado_por_nome: string | null;
  reaberto_em: string | null;
  reaberto_por_nome: string | null;
};
export type CqPcpConfig = { cq_pcp_pp: boolean; cq_pcp_pa: boolean; cq_pcp_pi: boolean; cq_pcp_acessorios: boolean };
/** Uma linha da lista PCP › CQ. `grupoNome` = o nome do GRUPO da CATEGORIA PRINCIPAL do produto (`categoria_principal_id → categorias_produto →
 *  grupos_produto.nome`): é por ele que se decide "acessório" (mesma regra do servidor); produto sem categoria principal = `null` = roupa.
 *  Quem monta o item (Tarefa 13) preenche. `lancamento` = `modelos.semana`; `colecao` = o rótulo já resolvido (`rotuloColecaoDoModelo`). */
export type CqPcpItem = {
  modeloId: string;
  ref: string | null;
  versao: number | null;
  nome: string;
  origem: string | null;
  colecao: string | null;
  subcolecao: string | null;
  lancamento: string | null;
  categoria: string | null;
  subcategoria: string | null;
  grupoNome: string | null;
  tecido: string | null;
  status: CqPcpStatus;
  registro: CqPcpRegistro | null;
};
export type CqPcpAgrupamento = "status" | "tecido" | "status_tecido" | "lista";
export type CqPcpFiltros = {
  busca: string;
  colecao: string[];
  subcolecao: string[];
  lancamento: string[];
  categoria: string[];
  subcategoria: string[];
};

// ── Espaço em branco: o MESMO conjunto do servidor (`c_esp` em `_salvar_cq_pcp_core`) ──────────────────────────────────────────────
// ASCII ([[:space:]]: espaço, tab, LF, VT, FF, CR) + NEL, NBSP, Ogham, U+2000–U+200A, separadores de linha/parágrafo, U+202F, U+205F, U+3000.
// NÃO usar `\s` nem `.trim()` do JS: eles incluem U+FEFF e não incluem U+0085, o contrário do servidor — a comparação de rótulo repetido ia divergir.
const ESPACO = "[\\t\\n\\v\\f\\r \\u0085\\u00a0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000]";
const RE_PONTAS = new RegExp(`^${ESPACO}+|${ESPACO}+$`, "g");
const RE_MEIO = new RegExp(`${ESPACO}+`, "g");

/** Tira o espaço das pontas (critério do servidor). */
const aparar = (s: string | null | undefined): string => (s ?? "").replace(RE_PONTAS, "");
/** Forma de COMPARAR rótulos (= `v_rotulo_cmp` do servidor): aparado, cada trecho de espaço vira um espaço, minúsculo. Acento continua contando. */
const rotuloParaComparar = (s: string | null | undefined): string => aparar(s).replace(RE_MEIO, " ").toLowerCase();
/** Medida só existe com cm numérico finito. `0` é medida (igual ao servidor); vazio/NaN/null não. */
const temCm = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

const ROTULO_MAX = 120; // `char_length(rotulo) > 120` no servidor
const CHAVE_MAX = 80; // ^[a-z0-9][a-z0-9_-]{0,79}$
const SLUG_MAX = 70; // "m-" + slug + até "-999" cabe nos 80 da chave

/** interno → pp (Produção Própria), revenda → pa (Produto Acabado), importado → pi. Origem ausente ou desconhecida = pp (o padrão do cadastro). */
export function familiaDaOrigem(origem: string | null | undefined): "pp" | "pa" | "pi" {
  const o = (origem ?? "").trim().toLowerCase();
  if (o === "revenda") return "pa";
  if (o === "importado") return "pi";
  return "pp";
}

const INTERRUPTOR_DA_FAMILIA = { pp: "cq_pcp_pp", pa: "cq_pcp_pa", pi: "cq_pcp_pi" } as const;

/** O produto aparece na lista PCP › CQ? Só depois do recebimento confirmado na Expedição (`cqLiberado`, o gate único) E com o interruptor da família ligado
 *  (PP/PA/PI). Acessório (grupo da categoria principal — ver `CqPcpItem.grupoNome`) exige TAMBÉM `cq_pcp_acessorios`, que de fábrica é false.
 *  `cad` chega como a LISTA do embed `cad(...)` de `modelos` (1 CAD por modelo, por trigger) ou já como o objeto: as duas formas valem. */
export function entraNoCqPcp(m: { origem: string | null; grupoNome: string | null; cad: unknown }, cfg: CqPcpConfig): boolean {
  const cad = Array.isArray(m.cad) ? m.cad[0] : m.cad;
  if (!cqLiberado(cad as Parameters<typeof cqLiberado>[0])) return false;
  if (!cfg[INTERRUPTOR_DA_FAMILIA[familiaDaOrigem(m.origem)]]) return false;
  if (ehGrupoAcessorio(m.grupoNome) && !cfg.cq_pcp_acessorios) return false;
  return true;
}

/** Texto da célula → cm. Vazio = `null` (sem medida); 0 a 9999 com no máximo 2 casas (limites do servidor). O resto = "invalido" (`abc`, `-1`, `10000`, `12,345`, `1.234.5`, `1e3`).
 *  Valida o TEXTO antes de converter: `Number("")` seria 0 e `Number("1e3")` seria 1000.
 *  Aceita "." OU "," como decimal e o ponto de milhar da forma brasileira (pedido do dono na prévia, 29/dez), sem ambiguidade:
 *   • COM vírgula: ela é a decimal (1 ou 2 dígitos depois dela) e os pontos antes dela são milhar, em grupos de 3 ("1.234,5" = 1234,5; "1234,5" também vale);
 *   • SEM vírgula: um único ponto + 1 ou 2 dígitos é decimal ("92.5" = 92,5); ponto + exatamente 3 dígitos é milhar ("1.234" = 1234, "9.999" = 9999); "1.234.5" e "12,345" são inválidos.
 *  O milhar não começa em 0 ("0.123" é inválido: não há 123 com zero na frente). Regra SÓ da ficha do CQ do PCP: `parseNumeroBR` (Importar) trata "1.234" sem vírgula como 1,234 e `NumberInput` não tem milhar. */
const CM_INTEIRO_COM_MILHAR = String.raw`(?:\d+|[1-9]\d{0,2}(?:\.\d{3})+)`;
const CM_COM_VIRGULA = new RegExp(String.raw`^(${CM_INTEIRO_COM_MILHAR}),(\d{1,2})$`);
const CM_SO_PONTO_DECIMAL = /^(\d+)\.(\d{1,2})$/;
const CM_SO_MILHAR = /^[1-9]\d{0,2}(?:\.\d{3})+$/;
export function parseCm(texto: string): number | null | "invalido" {
  const t = (texto ?? "").trim();
  if (t === "") return null;
  let normal: string;
  const c = CM_COM_VIRGULA.exec(t);
  const d = CM_SO_PONTO_DECIMAL.exec(t);
  if (c) normal = `${c[1].replace(/\./g, "")}.${c[2]}`;
  else if (d) normal = `${d[1]}.${d[2]}`;
  else if (CM_SO_MILHAR.test(t) || /^\d+$/.test(t)) normal = t.replace(/\./g, "");
  else return "invalido";
  const n = Number(normal);
  return Number.isFinite(n) && n <= 9999 ? n : "invalido";
}

/** As linhas de uma peça sem registro: as 5 padrão (manual false, sem medida); acessório não tem as 5 padrão. Objetos novos a cada chamada. */
export function linhasIniciais(acessorio: boolean): CqPcpLinha[] {
  if (acessorio) return [];
  return CQ_PCP_LINHAS_PADRAO.map((l) => ({ chave: l.chave, rotulo: l.rotulo, manual: false, medidas: [] }));
}

/** Slug da chave: sem acento, minúsculo, o que não é letra/número vira "-" (sem "-" nas pontas). Vazio = "linha". */
function slugDoRotulo(rotulo: string): string {
  const s = rotulo
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, SLUG_MAX)
    .replace(/-+$/g, "");
  return s === "" ? "linha" : s;
}

/** Linha manual nova ("+ Adicionar linha"). Chave "m-<slug>", única entre as `existentes` (sufixo -2, -3… quando só a chave repete) e dentro da regra
 *  ^[a-z0-9][a-z0-9_-]{0,79}$; nunca é a de uma das 5 padrão (essas não começam com "m-").
 *  O rótulo é aparado e NÃO pode repetir o de nenhuma linha existente (padrão ou manual), comparado como o servidor compara (`cq_pcp_rotulo_repetido`):
 *  sem maiúscula, espaço de qualquer tipo aparado e juntado, acento conta. Lança `RecusaEsperadaError` (um `Error`) em português quando o nome é vazio, longo ou repetido.
 *  No acessório as 5 padrão não estão em `existentes`, então "Busto" é livre lá (o servidor também só compara com o que está no pacote).
 *  A recusa é `RecusaEsperadaError` (texto final em português; `mensagemErro` o entrega como está, sem barulho no console). */
export function novaLinhaManual(rotulo: string, existentes: CqPcpLinha[]): CqPcpLinha {
  const nome = aparar(rotulo);
  if (nome === "") throw new RecusaEsperadaError("Digite o nome da linha.");
  if (Array.from(nome).length > ROTULO_MAX) throw new RecusaEsperadaError(`O nome da linha pode ter no máximo ${ROTULO_MAX} caracteres.`);
  const cmp = rotuloParaComparar(nome);
  if (existentes.some((l) => rotuloParaComparar(l.rotulo) === cmp)) throw new RecusaEsperadaError("Já existe uma linha com esse nome.");

  const usadas = new Set(existentes.map((l) => l.chave));
  const base = `m-${slugDoRotulo(nome)}`;
  let chave = base;
  for (let n = 2; usadas.has(chave); n++) chave = `${base}-${n}`;
  if (chave.length > CHAVE_MAX) throw new RecusaEsperadaError("O nome da linha é longo demais para gerar a chave.");
  return { chave, rotulo: nome, manual: true, medidas: [] };
}

/** As colunas (tamanhos) do Sheet. A base é "UN" no acessório, ou os tamanhos recebidos na ordem recebida nos demais (chaves cheias; quem chama passa as colunas da Grade Real,
 *  `colunasDaGradeReal`: a grade da loja no "Tamanho em" do produto + todo tamanho com peça, mesmo o que a grade da loja não tem mais — decisão do dono, 29/dez); MAIS cada tamanho que já tem medida salva e não está na base (trocaram o "Tamanho em" ou a grade da
 *  loja; ou o produto mudou de grupo e virou acessório): medida gravada nunca some da tela (decisão do coordenador), e o próximo Salvar não a apaga
 *  (`paraRpc` não filtra por tamanho). Os extras entram depois, na ordem em que aparecem nas linhas. */
export function colunasDoSheet(visiveis: string[], linhas: CqPcpLinha[], acessorio: boolean): string[] {
  const colunas = acessorio ? [CQ_PCP_TAM_UN] : Array.from(new Set(visiveis));
  const vistas = new Set(colunas);
  for (const l of linhas) {
    for (const m of l.medidas) {
      if (temCm(m.cm) && !vistas.has(m.tam)) {
        vistas.add(m.tam);
        colunas.push(m.tam);
      }
    }
  }
  return colunas;
}

/** O que vai para `salvar_cq_pcp` (`_linhas`): por linha SÓ chave, rótulo (aparado como o servidor), manual e medidas; por medida SÓ tam e cm (o servidor
 *  recusa chave de sobra). Medida sem cm sai (célula vazia não é gravada); linha sem medida fica; tamanho fora da grade visível fica. Não mexe na entrada. */
export function paraRpc(linhas: CqPcpLinha[]): CqPcpLinha[] {
  return linhas.map((l) => ({
    chave: l.chave,
    rotulo: aparar(l.rotulo),
    manual: l.manual === true,
    medidas: l.medidas.filter((m) => temCm(m.cm)).map((m) => ({ tam: m.tam, cm: m.cm })),
  }));
}

// ── O estado do Sheet (Tarefa 14) ────────────────────────────────────────────────────────────────────────────────────────────────────
/** Os limites do servidor (`_salvar_cq_pcp_core`), para avisar ANTES do Salvar: até 80 linhas; até 40 medidas por linha; `tam` até 40 caracteres; rótulo até 120. */
export const CQ_PCP_LIMITES = { linhas: 80, medidasPorLinha: 40, tam: 40, rotulo: ROTULO_MAX } as const;

/** As linhas do estado do Sheet: em peça que NÃO é acessório, SEMPRE as 5 padrão primeiro (na ordem; as que o registro não tem entram vazias; as que ele tem
 *  mantêm as medidas e o rótulo volta ao canônico), depois as demais na ordem guardada. Sem isso `novaLinhaManual` não enxerga "Busto" e o servidor recusa só no
 *  Salvar. Acessório: as linhas guardadas como estão (até as padrão de quando o produto era roupa — medida gravada nunca some da tela). Objetos novos; não mexe na entrada. */
export function comLinhasPadrao(linhas: CqPcpLinha[], acessorio: boolean): CqPcpLinha[] {
  const copia = (l: CqPcpLinha): CqPcpLinha => ({ chave: l.chave, rotulo: l.rotulo, manual: l.manual === true, medidas: l.medidas.map((m) => ({ tam: m.tam, cm: m.cm })) });
  if (acessorio) return linhas.map(copia);
  const padraoGuardadas = new Map<string, CqPcpLinha>();
  for (const l of linhas) if (!l.manual && CQ_PCP_LINHAS_PADRAO.some((p) => p.chave === l.chave)) padraoGuardadas.set(l.chave, l);
  const padrao = CQ_PCP_LINHAS_PADRAO.map((p) => {
    const g = padraoGuardadas.get(p.chave);
    return { chave: p.chave, rotulo: p.rotulo, manual: false, medidas: g ? g.medidas.map((m) => ({ tam: m.tam, cm: m.cm })) : [] };
  });
  return [...padrao, ...linhas.filter((l) => !padraoGuardadas.has(l.chave) || l.manual).map(copia)];
}

/** As chaves das linhas cujo nome o servidor recusa com `cq_pcp_rotulo_repetido`: linha MANUAL com o nome de uma das 5 padrão (só em peça comum; no acessório o nome
 *  de uma padrão é livre) ou com o mesmo nome de OUTRA manual (as duas entram). Compara como o servidor (`rotuloParaComparar`). Serve para destacar a linha na tela. */
export function chavesComRotuloRepetido(linhas: CqPcpLinha[], acessorio: boolean): Set<string> {
  const padrao = new Set(CQ_PCP_LINHAS_PADRAO.map((p) => rotuloParaComparar(p.rotulo)));
  const manuais = linhas.filter((l) => l.manual === true);
  const contagem = new Map<string, number>();
  for (const l of manuais) {
    const k = rotuloParaComparar(l.rotulo);
    contagem.set(k, (contagem.get(k) ?? 0) + 1);
  }
  const repetidas = new Set<string>();
  for (const l of manuais) {
    const k = rotuloParaComparar(l.rotulo);
    if ((!acessorio && padrao.has(k)) || (contagem.get(k) ?? 0) > 1) repetidas.add(l.chave);
  }
  return repetidas;
}

/** Os avisos de limite do servidor para o que vai no Salvar (já como `paraRpc` mandaria: só células com valor). Lista de frases em português, uma por problema;
 *  vazia = pode mandar. O servidor continua sendo a autoridade — isto só impede o navegador de mandar o que ele recusaria. */
export function limitesDoEnvio(linhas: CqPcpLinha[]): string[] {
  const avisos: string[] = [];
  if (linhas.length > CQ_PCP_LIMITES.linhas) avisos.push(`Um CQ pode ter no máximo ${CQ_PCP_LIMITES.linhas} linhas (há ${linhas.length}). Remova algumas.`);
  const tamLongos = new Set<string>();
  for (const l of linhas) {
    const nome = aparar(l.rotulo);
    if (nome === "") avisos.push("Dê um nome a toda linha que você adicionou.");
    else if (Array.from(nome).length > CQ_PCP_LIMITES.rotulo) avisos.push(`O nome da linha "${nome.slice(0, 20)}…" passa de ${CQ_PCP_LIMITES.rotulo} caracteres.`);
    const medidas = l.medidas.filter((m) => temCm(m.cm));
    if (medidas.length > CQ_PCP_LIMITES.medidasPorLinha) avisos.push(`A linha "${nome}" tem medidas em ${medidas.length} tamanhos; o máximo é ${CQ_PCP_LIMITES.medidasPorLinha}.`);
    for (const m of medidas) if (Array.from(aparar(m.tam)).length > CQ_PCP_LIMITES.tam) tamLongos.add(m.tam);
  }
  for (const t of tamLongos) avisos.push(`O tamanho "${t.slice(0, 20)}…" tem mais de ${CQ_PCP_LIMITES.tam} caracteres.`);
  return Array.from(new Set(avisos));
}

// ── Proporção legível ───────────────────────────────────────────────────────────────────────────────────────────────────────────────
// Ordem das letras quando a grade da loja não vem junto (o jsonb devolve as chaves por tamanho e bytes, não na ordem da grade).
const ESCADA_LETRAS = ["XXXS", "XXS", "XS", "PPP", "PP", "P", "S", "M", "L", "G", "GG", "XL", "XG", "XXL", "XGG", "XXXL", "EXG"];
const posicaoDaLetra = (letra: string | null): number => {
  const i = letra == null ? -1 : ESCADA_LETRAS.indexOf(letra.toUpperCase());
  return i < 0 ? ESCADA_LETRAS.length : i;
};

/** Ordem natural de duas chaves de tamanho: lado numérico crescente primeiro; depois só-letra pela escada PPP…GG (desconhecida por último, A–Z). */
function compararTamanho(a: string, b: string): number {
  const la = parseTamanho(a);
  const lb = parseTamanho(b);
  const na = la.numero != null ? Number(la.numero) : null;
  const nb = lb.numero != null ? Number(lb.numero) : null;
  if (na != null && nb != null && na !== nb) return na - nb;
  if (na != null && nb == null) return -1;
  if (na == null && nb != null) return 1;
  const d = posicaoDaLetra(la.letra) - posicaoDaLetra(lb.letra);
  if (d !== 0) return d;
  const t = (la.letra ?? "").localeCompare(lb.letra ?? "", "pt-BR", { numeric: true, sensitivity: "base" });
  if (t !== 0) return t;
  return a < b ? -1 : a > b ? 1 : 0;
}

function pesoDe(v: unknown): number {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : Number.NaN;
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : 0;
}

/** A proporção do card para o cabeçalho do Sheet: acessório = "UN"; senão "P:1 · M:2 · G:1" no lado do `tamanho_tipo` do produto (número ou letra;
 *  vazio/desconhecido = letra). Fica de fora o peso 0/negativo/que não é número; sem nenhum peso (ou sem proporção) = "—".
 *  Ordem: a da grade, se vier `ordem` (as chaves cheias da loja); o que não está nela vem depois, em ordem de tamanho. Sem `ordem`, só a ordem de tamanho
 *  — chave só-letra desconhecida da escada PPP…GG não tem ordem certa sem a grade da loja. Dois rótulos iguais aparecem uma vez. */
export function proporcaoLegivel(proporcoes: unknown, tamanhoTipo: string | null, acessorio: boolean, ordem?: readonly string[]): string {
  if (acessorio) return CQ_PCP_TAM_UN;
  if (!proporcoes || typeof proporcoes !== "object" || Array.isArray(proporcoes)) return "—";
  const tipo = tipoEfetivo(tamanhoTipo);
  const idx = new Map<string, number>();
  (ordem ?? []).forEach((t, i) => {
    if (!idx.has(t)) idx.set(t, i);
  });
  const itens = Object.entries(proporcoes as Record<string, unknown>)
    .map(([chave, v]) => ({ chave, peso: pesoDe(v) }))
    .filter((x) => x.peso > 0)
    .sort((a, b) => {
      const ia = idx.get(a.chave);
      const ib = idx.get(b.chave);
      if (ia != null && ib != null) return ia - ib;
      if (ia != null) return -1;
      if (ib != null) return 1;
      return compararTamanho(a.chave, b.chave);
    });
  const vistos = new Set<string>();
  const partes: string[] = [];
  for (const x of itens) {
    const rotulo = rotuloDoTamanho(x.chave, tipo);
    if (vistos.has(rotulo)) continue;
    vistos.add(rotulo);
    partes.push(`${rotulo}:${x.peso}`);
  }
  return partes.length ? partes.join(" · ") : "—";
}

/** O peso de cada COLUNA da Grade Real, pela chave cheia ("36|P"), para a linha "Proporção" da tabela: o mesmo peso de `proporcaoLegivel` (`pesoDe`: número > 0, texto numérico vale, 2 casas).
 *  Coluna sem peso não entra no mapa (a tela mostra "—"); chave da proporção que não é coluna fica de fora; `proporcoes` nulo, array ou que não é objeto = `{}`. Só chave PRÓPRIA do objeto conta. */
export function proporcaoPorColuna(proporcoes: unknown, colunas: readonly string[]): Record<string, number> {
  if (!proporcoes || typeof proporcoes !== "object" || Array.isArray(proporcoes)) return {};
  const mapa = proporcoes as Record<string, unknown>;
  const pesos: [string, number][] = [];
  for (const coluna of new Set(colunas)) {
    if (!Object.prototype.hasOwnProperty.call(mapa, coluna)) continue;
    const peso = pesoDe(mapa[coluna]);
    if (peso > 0) pesos.push([coluna, peso]);
  }
  return Object.fromEntries(pesos);
}

/** Há pelo menos uma medida em alguma linha? `cm = 0` conta (igual ao servidor); célula vazia não. */
export function temAlgumaMedida(linhas: CqPcpLinha[]): boolean {
  return linhas.some((l) => l.medidas.some((m) => temCm(m.cm)));
}

/** O botão Confirmar pode ficar habilitado? Com a regra do dono ("recusado", o padrão) só com pelo menos uma medida; "permitido" confirma sempre. */
export function podeConfirmar(linhas: CqPcpLinha[], regra: "permitido" | "recusado" = CQ_PCP_CONFIRMAR_SEM_MEDIDA): boolean {
  return regra === "permitido" || temAlgumaMedida(linhas);
}

// ── Lista: agrupar e filtrar ────────────────────────────────────────────────────────────────────────────────────────────────────────
const COLLATOR = new Intl.Collator("pt-BR", { sensitivity: "base", numeric: true });
const tecidoDoItem = (i: CqPcpItem): string => {
  const t = (i.tecido ?? "").trim();
  return t === "" ? CQ_PCP_SEM_TECIDO : t;
};

/** Agrupa por tecido: A–Z (sem ligar para caixa nem acento), o grupo "Sem tecido" por último; o item mantém a ordem de entrada. */
function porTecido(itens: CqPcpItem[], prefixo: string): { titulo: string; itens: CqPcpItem[] }[] {
  const mapa = new Map<string, CqPcpItem[]>();
  for (const i of itens) {
    const k = tecidoDoItem(i);
    const lista = mapa.get(k);
    if (lista) lista.push(i);
    else mapa.set(k, [i]);
  }
  return [...mapa.entries()]
    .sort(([a], [b]) => {
      const sa = a === CQ_PCP_SEM_TECIDO;
      const sb = b === CQ_PCP_SEM_TECIDO;
      if (sa !== sb) return sa ? 1 : -1;
      return COLLATOR.compare(a, b) || (a < b ? -1 : a > b ? 1 : 0);
    })
    .map(([k, lista]) => ({ titulo: `${prefixo}${k}`, itens: lista }));
}

/** Os grupos da lista. "status" = Pendente, Confirmado; "tecido" = um por tecido; "status_tecido" = "Pendente · <tecido>" (todos) e depois
 *  "Confirmado · <tecido>"; "lista" = 1 grupo sem título (`""`). Grupo vazio não existe (lista vazia = nenhum grupo). Dentro do grupo, a ordem de entrada.
 *  Modo desconhecido (vindo de preferência salva) = como "lista", nunca `undefined`. */
export function agrupar(itens: CqPcpItem[], modo: CqPcpAgrupamento): { titulo: string; itens: CqPcpItem[] }[] {
  const pendentes = itens.filter((i) => i.status !== "confirmado");
  const confirmados = itens.filter((i) => i.status === "confirmado");
  switch (modo) {
    case "status":
      return [
        { titulo: "Pendente", itens: pendentes },
        { titulo: "Confirmado", itens: confirmados },
      ].filter((g) => g.itens.length > 0);
    case "tecido":
      return porTecido(itens, "");
    case "status_tecido":
      return [...porTecido(pendentes, "Pendente · "), ...porTecido(confirmados, "Confirmado · ")];
    case "lista":
    default:
      // "lista" e o modo que não existe (preferência salva velha ou estragada, valor de URL): a tela não quebra — tudo num grupo só, sem título.
      return itens.length > 0 ? [{ titulo: "", itens: [...itens] }] : [];
  }
}

/** A busca acha por REF ou por nome (pedaço do texto, sem acento e sem caixa). Cada filtro de lista é OU dentro dele e E entre os filtros; lista vazia
 *  não filtra; item com o campo vazio (null ou "") fica fora quando o filtro daquele campo tem valor. Devolve uma lista nova, na ordem de entrada. */
export function filtrar(itens: CqPcpItem[], f: CqPcpFiltros): CqPcpItem[] {
  const termo = semAcento(f.busca.trim());
  const passa = (lista: string[], valor: string | null): boolean => lista.length === 0 || (valor != null && valor !== "" && lista.includes(valor));
  return itens.filter((i) => {
    if (termo !== "" && !semAcento(i.ref ?? "").includes(termo) && !semAcento(i.nome).includes(termo)) return false;
    return (
      passa(f.colecao, i.colecao) &&
      passa(f.subcolecao, i.subcolecao) &&
      passa(f.lancamento, i.lancamento) &&
      passa(f.categoria, i.categoria) &&
      passa(f.subcategoria, i.subcategoria)
    );
  });
}

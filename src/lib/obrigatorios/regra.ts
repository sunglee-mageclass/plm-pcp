/**
 * CAMPOS OBRIGATÓRIOS EM 2 NÍVEIS (Deploy E, item a) — a RÉGUA, o VEREDITO e a leitura da config no cliente. ESPELHO PURO do banco.
 *
 * ⚠️ `exigidosNaPosicao` ≡ `_obrig_exigidos`, `colunasEfetivas` ≡ `_obrig_colunas_efetivas`, `veredito` ≡ `_obrig_veredito`, `lerObrigConfig` ≡ `_obrig_cfg`, `obrigAtivoNaTela` ≡ `_obrig_ativo`
 * (migration 20261231994000; a 998600 põe o MATERIALIZED na CTE; a 999500 põe o ponto de partida `inicio` por kanban). A fixture `tests/fixtures/obrigatorios-casos.json` (listas `regua` e `veredito`) roda dos
 * dois lados: tests/integration/obrig-regua.test.ts (SQL) e tests/unit/obrigatorios-regra.test.ts (aqui). Ao mudar um lado, mude o outro.
 *
 * O que é "cumprido": só `=== true` (o SQL compara com `'true'::jsonb`; valor solto, texto "true" ou número não conta).
 * Zero React, zero Supabase. Nunca lança: forma inválida da config = vazio (nada exigido), o lado seguro.
 */
import { normKey } from "../kanban-auto";
import { ehOrigemComprada } from "../origem";
import { OBRIG_CAMPOS, OBRIG_NA_COMPRADO, condicoesDaUnidade } from "./catalogo";

export type Fluxo = "proprio" | "comprado";

/**
 * A config dos 2 níveis, já lida e limpa.
 *  - `permitidos`: o nível 1 (o que a loja PODE exigir), só chaves do catálogo, na ordem dele.
 *  - `colunas`: o nível 2 — por fluxo, `{ condição: coluna escolhida }` (a coluna como foi gravada; quem usa normaliza, como o banco).
 *  - `inicio`: o ponto de partida padrão de cada kanban (Config da Loja, botão "Exigir campos obrigatórios a partir daqui"; migration 999500) — a coluna que vale para o campo
 *    SEM coluna própria; `null` = o kanban não tem ponto de partida. Quem monta um `ObrigConfig` à mão e não conhece o `inicio` pode omiti-lo: a leitura trata ausente como `null`.
 *  - `exigeEnvio`: o liga/desliga "Exigir também ao enviar" (padrão do banco = ligado).
 */
export type ObrigConfig = { permitidos: string[]; colunas: Record<Fluxo, Record<string, string>>; inicio: Record<Fluxo, string | null>; exigeEnvio: boolean };

const CHAVES_DO_CATALOGO: readonly string[] = OBRIG_CAMPOS.map((c) => c.key);
const POSICAO_NO_CATALOGO: ReadonlyMap<string, number> = new Map(CHAVES_DO_CATALOGO.map((k, i) => [k, i]));
const NA_COMPRADO: ReadonlySet<string> = new Set(OBRIG_NA_COMPRADO);

const ehObjeto = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const temPropria = (o: object, k: string): boolean => Object.prototype.hasOwnProperty.call(o, k);

/** Posição (a 1ª) de cada coluna do fluxo — ≡ `array_position`. */
function posicoesDoFluxo(ordemColunas: readonly string[]): Map<string, number> {
  const m = new Map<string, number>();
  ordemColunas.forEach((c, i) => {
    if (!m.has(c)) m.set(c, i);
  });
  return m;
}

/** O nível 1 vindo do banco: uma lista de textos, ou a linha `{ campos: [...] }` da tabela. Só as chaves do catálogo, na ordem dele. */
function lerPermitidos(permitidos: unknown): string[] {
  const lista = Array.isArray(permitidos) ? permitidos : ehObjeto(permitidos) && Array.isArray(permitidos.campos) ? permitidos.campos : [];
  const vistos = new Set<string>(lista.filter((x): x is string => typeof x === "string"));
  return CHAVES_DO_CATALOGO.filter((k) => vistos.has(k));
}

/** Um nível do mapa: só chave do catálogo com coluna texto não vazia (≡ `_obrig_cfg`). Lê SÓ pelas chaves do catálogo: nome de protótipo nunca entra. */
function lerNivel(raw: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!ehObjeto(raw)) return out;
  for (const k of CHAVES_DO_CATALOGO) {
    if (!temPropria(raw, k)) continue;
    const v = raw[k];
    if (typeof v === "string" && v.trim() !== "") out[k] = v;
  }
  return out;
}

/**
 * O `inicio` dentro de `obrig_colunas` (≡ `_obrig_cfg` -> 'inicio'): por fluxo, a coluna como foi gravada, só texto não vazio. Chave estranha, valor não-texto, vazio/espaço e `null` = sem ponto de partida (o banco
 * recusa isso na gravação, mas a coluna aceita UPDATE direto: ler nunca lança).
 */
function lerInicio(raw: unknown): Record<Fluxo, string | null> {
  const o = ehObjeto(raw) ? raw : {};
  const um = (f: Fluxo): string | null => (temPropria(o, f) && typeof o[f] === "string" && (o[f] as string).trim() !== "" ? (o[f] as string) : null);
  return { proprio: um("proprio"), comprado: um("comprado") };
}

/** O ponto de partida de um fluxo; config montada à mão sem `inicio` (testes, telas antigas) = nenhum. */
export const inicioDoFluxo = (cfg: Pick<ObrigConfig, "inicio">, fluxo: Fluxo): string | null => cfg.inicio?.[fluxo] ?? null;

/** ≡ `_obrig_cfg`. `tenantConfig` = a linha de `tenant_config` (usa `obrig_colunas` e `obrig_exige_envio`); `permitidos` = `tenant_config_obrig_permitidos.campos`. Forma inválida = vazio, nunca lança. */
export function lerObrigConfig(tenantConfig: unknown, permitidos: unknown): ObrigConfig {
  const tc = ehObjeto(tenantConfig) ? tenantConfig : {};
  const oc = ehObjeto(tc.obrig_colunas) ? tc.obrig_colunas : {};
  return {
    permitidos: lerPermitidos(permitidos),
    colunas: { proprio: lerNivel(oc.proprio), comprado: lerNivel(oc.comprado) },
    inicio: lerInicio(oc.inicio),
    exigeEnvio: typeof tc.obrig_exige_envio === "boolean" ? tc.obrig_exige_envio : true,
  };
}

/** `modelos.origem` → o fluxo do card: revenda e importado = comprado; o resto = próprio (≡ `coalesce(origem,'interno') IN ('revenda','importado')`). */
export function fluxoDaOrigem(origem: string | null | undefined): Fluxo {
  return ehOrigemComprada(origem) ? "comprado" : "proprio";
}

/**
 * ≡ `_obrig_colunas_efetivas`: `{ condição: coluna }` só das condições permitidas, com a coluna do campo (a PRÓPRIA, senão o `inicio` do fluxo; normalizada) que ESTÁ no fluxo do card; no fluxo comprado,
 * sem as "não se aplica". A coluna própria VENCE o `inicio`, inclusive quando está fora do fluxo: própria órfã = chave ausente, NUNCA cai para o `inicio` (C7). `inicio` fora do fluxo = nada exigido por ele.
 * `ordemColunas` = as chaves das colunas do fluxo do card, na ordem.
 */
export function colunasEfetivas(cfg: ObrigConfig, fluxo: Fluxo, ordemColunas: string[]): Record<string, string> {
  const pos = posicoesDoFluxo(ordemColunas);
  const permitidas = new Set(cfg.permitidos);
  const nivel = cfg.colunas[fluxo] ?? {};
  const inicio = inicioDoFluxo(cfg, fluxo);
  const out: Record<string, string> = {};
  for (const k of CHAVES_DO_CATALOGO) {
    if (!permitidas.has(k)) continue;
    const escolhida = temPropria(nivel, k) ? nivel[k] : inicio;
    if (escolhida === null || escolhida === undefined) continue;
    if (fluxo === "comprado" && NA_COMPRADO.has(k)) continue;
    const col = normKey(escolhida);
    if (pos.has(col)) out[k] = col;
  }
  return out;
}

/**
 * ≡ `_obrig_ativo` (999500): a loja PODE exigir alguma coisa? Há algum campo permitido E (coluna própria em algum fluxo, OU `inicio` do próprio, OU `inicio` do comprado num campo que se aplica ao comprado).
 * Serve para a tela decidir se vale ler os cards (prévia do Enviar para PCP, do Editar em massa); NUNCA para decidir o veredito (quem julga é o banco). Lista de campos vazia = falso, com ou sem `inicio`.
 * ⚠️ Só vale com a config PRONTA (`useObrigConfig`: `pronto && !erro`): carregando ou com erro `cfg` vem vazia e isto devolve `false`, que NÃO é "a loja não exige".
 */
export function obrigAtivoNaTela(cfg: ObrigConfig): boolean {
  const proprio = cfg.colunas?.proprio ?? {};
  const comprado = cfg.colunas?.comprado ?? {};
  const inicioProprio = inicioDoFluxo(cfg, "proprio") !== null;
  const inicioComprado = inicioDoFluxo(cfg, "comprado") !== null;
  return (cfg.permitidos ?? []).some((k) => temPropria(proprio, k) || temPropria(comprado, k) || inicioProprio || (inicioComprado && !NA_COMPRADO.has(k)));
}

/**
 * ≡ `_obrig_exigidos`: o que é exigido de um card parado em `statusGate`, na ordem do catálogo. Sem etapa, Reprovado ou etapa fora do fluxo = nada exigido.
 * ⚠️ `statusGate` é a POSIÇÃO DE ANTES do card (`posicaoParaObrig`; nos botões de envio, `posicaoEnvioParaObrig`) — nunca uma posição tirada de `statusParaGate` sem o teto.
 */
export function exigidosNaPosicao(cfg: ObrigConfig, fluxo: Fluxo, ordemColunas: string[], statusGate: string | null | undefined): string[] {
  const st = normKey(statusGate);
  if (st === "" || st === "reprovado") return [];
  const pos = posicoesDoFluxo(ordemColunas);
  const posCard = pos.get(st);
  if (posCard === undefined) return [];
  const cols = colunasEfetivas(cfg, fluxo, ordemColunas);
  return CHAVES_DO_CATALOGO.filter((k) => temPropria(cols, k) && posCard >= (pos.get(cols[k]) as number));
}

/** As condições "não se aplica" no fluxo comprado — a mesma lista do catálogo (≡ `_obrig_na_comprado()`). */
export { OBRIG_NA_COMPRADO };

/**
 * As permitidas e aplicáveis cuja coluna escolhida SUMIU do fluxo (C7): a exigência vale zero até alguém escolher outra coluna. Na ordem do catálogo.
 * Não entram: a condição que a loja não permite (a coluna fica guardada, desligada) e, no fluxo comprado, a "não se aplica" (nunca vale lá).
 */
export function colunasOrfas(cfg: ObrigConfig, fluxo: Fluxo, ordemColunas: string[]): string[] {
  const pos = posicoesDoFluxo(ordemColunas);
  const permitidas = new Set(cfg.permitidos);
  const nivel = cfg.colunas[fluxo] ?? {};
  return CHAVES_DO_CATALOGO.filter((k) => {
    if (!permitidas.has(k) || !temPropria(nivel, k)) return false;
    if (fluxo === "comprado" && NA_COMPRADO.has(k)) return false;
    return !pos.has(normKey(nivel[k]));
  });
}

/**
 * ≡ `_obrig_veredito`: a lista dos campos exigidos que ficam vazios e RECUSAM a gravação (na ordem do catálogo; chave fora do catálogo vai depois, em ordem alfabética);
 * `[]` = pode salvar.
 *  1. nenhum exigido vazio depois da gravação → passa;
 *  2. nada de dado do produto mudou (`unidades` vazio) → passa;
 *  3. (só com `regra3`) toda unidade mudada pertence a alguma condição EXIGIDA e já CUMPRIDA depois → passa (preencher/corrigir um obrigatório grava mesmo com outro vazio);
 *  4. senão recusa, com todos os exigidos vazios. Unidade desconhecida ou de "outra mudança" não pertence a nenhuma condição.
 * `regra3 = false` é a trava dura da gravação direta (Lista tipo Excel): o passo 3 não existe.
 */
export function veredito(exigidos: string[], depois: Record<string, boolean>, unidades: string[], regra3: boolean): string[] {
  const dep: Record<string, unknown> = ehObjeto(depois) ? depois : {};
  const exig = new Set((exigidos ?? []).filter((k): k is string => typeof k === "string"));
  const ordem = (k: string): number => POSICAO_NO_CATALOGO.get(k) ?? Number.POSITIVE_INFINITY;
  const vazios = [...exig]
    .filter((k) => !(temPropria(dep, k) && dep[k] === true))
    .sort((a, b) => ordem(a) - ordem(b) || (a < b ? -1 : a > b ? 1 : 0));
  if (vazios.length === 0) return [];
  if (!unidades || unidades.length === 0) return [];
  if (regra3) {
    const tudoPertence = unidades.every((u) => condicoesDaUnidade(u).some((c) => exig.has(c) && temPropria(dep, c) && dep[c] === true));
    if (tudoPertence) return [];
  }
  return vazios;
}

/**
 * As faltas do ENVIO à Explosão/PCP (≡ `_obrig_faltas_envio`): os exigidos da posição do ENVIO (`posicaoEnvioParaObrig`) que o card ainda NÃO cumpre (só `=== true` cumpre), na ordem recebida.
 * `[]` com o liga/desliga "Exigir também ao enviar" desligado. Fonte única: a tela (aviso do Enviar/Reenviar e "Para enviar, falta") e o anti-drift contra o banco usam esta conta.
 */
export function faltasDoEnvio(cfg: ObrigConfig, exigidos: string[], cond: Record<string, boolean>): string[] {
  if (!cfg.exigeEnvio) return [];
  const c: Record<string, unknown> = ehObjeto(cond) ? cond : {};
  return (exigidos ?? []).filter((k) => !(temPropria(c, k) && c[k] === true));
}

/**
 * Fonte ÚNICA da matemática da GRADE (a "conta única" da frente E1, desenho 5.1 + delta da SOBRA, §13) — régua bidirecional do dono (ago/2026) + a regra do
 * Plan. Tecido × Planejamento (dez/2026).
 *
 * DUAS contas, cada uma com seu espelho no banco (supabase/migrations/20261231130000_e1_grade_regra.sql + 20261231175000_e1_sobra_regra.sql), caso a caso pelas
 * fixtures tests/fixtures/grade-sobra-casos.ts (a conta nova) e tests/fixtures/grade-unica-casos.ts (o maior resto). Mexeu na regra = mexe nos DOIS lados e na fixture:
 *
 *  1. A CONTA NOVA — `destrincharGrade` ⇄ `_e1_destrinchar` (+ `pesosReduzidos` ⇄ `_e1_pesos_reduzidos`, `sobraDaProporcao` ⇄ `_e1_sobra`, `sobraAceita` ⇄
 *     `_e1_sobra_aceita`). A SOBRA PELA PROPORÇÃO NÃO É REPARTIDA (decisão do dono, 16/dez): w' = w ÷ mdc(pesos), S = Σw', k = ⌊total ÷ S⌋, tamanho = w'×k e
 *     sobram total − k·S (= total mod S) peças. 74 em 1-2-3-3 = 8/16/24/24 (72), sobram 2 — o total digitado (74) fica gravado em outro lugar e a sobra só vale
 *     depois de confirmada (diálogo, src/components/shared/ConfirmarSobraDialog.tsx). SEM proporção inteira (nenhuma, ou peso fracionário) a conta é a de sempre.
 *  2. O MAIOR RESTO — `destrincharMaiorResto` ⇄ `_e1_destrinchar_mr` = o corpo que a conta única tinha até 15/dez (`splitMaiorResto`, src/lib/produto-acabado.ts, espelho de
 *     `_split_maior_resto`, aritmética EXATA; ambos NÃO mudam — pino md5 em tests/unit/split-maior-resto-pino.test.ts). Segue valendo SÓ onde a soma TEM de fechar o total:
 *     a distribuição por loja (`DistLoja.pc`), a correção única A do dono, os caminhos antigos sem confirmação e o ramo "sem proporção" da própria conta nova.
 *
 * Os sentidos:
 *  - destrincharGrade:   total → TODOS os tamanhos da loja (peso 0 também), a conta nova (Σ pode ficar < total); total <= 0 = {}.   [a conta do banco]
 *  - distribuiTotal:     total → células dos `tamanhos` recebidos (a régua da tela: editar a Grade Total). Com proporção = a conta nova (Σ pode ficar < total: a sobra
 *                        é de quem chama, que guarda o total digitado e mostra o estado); sem proporção = divide igual, Σ === total. Total 0 zera.
 *                        Lê a proporção pela MESMA regra de chave do banco (`proporcaoDoTamanho`: cheia → só-letra → só-número), como `pesosDaGrade`.
 *  - distribuiAncora:    célula digitada vira ÂNCORA (unit = qty / prop da célula), demais por proporção. [editar uma célula, modo auto]
 *  - redistribuiPorEscala: round(unit * prop) por tamanho, Σ recomputado. [mudar a proporção]
 *  - foraDaProporcao:    os tamanhos gravados ≠ o que a conta nova dá para aquele total e proporção (aviso âmbar, D2).
 *  - sobraAceita:        a forma que a trava do banco deixa passar COM confirmação (tamanhos = a conta nova e 0 < total − Σ < S).
 * O ESTADO da cor (as 5 mensagens, em ordem fixa) e os textos moram em src/lib/grade-sobra.ts.
 */
import { splitMaiorResto } from "@/lib/produto-acabado";
import { proporcaoDoTamanho, tamanhosDoTipo, tipoDoProduto } from "@/lib/distribuicao-produto";
import { aparar, type TamanhoTipo } from "@/lib/tamanho";

export type Grade = Record<string, number>;

const num = (v: unknown): number => Number(v) || 0;

/** Σ das células (ignora não-numérico). */
export function somaGrade(g: Grade | null | undefined): number {
  if (!g) return 0;
  return Object.values(g).reduce((s, v) => s + num(v), 0);
}

/** Σ das proporções nos tamanhos ativos — lidas pela regra de chave do banco (`proporcaoDoTamanho`: chave cheia → só-letra → só-número; E1, Ruling 47),
 *  a MESMA de `pesosDaGrade`/`destrincharGrade`: a tela e o banco nunca discordam de qual tamanho tem peso. */
export function somaProporcao(tamanhos: string[], proporcoes: Grade | null | undefined): number {
  return tamanhos.reduce((s, t) => s + proporcaoDoTamanho(proporcoes, t), 0);
}

/**
 * Distribui `total` pelos `tamanhos` conforme `proporcoes` — a régua da tela (editar a Grade Total):
 *  - Σprop > 0 e total > 0: a CONTA NOVA (`destrincharGrade`, delta da sobra §13.1) sobre os `tamanhos` recebidos: w' = w ÷ mdc, tamanho = w'×⌊total ÷ Σw'⌋ — a SOBRA NÃO É
 *    REPARTIDA, então Σ células pode ficar ABAIXO do total (74 em 1-2-3-3 = 8/16/24/24 = 72). Quem chama guarda o total digitado e mostra o estado da cor
 *    (`estadoDaGrade`, src/lib/grade-sobra.ts); a sobra só é gravada depois de confirmada. Peso fracionário não tem conta nova: cai no maior resto (Σ === total), como no banco.
 *  - Σprop == 0 e total > 0: peso 1 em `visiveis` (ou em todos os `tamanhos`) e 0 nos demais — divide IGUAL pelo MAIOR RESTO (Σ === total, o resto vai pela menor chave).
 *    Mantém o total editável mesmo sem proporção (ex.: grade veio do "Aplicar ao modelo" sem proporção).
 *  - total <= 0: zera todas as células.
 *
 * `visiveis` (opcional, plano `2026-09-29-tamanho-em`, fix I-1): restringe SÓ o ramo "sem proporção" a um subconjunto de `tamanhos` — usado
 * quando a tela filtra a grade por "Tamanho em" (`tamanhosVisiveis`) e a pessoa digita a Grade Total sem proporção: sem isto, a conta dividia
 * por TODOS os tamanhos da loja (inclusive os ocultos do lado não escolhido). Omitido/vazio ⇒ usa `tamanhos`. O ramo proporcional (Σprop > 0)
 * NÃO usa `visiveis`: a proporção já é a fonte de verdade de quem recebe. O resultado traz SEMPRE todas as chaves de `tamanhos`, na ordem dela.
 */
export function distribuiTotal(total: number, tamanhos: string[], proporcoes: Grade | null | undefined, visiveis?: string[]): Grade {
  const props = proporcoes ?? {};
  const next: Grade = {};
  if (!(total > 0) || tamanhos.length === 0) {
    tamanhos.forEach((t) => { next[t] = 0; });
    return next;
  }
  if (somaProporcao(tamanhos, props) > 0) {
    // Ruling 47 (E1): o peso é lido pela regra de chave do banco (`proporcaoDoTamanho`, a de `pesosDaGrade`) — proporção gravada só com a chave
    // legada ("PP" / "36") conta igual aqui, no Planejamento, e no banco/Plan. Tecido. O tipo é inócuo: só pesa no ramo "sem proporção" (aqui Σprop > 0).
    const r = destrincharGrade(total, props, tamanhos, null);
    tamanhos.forEach((t) => { next[t] = r[t] ?? 0; });
    return next;
  }
  const alvo = visiveis && visiveis.length > 0 ? visiveis : tamanhos;
  const pesos: Grade = {};
  tamanhos.forEach((t) => { pesos[t] = alvo.includes(t) ? 1 : 0; });
  const r = splitMaiorResto(total, pesos);
  tamanhos.forEach((t) => { next[t] = r[t] ?? 0; });
  return next;
}

/** Pesos da conta única (espelho de `_e1_pesos`, R1 do plano E1): `{tamanho: peso}` para TODO tamanho da grade da loja (os de peso 0 também).
 *  Soma > 0: o peso de cada tamanho é a proporção do card lida por `proporcaoDoTamanho` (chave cheia → só-letra → só-número); a soma é SÓ sobre os
 *  tamanhos da lista (proporção em chave fora da grade não conta). Soma = 0 ("sem proporção"): peso 1 nos tamanhos do lado do "Tamanho em"
 *  (`tamanhosDoTipo(grade, tipoDoProduto(tipo))`: se nenhum item tem o lado, TODOS pesam 1) e 0 nos demais. Nunca devolve um mapa todo zerado
 *  quando a lista tem tamanho (o split degenerado do `splitMaiorResto` reparte igual entre TODAS as chaves e quebraria a regra). */
export function pesosDaGrade(proporcoes: Grade | null | undefined, tamanhos: string[], tipo: TamanhoTipo | null): Grade {
  if (!Array.isArray(tamanhos)) return {};
  const lista = tamanhos.filter((t): t is string => typeof t === "string");
  const pesos: Grade = {};
  let soma = 0;
  for (const t of lista) {
    const p = proporcaoDoTamanho(proporcoes, t);
    pesos[t] = p;
    soma += p;
  }
  if (soma > 0) return pesos;
  const lado = new Set(tamanhosDoTipo(lista, tipoDoProduto(tipo)));
  for (const t of lista) pesos[t] = lado.has(t) ? 1 : 0;
  return pesos;
}

/** O MAIOR RESTO (espelho de `_e1_destrinchar_mr`) = a conta única como era até 15/dez: destrincha `total` peças pelos pesos de `pesosDaGrade` no método do maior resto
 *  (`splitMaiorResto`: fração desc, depois chave asc). total <= 0 (ou inválido) = {}. Traz TODOS os tamanhos da loja (peso 0 com 0), na ordem da grade, e Σ === total.
 *  Quem usa: a distribuição por loja (`DistLoja.pc`: a soma das lojas fecha o pç), o ramo "sem proporção inteira" da conta nova e o que o banco faz na correção A / caminho sem confirmação. */
export function destrincharMaiorResto(total: number, proporcoes: Grade | null | undefined, tamanhos: string[], tipo: TamanhoTipo | null): Grade {
  const n = Math.round(Number(total)); // o SQL recebe `integer`
  if (!(n > 0)) return {};
  const pesos = pesosDaGrade(proporcoes, tamanhos, tipo);
  const r = splitMaiorResto(n, pesos);
  const out: Grade = {};
  for (const t of Object.keys(pesos)) out[t] = r[t] ?? 0;
  return out;
}

const mdc = (a: number, b: number): number => { while (b) { const r = a % b; a = b; b = r; } return a; };

/** Pesos REDUZIDOS da conta nova (espelho de `_e1_pesos_reduzidos`): `{tamanho: w'}` para TODO tamanho da loja, w' = w ÷ mdc(todos os w > 0) (o mdc é só para a conta — a
 *  proporção gravada nunca é reduzida). Os pesos são os CRUS de `proporcaoDoTamanho` (chave cheia → só-letra → só-número; negativo = 0). NULL (a conta nova não se aplica;
 *  quem chama cai no maior resto) quando: (a) NÃO há proporção (Σ dos pesos nos tamanhos da loja = 0 — a regra do "Tamanho em" fica no maior resto), (b) algum peso não é
 *  inteiro, ou (c) a loja não tem tamanho (lista nula/vazia). Tamanho repetido na lista conta 1 vez. `tipo` só existe para a assinatura ser a da conta (o SQL também não o usa). */
export function pesosReduzidos(proporcoes: Grade | null | undefined, tamanhos: string[], tipo: TamanhoTipo | null): Grade | null {
  void tipo;
  if (!Array.isArray(tamanhos)) return null;
  const pesos: Grade = {};
  for (const t of tamanhos) {
    if (typeof t !== "string") continue;
    const p = proporcaoDoTamanho(proporcoes, t);
    if (!Number.isInteger(p)) return null;
    pesos[t] = p;
  }
  const valores = Object.values(pesos);
  if (valores.reduce((s, v) => s + v, 0) <= 0) return null;
  const g = valores.filter((v) => v > 0).reduce((a, v) => mdc(a, v), 0);
  const out: Grade = {};
  for (const t of Object.keys(pesos)) out[t] = pesos[t] / g;
  return out;
}

/** A CONTA NOVA da grade planejada (espelho de `_e1_destrinchar`, delta da sobra §13.1) — SEM repartir a sobra: w' = `pesosReduzidos`, S = Σw', k = ⌊total ÷ S⌋, tamanho = w'×k para
 *  TODO tamanho da loja (peso 0 = 0); sobram total − k·S (= total mod S, `sobraDaProporcao`) peças, que NÃO vão a nenhum tamanho: 74 em 1-2-3-3 = 8/16/24/24, sobram 2. Total <= 0
 *  (ou inválido) = {}. SEM proporção inteira (sem proporção, ou peso fracionário) = o maior resto de sempre (`destrincharMaiorResto`: divisão por igual / regra do "Tamanho em", Σ === total).
 *  O resultado traz TODOS os tamanhos da loja, na ordem da grade. */
export function destrincharGrade(total: number, proporcoes: Grade | null | undefined, tamanhos: string[], tipo: TamanhoTipo | null): Grade {
  const n = Math.round(Number(total)); // o SQL recebe `integer`
  if (!(n > 0)) return {};
  const w = pesosReduzidos(proporcoes, tamanhos, tipo);
  if (!w) return destrincharMaiorResto(n, proporcoes, tamanhos, tipo);
  const k = Math.floor(n / somaGrade(w));
  const out: Grade = {};
  for (const t of Object.keys(w)) out[t] = w[t] * k;
  return out;
}

/** A SOBRA da conta nova (espelho de `_e1_sobra`) = total mod S (S = Σ dos pesos reduzidos). 0 quando não há `w'` (sem proporção inteira: a conta é o maior resto, sem sobra) ou total <= 0. */
export function sobraDaProporcao(total: number, proporcoes: Grade | null | undefined, tamanhos: string[], tipo: TamanhoTipo | null): number {
  const n = Math.round(Number(total));
  if (!(n > 0)) return 0;
  const w = pesosReduzidos(proporcoes, tamanhos, tipo);
  return w ? n % somaGrade(w) : 0;
}

/** Inteiro >= 0 de uma célula gravada (como o `inteiro()` de `distribuicao-produto.ts` e a leitura do SQL): número arredondado, texto numérico
 *  idem, o resto = 0. */
function celulaGravada(v: unknown): number {
  const n = typeof v === "number" ? v : typeof v === "string" && /^[+-]?([0-9]+(\.[0-9]*)?|\.[0-9]+)$/.test(aparar(v)) ? Number(aparar(v)) : 0;
  const r = Math.round(n);
  return Number.isFinite(r) && r > 0 ? r : 0;
}

/** O mapa GRAVADO lido como o banco lê (`_e1_fora_da_proporcao`/`_e1_sobra_aceita`): cada célula = `celulaGravada`; nulo ou que não é objeto = nada gravado (`{}`). */
function lerGravadas(grades: Grade | null | undefined): Record<string, number> {
  const grav: Record<string, number> = {};
  if (grades && typeof grades === "object" && !Array.isArray(grades)) {
    for (const [k, v] of Object.entries(grades)) grav[k] = celulaGravada(v);
  }
  return grav;
}

/** Σ das células GRAVADAS lidas pela regra do banco (`celulaGravada`: arredonda, texto numérico vale, negativo e lixo = 0). É a soma que `estadoDaGrade` e `sobraAceita` comparam com o
 *  total — para células inteiras (o caso real) é igual a `somaGrade`. */
export function somaGravada(grades: Grade | null | undefined): number {
  return Object.values(lerGravadas(grades)).reduce((s, v) => s + v, 0);
}

/** Os tamanhos gravados são EXATAMENTE a conta nova de `n`? (compara sobre a UNIÃO das chaves, tamanho ausente = 0 dos dois lados.) */
function iguaisAConta(grav: Record<string, number>, dest: Grade): boolean {
  for (const k of new Set([...Object.keys(dest), ...Object.keys(grav)])) if ((grav[k] ?? 0) !== (dest[k] ?? 0)) return false;
  return true;
}

/** "Fora da proporção" (espelho de `_e1_fora_da_proporcao`): total > 0 E o mapa GRAVADO difere do que a conta nova dá. Compara sobre a UNIÃO das
 *  chaves, tamanho ausente = 0 dos dois lados; gravado nulo ou que não é objeto = nada gravado; peça gravada em tamanho que a conta não usa também
 *  é "fora". total <= 0 ou inválido = nunca fora. É sempre CALCULADO — não existe "modo manual" gravado (desenho 5.1, item 4). Delta da sobra: a conta é a NOVA
 *  (`destrincharGrade`) — as linhas que o sistema já tinha repartido (8/16/25/25 em 74) passam a ser "fora" (a tela mostra o "não se encaixa", `estadoDaGrade`). */
export function foraDaProporcao(
  grades: Grade | null | undefined,
  total: number,
  proporcoes: Grade | null | undefined,
  tamanhos: string[],
  tipo: TamanhoTipo | null,
): boolean {
  const n = Math.round(Number(total));
  if (!(n > 0)) return false;
  return !iguaisAConta(lerGravadas(grades), destrincharGrade(n, proporcoes, tamanhos, tipo));
}

/** SOBRA ACEITA (espelho de `_e1_sobra_aceita`, §13.2): a forma que a trava do banco deixa passar COM confirmação = total > 0 E há `w'` (proporção inteira) E os tamanhos GRAVADOS = a conta
 *  nova E 0 < total − Σ tamanhos < S. Leitura de célula = a do `foraDaProporcao`. Sem proporção inteira, total = soma ou grade à mão = false. */
export function sobraAceita(
  grades: Grade | null | undefined,
  total: number,
  proporcoes: Grade | null | undefined,
  tamanhos: string[],
  tipo: TamanhoTipo | null,
): boolean {
  const n = Math.round(Number(total));
  if (!(n > 0)) return false;
  const w = pesosReduzidos(proporcoes, tamanhos, tipo);
  if (!w) return false;
  const grav = lerGravadas(grades);
  if (!iguaisAConta(grav, destrincharGrade(n, proporcoes, tamanhos, tipo))) return false;
  const falta = n - Object.values(grav).reduce((s, v) => s + v, 0);
  return falta > 0 && falta < somaGrade(w);
}

/**
 * Âncora: a célula `tamAncora=qty` define a "unidade" (qty / proporção dela) e os DEMAIS
 * tamanhos são preenchidos por proporção. A âncora mantém EXATAMENTE o valor digitado.
 * Pré-condição do chamador (modo auto): qty > 0 e proporcoes[tamAncora] > 0.
 */
export function distribuiAncora(qty: number, tamAncora: string, tamanhos: string[], proporcoes: Grade | null | undefined): Grade {
  const props = proporcoes ?? {};
  const unit = qty / num(props[tamAncora]);
  const next: Grade = {};
  tamanhos.forEach((t) => { next[t] = Math.round(unit * num(props[t])); });
  next[tamAncora] = qty; // preserva o valor exato da âncora
  return next;
}

/**
 * Redistribui mantendo a ESCALA dada (`unit` = total ÷ Σprop anterior). Σ é recomputado pelo
 * chamador (pode diferir do total se a soma das proporções mudou). Usado ao editar a proporção
 * com o modo automático ligado.
 */
export function redistribuiPorEscala(unit: number, tamanhos: string[], proporcoes: Grade | null | undefined): Grade {
  const next: Grade = {};
  // Mesma leitura de proporção da conta única (`proporcaoDoTamanho`, Ruling 47): quem usa isto para achar o novo total (T') e depois destrincha
  // com `distribuiTotal` não pode ler um peso aqui e outro lá.
  tamanhos.forEach((t) => { next[t] = Math.round(unit * proporcaoDoTamanho(proporcoes, t)); });
  return next;
}

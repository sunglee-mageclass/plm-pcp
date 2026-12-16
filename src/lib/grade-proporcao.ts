/**
 * Fonte ÚNICA da matemática da GRADE (a "conta única" da frente E1, desenho 5.1) — régua bidirecional do dono (ago/2026) + a regra do
 * Plan. Tecido × Planejamento (dez/2026).
 *
 * UMA conta só para destrinchar um total em tamanhos: o MÉTODO DO MAIOR RESTO que o sistema já tinha para PA/PI — `splitMaiorResto`
 * (src/lib/produto-acabado.ts), espelho do SQL `_split_maior_resto`, agora em aritmética EXATA — sobre os PESOS da proporção do card.
 * Quem destrincha (CAD, Planejamento, Plan. Tecido, Desenvolvimento, payload do "Aplicar ao modelo") chama esta conta; não há mais "resíduo
 * no maior peso" nem "resto nos primeiros". Espelho SQL (supabase/migrations/20261231130000_e1_grade_regra.sql), caso a caso pela fixture
 * tests/fixtures/grade-unica-casos.ts: `pesosDaGrade` ⇄ `_e1_pesos`, `destrincharGrade` ⇄ `_e1_destrinchar`, `foraDaProporcao` ⇄
 * `_e1_fora_da_proporcao`. Mexeu na regra = mexe nos DOIS lados e na fixture.
 *
 * Os sentidos:
 *  - destrincharGrade: total → TODOS os tamanhos da loja (peso 0 também), Σ === total, maior resto; total <= 0 = {}.   [a conta do banco]
 *  - distribuiTotal:   total → células dos `tamanhos` recebidos (a régua da tela: Σ === total EXATO; total 0 zera). [editar a Grade Total]
 *                      Lê a proporção pela MESMA regra de chave do banco (`proporcaoDoTamanho`: cheia → só-letra → só-número), como `pesosDaGrade`.
 *  - distribuiAncora:  célula digitada vira ÂNCORA (unit = qty / prop da célula), demais por proporção. [editar uma célula, modo auto]
 *  - redistribuiPorEscala: round(unit * prop) por tamanho, Σ recomputado. [mudar a proporção]
 *  - foraDaProporcao:  os tamanhos gravados ≠ o que a conta única dá para aquele total e proporção (aviso âmbar, D2).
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
 * Distribui `total` pelos `tamanhos` conforme `proporcoes`, garantindo Σ células === total — pela CONTA ÚNICA (maior resto, `splitMaiorResto`):
 *  - Σprop > 0 e total > 0: o peso de cada tamanho é a sua proporção; a sobra do arredondamento vai às maiores FRAÇÕES (empate → menor chave).
 *  - Σprop == 0 e total > 0: peso 1 em `visiveis` (ou em todos os `tamanhos`) e 0 nos demais — divide IGUAL e o resto vai pela menor chave.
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
  const pesos: Grade = {};
  if (somaProporcao(tamanhos, props) > 0) {
    // Ruling 47 (E1): o peso é lido pela regra de chave do banco (`proporcaoDoTamanho`, a de `pesosDaGrade`) — proporção gravada só com a chave
    // legada ("PP" / "36") conta igual aqui, no Planejamento, e no banco/Plan. Tecido.
    tamanhos.forEach((t) => { pesos[t] = proporcaoDoTamanho(props, t); });
  } else {
    const alvo = visiveis && visiveis.length > 0 ? visiveis : tamanhos;
    tamanhos.forEach((t) => { pesos[t] = alvo.includes(t) ? 1 : 0; });
  }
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

/** A CONTA ÚNICA (espelho de `_e1_destrinchar`): destrincha `total` peças pelos tamanhos da loja conforme a proporção, no método do maior resto.
 *  total <= 0 (ou inválido) = {}. O resultado traz TODOS os tamanhos da loja (os de peso 0 com 0), na ordem da grade, e Σ === total. */
export function destrincharGrade(total: number, proporcoes: Grade | null | undefined, tamanhos: string[], tipo: TamanhoTipo | null): Grade {
  const n = Math.round(Number(total)); // o SQL recebe `integer`
  if (!(n > 0)) return {};
  const pesos = pesosDaGrade(proporcoes, tamanhos, tipo);
  const r = splitMaiorResto(n, pesos);
  const out: Grade = {};
  for (const t of Object.keys(pesos)) out[t] = r[t] ?? 0;
  return out;
}

/** Inteiro >= 0 de uma célula gravada (como o `inteiro()` de `distribuicao-produto.ts` e a leitura do SQL): número arredondado, texto numérico
 *  idem, o resto = 0. */
function celulaGravada(v: unknown): number {
  const n = typeof v === "number" ? v : typeof v === "string" && /^[+-]?([0-9]+(\.[0-9]*)?|\.[0-9]+)$/.test(aparar(v)) ? Number(aparar(v)) : 0;
  const r = Math.round(n);
  return Number.isFinite(r) && r > 0 ? r : 0;
}

/** "Fora da proporção" (espelho de `_e1_fora_da_proporcao`): total > 0 E o mapa GRAVADO difere do que a conta única dá. Compara sobre a UNIÃO das
 *  chaves, tamanho ausente = 0 dos dois lados; gravado nulo ou que não é objeto = nada gravado; peça gravada em tamanho que a conta não usa também
 *  é "fora". total <= 0 ou inválido = nunca fora. É sempre CALCULADO — não existe "modo manual" gravado (desenho 5.1, item 4). */
export function foraDaProporcao(
  grades: Grade | null | undefined,
  total: number,
  proporcoes: Grade | null | undefined,
  tamanhos: string[],
  tipo: TamanhoTipo | null,
): boolean {
  const n = Math.round(Number(total));
  if (!(n > 0)) return false;
  const dest = destrincharGrade(n, proporcoes, tamanhos, tipo);
  const grav: Record<string, number> = {};
  if (grades && typeof grades === "object" && !Array.isArray(grades)) {
    for (const [k, v] of Object.entries(grades)) grav[k] = celulaGravada(v);
  }
  const chaves = new Set([...Object.keys(dest), ...Object.keys(grav)]);
  for (const k of chaves) if ((grav[k] ?? 0) !== (dest[k] ?? 0)) return true;
  return false;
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

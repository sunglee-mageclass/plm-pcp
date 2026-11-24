/**
 * Lib pura do Relatório personalizável: reconstrói a hierarquia a partir das
 * linhas do motor (`relatorio_executar`).
 *
 * Fatos do motor: nível 0 = folha (prefixo de todos os eixos); o nível k tem
 * `chaves` = prefixo de (nEixos − k) eixos; o nível = nEixos é o TOTAL GERAL
 * (`chaves: []`). "__sem__" é uma chave comum — o texto exibido vem SEMPRE de
 * `rotulos`.
 */

export type LinhaResultado = {
  nivel: number;
  chaves: string[];
  rotulos: string[];
  m: Record<string, number | null>;
};

export type NoArvore = {
  rotulo: string;
  chave: string;
  nivel: number;
  /** Medidas do nó. Vazio ({}) quando o motor não enviou o subtotal desse nível. */
  m: Record<string, number | null>;
  /** m ÷ m do pai, por medida (null se pai ausente/zero ou valor nulo). */
  pctDoPai: Record<string, number | null>;
  filhos: NoArvore[];
};

const idDe = (chaves: string[]) => JSON.stringify(chaves);

function razao(v: number | null | undefined, base: number | null | undefined): number | null {
  if (v == null || base == null || base === 0) return null;
  return v / base;
}

function pcts(
  m: Record<string, number | null>,
  base: Record<string, number | null> | undefined,
): Record<string, number | null> {
  const out: Record<string, number | null> = {};
  for (const k of Object.keys(m)) out[k] = razao(m[k], base?.[k]);
  return out;
}

export function montarArvore(linhas: LinhaResultado[]): NoArvore[] {
  if (linhas.length === 0) return [];

  const nEixos = Math.max(...linhas.map((l) => l.chaves.length + l.nivel));
  const total = linhas.find((l) => l.chaves.length === 0);

  // Sem eixos: só existe o total — vira um único nó.
  if (nEixos === 0) {
    const m = total?.m ?? {};
    return [{ rotulo: "Total", chave: "", nivel: 0, m, pctDoPai: pcts(m, undefined), filhos: [] }];
  }

  const porId = new Map<string, NoArvore>();
  const raizes: NoArvore[] = [];

  const obter = (chaves: string[], rotulos: string[]): NoArvore => {
    const id = idDe(chaves);
    let no = porId.get(id);
    if (no) return no;
    no = {
      rotulo: rotulos[chaves.length - 1] ?? chaves[chaves.length - 1],
      chave: chaves[chaves.length - 1],
      nivel: nEixos - chaves.length,
      m: {},
      pctDoPai: {},
      filhos: [],
    };
    porId.set(id, no);
    if (chaves.length === 1) {
      raizes.push(no);
    } else {
      const pai = obter(chaves.slice(0, -1), rotulos.slice(0, -1));
      pai.filhos.push(no);
    }
    return no;
  };

  for (const l of linhas) {
    if (l.chaves.length === 0) continue; // total geral: só base do % das raízes
    const no = obter(l.chaves, l.rotulos);
    no.m = { ...l.m };
    no.nivel = l.nivel;
    // o rótulo do próprio nó vem da linha real quando existe
    no.rotulo = l.rotulos[l.chaves.length - 1] ?? no.rotulo;
  }

  const preencher = (no: NoArvore, base: Record<string, number | null> | undefined) => {
    no.pctDoPai = pcts(no.m, base);
    for (const f of no.filhos) preencher(f, no.m);
  };
  for (const r of raizes) preencher(r, total?.m);

  return raizes;
}

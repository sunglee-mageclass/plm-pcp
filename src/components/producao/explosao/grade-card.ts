// E2 (Deploy E, parte d) — a grade PLANEJADA da Explosão × a grade do card (`modelo_grades`), conferida na tela.
// O banco decide (`_grade_comprado_explosao_difere`): card comprado, Explosão já enviada ao PCP, produto fora do estado `real` e a planejada (`cad_grades.grades_planejadas`) diferente da do card,
// em formas canônicas (quantidade arredondada, só > 0, cor sem linha não conta). A Explosão enviada NÃO muda sozinha (decisão do dono E-d5): só o Salvar CONFIRMADO a leva ao card.
export type GradesPorCor = Record<string, Record<string, number>>;

/** O aviso quando o Confirmar relê a grade do card e a leitura FALHA: diz que não conferiu (nunca o texto de "a grade mudou"). */
export const TEXTO_EXPLOSAO_NAO_CONFERIU_CARD = "Não foi possível conferir a grade do card.";

/** Linhas de `cad_grades` (planejada) ou de `modelo_grades` → {cor: {tamanho: quantidade}}, na forma canônica do banco. */
export function gradesCanonicas(rows: ReadonlyArray<{ variante_numero?: number | string | null; grades?: unknown; grades_planejadas?: unknown }> | null | undefined, campo: "grades" | "grades_planejadas"): GradesPorCor {
  const out: GradesPorCor = {};
  for (const r of rows ?? []) {
    const bruto = (r as Record<string, unknown>)[campo];
    const linha: Record<string, number> = {};
    if (bruto && typeof bruto === "object" && !Array.isArray(bruto)) {
      for (const [t, v] of Object.entries(bruto as Record<string, unknown>)) {
        const n = Math.round(Number(v));
        if (Number.isFinite(n) && n > 0) linha[t] = n;
      }
    }
    if (Object.keys(linha).length > 0) out[String(r.variante_numero)] = linha;
  }
  return out;
}

const chave = (g: GradesPorCor): string =>
  JSON.stringify(Object.keys(g).sort().map((c) => [c, Object.entries(g[c]).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))]));

/** A planejada da Explosão difere da do card? */
export const gradeDifereDoCard = (planejada: GradesPorCor, card: GradesPorCor): boolean => chave(planejada) !== chave(card);
/** A chave estável de uma grade (para a janela de confirmação conferir se o card mudou enquanto ela estava aberta). */
export const chaveDaGrade = chave;

const fmtLinha = (l: Record<string, number> | undefined): string =>
  l ? Object.entries(l).map(([t, q]) => `${t.includes("|") ? t.split("|")[1] : t} ${q}`).join(" · ") : "sem grade";

/**
 * O nome da cor na janela: o que a tela souber (cor − apelido do produto) ou, sem nome, "Cor <posição>" — a POSIÇÃO da cor na lista de cores do produto, de 1 em diante
 * (a mesma regra do Exportar, `nomesDasCores`). Nunca a `ordem` crua nem `ordem + 1`: a `ordem` começa em 1 em quase todos os produtos e em 0 em alguns, e a posição não depende disso.
 * `ordensDaLista` = as `ordem` de TODAS as cores do produto (com ou sem nome). Uma cor da grade que o produto não tem (a planejada tem, o produto não) entra na lista no lugar dela,
 * para ainda ter uma posição — o chamador (`linhasDaDiferenca`) já soma à lista as cores que aparecem na grade, para duas cores diferentes não receberem o mesmo número.
 */
export function rotuloDaCor(numero: string, nomeDaCor?: (numero: string) => string | null | undefined, ordensDaLista: readonly number[] = []): string {
  const nome = (nomeDaCor?.(numero) ?? "").trim();
  if (nome) return nome;
  const n = Number(numero);
  if (!Number.isFinite(n)) return "Cor ?";
  const lista = [...new Set([...ordensDaLista.filter((o) => Number.isFinite(o)), n])].sort((a, b) => a - b);
  return `Cor ${lista.indexOf(n) + 1}`;
}

/** "Preto: P 100 → P 80" (ou "Cor 1: …" sem o nome) — só as cores que diferem, para a janela de confirmação. */
export function linhasDaDiferenca(planejada: GradesPorCor, card: GradesPorCor, nomeDaCor?: (numero: string) => string | null | undefined, ordensDoProduto: readonly number[] = []): string[] {
  const cores = [...new Set([...Object.keys(planejada), ...Object.keys(card)])].sort((a, b) => Number(a) - Number(b));
  // A lista das posições: as cores do produto + as que a grade traz (uma cor fora do produto não repete o número de outra).
  const lista = [...ordensDoProduto, ...cores.map(Number)];
  return cores.filter((c) => chave({ [c]: planejada[c] ?? {} }) !== chave({ [c]: card[c] ?? {} })).map((c) => `${rotuloDaCor(c, nomeDaCor, lista)}: ${fmtLinha(planejada[c])} → ${fmtLinha(card[c])}`);
}

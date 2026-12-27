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

/** O nome da cor na janela: o que a tela souber (cor − apelido do produto) ou, sem nome, o número + 1 (`variante_numero` começa em 0 nos dados; "Cor 0" nunca aparece). */
export function rotuloDaCor(numero: string, nomeDaCor?: (numero: string) => string | null | undefined): string {
  const nome = (nomeDaCor?.(numero) ?? "").trim();
  if (nome) return nome;
  const n = Number(numero);
  return Number.isInteger(n) && n >= 0 ? `Cor ${n + 1}` : `Cor ${numero}`;
}

/** "Preto: P 100 → P 80" (ou "Cor 1: …" sem o nome) — só as cores que diferem, para a janela de confirmação. */
export function linhasDaDiferenca(planejada: GradesPorCor, card: GradesPorCor, nomeDaCor?: (numero: string) => string | null | undefined): string[] {
  const cores = [...new Set([...Object.keys(planejada), ...Object.keys(card)])].sort((a, b) => Number(a) - Number(b));
  return cores.filter((c) => chave({ [c]: planejada[c] ?? {} }) !== chave({ [c]: card[c] ?? {} })).map((c) => `${rotuloDaCor(c, nomeDaCor)}: ${fmtLinha(planejada[c])} → ${fmtLinha(card[c])}`);
}

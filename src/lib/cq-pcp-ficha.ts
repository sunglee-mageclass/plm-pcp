// O ESTADO do Sheet "Medidas da Peça" (CQ do PCP, Deploy F, Tarefa 14) — regra PURA: sem React, sem Supabase, sem I/O.
// A regra do que o servidor aceita mora em `@/lib/cq-pcp` (Tarefa 9); aqui só o que a TELA precisa por cima dela:
//  • cada célula é guardada como TEXTO (a pessoa pode digitar "abc" ou "38,5"): `paraEdit`/`deEdit` fazem a ida e a volta entre o texto e as linhas da RPC;
//  • `assinaturaDaFicha` diz "tem alteração não salva?" por VALOR (38,50 = 38,5; a ordem das colunas não conta);
//  • `gradeRealPorCor` lê, da linha crua do modelo, a Grade Real por cor × tamanho do cabeçalho (a soma do que se vê manda; o escalar guardado não).
import { serializeSnapshot } from "@/hooks/useDirtySnapshot";
import { comLinhasPadrao, paraRpc, parseCm, type CqPcpLinha, type CqPcpRegistro } from "@/lib/cq-pcp";
import { tamanhoNaAuditoria } from "@/lib/auditoria/agrupar";
import { groupInt } from "@/lib/money-mask";
import type { TamanhoTipo } from "@/lib/tamanho";
import { rotuloDoTamanho } from "@/lib/tamanho-exibicao";
import { varianteLabel } from "@/lib/variante";

/** Uma linha do estado em edição: `celulas` = o texto de cada tamanho (a chave é o `tam` cheio da medida, "38|P" ou "UN"). */
export type LinhaEdit = { chave: string; rotulo: string; manual: boolean; celulas: Record<string, string> };

/** A chave de uma célula no conjunto de inválidas: `<chave da linha>|<tam>` (a chave da linha nunca tem "|", então não há ambiguidade). */
export const chaveDaCelula = (chave: string, tam: string): string => `${chave}|${tam}`;

/** Número guardado → o texto da célula no padrão brasileiro: vírgula decimal e ponto de milhar, sem zero sobrando (o servidor já guarda 38.5, não 38.50): 38.5 → "38,5"; 1234.5 → "1.234,5"; 9999 → "9.999".
 *  É o MESMO texto de quando a pessoa sai do campo (`textoNaSaida`) e de quando o valor salvo volta do servidor, então o texto não muda depois do Salvar. A ida de volta é `parseCm`. */
export function cmParaTexto(cm: number): string {
  const [inteiro, decimais] = String(cm).split(".");
  const comMilhar = groupInt(inteiro);
  return decimais ? `${comMilhar},${decimais}` : comMilhar;
}

/** O que a célula passa a mostrar quando a pessoa SAI do campo: o texto válido vai para o padrão brasileiro (`cmParaTexto`: "92.5" → "92,5", "1234.5" → "1.234,5", "92,50" → "92,5"); vazio e inválido ficam como foram digitados
 *  (o inválido segue em vermelho). Só muda a FORMA de mostrar: o número é o mesmo, então a ficha não fica "alterada" (`assinaturaDaFicha` é por valor). */
export function textoNaSaida(texto: string): string {
  const v = parseCm(texto);
  return typeof v === "number" ? cmParaTexto(v) : texto;
}

/** Linhas da RPC/registro → estado em edição (objetos novos). Não completa as 5 padrão (isso é `estadoInicial`). */
export function paraEdit(linhas: CqPcpLinha[]): LinhaEdit[] {
  return linhas.map((l) => ({
    chave: l.chave,
    rotulo: l.rotulo,
    manual: l.manual === true,
    celulas: Object.fromEntries(l.medidas.filter((m) => typeof m.cm === "number" && Number.isFinite(m.cm)).map((m) => [m.tam, cmParaTexto(m.cm)])),
  }));
}

/** O estado do Sheet que nasce de um registro: as linhas dele (ou nenhuma) com as 5 padrão SEMPRE presentes em peça comum (acessório não tem). */
export function estadoInicial(registro: CqPcpRegistro | null, acessorio: boolean): LinhaEdit[] {
  return paraEdit(comLinhasPadrao(registro?.linhas ?? [], acessorio));
}

/** Estado em edição → as linhas que vão na RPC + o conjunto das células inválidas (`chaveDaCelula`). Célula vazia = sem medida; texto que não é 0 a 9999 com até 2 casas
 *  (`parseCm`) = inválida e NÃO vai. Medidas na ordem das `colunas` (ordem estável: um rascunho igual ao gravado é o mesmo jsonb); tamanho fora das colunas, depois. */
export function deEdit(edit: LinhaEdit[], colunas: string[]): { linhas: CqPcpLinha[]; invalidas: Set<string> } {
  const invalidas = new Set<string>();
  const linhas = edit.map((l) => {
    const tams = [...colunas.filter((t) => t in l.celulas), ...Object.keys(l.celulas).filter((t) => !colunas.includes(t))];
    const medidas: CqPcpLinha["medidas"] = [];
    for (const tam of tams) {
      const v = parseCm(l.celulas[tam] ?? "");
      if (v === "invalido") invalidas.add(chaveDaCelula(l.chave, tam));
      else if (v !== null) medidas.push({ tam, cm: v });
    }
    return { chave: l.chave, rotulo: l.rotulo, manual: l.manual, medidas };
  });
  return { linhas, invalidas };
}

/** O que identifica o estado para "tem alteração não salva?": o que iria na RPC (valor, não texto) + as células inválidas, com as medidas em ordem de tamanho — assim a
 *  ordem das colunas (que muda quando a grade da loja chega) e "38,50" × "38,5" não sujam a ficha. */
export function assinaturaDaFicha(edit: LinhaEdit[]): string {
  const { linhas, invalidas } = deEdit(edit, []);
  const rpc = paraRpc(linhas).map((l) => ({ ...l, medidas: [...l.medidas].sort((a, b) => (a.tam < b.tam ? -1 : a.tam > b.tam ? 1 : 0)) }));
  return serializeSnapshot({ linhas: rpc, invalidas: [...invalidas].sort() });
}

// ── Cabeçalho: a Grade Real por cor × tamanho ───────────────────────────────────────────────────────────────────────────────────────────
/** Um embed to-one chega como objeto ou como lista de 1 (depende do cliente). */
type Um<T> = T | T[] | null | undefined;
const um = <T,>(x: Um<T>): T | null => (Array.isArray(x) ? (x[0] ?? null) : (x ?? null));

type NomeEmbed = Um<{ nome?: string | null }>;
type VarianteCompradaCrua = { ordem?: number | null; cor?: NomeEmbed; apelido?: NomeEmbed };
/** Só o que a grade real lê da linha crua do modelo (um subconjunto do `ModeloDoCq`; tipos frouxos de propósito: o embed pode vir torto). */
export type ModeloParaGradeReal = {
  origem?: string | null;
  cad?: Um<{
    cad_grades?: { variante_numero: number | null; grades_reais?: unknown; grade_total_real?: unknown }[] | null;
    cad_tecidos?: {
      tipo?: string | null;
      numero?: number | null;
      cad_tecido_variantes?: { ordem?: number | null; variantes_tecido?: unknown }[] | null;
    }[] | null;
  }>;
  produtos_acabados?: Um<{ produto_acabado_variantes?: VarianteCompradaCrua[] | null }>;
  produtos_importados?: Um<{ produto_importado_variantes?: VarianteCompradaCrua[] | null }>;
};
export type GradeRealPorCor = {
  linhas: { numero: number; rotulo: string; grades: Record<string, number>; total: number }[];
  /** A soma de tudo o que se vê. */
  total: number;
  /** A soma por tamanho (a linha "Total" da tabela). */
  porTamanho: Record<string, number>;
};

const nomeDe = (x: NomeEmbed): string | null => {
  const n = um(x)?.nome;
  return typeof n === "string" && n.trim() !== "" ? n : null;
};
const quantidade = (v: unknown): number => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : Number.NaN;
  return Number.isFinite(n) && n > 0 ? n : 0;
};

/** O nome de cada cor (`variante_numero` = `ordem`): interno = as variantes do Tecido 1 do CAD (cor base + apelido, como na Expedição); PA/PI = as variantes do produto vinculado.
 *  Cor sem nome = "Cor N" (nunca vazio). */
function nomesDasCores(m: ModeloParaGradeReal): Map<number, string> {
  const nomes = new Map<number, string>();
  const origem = (m.origem ?? "").trim().toLowerCase();
  if (origem === "revenda" || origem === "importado") {
    const produto = origem === "revenda" ? um(m.produtos_acabados) : um(m.produtos_importados);
    const variantes = origem === "revenda"
      ? (um(m.produtos_acabados)?.produto_acabado_variantes ?? [])
      : (um(m.produtos_importados)?.produto_importado_variantes ?? []);
    for (const v of produto ? variantes : []) {
      if (v?.ordem == null) continue;
      const rotulo = varianteLabel({ cor: nomeDe(v.cor), apelido: nomeDe(v.apelido) });
      if (rotulo !== "—") nomes.set(Number(v.ordem), `${v.ordem} - ${rotulo}`);
    }
    return nomes;
  }
  const tecido1 = (um(m.cad)?.cad_tecidos ?? []).find((t) => t?.tipo === "tecido" && Number(t.numero) === 1);
  for (const v of tecido1?.cad_tecido_variantes ?? []) {
    if (v?.ordem == null) continue;
    const vt = um(v.variantes_tecido as Um<{ nome_variante?: string | null; cor?: NomeEmbed; apelido?: NomeEmbed }>);
    const rotulo = varianteLabel({ nome: vt?.nome_variante, cor: nomeDe(vt?.cor), apelido: nomeDe(vt?.apelido) });
    if (rotulo !== "—") nomes.set(Number(v.ordem), `${v.ordem} - ${rotulo}`);
  }
  return nomes;
}

/** A Grade Real (`cad_grades.grades_reais`) por cor × tamanho, com o total. A soma é a das células (o `grade_total_real` guardado pode estar velho); cor sem nenhuma peça fica de
 *  fora; sem CAD ou sem grade = nenhuma linha e total 0. Ordem das linhas: o número da cor. */
export function gradeRealPorCor(m: ModeloParaGradeReal): GradeRealPorCor {
  const nomes = nomesDasCores(m);
  const linhas: GradeRealPorCor["linhas"] = [];
  const porTamanho: Record<string, number> = {};
  let total = 0;
  for (const g of um(m.cad)?.cad_grades ?? []) {
    if (g?.variante_numero == null) continue;
    const bruto = g.grades_reais && typeof g.grades_reais === "object" && !Array.isArray(g.grades_reais) ? (g.grades_reais as Record<string, unknown>) : {};
    const grades: Record<string, number> = {};
    let soma = 0;
    for (const [tam, v] of Object.entries(bruto)) {
      const q = quantidade(v);
      if (q > 0) {
        grades[tam] = q;
        soma += q;
        porTamanho[tam] = (porTamanho[tam] ?? 0) + q;
      }
    }
    if (soma === 0) continue;
    total += soma;
    const numero = Number(g.variante_numero);
    linhas.push({ numero, rotulo: nomes.get(numero) ?? `Cor ${numero}`, grades, total: soma });
  }
  linhas.sort((a, b) => a.numero - b.numero);
  return { linhas, total, porTamanho };
}

/** As colunas da tabela da Grade Real: as visíveis do produto (acessório = "UN") MAIS todo tamanho com peça que não está nelas — o total da linha sempre bate com o que se vê. */
export function colunasDaGradeReal(visiveis: string[], grade: GradeRealPorCor, acessorio: boolean): string[] {
  const colunas = acessorio ? ["UN"] : Array.from(new Set(visiveis));
  const vistas = new Set(colunas);
  for (const l of grade.linhas) {
    for (const tam of Object.keys(l.grades)) {
      if (!vistas.has(tam)) {
        vistas.add(tam);
        colunas.push(tam);
      }
    }
  }
  return colunas;
}

/** O título de uma coluna de tamanho, igual nas DUAS tabelas da ficha (Grade Real e Medidas): o lado do "Tamanho em" do produto (`rotuloDoTamanho`), também para o tamanho que a grade da loja não tem mais
 *  ("46|XGG" → "XGG" em Letra, "46" em Número). Chave sem lado conhecido volta crua do `rotuloDoTamanho`: aí o "|" não aparece, vira "/" como na Auditoria (`tamanhoNaAuditoria`). */
export function rotuloDaColuna(tam: string, tipo: TamanhoTipo): string {
  const r = rotuloDoTamanho(tam, tipo);
  return r.includes("|") ? tamanhoNaAuditoria(r) : r;
}

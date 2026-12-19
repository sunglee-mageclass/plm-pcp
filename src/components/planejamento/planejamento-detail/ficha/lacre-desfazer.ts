// Lacrado (I1, 19/dez): o que a ficha devolve ao servidor quando OUTRA pessoa fecha o produto enquanto esta tela tem grade ou cores do Tecido 1 não salvas.
// Função PURA (estado da tela + estado do servidor → estado novo): só a parte que o lacre trava volta (a grade = células e total; o tecido, as cores e os
// substitutos do Tecido 1 que o lacre barraria). Consumo, % loss, aviamentos, insumos e o resto do rascunho ficam como a pessoa digitou. Quem aplica é o `useFichaBom`.
import { blocoComCoresDoServidor, divergenciaTravadaPeloLacre, ehTecido1 } from "@/lib/lacrado";
import type { GradeRow } from "@/components/desenvolvimento/modelo-detail/types";
import { assinaturaBom, gradeTemValor, type EstadoBom } from "./ficha-calc";

export type DesfazerPeloLacre = {
  /** O estado da tela depois de devolver a parte travada (os blocos do Tecido 1 ainda SEM o custo refeito — quem aplica refaz). */
  proximo: EstadoBom;
  /** A grade (células e total digitados) voltou ao servidor. */
  grade: boolean;
  /** O tecido/as cores/os substitutos do Tecido 1 voltaram ao servidor. */
  cores: boolean;
  /** O tecido principal do Tecido 1 mudou na volta (o CAD, que recebeu a troca, precisa receber a volta). */
  artigoMudou: boolean;
  /** Nenhum bloco da tela tem consumo/% loss diferente do servidor (a marca de "consumo mexido" pode sair junto com as cores). */
  consumoIgualAoServidor: boolean;
};

const mesmoBloco = (a: { tipo: string; numero: number }, b: { tipo: string; numero: number }) => a.tipo === b.tipo && a.numero === b.numero;

export function desfazerMudancasTravadasPeloLacre(a: {
  local: EstadoBom; servidor: EstadoBom; varianteArtigoMap: Record<string, string> | null | undefined;
}): DesfazerPeloLacre {
  const { local, servidor } = a;
  const t1Local = local.blocks.find((b) => ehTecido1(b)) ?? null;
  const t1Servidor = servidor.blocks.find((b) => ehTecido1(b)) ?? null;
  const d = divergenciaTravadaPeloLacre({
    local: { grades: local.grades, bloco: t1Local }, servidor: { grades: servidor.grades, bloco: t1Servidor }, varianteArtigoMap: a.varianteArtigoMap,
  });
  const blocks = d.cores && t1Local && t1Servidor
    ? local.blocks.map((b) => (ehTecido1(b) ? blocoComCoresDoServidor(b, t1Servidor) : b))
    : local.blocks;
  const consumoIgualAoServidor = blocks.every((b) => {
    const s = servidor.blocks.find((x) => mesmoBloco(x, b));
    return s ? Number(s.consumo) === Number(b.consumo) && Number(s.loss_percent) === Number(b.loss_percent) : Number(b.consumo) === 0 && Number(b.loss_percent) === 0;
  });
  return {
    proximo: { ...local, blocks, grades: d.grade ? servidor.grades.map((g) => ({ ...g, grades: { ...g.grades } })) : local.grades },
    grade: d.grade,
    cores: d.cores,
    artigoMudou: d.cores && !!t1Local && !!t1Servidor && (t1Local.artigo_id ?? null) !== (t1Servidor.artigo_id ?? null),
    consumoIgualAoServidor,
  };
}

/**
 * O BOM do servidor difere da referência (o que a tela carregou) SÓ na parte que o lacre trava — a grade e, SE a tela adotou as cores do servidor (`adotouCores` = `r.cores` da devolução),
 * o tecido/as cores/os substitutos/a OC do Tecido 1? Então o aviso de "Tecidos & BOM" que a mudança da outra pessoa acendeu não tem mais o que resolver. A grade nunca entra na comparação.
 * Com `adotouCores` falso (só a grade voltou), a tela segue com as cores e a OC DELA: o que a outra pessoa mudou nelas (troca de cor sem grade, OC alocada) continua sendo conflito de
 * verdade — senão a referência andaria e o próximo Salvar apagaria a mudança dela sem aviso. Consumo, % loss (inclusive os do Tecido 1), aviamentos, insumos e os outros tecidos
 * continuam valendo sempre. Sem referência = não dá para afirmar nada (false).
 */
export function soDifereNaFatiaTravada(referencia: string | null, servidor: EstadoBom, adotouCores: boolean): boolean {
  if (referencia === null) return false;
  type Assinatura = { tecidos?: { tipo?: string; numero?: number }[]; aviamentos?: unknown; etiquetas?: unknown };
  const semAFatia = (a: Assinatura) => JSON.stringify({
    tecidos: (a.tecidos ?? []).map((t) => (adotouCores && t.tipo === "tecido" && t.numero === 1
      ? { tipo: t.tipo, numero: t.numero, consumo: (t as { consumo?: unknown }).consumo, loss_percent: (t as { loss_percent?: unknown }).loss_percent }
      : t)),
    aviamentos: a.aviamentos,
    etiquetas: a.etiquetas,
  });
  try {
    return semAFatia(JSON.parse(referencia) as Assinatura) === semAFatia(JSON.parse(assinaturaBom(servidor)) as Assinatura);
  } catch {
    return false;
  }
}

/**
 * A PESSOA mexeu no tecido, nas cores/substitutos ou na OC do Tecido 1 desde que esta tela adotou o servidor (`referencia`)? Só então o aviso do lacre pode dizer que as cores/a OC dela foram
 * "desfeitas" (M-b das cores): se a diferença que o lacre devolve veio da OUTRA pessoa (trocou a cor, alocou a OC), a tela só ficou atrás do servidor. Compara só a fatia do Tecido 1 que o
 * lacre trava (tecido, cores/substitutos e OC; o consumo e o % loss não entram). Sem referência ou ilegível = sim (na dúvida o aviso fala em "desfeitas", o lado seguro).
 */
export function pessoaMexeuNasCoresDoTecido1(referencia: string | null, local: EstadoBom): boolean {
  if (referencia === null) return true;
  type T = { tipo?: string; numero?: number; artigo_id?: unknown; slots?: unknown; oc_links?: unknown };
  const fatia = (json: string) => {
    const t = ((JSON.parse(json) as { tecidos?: T[] }).tecidos ?? []).find((x) => x.tipo === "tecido" && x.numero === 1);
    return JSON.stringify(t ? { artigo_id: t.artigo_id, slots: t.slots, oc_links: t.oc_links } : null);
  };
  try {
    return fatia(referencia) !== fatia(assinaturaBom(local));
  } catch {
    return true;
  }
}

/** O que a ficha devolveu quando o lacre chegou (`useFichaTecnica.reverterPeloLacre`). `digitadoGrade`/`digitadoCores` (N-1): a pessoa tinha mexido NESSA parte — cada uma com o seu sinal. */
export type FichaDevolvidaPeloLacre = { grade: boolean; cores: boolean; dialogoCancelado: boolean; digitadoGrade: boolean; digitadoCores: boolean };

/**
 * N-2: a cor que a pessoa ACRESCENTOU num espaço vazio herda a grade da primeira (derivada, sem a marca "grade mexida"). Quando o lacre devolve a grade e o servidor não tem peça nessa cor,
 * ela volta a ficar zerada — isso é mudança DELA na grade (o aviso precisa dizer). `acrescentadas` = os números das cores acrescentadas nesta tela desde a última carga.
 */
export function corAcrescentadaPerdeuGrade(a: { local: GradeRow[]; servidor: GradeRow[]; acrescentadas: Iterable<number> }): boolean {
  const novas = new Set(a.acrescentadas);
  if (novas.size === 0) return false;
  return a.local.some((g) => novas.has(g.variante_numero) && gradeTemValor(g)
    && !a.servidor.some((s) => s.variante_numero === g.variante_numero && gradeTemValor(s)));
}

/**
 * O que o aviso do Sheet conta quando o lacre chega: junta as 3 fontes (a proporção do rascunho, a ficha e a grade do comprado) e diz SÓ o que voltou
 * (M-a/M-b da revisão). `null` = nada voltou e nada foi cancelado: nenhum aviso. `digitadoGrade` = a pessoa tinha mexido na grade que voltou (proporção e grade do comprado só voltam
 * quando ela digitou; a ficha diz por si); `digitadoCores` = a ficha diz que ela mexeu nas cores/OC (N-1: um sinal para cada parte). Só o pedido de confirmação cancelado = `grade: false, cores: false`.
 */
export function oQueVoltouPeloLacre(a: { proporcaoDesfeita: boolean; ficha: FichaDevolvidaPeloLacre; compradoDesfeito: boolean }): { grade: boolean; cores: boolean; digitadoGrade: boolean; digitadoCores: boolean } | null {
  const grade = a.proporcaoDesfeita || a.ficha.grade || a.compradoDesfeito;
  const cores = a.ficha.cores;
  if (!grade && !cores && !a.ficha.dialogoCancelado) return null;
  return { grade, cores, digitadoGrade: a.proporcaoDesfeita || a.compradoDesfeito || a.ficha.digitadoGrade, digitadoCores: a.ficha.digitadoCores };
}

/**
 * Depois do desfazer limpo (a tela voltou a ser igual ao servidor), a marca "tocado" pode sair? Ela é COMPARTILHADA com o CAD e com o pré-preenchimento do BOM:
 * só sai se o BOM igual ao servidor E o CAD igual ao que foi carregado (baseline conhecido) E nenhum pré-preenchimento pendente de gravar. Se sair com o CAD sujo, a
 * próxima recarga sobrescreveria folhas/metragem digitadas (M-c). Na dúvida: não solta (o aviso falso de "Tecidos & BOM" é o mal menor).
 */
export function podeSoltarTocadoDepoisDoLacre(a: { bomIgualAoServidor: boolean; cadSnapshot: string; cadBaseline: string | null; prefillPendente: boolean }): boolean {
  return a.bomIgualAoServidor && a.cadBaseline !== null && a.cadSnapshot === a.cadBaseline && !a.prefillPendente;
}

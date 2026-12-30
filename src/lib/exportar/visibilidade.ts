// Regras PURAS (sem React, sem Supabase) de VISIBILIDADE das colunas do "Configurar guiado" do Exportar dados.
//
// OCULTAR ≠ APAGAR: coluna que não vale para o nível escolhido (`CampoExport.niveis`) ou que depende de um recurso desligado
// (`CampoExport.recurso`, ver ./recursos) fica OCULTA na tela e FORA do que vai ao servidor/arquivo — mas a preferência do usuário
// (`colunasPref`) nunca perde a chave por causa disso. Trocar de nível e voltar reapresenta a marcação.
//
// Uso na tela (Task 3):
//   visiveis   = camposVisiveis(catalogo, niveisSel, driver.niveis.map(n => n.valor))
//   colunasSel = ordenarColunas(colunasPref, ordemPref, visiveis.map(c => c.key))          // marcadas ∩ visíveis → servidor/arquivo
//   alternar/marcar/desmarcar → setColunasPref(mesclarMarcacao(colunasPref, visiveisKeys, novasMarcadasVisiveis, catalogoKeys))
//   arquivo (por aba/nível) e prévia → colunasDoNivel(colunas, nivel, catalogo); aviso de aba sem coluna → niveisSemColuna(colunas, niveisSel, catalogo)
//   dica sob os níveis → dicaOutroNivel(catalogo, niveisSel, niveisDoDriver)
import type { CampoExport } from "@/lib/integracao/campos-export";
import { ehColunaGradeDinamica } from "@/lib/exportar/grade-nivel";
import { ehColunaSlaDinamica, NIVEL_SLA } from "@/lib/exportar/sla-etapas";
import { RECURSOS, type RecursoExport } from "@/lib/exportar/recursos";

/** Quais recursos estão ligados (por nome). O default é `RECURSOS`; o parâmetro existe para teste e para a hora de ligar um recurso. */
export type RecursosLigados = Readonly<Record<RecursoExport, boolean>>;

/**
 * Colunas do catálogo VISÍVEIS para os níveis marcados, na ordem do catálogo.
 * Visível = NÃO `oculto` E (sem `recurso` OU o recurso está ligado) E (sem `niveis` OU `niveis` cruza com os níveis em jogo).
 * `oculto` = a coluna que o servidor ainda aceita mas a tela nunca oferece (ex.: `oc_pedido_m` do tecido): nunca é visível, em nenhum nível — e a marcação dela
 * que estiver na preferência do usuário fica guardada (como a de qualquer coluna oculta, ver `mesclarMarcacao`), mas nunca chega ao servidor.
 * Níveis em jogo = `niveisSel` ∩ `niveisDoDriver` (nível que o driver não oferece, ex. um "3" salvo na pref, é ignorado); se não sobrar
 * nenhum (nada marcado), vale a UNIÃO dos níveis do driver. Com 2 níveis marcados a lista é a união: visível se preenche em ≥ 1 deles.
 * Ex.: campo de nível ["3"] (tamanho) nunca aparece, porque nenhum driver oferece o nível 3.
 */
export function camposVisiveis(
  catalogo: readonly CampoExport[],
  niveisSel: readonly string[],
  niveisDoDriver: readonly string[],
  recursos: RecursosLigados = RECURSOS,
): CampoExport[] {
  const doDriver = new Set(niveisDoDriver);
  const marcados = niveisSel.filter((n) => doDriver.has(n));
  const emJogo = new Set(marcados.length > 0 ? marcados : niveisDoDriver);
  return catalogo.filter(
    (c) => !c.oculto && (!c.recurso || recursos[c.recurso]) && (!c.niveis || c.niveis.some((n) => emJogo.has(n))),
  );
}

/**
 * Nova preferência de colunas depois de uma ação NA TELA (alternar uma coluna, marcar tudo, marcar grupo, desmarcar):
 *   nova pref = (pref atual SEM as chaves visíveis) ∪ (visíveis marcadas).
 * As chaves OCULTAS que já estavam marcadas ficam (nunca se perde marcação por visibilidade); as visíveis passam a ser exatamente
 * `novasMarcadasVisiveis` (a que não é visível é ignorada: só quem a escondeu a muda). Chave fora do catálogo (pref de outra versão) também
 * fica, ao fim. Sem duplicata; as do catálogo saem na ordem de `ordemCatalogo`. Não muta as entradas.
 */
export function mesclarMarcacao(
  prefAtual: readonly string[],
  visiveisKeys: readonly string[],
  novasMarcadasVisiveis: readonly string[],
  ordemCatalogo: readonly string[],
): string[] {
  const visiveis = new Set(visiveisKeys);
  const todas = new Set<string>([
    ...prefAtual.filter((k) => !visiveis.has(k)),
    ...novasMarcadasVisiveis.filter((k) => visiveis.has(k)),
  ]);
  const doCatalogo = ordemCatalogo.filter((k) => todas.has(k));
  const noCatalogo = new Set(doCatalogo);
  const foraDoCatalogo = [...todas].filter((k) => !noCatalogo.has(k));
  return [...doCatalogo, ...foraDoCatalogo];
}

/**
 * Das `colunas` pedidas, as que valem para UM nível (a aba/nível do arquivo e a prévia do menor nível): `campo.niveis` ausente = vale em todos os
 * níveis; presente = só se inclui o `nivel`. Chave dinâmica de grade (`gplan__<tam>`/`greal__<tam>`, que o servidor devolve e não estão no
 * catálogo) e chave fora do catálogo PASSAM (a RPC já validou o que é válido). A coluna dinâmica POR ETAPA do SLA (`sla__<etapa>__<parte>`, pos-f) vale SÓ no nível
 * "5". Mantém a ordem recebida; não muta a entrada.
 */
export function colunasDoNivel(
  colunas: readonly string[],
  nivel: string,
  catalogo: readonly CampoExport[],
): string[] {
  const porKey = new Map(catalogo.map((c) => [c.key, c]));
  return colunas.filter((k) => {
    if (ehColunaSlaDinamica(k)) return nivel === NIVEL_SLA;
    if (ehColunaGradeDinamica(k)) {
      const mestre = porKey.get(k.startsWith("gplan__") ? "grade_qtd_planejada" : "grade_qtd_real");
      return !mestre || !mestre.niveis || mestre.niveis.includes(nivel);
    }
    const campo = porKey.get(k);
    return !campo || !campo.niveis || campo.niveis.includes(nivel);
  });
}

/**
 * Dos `niveisSel`, os níveis para os quais NENHUMA das `colunas` vale — a aba desse nível ficaria sem coluna e o arquivo a PULA (`baixarExport`; com uma
 * aba só o arquivo sai CSV). A tela usa isto para AVISAR na prévia ("as colunas marcadas só têm valor em …"). Mantém a ordem de `niveisSel`.
 */
export function niveisSemColuna(
  colunas: readonly string[],
  niveisSel: readonly string[],
  catalogo: readonly CampoExport[],
): string[] {
  return niveisSel.filter((n) => colunasDoNivel(colunas, n, catalogo).length === 0);
}

/**
 * Rótulos (ordem do catálogo) das colunas que só aparecem em OUTRO nível, para a dica sob os níveis ("Com o outro nível também aparecem: …"):
 * as visíveis na UNIÃO dos níveis do driver que NÃO são visíveis com os níveis marcados. Com todos os níveis marcados (ou nenhum) = lista vazia.
 * Não cita coluna que não aparece em nível nenhum (tamanho; recurso desligado). O texto da dica é montado pela tela.
 */
export function dicaOutroNivel(
  catalogo: readonly CampoExport[],
  niveisSel: readonly string[],
  niveisDoDriver: readonly string[],
  recursos: RecursosLigados = RECURSOS,
): string[] {
  const agora = new Set(camposVisiveis(catalogo, niveisSel, niveisDoDriver, recursos).map((c) => c.key));
  return camposVisiveis(catalogo, [], niveisDoDriver, recursos)
    .filter((c) => !agora.has(c.key))
    .map((c) => c.rotulo);
}

// F3.3 — "Enviar à Explosão" no Sheet unificado do Planejamento: o gate por etapa e a lista "Para enviar, falta".
// PORTA de ModeloDetailPanel.tsx:1405-1413 (gate), :1576-1598 (pendências/canEnviarCad), com as seções do Sheet do
// Planejamento no lugar das do acordeão do Dev. Decisão travada 10: com a chave LIGADA o gate usa a posição DERIVADA
// do card (`statusParaGate`), espelho do SQL `_explosao_envio_gate(_kanban_status_gate(...))` (F1
// 20260930140000_kanban_auto_3_motor.sql:842). Puro — tests/unit/planejamento-envio-explosao.test.ts.
import { podeEnviarExplosao } from "@/lib/kanban-status";
import type { Derivacao, KanbanAutoConfig } from "@/lib/kanban-auto";
import { gateDaDerivacao } from "@/lib/obrigatorios/gate";
import type { GradeRow, TecidoBlock } from "@/components/desenvolvimento/modelo-detail/types";
import type { Draft } from "@/components/planejamento/modelo-shared";
import type { SecaoSheetKey } from "./selos-secoes";
import { TEXTO_REPROVADO_EXPLOSAO } from "@/lib/erro-mensagem";
import { ehReprovadoNoGate } from "@/lib/reprovado";
import { requisitosOk } from "@/lib/kanban-condicoes";
import { equipeVisivel, pilotosSemData } from "@/lib/equipe/colaboradores";
import { rotuloObrigComOrigem } from "@/lib/obrigatorios/catalogo";
import { ehOrigemComprada } from "@/lib/origem";

/**
 * `reprovado` (leves L3, R14 msg reprovado): com a chave LIGADA, card em Reprovado não tem posição para os gates (P-190 A,
 * `statusParaGate` = null) — o motivo é o reprovado, não a etapa. `motivo` = o texto pronto para a tela (o mesmo do servidor,
 * `reprovado_explosao:` traduzido em erro-mensagem.ts); vazio quando `ok` ou `carregando`.
 */
export type GateEnvio = { ok: boolean; carregando: boolean; reqLabel: string; reprovado: boolean; motivo: string };

/** Pode enviar pela ETAPA? `statusCru` = status gravado com a Ordem de Criação enviada (null antes dela). */
export function gateEnvioExplosao(i: {
  cfg: KanbanAutoConfig;
  explosaoEnvioStatus: string | null | undefined;
  statusCru: string | null;
  derivacao: Derivacao | null;
  /** Condições do card E config da loja carregadas (`useFichaKanban.condProntas`). */
  condProntas: boolean;
  /** Leves L3 fix round 1 (A1, P-213 A): `status_planejamento` SALVO (`useFichaKanban.statusPlanejamento`) — reprovado no
   *  Planejamento nunca vai à Explosão (≡ SQL `_enviar_modelo_para_cad_core`). Ausente = regra de antes. */
  statusPlanejamento?: string | null;
}): GateEnvio {
  // Chave ligada sem as condições: a posição derivada ainda não é conhecida — não libera "no escuro" (o servidor
  // recusaria, mas o botão não pode prometer).
  if (i.cfg.kanban_automatico && !i.condProntas) return { ok: false, carregando: true, reqLabel: "", reprovado: false, motivo: "" };
  const statusGate = gateDaDerivacao(i.cfg.kanban_automatico, i.derivacao, i.statusCru, i.statusPlanejamento);
  const g = podeEnviarExplosao(i.cfg.status_kanban, i.explosaoEnvioStatus, i.statusCru, { statusGate });
  // ≡ SQL _enviar_modelo_para_cad_core (leves L3 + fix round 1 A1): reprovado no Planejamento, ou gate NULL + Dev em
  // 'reprovado' (normalizado) → recusa própria.
  const reprovado = !g.ok && statusGate === null && ehReprovadoNoGate(i.statusCru, i.statusPlanejamento);
  const motivo = g.ok ? "" : reprovado ? TEXTO_REPROVADO_EXPLOSAO : `Disponível a partir da etapa "${g.reqLabel}".`;
  return { ok: g.ok, carregando: false, reqLabel: g.reqLabel, reprovado, motivo };
}

/**
 * Fix round T7 (Important, RULING do controlador) — `secao` virou OPCIONAL: ausente = pendência SEM link (texto puro,
 * sem seção pra abrir). Único uso hoje: a grade cor × tamanho indisponível porque o módulo da origem (Produto Acabado/
 * Produto Importado) está desligado — a seção `grade_revenda` nem existe nesse caso (`secFicha.gradeComprado` depende
 * de `paOn`/`piOn` no orquestrador), então um link pra ela abriria uma seção que não está lá.
 */
export type PendenciaEnvio = {
  label: string;
  secao?: SecaoSheetKey;
  /**
   * Campos obrigatórios em 2 níveis (Task 9, item C): a chave do campo obrigatório que esta pendência cobra (`OBRIG_CAMPOS`). A barra ignora; o corvo a usa para tornar o item clicável (Task 10C).
   * A pendência que a lista já trazia (Categoria, Estilista…) ganha a chave em vez de aparecer 2 vezes.
   */
  obrigKey?: string;
};

/**
 * "Para enviar, falta" (Dev :1576-1595). F3.4 (D2): comprado também — só exige o que a loja deixou VISÍVEL p/ comprado
 * (`campoVisivel`, Dev :1583-1595) e a grade cor × tamanho (`secaoGrade`); os mínimos valem sempre. Cada pendência aponta
 * a seção do Sheet onde se resolve (o link abre a seção). `rotuloRef` = `useFieldLabels()("ref")`, como o Dev.
 */
export function pendenciasEnvioExplosao(i: {
  draft: Pick<Draft, "ref" | "nome" | "estilista_id" | "categoria_principal_id" | "data_desenho_tecnico" | "colaboradores" | "origem">;
  blocks: TecidoBlock[];
  grades: GradeRow[];
  rotuloRef: string;
  /** F3.4 — comprado: campo/seção visível p/ comprado (`revendaCampoVisivel`); ausente = interno (tudo exigido, como antes). */
  campoVisivel?: (key: string) => boolean;
  /** F3.4 — seção onde "grade preenchida" se resolve (comprado = "grade_revenda", a grade cor × tamanho). */
  secaoGrade?: SecaoSheetKey;
  /**
   * Fix round T7 (Important, RULING) — o card é comprado (revenda/importado), a seção "s4" está visível no Fluxo de
   * Revenda, MAS o módulo da FAMÍLIA (Produto Acabado p/ revenda, Produto Importado p/ importado) está desligado: a
   * grade nunca chega a existir/carregar (a query de `useGradeComprado` nem dispara — `moduloOn=false`) e a seção
   * `grade_revenda` some do Sheet (`secFicha.gradeComprado` continua `true` — vem só de "s4" — mas `vis.grade_revenda`
   * exige `paOn`/`piOn` também). SEM este parâmetro, "grade preenchida" ficaria PERMANENTE (a grade nunca preenche
   * sozinha) e o link apontaria para uma seção que não renderiza — Enviar travaria pra sempre, sem explicação.
   * Presente ⇒ troca o texto da pendência de grade por este (ex.: "Grade cor × tamanho indisponível — o módulo
   * Produto Acabado está desligado nesta loja; peça ao administrador.") e OMITE `secao` (sem link).
   */
  gradeIndisponivel?: string;
  /** F6 Fluxo 2 — cond_keys que a loja exige no Enviar à Explosão (tenant_config.explosao_requisitos); vazio = opt-in (nada muda). */
  explosaoRequisitos?: string[];
  /** F6 Fluxo 2 — mapa {cond_key: bool} do avaliador (avaliar_condicoes_kanban) para ESTE modelo. */
  satisfeitas?: Record<string, boolean>;
  /**
   * Campos obrigatórios em 2 níveis (Task 9, item C) — as CHAVES dos campos exigidos no envio que o rascunho ainda deixa vazios (`faltamAoVivoNoCard(…, "envio", …)`, que já devolve `[]` com
   * "Exigir também ao enviar" desligado). Cada uma soma uma pendência `{ label: <rótulo do catálogo>, obrigKey }`, sem link de seção; se a lista já traz uma pendência com o MESMO rótulo, ela ganha o `obrigKey`.
   */
  obrigFaltando?: string[];
}): PendenciaEnvio[] {
  const cv = i.campoVisivel ?? (() => true);
  const out: PendenciaEnvio[] = [];
  const d = i.draft;
  const vazio = (s: string | null | undefined) => (s ?? "").trim() === "";
  // F3.6 (Ruling R2) — a REF mora na seção "4. Códigos" (saiu de "Desenvolvimento").
  if (vazio(d.ref)) out.push({ label: i.rotuloRef, secao: "codigos" });
  if (vazio(d.nome)) out.push({ label: "Nome", secao: "info" });
  if (!d.estilista_id) out.push({ label: "Estilista", secao: "info" });
  if (!d.categoria_principal_id) out.push({ label: "Categoria", secao: "info" });
  // F3.4 — comprado afrouxa como o Dev (ModeloDetailPanel.tsx:1583-1595): tecido só com a seção "s2" visível, grade só
  // com "s4", cada data só se o campo estiver visível. No interno `cv` é sempre true (regra de antes, intocada).
  if (cv("s2")) {
    const temTecidoComVariante = i.blocks.some((b) => b.tipo === "tecido" && !!b.artigo_id && b.variantes.some((v) => !!v));
    const todosComVariante = i.blocks.filter((b) => !!b.artigo_id).every((b) => b.variantes.some((v) => !!v));
    if (!temTecidoComVariante) out.push({ label: "ao menos 1 tecido com variante", secao: "tecidos" });
    else if (!todosComVariante) out.push({ label: "1 variante em cada tecido/forro/entretela selecionado", secao: "tecidos" });
  }
  // Fix round T7 — `gradeIndisponivel` tem PRECEDÊNCIA sobre a checagem normal de Σgrade_total: com o módulo
  // desligado, a grade nunca carrega dado nenhum (fica sempre vazia) — checar Σ<=0 daria o mesmo resultado, mas o
  // texto/link errados; aqui a pendência é sobre o MÓDULO, não sobre "faltou preencher".
  if (cv("s4")) {
    if (i.gradeIndisponivel) out.push({ label: i.gradeIndisponivel });
    else if (i.grades.reduce((s, g) => s + (g.grade_total || 0), 0) <= 0) out.push({ label: "grade preenchida", secao: i.secaoGrade ?? "grade" });
  }
  if (cv("data_desenho_tecnico") && vazio(d.data_desenho_tecnico)) out.push({ label: "Data Desenho Técnico", secao: "desenvolvimento" });
  // Equipe dinâmica (Cronograma & Pilotos): a data só existe em linha de piloteiro. Mesma régua de antes (a Data do Piloto 1 era
  // exigida sempre; a do 2/3 só se o piloto estivesse aberto): ≥1 piloteiro na lista e TODA linha de piloteiro com data. Só quando o
  // bloco está visível (comprado esconde por padrão). Rótulo = o "Piloteiro N" denso da tela.
  if (equipeVisivel(cv)) {
    const semData = pilotosSemData(d.colaboradores);
    if (!(d.colaboradores ?? []).some((l) => l.tipo === "piloteiro")) out.push({ label: "ao menos 1 piloteiro com data", secao: "desenvolvimento" });
    for (const nome of semData) out.push({ label: `Data ${nome}`, secao: "desenvolvimento" });
  }
  // F6 Fluxo 2 — SOMA as condições que a loja configurou como requisito do Enviar à Explosão
  // (opt-in: sem config, nada muda). Texto PURO, sem link de seção: `CondicaoSecao` (das condições)
  // ≠ `SecaoSheetKey` (das pendências), então não dá para apontar a seção do Sheet aqui — o label da
  // condição já é informativo. `requisitosOk` ignora key desconhecida (filtra Boolean).
  if (i.explosaoRequisitos && i.explosaoRequisitos.length > 0) {
    const { faltando } = requisitosOk(i.explosaoRequisitos, i.satisfeitas ?? {});
    for (const cond of faltando) out.push({ label: cond.label });
  }
  // Campos obrigatórios do envio (Task 9, item C): uma pendência por chave; a que a lista já traz com o mesmo rótulo só ganha a chave (sem aparecer 2 vezes, e a 10C a usa).
  for (const k of i.obrigFaltando ?? []) {
    // Cor base / Cor apelido dizem ONDE preencher conforme a origem do card (interno = cadastro do tecido; comprado = variantes do produto), como o corvo; as outras chaves ficam com o rótulo do catálogo.
    const label = rotuloObrigComOrigem(k, ehOrigemComprada(d.origem));
    const jaTem = out.findIndex((p) => p.label.trim().toLowerCase() === label.trim().toLowerCase());
    if (jaTem >= 0) {
      if (out[jaTem].obrigKey === undefined) out[jaTem] = { ...out[jaTem], obrigKey: k };
    } else out.push({ label, obrigKey: k });
  }
  return out;
}

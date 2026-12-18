/**
 * corvo T2 (rodada de revisão) — ANCORA as travas de `itemEditavelAgora` NO JSX das telas. A permissão/trava do corvo é um ESPELHO do
 * que `PlanejamentoDetail`/`PrecoTabela`/`RevendaSetores`/`useFichaTecnica` fazem de verdade: se a tela mudar (trava nova, trava que
 * saiu), o corvo mentiria ("travado" para o que está livre, ou "pode" para o que está travado). Padrão de `ui-padroes-antidrift.test.ts`:
 * leitura de fonte, sem banco e sem servidor.
 *
 * Cada `it` junta DUAS coisas: (1) o trecho da tela (regex em IDENTIFICADORES, nunca em número de linha) e (2) a resposta de
 * `itemEditavelAgora` que depende dele — sozinha, a leitura de fonte passaria com ou sem o `permissao.ts` correto.
 * Se uma âncora quebrar: a tela mudou — releia o JSX, ajuste `permissao.ts` E o teste (e `t0-baseline.md`, seção (c), coluna "extra").
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { itemEditavelAgora, type TravasSheet } from "@/lib/corvo/permissao";

const DIR = "src/components/planejamento";
const PLAN_DETAIL = `${DIR}/PlanejamentoDetail.tsx`;
const lerFonte = (p: string) => readFileSync(p, "utf8");

const LIVRE: TravasSheet = {
  sheetSomenteLeitura: false, planBloqueado: false, devBloqueado: false, compartilhadoBloqueado: false, podeEditarDev: true,
  enviadoCad: false, reprovado: false, custoFechado: false, varejoFechado: false, travaIntegracao: new Set<string>(),
};
const com = (o: Partial<TravasSheet>): TravasSheet => ({ ...LIVRE, ...o });
const LIVRE_OK = { editavel: true, motivo: null };

describe("travas da tela × `itemEditavelAgora` — preço de venda (achado 1)", () => {
  it("o input do varejo trava SÓ por varejo fechado ou Integração `preco_venda` (interno E comprado); o custo fechado não entra", () => {
    const plan = lerFonte(PLAN_DETAIL);
    const tabela = lerFonte(`${DIR}/planejamento-detail/PrecoTabela.tsx`);
    const revenda = lerFonte(`${DIR}/planejamento-detail/RevendaSetores.tsx`);

    // a tela: `precoVendaFechado` = varejo fechado; a Integração vem de `travaIntegracao.has("preco_venda")`
    expect(plan).toMatch(/const varejoFechado = estaFechado\(fechamento\.preco_varejo\)/);
    expect(plan).toMatch(/precoVendaFechado=\{varejoFechado\}/);
    expect(plan).toMatch(/travaPrecoVenda=\{travaIntegracao\.has\("preco_venda"\)\}/);
    expect(tabela).toMatch(/const travaPrecoVenda = travaPrecoVendaIntegracao \|\| precoVendaFechado;/);
    expect(tabela).toMatch(/podeEditarPreco && !travaPrecoVenda && !precoImportadoOff/);
    expect(plan).toMatch(/varejoFechado=\{varejoFechado\}/);
    expect(plan).toMatch(/travaVarejo=\{travaIntegracao\.has\("preco_venda"\)\}/);
    expect(revenda).toMatch(/const travaVarejo = travaVarejoIntegracao \|\| varejoFechado;/);
    expect(revenda).toMatch(/disabled=\{planBloqueado \|\| !podeEditarPrecoComprado \|\| travaVarejo\}/);
    // negativo: `podeEditarPreco` NÃO depende do custo fechado (só `podeEditarCustos` ganha `&& !custoFechado`)
    expect(plan).toMatch(/const podeEditarPreco = editaVarejo && podeEditarPlanejamento;/);
    expect(plan).toMatch(/podeEditarCustos=\{podeEditarCustos && !custoFechado\} podeEditarPreco=\{podeEditarPreco\}/);

    // o corvo: mesma regra
    const k = "preco_venda_preenchido";
    expect(itemEditavelAgora(k, com({ custoFechado: true }))).toEqual(LIVRE_OK);
    expect(itemEditavelAgora(k, com({ varejoFechado: true })).editavel).toBe(false);
    expect(itemEditavelAgora(k, com({ travaIntegracao: new Set(["preco_venda"]) })).editavel).toBe(false);
  });
});

describe("travas da tela × `itemEditavelAgora` — custo fechado (achado 2)", () => {
  it("o custo fechado trava a ficha (tecidos, aviamentos, CAD, grade), a grade do comprado, o Enviar à Explosão e a M.O.", () => {
    const plan = lerFonte(PLAN_DETAIL);
    const ficha = lerFonte(`${DIR}/planejamento-detail/ficha/useFichaTecnica.ts`);

    // `ficha.podeEditar` (tecidos/aviamentos/CAD e grade do interno) e o custo fechado vem ANTES de permissão e de "enviado"
    expect(ficha).toMatch(/a\.custoFechado \? "custo_fechado"\s*\n\s*: a\.travaDev === "sem_permissao"/);
    expect(ficha).toMatch(/const podeEditar = carregado && motivoSomenteLeitura === null;/);
    // a composição inteira (BomSecoes) fica só-leitura
    expect(plan).toMatch(/<ReadOnlyScope value=\{perm\.sheetSomenteLeitura \|\| custoFechado\}>\s*\n\s*<BomSecoes/);
    // a grade do COMPRADO: o custo fechado vem antes da trava compartilhada
    expect(plan).toMatch(/: custoFechado\s*\n\s*\? "Custo fechado — reabra o custo \(em Preço e Custos\) para alterar a grade\."\s*\n\s*: perm\.compartilhadoBloqueado/);
    // o Enviar à Explosão espera a reabertura
    expect(plan).toMatch(/: custoFechado \? "Custo fechado — reabra o custo \(em Preço e Custos\) para enviar à Explosão\."/);
    // a M.O. (valores e Aprovar/Reprovar): `fieldset disabled={custoFechado}` dentro do `ReadOnlyScope` do editor
    expect(plan).toMatch(/<ReadOnlyScope value=\{perm\.sheetSomenteLeitura \|\| custoFechado\}>\s*\n\s*<fieldset disabled=\{custoFechado\} className="contents">/);

    const trava = { editavel: false, motivo: "travado porque o custo está fechado" };
    const t = com({ custoFechado: true });
    for (const k of ["tecido_planejado", "tecido_com_variante", "aviamento_definido", "grade_preenchida", "grade_todas_variantes", "cad_preenchido", "enviado_cad", "servico_mo_preenchido", "servico_aprovado", "servico_mo_decidido"]) {
      expect(itemEditavelAgora(k, t), k).toEqual(trava);
    }
    for (const origem of ["revenda", "importado"]) expect(itemEditavelAgora("grade_preenchida", t, { origem }), origem).toEqual(trava);
  });
});

describe("travas da tela × `itemEditavelAgora` — aprovar M.O. (achado 3)", () => {
  it("Aprovar/Reprovar mora no editor de M.O.: dentro do grupo só-leitura do Sheet e do fieldset compartilhado (a permissão própria só decide se há botão)", () => {
    const plan = lerFonte(PLAN_DETAIL);
    const editor = lerFonte(`${DIR}/MaoObraEditor.tsx`);

    expect(plan).toMatch(/const moReadOnly = perm\.sheetSomenteLeitura \|\| custoFechado \|\| perm\.compartilhadoBloqueado;/);
    expect(plan).toMatch(/<fieldset disabled=\{perm\.compartilhadoBloqueado\} className="contents">\s*\n\s*<MaoObraEditor/);
    expect(plan).toMatch(/podeAprovar=\{isEdit && podeAprovarMaoObra\}/);
    expect(plan).toMatch(/const podeAprovarMaoObra = canEdit\("producao_servico_aprovacao"\);/);
    // os botões estão no editor, que a tela entrega DENTRO do grupo A (`fieldset disabled={perm.sheetSomenteLeitura}`)
    expect(editor).toMatch(/aria-label="Aprovar"[^>]*disabled=\{rowPending \|\| !persistida \|\| vaiReabrir\}/);
    expect(plan).toMatch(/<fieldset disabled=\{perm\.sheetSomenteLeitura\} className=\{cn\("space-y-6 min-w-0 border-0 p-0 m-0", barraPonteiroFora\)\} data-testid="sheet-grupo-antes-peca-teste">/);

    for (const k of ["servico_aprovado", "servico_mo_decidido"]) {
      expect(itemEditavelAgora(k, com({ sheetSomenteLeitura: true })).editavel, `${k} sheetSomenteLeitura`).toBe(false);
      expect(itemEditavelAgora(k, com({ compartilhadoBloqueado: true })).editavel, `${k} compartilhadoBloqueado`).toBe(false);
      expect(itemEditavelAgora(k, com({ custoFechado: true })).editavel, `${k} custoFechado`).toBe(false);
    }
  });
});

describe("travas da tela × `itemEditavelAgora` — Reprovado (achado 4)", () => {
  it("Reprovado só barra o Enviar à Explosão e esconde a REF; `isReprovado` só abre o 'Motivo do Cancelamento' (nenhum fieldset trava por ele)", () => {
    const plan = lerFonte(PLAN_DETAIL);
    const kanban = lerFonte(`${DIR}/planejamento-detail/ficha/useFichaKanban.ts`);
    const envio = lerFonte(`${DIR}/planejamento-detail/ficha/envio-explosao.ts`);
    const etapa = lerFonte(`${DIR}/planejamento-detail/ficha/etapa-kanban.ts`);

    // o único consumidor de `isReprovado` no Sheet é o bloco do Motivo do Cancelamento
    expect([...plan.matchAll(/isReprovado/g)]).toHaveLength(1);
    expect(plan).toMatch(/isEdit && podeVerDev && kanbanCard\.isReprovado && semeado && \(\s*\n\s*<fieldset disabled=\{devBloqueado\} className="contents">\s*\n\s*<MotivoCancelamento/);
    // e nenhum `disabled={…}` do Sheet cita Reprovado
    expect(plan).not.toMatch(/disabled=\{[^}]*[Rr]eprovado/);
    // `isReprovado` = só o status do Dev (`statusEfetivo`); o gate de envio e a REF usam Dev OU Planejamento (`ehReprovadoNoGate`)
    expect(kanban).toMatch(/isReprovado: !lancado && statusEfetivo === "reprovado"/);
    expect(envio).toMatch(/const reprovado = !g\.ok && statusGate === null && ehReprovadoNoGate\(i\.statusCru, i\.statusPlanejamento\);/);
    expect(plan).toMatch(/statusPlanejamento: kanbanCard\.statusPlanejamento,/);
    expect(etapa).toMatch(/statusParaGate\(o\.cfg\.kanban_automatico, o\.derivacao, o\.statusEfetivo, o\.statusPlanejamento\)/);

    const t = com({ reprovado: true });
    for (const k of ["ref", "enviado_cad"]) expect(itemEditavelAgora(k, t).motivo, k).toBe("travado porque o card está Reprovado");
    for (const k of ["categoria_definida", "tecido_planejado", "lancado", "servico_aprovado", "preco_venda_preenchido", "__sheet_plan", "__sheet_dev"]) {
      expect(itemEditavelAgora(k, t), k).toEqual(LIVRE_OK);
    }
  });
});

// F3.2/F3.3 — seções vindas do Desenvolvimento no Sheet unificado (Tecidos/Forros/Entretelas · Aviamentos · Insumos ·
// Grade · CAD), na ordem do mockup aprovado. Reusa os componentes só-props do Dev SEM modificá-los (Tecidos = cópia local
// TecidosBomSecao, decisão F3 #10; CAD = CadTecidosSection da Produção). Somente-leitura pela trava ÚNICA (R2): sem
// permissão ou enviado à Explosão (F3.1 — o "Editar" destrava BOM e CAD). Avisos = os da F3.1 (`AvisoCamposDev`).
// "Apagar grade preenchida?" portado do Dev (:3221-3237).
import type { ReactNode } from "react";
import { AlertTriangle, Info, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { ModeloAviamentosSection } from "@/components/desenvolvimento/modelo-detail/ModeloAviamentosSection";
import { ModeloEtiquetasSection } from "@/components/desenvolvimento/modelo-detail/ModeloEtiquetasSection";
import { ModeloGradeSection } from "@/components/desenvolvimento/modelo-detail/ModeloGradeSection";
import { CadTecidosSection } from "@/components/producao/cad/CadTecidosSection";
import type { EstoqueArtigo } from "@/components/planejamento/planejamento-detail/campos";
import { AvisoCamposDev } from "./AvisoCamposDev";
import { TecidosBomSecao } from "../TecidosBomSecao";
import type { FichaTecnica } from "../useFichaTecnica";
import { SecaoBom } from "./SecaoBom";
import { SeloBadge } from "./SeloBadge";
import { GradeComparativoBloco } from "../GradeComparativoBloco";
import type { SecaoSheetKey } from "../selos-secoes";
import { SECOES_FICHA_INTERNO, type SecoesFicha } from "@/components/planejamento/planejamento-detail/comprado";
import type { TamanhoTipo } from "@/lib/tamanho";
import { gradeMapa, gradeTotal } from "@/lib/insumo-tamanho";
import { sugestaoConsumo } from "@/lib/consumo-sugestao";
import { cadPreenchidoParaBloco } from "../ficha-cad";
import { idsDasMarcas } from "../ficha-calc";
import { useNomesUsuarios } from "@/hooks/useNomesUsuarios";
import { useStoreTimezone } from "@/hooks/useStoreTimezone";
import { fmtDataHoraFuso } from "@/lib/audit-legivel";
import { TEXTO_EXP_TRAVA } from "@/lib/exp-trava";

// Avisos da trava ÚNICA (R2), IGUAIS aos da F3.1 (`AvisoCamposDev`): sem a trava interina "tem CAD", o "Editar" destrava
// BOM e CAD como os demais campos do Dev (F3.3) — "enviado" usa a MESMA frase.
function AvisoSomenteLeitura({ motivo }: { motivo: FichaTecnica["motivoSomenteLeitura"] }) {
  if (motivo === "permissao") return <AvisoCamposDev motivo="sem_permissao" />;
  if (motivo === "enviado") return <AvisoCamposDev motivo="enviado" />;
  // Recebimento confirmado na Expedição (Deploy F / 71º): material e grade planejada travam; o aviso âmbar com o atalho fica UMA vez, no topo do card (Informações Gerais) — aqui só a linha curta de cada seção.
  if (motivo === "exp_trava") {
    return (
      <p data-testid="aviso-exp-trava-secao" className="rounded-md border border-dashed px-3 py-2 text-xs text-muted-foreground">
        {TEXTO_EXP_TRAVA}
      </p>
    );
  }
  // Custo fechado (Task 4): a composição inteira trava; só reabrir o custo (em "Preço e Custos") destrava.
  if (motivo === "custo_fechado") {
    return (
      <p data-testid="aviso-custo-fechado" className="rounded-md border border-dashed px-3 py-2 text-xs text-muted-foreground">
        Custo fechado: a ficha fica travada. Para alterar, reabra o custo na seção “Preço e Custos”.
      </p>
    );
  }
  return null;
}

// Ruling 85 / P-57 (delta da sobra) — a distribuição por loja do plano: carregando ("o Salvar espera") ou com ERRO ("Tentar de novo"; Salvar travado até uma leitura bem-sucedida).
export function AvisoDistribuicao({ d }: { d: FichaTecnica["distribuicao"] }) {
  if (!d.pendente) return null;
  if (!d.erro) {
    return (
      <p className="flex items-center gap-2 py-1 text-xs text-muted-foreground" data-testid="aviso-distribuicao-carregando">
        <Loader2 className="h-3.5 w-3.5 animate-spin" />Carregando a distribuição por loja… A grade e o Salvar esperam.
      </p>
    );
  }
  return (
    <div role="alert" data-testid="aviso-distribuicao-erro" className="flex flex-wrap items-center gap-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-800 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-300">
      <span>Não foi possível carregar os dados. O Salvar fica travado até carregar.</span>
      <Button type="button" variant="outline" size="sm" disabled={d.tentando} onClick={d.tentarDeNovo}>{d.tentando ? "Tentando…" : "Tentar de novo"}</Button>
    </div>
  );
}

// Ficha ainda não carregada; se a query do CAD falhou, diz (a carga espera o CAD — Task 4 — e não pode ficar muda).
function Carregando({ erro }: { erro: boolean }) {
  return erro ? (
    <p className="flex items-center gap-1.5 py-2 text-xs text-destructive">
      <AlertTriangle className="h-3.5 w-3.5 shrink-0" />Não foi possível carregar o CAD — recarregue o card.
    </p>
  ) : (
    <p className="flex items-center gap-2 py-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Carregando…</p>
  );
}

export function BomSecoes({ ficha, modeloId, estoque, ordemEnviada, proporcoes, numeros, visiveis, tamanhoTipo, avisoGradeLacrada }: {
  ficha: FichaTecnica;
  modeloId: string;
  estoque: Record<string, EstoqueArtigo>;
  /** `modelos.ordem_criacao_enviada` — antes dela, avisa que cor+grade já reservam tecido. */
  ordemEnviada: boolean;
  /**
   * DESVIO do brief (Step 3 pedia expor `proporcoes` no retorno de `useFichaTecnica`, mas essa task foi
   * instruída a NÃO tocar em `useFichaTecnica.ts` — arquivo em revisão da Task 7 em paralelo). `proporcoes`
   * já é um parâmetro de ENTRADA de `useFichaTecnica` (`a.proporcoes`, vindo do `Draft` do Planejamento —
   * `useFichaBom.ts:366` grava em `draft.proporcoes`), então quem monta `<BomSecoes>` já tem o mesmo valor
   * à mão (o `Draft` do Planejamento) sem precisar que o orquestrador o devolva. Ver task-9-report.md.
   */
  proporcoes: Record<string, number>;
  /** F3.3 — numeração dinâmica do Sheet (selos-secoes.ts `numerarSecoes`). */
  numeros?: Partial<Record<SecaoSheetKey, number>>;
  /** F3.4 — seções desta origem (`secoesFicha`): comprado segue o "Fluxo de Revenda" e nunca tem a grade do Tecido 1. */
  visiveis?: SecoesFicha;
  /** P-120 A (plano `2026-09-29-tamanho-em`, Tarefa 7) — `draft.tamanho_tipo`, passado pro `ModeloGradeSection` da
   *  seção Grade (a Grade do card INTERNO no Sheet do Planejamento mostra só o lado escolhido). Sem valor = a seção
   *  mostra todos os tamanhos (comportamento de hoje, `ModeloGradeSection` sem a prop). */
  tamanhoTipo?: TamanhoTipo | null;
  /** Lacrado (dez/2026, Task 6) — o texto do aviso da grade travada ("Grade travada: produto lacrado por …"); só aparece com `ficha.gradeLacrada`. Fica FORA do `corpo()` (fieldset): é texto, não controle. */
  avisoGradeLacrada?: string | null;
}) {
  // E1 (delta da sobra §13.7) — o NOME de quem confirmou a sobra / colocou o total (só leitura, `public.users`) e a data no fuso da loja. Hooks ANTES do retorno antecipado.
  const nomeDe = useNomesUsuarios(idsDasMarcas(ficha.dados.gradesData));
  const tzLoja = useStoreTimezone();
  const fmtData = (iso: string) => fmtDataHoraFuso(iso, tzLoja).slice(0, 10);
  if (!ficha.habilitada) return null;
  const { estado, handlers, dados } = ficha;
  const vv = visiveis ?? SECOES_FICHA_INTERNO;
  // urg R1: grade do modelo p/ o aviso do insumo vinculado a um tamanho que ela não tem (comprado: grade externa => total 0 => sem aviso).
  const gradeInfo = { mapa: gradeMapa(estado.grades), total: gradeTotal(estado.grades) };
  // Consumo zerado: o CAD sugere o consumo do BOM (seção "Tecidos", o nível de cima) do bloco de mesmo tipo+número — só com o
  // Consumo CAD em 0 (`sugestaoConsumo`). A % loss do bloco vai junto no "Reutilizar" (o servidor grava consumo e perda do CAD no BOM).
  const sugestaoCad = (t: { tipo: string; numero: number; consumo_cad: number }) => {
    const b = estado.blocks.find((x) => x.tipo === t.tipo && x.numero === t.numero);
    const consumo = sugestaoConsumo({ atual: t.consumo_cad, planejado: b?.consumo });
    if (consumo === null) return null;
    return { consumo, loss_percent: Number(b?.loss_percent ?? 0), onde: `${Number(b?.loss_percent ?? 0) > 0 ? "(e a perda) " : ""}${numeros?.tecidos ? `na seção ${numeros.tecidos}` : "na seção Tecidos / Forros / Entretelas"}` };
  };
  const carregando = !ficha.carregado;
  // Lote B (revisão do commit 6fac668, I1) — uma recarga do CAD que FALHA depois de já ter carregado uma vez
  // (foco, invalidação pós-Salvar, Realtime) não regride `ficha.carregado` (`bom.hidratado`/`cad.hidratado` são
  // state, não voltam a `false` sozinhos), mas `motivoSomenteLeitura` vira `"carregando"` (`!dados.cadFetched`,
  // que SIM reflete o `isSuccess` da query em erro) — sem este ramo, `AvisoSomenteLeitura` não trata `"carregando"`
  // (só "permissao"/"enviado") e devolve `null`: o BOM e o CAD ficam travados (`podeEditar=false`) SEM aviso.
  const corpo = (node: ReactNode) => (carregando || ficha.motivoSomenteLeitura === "carregando" ? <Carregando erro={dados.cadErro} /> : (
    <>
      <AvisoSomenteLeitura motivo={ficha.motivoSomenteLeitura} />
      <fieldset disabled={!ficha.podeEditar} className="contents">{node}</fieldset>
    </>
  ));

  return (
    <>
      {/* O aviso da distribuição por loja (com o "Tentar de novo") NÃO mora aqui: estas seções ficam no grupo A do Sheet, que o `fieldset disabled` desabilita para quem só edita a Peça Teste — o botão
          herdava o disabled. O `PlanejamentoDetail` o renderiza (`AvisoDistribuicao`, exportado acima) FORA desse fieldset (revisão final da E1, pré-deploy). */}
      <SecaoBom id="tecidos" titulo="Tecidos / Forros / Entretelas" numero={numeros?.tecidos} selo={ficha.selos.tecidos && <SeloBadge selo={ficha.selos.tecidos} />} oculta={!vv.tecidos}>
        {!carregando && !ordemEnviada && ficha.podeEditar && (
          <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            As cores e a grade deste modelo já reservam tecido no estoque, mesmo antes da Ordem de Criação.
          </p>
        )}
        {corpo(
          <TecidosBomSecao
            modeloId={modeloId}
            blocks={estado.blocks}
            artigos={dados.artigos}
            artigosForro={dados.artigosForro}
            artigosEntretela={dados.artigosEntretela}
            categoriasPorArtigo={dados.categoriasPorArtigo}
            grades={estado.grades}
            onChangeBlock={handlers.updateBlock}
            onChangeVariante={handlers.updateBlockVariante}
            onChangeOcLinks={handlers.updateBlockOcLinks}
            camposCopiados={ficha.camposCopiados}
            onCampoEditado={ficha.onCampoEditado}
            estoque={estoque}
            disabled={!ficha.podeEditar}
            travaTecido1={ficha.gradeLacrada ? ficha.travaTecido1 : undefined}
            planTecidoConsumo={dados.planTecidoConsumo}
            cadPreenchidoPorLinha={(tipo, numero) => cadPreenchidoParaBloco(ficha.cad.linhas, tipo, numero)}
          />,
        )}
      </SecaoBom>

      <SecaoBom id="aviamentos" titulo="Aviamentos" numero={numeros?.aviamentos} selo={ficha.selos.aviamentos && <SeloBadge selo={ficha.selos.aviamentos} />} oculta={!vv.aviamentos}>
        {corpo(
          <ModeloAviamentosSection
            rows={estado.aviamentos}
            aviamentos={dados.aviamentos}
            onChangeRow={handlers.updateAviamento}
            onAdd={handlers.addAviamento}
            onRemove={handlers.removeAviamento}
            camposCopiados={ficha.camposCopiados}
            onCampoEditado={ficha.onCampoEditado}
          />,
        )}
      </SecaoBom>

      <SecaoBom id="insumos" titulo="Insumos" numero={numeros?.insumos} selo={ficha.selos.insumos && <SeloBadge selo={ficha.selos.insumos} />} oculta={!vv.insumos}>
        {corpo(
          <ModeloEtiquetasSection
            rows={estado.etiquetas}
            etiquetas={dados.etiquetaOpts}
            etiquetaMap={dados.etiquetaMap}
            onChangeRow={handlers.updateEtiqueta}
            onAdd={handlers.addEtiqueta}
            onRemove={handlers.removeEtiqueta}
            camposCopiados={ficha.camposCopiados}
            onCampoEditado={ficha.onCampoEditado}
            gradeInfo={gradeInfo}
            comprado={ficha.isComprado}
          />,
        )}
      </SecaoBom>

      <SecaoBom id="grade" titulo="Grade" numero={numeros?.grade} selo={ficha.selos.grade && <SeloBadge selo={ficha.selos.grade} />} oculta={!vv.gradeTecido}>
        {/* Quem não pode editar a ficha (só lê, custo fechado, já na Explosão) já vê a grade só de leitura: "reabra o lacrado" não lhe diz nada — o aviso é de quem EDITARIA. */}
        {ficha.gradeLacrada && ficha.podeEditar && avisoGradeLacrada && (
          <p data-testid="aviso-grade-lacrada" className="flex items-start gap-1.5 rounded-md border border-dashed px-3 py-2 text-xs text-muted-foreground">
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />{avisoGradeLacrada}
          </p>
        )}
        {corpo(
          // Ruling 85: enquanto a distribuição por loja não chegou, a Grade fica TRAVADA (digitar o total/a proporção daria a conta nova numa cor que é distribuída).
          // Lacrado (Task 6): o fieldset de FORA trava a grade inteira de um card fechado (proporção, total, células, "Cálculo automático" — todos inputs nativos); o de dentro segue sendo o da distribuição.
          <fieldset disabled={ficha.gradeLacrada} className="contents">
          <fieldset disabled={ficha.distribuicao.pendente} className="contents">
          <ModeloGradeSection
            tamanhos={dados.tamanhos}
            proporcoes={proporcoes}
            onChangeProporcao={handlers.updateProporcao}
            grades={estado.grades}
            onChangeGradeTotal={handlers.updateGradeTotal}
            onChangeGradeCell={handlers.updateGradeCell}
            tecido1Variantes={ficha.tecido1Info}
            estadoDaCor={ficha.estadoDaCor}
            nomeDe={nomeDe}
            fmtData={fmtData}
            gradeAuto={ficha.gradeAuto}
            onToggleGradeAuto={handlers.toggleGradeAuto}
            camposCopiados={ficha.camposCopiados}
            onCampoEditado={ficha.onCampoEditado}
            tamanhoTipo={tamanhoTipo}
          />
          </fieldset>
          </fieldset>,
        )}
        {/* F5-2 (Task 5) — comparativo Programada | CAD | PCP | CQ. FORA do `corpo()`: a trava do BOM (`ficha.podeEditar`, que cai
            após a Explosão) não vale aqui — a Programada tem permissão própria (Planejamento OU Desenvolvimento, no servidor). Só
            aparece depois da Ordem de Criação; a grade planejada acima segue intocada. */}
        <GradeComparativoBloco modeloId={modeloId} ordemEnviada={ordemEnviada} tamanhoTipo={tamanhoTipo} gradeLacrada={ficha.gradeLacrada} />
      </SecaoBom>

      {/* F3.3 — seção CAD (Dev :2881-2912): o MESMO `CadTecidosSection` (reusado SEM modificar — decisão 8), sem a coluna
          "a Separar/Enviar" (é da Explosão). Grava no MESMO Salvar do BOM (decisão F3 #7). Antes da Ordem de Criação e
          sem CAD fica só-leitura (D2 — o Planejamento não cria o CAD antes da Ordem). */}
      <SecaoBom id="cad" titulo="CAD" numero={numeros?.cad} selo={ficha.seloCad && <SeloBadge selo={ficha.seloCad} />} oculta={!vv.cad}>
        {corpo(
          ficha.cad.linhas.length === 0 ? (
            <p className="py-2 text-sm text-muted-foreground">Nenhum tecido/variante planejado neste modelo. Adicione tecidos na seção Tecidos / Forros / Entretelas.</p>
          ) : (
            <>
              {ficha.gradeExterna && (
                <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
                  <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  {/* Fix round T7 (M3b) — a nota original dizia sempre "nasce no recebimento do pedido (OC)", mas
                      DEPOIS do Enviar à Explosão do comprado (D2), o CAD deste card foi criado pelo PRÓPRIO Enviar
                      (`enviar_modelo_para_cad`), não pelo recebimento — o texto ficava desatualizado/incorreto
                      assim que `ficha.motivoSomenteLeitura === "enviado"` (a trava única que marca "já foi enviado").
                      Antes de enviar, a origem real É o recebimento da OC (`receber_oc_p_acabado`, invariante #13). */}
                  {ficha.motivoSomenteLeitura === "enviado"
                    ? "Produto comprado: este CAD foi criado ao enviar o card à Explosão — aqui ele é só leitura."
                    : "Produto comprado: o CAD nasce no recebimento do pedido (OC) — aqui ele é só leitura."}
                </p>
              )}
              {ficha.cadAntesDaOrdem && (
                <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
                  <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  O CAD é criado depois da Ordem de Criação — até lá esta seção só mostra o que os tecidos vão levar.
                </p>
              )}
              <CadTecidosSection
                tecidos={ficha.cad.linhas}
                updateTec={ficha.cad.handlers.updateTec}
                updateVar={ficha.cad.handlers.updateVar}
                autoFolhas={ficha.cad.autoFolhas}
                onToggleAutoFolhas={ficha.cad.handlers.setAutoFolhas}
                readOnly={!ficha.cadGravavel}
                hideSeparar
                sugestaoPorLinha={sugestaoCad}
              />
            </>
          ),
        )}
      </SecaoBom>

      <AlertDialog open={!!ficha.confirmGrade} onOpenChange={(o) => { if (!o) ficha.setConfirmGrade(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Apagar grade preenchida?</AlertDialogTitle>
            <AlertDialogDescription>{ficha.confirmGrade?.msg}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => { ficha.confirmGrade?.onConfirm(); ficha.setConfirmGrade(null); }}>
              Continuar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

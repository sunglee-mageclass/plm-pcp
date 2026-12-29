/**
 * ExplosaoDetail — painel enxuto para a tela de Explosão.
 *
 * Carrega os dados do CAD do modelo e apresenta:
 *   - Informações do modelo (somente leitura)
 *   - Tecidos/Variantes com APENAS "Metr. a Separar/Enviar" editável (readOnly=true)
 *   - Botão "Ficha de Corte" (imprime via printWithImages)
 *   - Botão "Enviar ao Corte" (salva metragem_enviada → baixar_estoque_tecido_corte)
 *
 * NÃO mostra grade, aviamentos, etiquetas, nem permite editar CAD completo.
 * Usa CadEditor apenas para impressão e leitura de dados.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useIsFetching, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useDirtySnapshot } from "@/hooks/useDirtySnapshot";
import { AlertTriangle, ArrowLeft, ImageIcon, Pencil, Printer, RotateCcw, Save, Send } from "lucide-react";
import { toast } from "sonner";
import { useReadOnly } from "@/components/RequirePermission";
import { BotaoLeitura, BotaoNavegacao } from "@/components/shared/leitura-navegavel";
import {
  PREFIXO_EXPLOSAO_ESVAZIAR_ENVIADO,
  PREFIXO_EXPLOSAO_MUDA_BAIXA,
  PREFIXO_EXPLOSAO_REV_OBRIGATORIA,
  PREFIXO_EXPLOSAO_SEM_CONFERENCIA,
  PREFIXO_EXPLOSAO_VERSAO_ANTIGA,
  contagensExplosao,
  TEXTO_CONEXAO_AO_CONFIRMAR_BAIXA,
  detalheExplosao,
  ehFalhaDeConexao,
  mensagemErro,
  textoExplosaoEsvaziarEnviado,
} from "@/lib/erro-mensagem";
import { corApelidoLabel, varianteLabel } from "@/lib/variante";
import { fmtNum } from "@/lib/format";
import { TEXTO_EXPLOSAO_DIFERE_CARD } from "@/lib/grade-comprado";
import { TEXTO_EXPLOSAO_NAO_CONFERIU_CARD, chaveDaGrade, gradeDifereDoCard, gradesCanonicas, linhasDaDiferenca } from "@/components/producao/explosao/grade-card";
import { ROTULO_BAIXA_DIFERENTE, baixaDiferenteDoCad, linhasBaixaDiferente, situacaoExplosao } from "@/lib/explosao";
import {
  avisosDaSituacao,
  mudaEstoque,
  mudancaDeEstoque,
  resumoConfirmacao,
  semConferenciaDepois,
  type BaixaBase,
  type BaixaRascunho,
  type BlocoResumo,
} from "@/lib/explosao-baixa";
import { cn } from "@/lib/utils";
import { comRotuloColecao } from "@/lib/colecao-rotulo";
import { supabase } from "@/integrations/supabase/client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ModeloPhoto } from "@/components/producao/cad/shared";
import { TEXTO_EXP_TRAVA } from "@/lib/exp-trava";
import { useExpTrava, invalidarExpTrava } from "@/hooks/useExpTrava";
import { AvisoExpTrava } from "@/components/shared/AvisoExpTrava";
import { fotoPrincipal } from "@/lib/foto-principal";
import { ExplosaoMetragemSection } from "@/components/producao/explosao/ExplosaoMetragemSection";
import { ExplosaoAviamentosSection } from "@/components/producao/explosao/ExplosaoAviamentosSection";
import { ExplosaoInsumosSection, type InsumoLinha } from "@/components/producao/explosao/ExplosaoInsumosSection";
import { useTamanhoVinculadoInsumos } from "@/hooks/useTamanhoVinculadoInsumos";
import { linhaInsumoExplosao } from "@/lib/insumo-tamanho";
import { agruparAviamentosExplosao, chaveVarianteAviamento, separarPorGrupoDoCad } from "@/lib/explosao-aviamentos";
import {
  listaFaltam,
  nomesSemConferencia,
  planejadasParaPreencher,
  rotuloLinhaAviamento,
  rotuloLinhaInsumo,
  somaConferidos,
  textoFaltamConferir,
  type Conferido,
} from "@/lib/explosao-conferencia";
import { chaveParInsumo, mapaFatorPorPar } from "@/lib/loss-qtd";
import { SituacaoChip } from "@/components/producao/explosao/SituacaoChip";
import { BaixaDiferenteChip } from "@/components/producao/explosao/BaixaDiferenteChip";
import { CHAVE_BAIXA_DIFERENTE, useBaixaDiferente } from "@/components/producao/explosao/useBaixaDiferente";
import { CadFichaCorte } from "@/components/producao/cad/CadFichaCorte";
import { VersaoBadge } from "@/components/shared/VersaoBadge";
import { Breadcrumb } from "@/components/shared/Breadcrumb";
import { UnsavedIndicator } from "@/components/shared/UnsavedIndicator";
import { ColabPresenceOverlay } from "@/components/shared/ColabPresenceOverlay";
import { CursoresDoRegistro } from "@/components/shared/CursoresDoRegistro";
import { ColabBanner } from "@/components/shared/ColabBanner";
import { useColabRegistro } from "@/hooks/useColabRegistro";
import { mergeDraft, type Conflito } from "@/lib/colab/merge";
import { Card } from "@/components/ui/card";
import { erroValidacao } from "@/components/produto-acabado/shared";
import { pathDoElemento } from "@/lib/colab/colab-field-path";
import { printWithImages } from "@/lib/print";
import { useActiveTenantId } from "@/hooks/useActiveTenantId";
import { useObrigConfig } from "@/hooks/useObrigConfig";
import { rotulosDasFaltas } from "@/lib/obrigatorios/erro";
import { textoAvisoEnvioPcp } from "@/components/planejamento/planejamento-detail/ficha/obrigatorios-ficha";
import { chavesDaRecusaDoEnvio, faltasDoEnvioNoCard, lerParaPrevia, precisaChecarEnvio } from "@/components/producao/explosao/obrigatorios-envio-pcp";
import { useLancamentoOpcoes } from "@/hooks/useLancamentoOpcoes";
import { nomeLancamento } from "@/lib/lancamentos-opcoes";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import type { TecidoRow, GradeRow, VarianteRow, AviamentoRow } from "@/components/producao/cad/types";
import { calcCusto } from "@/components/producao/cad/types";

type Props = {
  modeloId: string;
  onEnviado: () => void;
  /** Fechar guardado (Voltar): passa pelo requestClose do pai (confirma se houver edição). */
  onClose?: () => void;
  /** Reporta ao pai (que dona o Sheet) se há edições de metragem pendentes. */
  onDirtyChange?: (dirty: boolean) => void;
};

// ── Merge de conflito colaborativo (Fase 3, set/2026) ──────────────────────────────────────
// As 3 seções da Explosão têm formatos BEM diferentes (array de tecidos com variantes
// aninhadas vs. 2 mapas rasos) — em vez de reimplementar um merge por-célula pra cada shape,
// tratamos cada seção como um "ColabBlob" GRÃO-GROSSO (3 campos, cada um comparado como
// unidade única pelo `mergeDraft` já existente): não-tocada + servidor mudou → adota o fresco
// inteiro; tocada + diverge do fresco → conflito ALL-OR-NOTHING daquela seção inteira (mantém
// o meu). `metragemBlob` é um mapa DERIVADO de `tecidos` (chave = id da variante do CAD, só os
// campos que o payload realmente salva — metragem_enviada/quantidade_folhas — não o tecido
// inteiro, que tem campos read-only tipo preco/custo_cad que nunca mudam por aqui e só
// gerariam ruído de comparação). `aviBlob`/`etiBlob` são os próprios mapas de estado (já no
// formato certo). Comparação por valor via `igual()` (dentro do mergeDraft) — objeto de chave
// ausente ≈ ausente (paridade OTB).
type MetragemBlob = Record<string, { metragem_enviada: number; quantidade_folhas: number }>;
type ExplosaoColabBlob = {
  metragemBlob: MetragemBlob;
  // null = VAZIO (ninguém conferiu), diferente de 0 (conferido): o 3-vias compara os dois como valores distintos (`igual` só funde null/ausente)
  aviBlob: Record<string, Conferido>;
  etiBlob: Record<string, Conferido>;
};

function metragemBlobDeTecidos(tecidos: TecidoRow[]): MetragemBlob {
  const out: MetragemBlob = {};
  for (const t of tecidos) {
    for (const v of t.variantes) {
      if (!v.id) continue; // linha nova sem id (não deveria ocorrer aqui — tecidos vêm do CAD) — ignora
      out[v.id] = { metragem_enviada: Number(v.metragem_enviada) || 0, quantidade_folhas: Number(v.quantidade_folhas) || 0 };
    }
  }
  return out;
}

/** Reidrata `tecidos` com os valores de metragem/folhas de um `MetragemBlob` — usado ao ADOTAR
 *  o fresco de uma seção não-tocada: aplica os NÚMEROS sobre a ÁRVORE REAL recém-carregada
 *  (cadTecidos), nunca o objeto de comparação (lição do OTB — comparar normalizado, aplicar a
 *  árvore real: preserva nome/cor/ordem/custo/etc. que o blob não carrega). */
function aplicarMetragemBlobEmTecidos(tecidos: TecidoRow[], blob: MetragemBlob): TecidoRow[] {
  return tecidos.map((t) => ({
    ...t,
    variantes: t.variantes.map((v) => {
      if (!v.id || !(v.id in blob)) return v;
      const b = blob[v.id];
      return { ...v, metragem_enviada: b.metragem_enviada, quantidade_folhas: b.quantidade_folhas };
    }),
  }));
}

const ROTULO_SECAO_EXPLOSAO: Record<string, string> = {
  metragemBlob: "Metragem",
  aviBlob: "Aviamentos a separar",
  etiBlob: "Insumos a enviar",
};

/** O miolo das janelas de confirmação (Salvar e Reenviar): o que rola. Título e botões ficam fora dele. */
const JANELA_ROLAGEM = "min-h-0 flex-1 space-y-3 overflow-y-auto";

/** O aviso em destaque de quem já passou do corte (RF-8): serviço lançado, CQ Pré/Pós confirmado, produto lançado. Passar do corte pode, mas a pessoa vê (e o registro guarda quem mudou). */
function AvisosDaSituacao({ avisos }: { avisos: string[] }) {
  return (
    <div role="alert" className="rounded-md border border-warning/50 bg-warning/10 px-3 py-2 text-xs space-y-1">
      {avisos.map((a) => (
        <p key={a} className="text-[var(--tone-warning-fg)] font-medium flex items-start gap-1.5">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
          {a}
        </p>
      ))}
    </div>
  );
}

/** Os blocos "de X para Y" do que muda na baixa de estoque (Salvar de produto enviado e Reenviar com edição ainda não salva). A nota "tecido será refeito" mora SÓ no bloco do tecido. */
function BlocosDaBaixa({ blocos, titulo }: { blocos: BlocoResumo[]; titulo?: string }) {
  return (
    <div className="space-y-3 text-sm" data-testid="baixa-blocos">
      {titulo && <p className="text-xs text-muted-foreground">{titulo}</p>}
      {blocos.map((b) => (
        <div key={b.bloco} className="space-y-1">
          <p className="font-semibold">{b.titulo}</p>
          {b.nota && <p className="text-xs text-muted-foreground">{b.nota}</p>}
          <ul className="list-disc pl-6 space-y-0.5 tabular-nums">
            {b.linhas.map((linha, i) => (
              <li key={`${i}-${linha}`}>{linha}</li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

/**
 * "Voltar" do rodapé da Explosão. Quem EDITA tem o <Button> de sempre. Quem só VÊ a página (Debugger 64º, NAV-A1 S3) estava PRESO no card: o Sheet embrulha tudo num
 * `<fieldset disabled>` (`ui/sheet.tsx`) — o Voltar ficava morto e, no celular, o × também não existe (a rota o esconde). Para esse leitor o Voltar é `BotaoLeitura`
 * (`div role="button"`, que nenhum fieldset desabilita; `shared/leitura-navegavel.tsx`, C-056). SÓ navega: nenhum controle que grava vira `BotaoLeitura`.
 */
function BotaoVoltar({ somenteLeitura, onVoltar, className, rotulo, icone = false, children }: {
  somenteLeitura: boolean; onVoltar: () => void; className?: string; rotulo?: string; icone?: boolean; children: ReactNode;
}) {
  const size = icone ? "icon" : "sm";
  if (somenteLeitura) {
    return (
      <BotaoLeitura variant="outline" size={size} className={className} aria-label="Voltar" title={rotulo} onAtivar={onVoltar}>{children}</BotaoLeitura>
    );
  }
  return (
    <Button variant="outline" size={size} className={className} title={rotulo} aria-label={rotulo} onClick={onVoltar}>{children}</Button>
  );
}

export function ExplosaoDetail({ modeloId, onEnviado, onClose, onDirtyChange }: Props) {
  const qc = useQueryClient();
  const somenteLeitura = useReadOnly(); // quem só VÊ a página: o "Enviar" não liga a edição por ele (o Sheet já desabilita os controles)
  // Recebimento confirmado na Expedição (produto interno) TRAVA a Explosão/corte (Deploy F / 71º): lido do servidor. Desliga lápis, Salvar, Enviar/Reenviar e Devolver; o banco recusa de qualquer jeito.
  const { trava: expTrava } = useExpTrava("explosao", modeloId);
  const tenantId = useActiveTenantId();
  const { lista: lancamentos } = useLancamentoOpcoes(); // Lançamento configurável: mostra o NOME do número gravado
  // Confirmação ANTES da baixa — mostrada em TODO envio/reenvio (não só quando há zeradas):
  // resumo do que vai baixar, com "zerado" marcado por tecido; total zero BLOQUEIA o envio.
  const [confirmEnviarOpen, setConfirmEnviarOpenState] = useState(false);
  // O Confirmar do Salvar releu a grade do card e a leitura FALHOU: a janela repete "Não foi possível conferir a grade do card." (nada foi mandado). Depois de uma leitura que falha o TanStack mantém o dado
  // antigo, então `gradeCardNaoConferiu` (que só vale sem dado) não cobre este caso. Zera ao abrir e ao fechar a janela, e quando uma releitura volta.
  const [releituraGradeFalhou, setReleituraGradeFalhou] = useState(false);
  // A releitura do Confirmar do Salvar está no ar: a janela diz "Conferindo a grade do card…" e o botão de confirmar fica desabilitado até ela voltar (solta no `finally` do manipulador, que é quem solta as travas).
  const [conferindoGradeCard, setConferindoGradeCard] = useState(false);
  // Espelho SÍNCRONO de `confirmEnviarOpen`: a pré-checagem do envio (abaixo) termina depois de um `await` e lê aqui se OUTRA janela (a do Salvar) abriu enquanto ela rodava — o estado do React que ela
  // enxerga é o do render do clique.
  const janelaAbertaRef = useRef(false);
  // Número da janela: sobe a cada ABRIR e a cada FECHAR. Uma confirmação que espera (a releitura do card do Salvar) guarda o número do clique e só segue se ele não mudou: fechar e abrir OUTRA janela
  // (outro botão) não herda o clique da anterior. `donoDasTravasRef` = o número da janela de quem tomou por último a trava do clique duplo (`enviandoRef`): quem desistiu só a solta se ainda é dele.
  const confirmacaoSeqRef = useRef(0);
  const donoDasTravasRef = useRef(-1);
  const setConfirmEnviarOpen = (aberta: boolean) => {
    if (aberta !== janelaAbertaRef.current) confirmacaoSeqRef.current += 1;
    janelaAbertaRef.current = aberta;
    setReleituraGradeFalhou(false);
    setConfirmEnviarOpenState(aberta);
  };
  // Campos obrigatórios (Deploy E, Task 9, item D): `useObrigConfig` diz se a loja exige algo no envio; `avisoEnvioPcp` é o aviso junto do botão (a prévia ou a recusa do banco), sem janela e sem toast.
  const obrig = useObrigConfig(tenantId);
  const [avisoEnvioPcp, setAvisoEnvioPcp] = useState<{ modo: "enviar" | "reenviar"; chaves: string[] } | null>(null);
  // A MESMA janela serve aos dois caminhos (Deploy B, plano D1): "enviar" = Enviar/Reenviar para PCP (como sempre); "salvar" = Salvar de um produto JÁ enviado que MUDA a baixa de estoque
  // ("Isto muda a baixa de estoque"). Não há janela nova: só o conteúdo muda.
  const [confirmModo, setConfirmModo] = useState<"enviar" | "salvar">("enviar");
  // 1ª tentativa de envio feita: a partir daí as linhas ainda vazias ficam âmbar (e `aria-invalid`) nos 2 blocos. Antes disso a tela não cobra nada.
  const [tentouEnviar, setTentouEnviar] = useState(false);
  const [voltarOpen, setVoltarOpen] = useState(false);
  // Disclosure da identidade comprimida: "Coleção · Categoria · Linha · Estilista — mais detalhes".
  const [maisDetalhes, setMaisDetalhes] = useState(false);
  // Edição da metragem travada por padrão quando já enviado ao PCP; o lápis destrava,
  // e Salvar re-trava. Definido no seed a partir de `enviado_corte`.
  const [editing, setEditing] = useState(false);
  // A confirmação chegou com a edição aberta (outra pessoa/aba): fecha a edição — Salvar e Enviar já estão desligados.
  useEffect(() => { if (expTrava) setEditing(false); }, [expTrava]);

  // Ring de presença por campo + merge de conflito (Fase 3, set/2026). Canal por-registro
  // (o modelo aberto) — MANTIDO igual (mesmo canal do useColabPresencaPagina anterior); a
  // tabela/registro do postgres_changes é o `cad` (a âncora de rev é o cad, não o modelo —
  // ver migração 20260916260000). colabScopeRef/onFocusCapture seguem iguais.
  const [campoFocadoColab, setCampoFocadoColab] = useState<string | null>(null);
  const colabScopeRef = useRef<HTMLDivElement>(null);

  // --- queries (mesmo padrão do CadEditor, mas apenas o necessário) ---
  const { data: modelo, isError: modeloIsErr } = useQuery({
    queryKey: ["explosao-modelo", modeloId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("modelos")
        .select(
          "*, colecoes(nome), estilista:estilista_id(nome), linha:linha_id(nome), cat_p:categoria_principal_id(nome, grupo:grupo_id(nome)), sub1:subcategoria1_id(nome), sub2:subcategoria2_id(nome), mes:mes_id(mes), ano:ano_id(ano)",
        )
        .eq("id", modeloId)
        .single();
      if (error) throw error;
      return comRotuloColecao(data as any) as any; // [modularidade R11] `colecao` = rótulo (só exibição)
    },
  });

  // [camada C4 · F6a] As queries que formam o payload do Salvar/Enviar LANÇAM o erro (antes `cad`/`cad_grades` engoliam:
  // falha de carga virava "sem CAD"/"grade 0" e o Salvar mandava o estado inteiro com zeros). Sucesso sem linha = `null`.
  // `isFetched` também fica true depois de um ERRO (TanStack v5), então o "carregou" do seed exige `!falhaCarga`.
  const { data: cadRow, isError: cadRowIsErr, refetch: refetchCadRow } = useQuery({
    queryKey: ["explosao-cad-row", modeloId],
    queryFn: async () => {
      const { data, error } = await supabase.from("cad").select("*").eq("modelo_id", modeloId).maybeSingle();
      if (error) throw error;
      return data ?? null;
    },
  });

  // rev do cad — âncora otimista (P0409). Guardado à parte (não direto de cadRow) porque
  // precisa ser re-baselinado no MERGE (não só no seed inicial) — ver reconciliarP0409/useEffect
  // de merge abaixo. `cadRevRef` é o valor AO VIVO usado nos saves (lido no mutationFn, após
  // possíveis awaits); `cadRev` (state) só alimenta exibição/memos se algum dia precisar.
  const cadRevRef = useRef<number | null>(null);

  const { presentes: presentesColab } = useColabRegistro({
    canal: modeloId ? `colab-explosao:${modeloId}` : null,
    tabela: "cad",
    registroId: cadRow?.id ?? null,
    filtroColuna: "id",
    // + o CQ do CAD: confirmar/desmarcar o recebimento na Expedição trava/destrava esta tela ao vivo.
    tabelasExtra: cadRow?.id ? [{ tabela: "controle_qualidade", filtroColuna: "cad_id", valor: cadRow.id }] : undefined,
    onMudancaServidor: () => {
      invalidarExpTrava(qc, modeloId);
      qc.invalidateQueries({ queryKey: ["explosao-cad-row", modeloId] });
      qc.invalidateQueries({ queryKey: ["explosao-cad-tecidos", cadRow?.id] });
      qc.invalidateQueries({ queryKey: ["explosao-cad-aviamentos", cadRow?.id] });
      qc.invalidateQueries({ queryKey: ["explosao-cad-etiquetas", cadRow?.id] });
    },
    campoFocado: campoFocadoColab,
  });

  const { data: cadTecidos = [], isFetched: cadTecidosFetched, isError: cadTecidosIsErr, data: cadTecidosRaw, refetch: refetchCadTecidos } = useQuery({
    queryKey: ["explosao-cad-tecidos", cadRow?.id],
    enabled: !!cadRow?.id,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("cad_tecidos")
        .select(
          "*, artigos:artigo_id(nome, preco_por_metro, unidade_medida, etiqueta_lavagem_urls, largura_estimada), cad_tecido_variantes(*, variantes_tecido:variante_tecido_id(nome_variante, codigo_variante, cor:cor_id(nome), apelido:cor_apelido_id(nome)))",
        )
        .eq("cad_id", cadRow!.id);
      if (error) throw error;
      return data ?? [];
    },
  });

  // A leitura da planejada, também usada pelo Confirmar do Salvar (m-1) com 1 nova tentativa só (`fetchQuery` abaixo); a carga da tela segue com o padrão (a falha da 1ª carga trava o Salvar: F6a).
  const lerCadGrades = async (id: string) => {
    const { data, error } = await supabase.from("cad_grades").select("*").eq("cad_id", id);
    if (error) throw error;
    return data ?? [];
  };

  const { data: cadGrades = [], isFetched: cadGradesFetched, isError: cadGradesIsErr, data: cadGradesRaw, refetch: refetchCadGrades } = useQuery({
    queryKey: ["explosao-cad-grades", cadRow?.id],
    enabled: !!cadRow?.id,
    queryFn: () => lerCadGrades(cadRow!.id),
  });

  const { data: tenantCfg } = useQuery({
    queryKey: ["explosao-tenant-config-grade", tenantId],
    enabled: !!tenantId,
    queryFn: async () => {
      const { data } = await supabase.from("tenant_config").select("tamanhos_grade").eq("tenant_id", tenantId).maybeSingle();
      return data;
    },
  });

  // OCs vinculadas no Desenvolvimento, p/ exibir na ficha de corte.
  const { data: ocLinks = [] } = useQuery({
    queryKey: ["explosao-oc-links", modeloId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("modelo_tecido_oc_links" as any)
        .select("tipo, numero, ordem, variante_tecido_id, prioridade, oc_item:oc_tecido_item_id(ocs_tecido:oc_tecido_id(numero_pedido))")
        .eq("modelo_id", modeloId);
      if (error) throw error;
      return (data ?? []) as any[];
    },
  });
  const ocLinksByKey = useMemo(() => {
    const tmp: Record<string, { prioridade: number; num: string }[]> = {};
    for (const l of ocLinks as any[]) {
      const num = l.oc_item?.ocs_tecido?.numero_pedido;
      if (!num) continue;
      const key = `${l.tipo}-${l.numero}-${l.ordem}-${l.variante_tecido_id}`;
      (tmp[key] ??= []).push({ prioridade: Number(l.prioridade ?? 1), num });
    }
    const out: Record<string, string[]> = {};
    Object.entries(tmp).forEach(([k, arr]) => {
      out[k] = arr.sort((a, b) => a.prioridade - b.prioridade).map((x) => x.num);
    });
    return out;
  }, [ocLinks]);

  // Aviamentos do BOM (Desenvolvimento). Fonte da variante = `modelo_aviamentos`
  // (item 1/2 da feature): o `cad_aviamentos` ainda não carrega `variante_aviamento_id`
  // (a cópia BOM→CAD só leva aviamento_id + consumo). Read-only — só exibição.
  const { data: modeloAviamentos = [], isFetched: modeloAviamentosFetched, isError: modeloAviIsErr, data: modeloAviRaw, refetch: refetchModeloAvi } = useQuery({
    queryKey: ["explosao-modelo-aviamentos", modeloId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("modelo_aviamentos")
        .select(
          "id, numero, consumo, loss_percent, aviamento_id, variante_aviamento_id, aviamentos:aviamento_id(codigo_nome), variantes_aviamento:variante_aviamento_id(nome_variante, codigo_variante, cor:cor_id(nome), apelido:cor_apelido_id(nome))",
        )
        .eq("modelo_id", modeloId)
        .order("numero");
      if (error) throw error;
      return (data ?? []) as any[];
    },
  });

  // "A separar/enviar" do aviamento = cad_aviamentos.quantidade_separar (mesma coluna "Qtd a
  // Enviar" da tela CAD/Ficha). Agora POR aviamento×variante (o envio ao CAD copia a
  // variante — migration 20260820160000). Espelho editável do metragem_enviada do tecido.
  const { data: cadAviamentosSeparar = [], isFetched: cadAviamentosFetched, isError: cadAviIsErr, data: cadAviRaw, refetch: refetchCadAvi } = useQuery({
    queryKey: ["explosao-cad-aviamentos", cadRow?.id],
    enabled: !!cadRow?.id,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("cad_aviamentos")
        .select("aviamento_id, variante_aviamento_id, quantidade_separar")
        .eq("cad_id", cadRow!.id);
      if (error) throw error;
      return (data ?? []) as any[];
    },
  });

  // Etiquetas/insumos do CAD (cad_etiquetas). A "a enviar" (quantidade_enviar) é editável na
  // Explosão — espelha o "a separar" do aviamento, mas identifica a linha pela `id`. Para a
  // REVENDA é onde a troca de etiqueta é separada (materializada no recebimento da OC).
  const { data: cadEtiquetas = [], isFetched: cadEtiquetasFetched, isError: cadEtiIsErr, data: cadEtiRaw, refetch: refetchCadEti } = useQuery({
    queryKey: ["explosao-cad-etiquetas", cadRow?.id],
    enabled: !!cadRow?.id,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("cad_etiquetas")
        .select(
          "id, etiqueta_id, cor_id, consumo, quantidade_planejada, quantidade_enviar, enviar_por_tamanho, etiquetas:etiqueta_id(nome), cores:cor_id(nome)",
        )
        .eq("cad_id", cadRow!.id);
      if (error) throw error;
      return (data ?? []) as any[];
    },
  });

  // Perda (%) dos insumos no BOM do card (`modelo_etiquetas`): o CAD não a guarda (e não vai guardar: ver o desenho do loss-geral), então a "Qtd necessária" do
  // insumo = base do CAD × fator do par (etiqueta × cor) lido daqui. LANÇA o erro: `bomEtiquetas === undefined` = carregando OU 1ª carga com falha — a
  // necessária fica "—" (nunca o número sem perda como se fosse o certo) e a falha entra no `falhaCarga`. Só afeta a necessária (leitura); o "a enviar" não depende dela.
  const { data: bomEtiquetas, isError: bomEtiIsErr, refetch: refetchBomEti } = useQuery({
    queryKey: ["explosao-modelo-etiquetas-loss", modeloId],
    queryFn: async () => {
      const { data, error } = await (supabase.from("modelo_etiquetas" as any) as any)
        .select("etiqueta_id, cor_id, consumo, loss_percent")
        .eq("modelo_id", modeloId);
      if (error) throw error;
      return (data ?? []) as { etiqueta_id: string | null; cor_id: string | null; consumo: number | null; loss_percent: number | null }[];
    },
  });
  const fatorInsumo = useMemo(
    () => (bomEtiquetas === undefined ? undefined : mapaFatorPorPar(bomEtiquetas, (l) => chaveParInsumo(l.etiqueta_id, l.cor_id))),
    [bomEtiquetas],
  );

  // urg R1 (T8): tamanho a que cada insumo está vinculado (query separada, lança o erro). `tamData === undefined` = carregando
  // OU 1ª carga com falha — nunca vira "sem vínculo" (falha entra no `falhaCarga`, que trava o Salvar/Enviar).
  const { data: tamData, isError: tamIsErr, isFetching: tamFetching, refetch: refetchTam } = useTamanhoVinculadoInsumos();

  // --- local editable state (metragem_enviada do tecido + a-separar do aviamento) ---
  const [tecidos, setTecidos] = useState<TecidoRow[]>([]);
  const [grades, setGrades] = useState<GradeRow[]>([]);
  const [seeded, setSeeded] = useState(false);
  // "A separar" editável do aviamento, por chave aviamento×variante (chaveVarianteAviamento).
  const [aviSeparar, setAviSeparar] = useState<Record<string, Conferido>>({});
  const [aviSeeded, setAviSeeded] = useState(false);
  // "A enviar" editável da etiqueta/insumo, por id de cad_etiquetas.
  const [etiEnviar, setEtiEnviar] = useState<Record<string, Conferido>>({});
  const [etiSeeded, setEtiSeeded] = useState(false);
  const seededAll = seeded && aviSeeded && etiSeeded;
  // Falha na 1ª carga de QUALQUER leitura que forma o estado/payload (refetch com erro depois de sucesso mantém o dado — RQ).
  // Nunca semeia nem deixa Salvar/Enviar mandar o estado inteiro a partir de uma carga parcial (F6a).
  const falhaCarga =
    (cadRowIsErr && cadRow === undefined) ||
    (cadTecidosIsErr && cadTecidosRaw === undefined) ||
    (cadGradesIsErr && cadGradesRaw === undefined) ||
    (modeloAviIsErr && modeloAviRaw === undefined) ||
    (cadAviIsErr && cadAviRaw === undefined) ||
    (cadEtiIsErr && cadEtiRaw === undefined) ||
    (bomEtiIsErr && bomEtiquetas === undefined) ||
    // Falha antes de semear também conta (refetch com erro sobre mapa velho do cache: a semente não pode usá-lo).
    (tamIsErr && (tamData === undefined || !etiSeeded));
  const podeGravar = seededAll && !falhaCarga;
  const podeGravarRef = useRef(false);
  podeGravarRef.current = podeGravar;
  const recarregando = useIsFetching({ predicate: (q) => String(q.queryKey[0]).startsWith("explosao-") || q.queryKey[0] === "insumos-tamanho-vinculado" }) > 0;
  const tentarDeNovo = () => {
    if (cadRowIsErr) void refetchCadRow();
    if (cadTecidosIsErr) void refetchCadTecidos();
    if (cadGradesIsErr) void refetchCadGrades();
    if (modeloAviIsErr) void refetchModeloAvi();
    if (cadAviIsErr) void refetchCadAvi();
    if (cadEtiIsErr) void refetchCadEti();
    if (bomEtiIsErr) void refetchBomEti();
    if (tamIsErr) void refetchTam();
  };

  // ── Merge de conflito colaborativo (Fase 3) ──────────────────────────────────
  // touched POR SEÇÃO (grão-grosso — qualquer edição na seção marca a seção inteira; o
  // conflito, se houver, também é all-or-nothing na seção). `baseServidorRef` guarda o último
  // ColabBlob VISTO do servidor (seed inicial ou último merge) — é o "base" do 3-vias.
  const tocouMetragemRef = useRef(false);
  const tocouAviRef = useRef(false);
  const tocouEtiRef = useRef(false);
  const baseServidorRef = useRef<ExplosaoColabBlob | null>(null);
  // Foto do que o último Salvar ENVIOU (capturada no mutationFn); o onSuccess re-basa o 3-vias nela.
  const enviadoSalvarRef = useRef<ExplosaoColabBlob | null>(null);
  const [conflitos, setConflitos] = useState<Conflito[]>([]);
  const conflitosRef = useRef<Conflito[]>([]);
  const [ultimoMerge, setUltimoMerge] = useState<{ atualizados: number; conflitos: Conflito[] } | null>(null);
  const temConflito = conflitos.length > 0;
  // Espelhos AO VIVO (o merge/reconciliação roda depois de um await — a closure do mutationFn
  // descartaria edições feitas durante o voo do save; mesmo padrão da OC P.Acabado).
  const tecidosLiveRef = useRef(tecidos); tecidosLiveRef.current = tecidos;
  const aviSepararLiveRef = useRef(aviSeparar); aviSepararLiveRef.current = aviSeparar;
  const etiEnviarLiveRef = useRef(etiEnviar); etiEnviarLiveRef.current = etiEnviar;

  // Guarda de "alterações não salvas": editáveis = metragem_enviada/quantidade_folhas do
  // tecido + a-separar do aviamento. Snapshot enxuto dos dois lados.
  const editSnapshot = useMemo(
    () => ({
      tec: tecidos.map((t) => t.variantes.map((v) => `${v.id ?? ""}:${v.metragem_enviada}:${v.quantidade_folhas}`)),
      avi: aviSeparar,
      eti: etiEnviar,
    }),
    [tecidos, aviSeparar, etiEnviar],
  );
  const { dirty, markClean } = useDirtySnapshot(editSnapshot);
  // Re-baseline UMA vez, quando os dois lados já foram semeados (o memo reflete o estado
  // carregado). Guard por ref: markClean troca de identidade a cada edição, mas só re-baseliza
  // no 1º disparo com tudo semeado — depois disso, editar acende o "não salvo".
  const baselinedRef = useRef(false);
  useEffect(() => {
    if (seededAll && !baselinedRef.current) {
      baselinedRef.current = true;
      markClean();
    }
  }, [seededAll, markClean]);
  useEffect(() => { onDirtyChange?.(seededAll && dirty); }, [seededAll, dirty, onDirtyChange]);

  // Baseline do rev + do ColabBlob (Fase 3), UMA vez, logo após a 1ª carga completa (mesmo
  // gate `seededAll` do dirty-guard acima — os 3 lados já semearam). Refetches POSTERIORES
  // (Realtime via onMudancaServidor, ou o reconciliarP0409 do onError) fazem MERGE em vez de
  // rebaselinar aqui — ver o effect seguinte, guardado por `baseServidorRef.current` já setado.
  useEffect(() => {
    if (!seededAll || baseServidorRef.current) return;
    cadRevRef.current = (cadRow as any)?.rev ?? null;
    baseServidorRef.current = {
      metragemBlob: metragemBlobDeTecidos(tecidosLiveRef.current),
      aviBlob: aviSepararLiveRef.current,
      etiBlob: etiEnviarLiveRef.current,
    };
  }, [seededAll, cadRow]);

  // Merge grão-grosso por seção: dispara quando o cad OU as 3 filhas re-buscam (refetch alheio,
  // via onMudancaServidor → invalidateQueries). Só age DEPOIS da 1ª carga (baseServidorRef já
  // setado pelo effect acima) — a 1ª carga é seed puro, sem merge. Cada seção não-tocada que
  // mudou no servidor adota o fresco (REIDRATADO da árvore real — cadTecidos/cadAviamentosSeparar/
  // cadEtiquetas —, não do objeto de comparação); cada seção tocada que diverge vira conflito
  // ALL-OR-NOTHING (mantém o meu, sinaliza no banner).
  useEffect(() => {
    if (!baseServidorRef.current) return;
    if (!cadTecidosFetched || !cadAviamentosFetched || !cadEtiquetasFetched) return;

    // Reconstrói os 3 blocos "fresh" a partir dos dados crus recém-carregados (mesmas fontes
    // do seed original), não do state local — senão comparar contra si mesmo nunca acharia
    // mudança nenhuma.
    const freshTecidosArvore: TecidoRow[] = (cadTecidos as any[]).map((t) => ({
      id: t.id,
      numero: t.numero,
      tipo: t.tipo,
      artigo_id: t.artigo_id,
      consumo_cad: Number(t.consumo_cad ?? 0),
      loss_percent_cad: Number(t.loss_percent_cad ?? 0),
      custo_cad: calcCusto(Number(t.consumo_cad ?? 0), Number(t.loss_percent_cad ?? 0), Number(t.artigos?.preco_por_metro ?? 0)),
      tamanho_folha: Number(t.tamanho_folha ?? 0),
      preco: Number(t.artigos?.preco_por_metro ?? 0),
      largura: Number(t.artigos?.largura_estimada ?? 0),
      artigo_nome: t.artigos?.nome ? (t.artigos?.unidade_medida ? `${t.artigos.nome} [${t.artigos.unidade_medida}]` : t.artigos.nome) : null,
      etiqueta_lavagem_urls: (t.artigos?.etiqueta_lavagem_urls ?? []) as string[],
      variantes: (t.cad_tecido_variantes ?? []).map((v: any) => ({
        id: v.id,
        variante_tecido_id: v.variante_tecido_id,
        variante_nome: v.variantes_tecido?.nome_variante ?? v.variantes_tecido?.codigo_variante,
        variante_cor: v.variantes_tecido?.cor?.nome ?? null,
        variante_apelido: v.variantes_tecido?.apelido?.nome ?? null,
        multiplicador: Number(v.multiplicador ?? 1) || 1,
        ordem: v.ordem,
        quantidade_folhas: Number(v.quantidade_folhas ?? 0),
        metragem_planejada: Number(v.metragem_planejada ?? 0),
        metragem_enviada: Number(v.metragem_enviada ?? 0),
        complementa_variante_ids: v.complementa_variante_ids ?? null,
      })),
    }));
    // vazio (null) ≠ 0: o valor do grupo e o da linha saem do CAD como estão (mesma fonte que a tela: `separarPorGrupoDoCad`)
    const freshAviBlob: Record<string, Conferido> = Object.fromEntries(separarPorGrupoDoCad(cadAviamentosSeparar as any[]));
    const freshEtiBlob: Record<string, Conferido> = {};
    for (const e of cadEtiquetas as any[]) freshEtiBlob[e.id] = e.quantidade_enviar == null ? null : Number(e.quantidade_enviar);

    const base = baseServidorRef.current;
    const fresh: ExplosaoColabBlob = {
      metragemBlob: metragemBlobDeTecidos(freshTecidosArvore),
      aviBlob: freshAviBlob,
      etiBlob: freshEtiBlob,
    };
    const draftBlob: ExplosaoColabBlob = {
      metragemBlob: metragemBlobDeTecidos(tecidosLiveRef.current),
      aviBlob: aviSepararLiveRef.current,
      etiBlob: etiEnviarLiveRef.current,
    };
    const touched = new Set<string>();
    if (tocouMetragemRef.current) touched.add("metragemBlob");
    if (tocouAviRef.current) touched.add("aviBlob");
    if (tocouEtiRef.current) touched.add("etiBlob");

    const m = mergeDraft({ base: base as any, draft: draftBlob as any, fresh: fresh as any, touched });
    const novoRev = (cadRow as any)?.rev ?? null;
    const revMudou = novoRev !== cadRevRef.current;
    const tinhaConflito = conflitosRef.current.length > 0;

    // ⚠️ Reconstrói o conjunto de conflitos SEMPRE a partir de `m.conflitos` — inclusive p/ LIMPAR
    // quando uma seção CONVERGE (o usuário digitou de volta o valor do servidor sem clicar "usar o
    // novo"): antes, os ramos no-op/só-atualizados nunca zeravam o conflito velho e o Salvar ficava
    // preso p/ sempre (achado da revisão adversarial). Feito ANTES do early-return do no-op.
    if (conflitosRef.current.length !== m.conflitos.length || m.conflitos.length > 0) {
      conflitosRef.current = m.conflitos;
      setConflitos(m.conflitos);
    }

    if (m.atualizados.length === 0 && m.conflitos.length === 0) {
      // No-op: nada mudou de fato (inclui o eco do próprio save). Só re-baseliza o rev/base (o
      // conflito, se havia e convergiu, já foi limpo acima).
      if (tinhaConflito) setUltimoMerge(null);
      baseServidorRef.current = fresh;
      cadRevRef.current = novoRev;
      return;
    }
    // Seção adotada (não-tocada + servidor mudou) → aplica o fresco. Em CONFLITO (tocada +
    // diverge) não mexe no state local: `mergeDraft` já mantém "o meu" em `m.valor` nesse caso,
    // e o array de tecidos precisa ser REIDRATADO da árvore real (não copiado do blob), então só
    // o ramo "atualizados" escreve. Avi/Eti são os próprios mapas — `m.valor.*Blob` já serve.
    if (m.atualizados.includes("metragemBlob")) {
      setTecidos(aplicarMetragemBlobEmTecidos(freshTecidosArvore, m.valor.metragemBlob));
    }
    if (m.atualizados.includes("aviBlob")) setAviSeparar(m.valor.aviBlob);
    if (m.atualizados.includes("etiBlob")) setEtiEnviar(m.valor.etiBlob);
    if (m.conflitos.length > 0) {
      setUltimoMerge({ atualizados: m.atualizados.length, conflitos: m.conflitos });
      if (revMudou) toast.warning("Alguém salvou esta Explosão agora — confira os itens em conflito.");
    } else {
      if (tinhaConflito) setUltimoMerge(null);
      if (m.atualizados.length > 0 && revMudou) toast.message("A Explosão foi atualizada por outra pessoa.");
    }
    baseServidorRef.current = fresh;
    cadRevRef.current = novoRev;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cadTecidos, cadTecidosFetched, cadAviamentosSeparar, cadAviamentosFetched, cadEtiquetas, cadEtiquetasFetched, cadRow]);

  useEffect(() => {
    if (seeded) return;
    if (falhaCarga) return; // F6a: nunca semeia de carga parcial/falha (isFetched também fica true após erro)
    if (!cadRow?.id) return;
    if (!cadTecidosFetched || !cadGradesFetched) return;

    const initialTec: TecidoRow[] = (cadTecidos as any[]).map((t) => ({
      id: t.id,
      numero: t.numero,
      tipo: t.tipo,
      artigo_id: t.artigo_id,
      consumo_cad: Number(t.consumo_cad ?? 0),
      loss_percent_cad: Number(t.loss_percent_cad ?? 0),
      custo_cad: calcCusto(
        Number(t.consumo_cad ?? 0),
        Number(t.loss_percent_cad ?? 0),
        Number(t.artigos?.preco_por_metro ?? 0),
      ),
      tamanho_folha: Number(t.tamanho_folha ?? 0),
      preco: Number(t.artigos?.preco_por_metro ?? 0),
      largura: Number(t.artigos?.largura_estimada ?? 0),
      artigo_nome: t.artigos?.nome
        ? t.artigos?.unidade_medida
          ? `${t.artigos.nome} [${t.artigos.unidade_medida}]`
          : t.artigos.nome
        : null,
      etiqueta_lavagem_urls: (t.artigos?.etiqueta_lavagem_urls ?? []) as string[],
      variantes: (t.cad_tecido_variantes ?? []).map((v: any) => ({
        id: v.id,
        variante_tecido_id: v.variante_tecido_id,
        variante_nome: v.variantes_tecido?.nome_variante ?? v.variantes_tecido?.codigo_variante,
        variante_cor: v.variantes_tecido?.cor?.nome ?? null,
        variante_apelido: v.variantes_tecido?.apelido?.nome ?? null,
        multiplicador: Number(v.multiplicador ?? 1) || 1,
        ordem: v.ordem,
        quantidade_folhas: Number(v.quantidade_folhas ?? 0),
        metragem_planejada: Number(v.metragem_planejada ?? 0),
        metragem_enviada: Number(v.metragem_enviada ?? 0),
        complementa_variante_ids: v.complementa_variante_ids ?? null,
      })),
    }));
    // Ordena os blocos: Tecido → Forro → Entretela (e por número dentro do tipo).
    const TIPO_ORDER: Record<string, number> = { tecido: 0, forro: 1, entretela: 2 };
    initialTec.sort(
      (a, b) => (TIPO_ORDER[a.tipo] ?? 9) - (TIPO_ORDER[b.tipo] ?? 9) || (a.numero ?? 0) - (b.numero ?? 0),
    );
    setTecidos(initialTec);

    // cad_grades tem grades_planejadas/grade_total_planejada (não "grades"/"grade_total").
    // Ler as colunas certas — o valor alimenta a Ficha de Corte (gradeTotalGeral) e é READ-ONLY.
    const initialGrades: GradeRow[] = (cadGrades as any[]).map((g) => ({
      variante_numero: g.variante_numero,
      grades: g.grades_planejadas ?? {},
      grade_total: g.grade_total_planejada ?? 0,
    }));
    setGrades(initialGrades);

    // O re-baseline do guarda acontece no effect combinado (seededAll), depois que os dois
    // lados (tecido + aviamento) semeiam — não aqui.
    // Abre EDITÁVEL se ainda não enviado (preparando); TRAVADO se já enviado (edita pelo lápis).
    setEditing(!(cadRow as any)?.enviado_corte);
    setSeeded(true);
  }, [cadRow, cadTecidos, cadGrades, cadTecidosFetched, cadGradesFetched, seeded, falhaCarga]);

  // Só metragem_enviada é editável — a ÚNICA função de update que o hero (ExplosaoMetragemSection) usa.
  // Marca a seção "Metragem" como tocada (grão-grosso — qualquer edição toca a seção inteira).
  const updateVar = (i: number, j: number, patch: Partial<VarianteRow>) => {
    tocouMetragemRef.current = true;
    setTecidos((prev) => {
      const next = [...prev];
      const variantes = [...next[i].variantes];
      variantes[j] = { ...variantes[j], ...patch };
      next[i] = { ...next[i], variantes };
      return next;
    });
  };

  const tamanhosConfig = useMemo<string[]>(() => {
    const raw = (tenantCfg as any)?.tamanhos_grade;
    if (Array.isArray(raw) && raw.length > 0) {
      return raw.map((x: any) => (typeof x === "string" ? x : (x?.nome ?? x?.label ?? String(x))));
    }
    return ["34|PPP", "36|PP", "38|P", "40|M", "42|G", "44|GG"];
  }, [tenantCfg]);

  const tamanhosAll = useMemo(() => {
    const present = new Set<string>();
    grades.forEach((g) => Object.keys(g.grades).forEach((k) => present.add(k)));
    const result = [...tamanhosConfig];
    present.forEach((t) => { if (!result.includes(t)) result.push(t); });
    return result;
  }, [grades, tamanhosConfig]);

  const gradeLabelByNumero = useMemo(() => {
    const t1 = tecidos.find((t) => t.tipo === "tecido" && t.numero === 1);
    const m: Record<number, string> = {};
    (t1?.variantes ?? []).forEach((v) => {
      const lbl = varianteLabel({ nome: v.variante_nome, cor: v.variante_cor, apelido: v.variante_apelido });
      if (v.ordem) m[v.ordem] = lbl !== "—" ? `${v.ordem} - ${lbl}` : `${v.ordem}`;
    });
    return m;
  }, [tecidos]);

  // Rótulo das variantes do Tecido 1 por variante_tecido_id — p/ a Ficha mostrar "casada
  // com {Tecido 1 · cor}" (casar-variantes-fatia2, Task 2).
  const tecido1LabelById = useMemo(() => {
    const t1 = tecidos.find((t) => t.tipo === "tecido" && t.numero === 1);
    const m = new Map<string, string>();
    (t1?.variantes ?? []).forEach((v) => {
      if (!v.variante_tecido_id) return;
      const lbl = varianteLabel({ nome: v.variante_nome, cor: v.variante_cor, apelido: v.variante_apelido });
      if (lbl !== "—") m.set(v.variante_tecido_id, lbl);
    });
    return m;
  }, [tecidos]);

  const gradeTotalGeral = useMemo(
    () => grades.reduce((a, g) => a + (g.grade_total || 0), 0),
    [grades],
  );

  // Mapa da "a separar" conferida por aviamento×variante (valor do grupo no CAD: `valorDoGrupo`).
  // Chave PRESENTE com número (mesmo 0) = conferido; PRESENTE com null = a linha existe e ninguém conferiu; AUSENTE = grupo sem linha no CAD.
  const separarPorVariante = useMemo(() => separarPorGrupoDoCad(cadAviamentosSeparar as any[]), [cadAviamentosSeparar]);

  // Agrega os aviamentos do BOM por AVIAMENTO × VARIANTE (helper puro, testado). Qtd
  // necessária = Σ consumo × grade total × (1 + perda/100), linha a linha do BOM (só leitura: NÃO preenche o campo);
  // "a separar/enviar" = valor do grupo no CAD (espelha o passo do tecido; vazio é vazio, 0 é 0 — sem linha no CAD fica vazio e sem onde gravar);
  // aviamento legado sem variante vira a linha "Sem variante" — não some.
  const aviamentosExplosao = useMemo(
    () => agruparAviamentosExplosao(modeloAviamentos as any[], gradeTotalGeral, separarPorVariante),
    [modeloAviamentos, gradeTotalGeral, separarPorVariante],
  );

  // Semeia a "a separar" editável a partir do agregado, quando os dois lados carregam
  // (tecido semeado ⇒ gradeTotalGeral válido; + aviamentos do BOM e do CAD fetchados).
  useEffect(() => {
    if (aviSeeded) return;
    if (falhaCarga) return;
    if (!seeded || !modeloAviamentosFetched || !cadAviamentosFetched) return;
    const init: Record<string, Conferido> = {};
    for (const grp of aviamentosExplosao) {
      for (const l of grp.linhas) init[chaveVarianteAviamento(grp.aviamento_id, l.variante_aviamento_id)] = l.aSeparar;
    }
    setAviSeparar(init);
    setAviSeeded(true);
  }, [aviSeeded, seeded, modeloAviamentosFetched, cadAviamentosFetched, aviamentosExplosao, falhaCarga]);

  // Sobrepõe as edições locais de "a separar" ao agregado (o que a UI e o print mostram).
  const aviGruposView = useMemo(
    () =>
      aviamentosExplosao.map((grp) => {
        const linhas = grp.linhas.map((l) => {
          const k = chaveVarianteAviamento(grp.aviamento_id, l.variante_aviamento_id);
          return { ...l, aSeparar: k in aviSeparar ? aviSeparar[k] : l.aSeparar };
        });
        return { ...grp, linhas, totalSeparar: somaConferidos(linhas.map((l) => l.aSeparar)) };
      }),
    [aviamentosExplosao, aviSeparar],
  );

  const updateAviSeparar = (aviamentoId: string, varianteId: string | null, valor: Conferido) => {
    tocouAviRef.current = true;
    setAviSeparar((prev) => ({ ...prev, [chaveVarianteAviamento(aviamentoId, varianteId)]: valor === null ? null : Math.max(0, valor) }));
  };

  // Insumos/etiquetas: base direto de cad_etiquetas. Necessária = consumo × grade total (mesma
  // fórmula do aviamento) — ou × peças do tamanho vinculado (urg R1, `linhaInsumoExplosao`) — × o fator da perda do par (BOM, só leitura);
  // "a enviar" = quantidade_enviar GRAVADO (o salvo NÃO muda retroativamente, A6), inclusive 0 = conferido; NULL = vazio (ninguém conferiu —
  // nasce assim; a necessária nunca entra no campo sozinha). O envio ao receber a OC já materializa quantidade_enviar (revenda),
  // então a revenda normalmente chega com valor.
  const insumosBase = useMemo<InsumoLinha[]>(
    () =>
      (cadEtiquetas as any[]).map((e) => {
        // fator do par: undefined = o BOM ainda não leu (necessária "—"); par sem linha no BOM = 1 (como a ficha de antes)
        const fator = fatorInsumo === undefined ? undefined : (fatorInsumo.get(chaveParInsumo(e.etiqueta_id, e.cor_id) ?? "") ?? 1);
        const l = linhaInsumoExplosao(e, tamData, grades, fator);
        return {
          id: e.id as string,
          etiqueta_nome: e.etiquetas?.nome ?? "Etiqueta",
          cor: e.cores?.nome ?? null,
          cor_label: e.cores?.nome ?? null,
          consumo: l.consumo,
          quantidade: l.quantidade,
          tamanhoVinculado: l.tamanhoVinculado,
          foraDaGrade: l.foraDaGrade,
          aEnviar: l.aEnviar, // null = vazio (não depende dos vínculos nem do BOM)
          // "por tamanho" preenchido: o servidor não cobra esta linha (mesma regra de `_explosao_exige_conferencia`: `enviar_por_tamanho` vazio = `{}`)
          porTamanho: !!e.enviar_por_tamanho && typeof e.enviar_por_tamanho === "object" && Object.keys(e.enviar_por_tamanho).length > 0,
        };
      }),
    [cadEtiquetas, tamData, grades, fatorInsumo],
  );

  // Semeia a "a enviar" editável a partir do gravado (vazio = null), quando as etiquetas do CAD carregam e o tecido já semeou.
  useEffect(() => {
    if (etiSeeded) return;
    if (falhaCarga) return;
    // urg R1: espera a leitura NOVA dos vínculos (sem refetch em curso e sem erro) antes de semear — o campo já não depende dela (nasce vazio),
    // mas a tela inteira só libera o Salvar depois de tudo carregado, como sempre.
    if (!seeded || !cadEtiquetasFetched || tamData === undefined || tamFetching || tamIsErr) return;
    const init: Record<string, Conferido> = {};
    for (const l of insumosBase) init[l.id] = l.aEnviar;
    setEtiEnviar(init);
    setEtiSeeded(true);
  }, [etiSeeded, seeded, cadEtiquetasFetched, tamData, tamFetching, tamIsErr, insumosBase, falhaCarga]);

  // Sobrepõe as edições locais ao base (o que a UI mostra e o payload leva).
  const insumosView = useMemo<InsumoLinha[]>(
    () => insumosBase.map((l) => ({ ...l, aEnviar: l.id in etiEnviar ? etiEnviar[l.id] : l.aEnviar })),
    [insumosBase, etiEnviar],
  );

  const updateEtiEnviar = (id: string, valor: Conferido) => {
    tocouEtiRef.current = true;
    setEtiEnviar((prev) => ({ ...prev, [id]: valor === null ? null : Math.max(0, valor) }));
  };

  // `quantidade_enviar: null` vai como null (vazio ≠ 0); `fmt: 2` = site que distingue vazio de 0 (a RPC recusa a aba velha em linha vazia).
  const buildEtiquetaEnviarPayload = () =>
    insumosView.map((l) => ({ id: l.id, quantidade_enviar: l.aEnviar, fmt: 2 }));

  // Explosão de Aviamentos p/ a Ficha de Corte impressa — uma linha por aviamento×variante
  // (com o rótulo da variante). Espelha o bloco da tela (aviGruposView), incluindo edições.
  const aviamentosPrint = useMemo<AviamentoRow[]>(
    () =>
      aviGruposView.flatMap((grp, gi) =>
        grp.linhas.map((l, li) => ({
          numero: gi * 100 + li,
          aviamento_id: grp.aviamento_id,
          aviamento_nome: grp.aviamento_nome,
          variante_label: l.variante_aviamento_id ? l.label : null,
          consumo: l.consumo,
          grade_total: gradeTotalGeral,
          quantidade_enviar: l.quantidade, // necessária (planejada), COM perda
          quantidade_separar: l.aSeparar,
          preco: 0,
          custo_cad: 0,
        })),
      ),
    [aviGruposView, gradeTotalGeral],
  );

  // Variantes com metragem_planejada > 0 mas metragem_enviada = 0
  const variantesZeradas = useMemo(() => {
    let n = 0;
    for (const t of tecidos) {
      for (const v of t.variantes) {
        if (Number(v.metragem_planejada ?? 0) > 0 && Number(v.metragem_enviada ?? 0) === 0) n += 1;
      }
    }
    return n;
  }, [tecidos]);

  // Total "a baixar" por tecido — alimenta o resumo pré-envio, a confirmação (com "zerado"
  // por tecido) e o rótulo "Enviar para PCP · X m" do botão primário. NÃO é o que vai no
  // payload (isso é buildVariantesPayload, por variante) — é só a soma p/ exibição.
  const porTecido = useMemo(
    () =>
      tecidos.map((t, i) => ({
        key: `${t.tipo}-${t.numero}-${i}`,
        label: t.artigo_nome ?? `${t.tipo} ${t.numero}`,
        total: t.variantes.reduce((a, v) => a + Number(v.metragem_enviada || 0), 0),
      })),
    [tecidos],
  );
  const totalGeral = useMemo(() => porTecido.reduce((a, t) => a + t.total, 0), [porTecido]);

  // Totais dos outros insumos, p/ o guard de envio: um modelo pode ter só etiqueta/aviamento
  // a separar e nenhum tecido (revenda). "Nada a separar" só bloqueia se os TRÊS forem zero.
  const totalAviamentos = useMemo(
    () => aviGruposView.reduce((a, g) => a + g.totalSeparar, 0),
    [aviGruposView],
  );
  const totalInsumos = useMemo(() => somaConferidos(insumosView.map((l) => l.aEnviar)), [insumosView]);
  // "Nada a separar" bloqueia o envio — MAS não para a REVENDA: ela é OBRIGADA a passar pela
  // Explosão (Enviar para PCP) para chegar ao CQ, e pode não ter etiqueta a trocar (BOM vazio).
  // Bloquear aqui a prenderia fora do CQ para sempre (deadlock). Para revenda, o envio é o
  // próprio gesto de fluxo — permitido mesmo sem tecido/aviamento/etiqueta.
  const ehRevenda = modelo?.origem === "revenda";
  const nadaASeparar = !ehRevenda && totalGeral === 0 && totalAviamentos === 0 && totalInsumos === 0;

  const situacao = situacaoExplosao((cadRow as any)?.enviado_corte === true, (cadRow as any)?.deficit_corte);
  const jaEnviado = (cadRow as any)?.enviado_corte === true;
  const cadId = (cadRow as any)?.id as string | undefined;

  // "Usar planejada" — copia metragem_planejada → metragem_enviada. Por tecido (botão da
  // linha) ou em tudo (botão do header do hero); só chamável em modo de edição.
  const usarPlanejadaTecido = (i: number) => {
    tocouMetragemRef.current = true;
    setTecidos((prev) => {
      const next = [...prev];
      next[i] = { ...next[i], variantes: next[i].variantes.map((v) => ({ ...v, metragem_enviada: v.metragem_planejada })) };
      return next;
    });
  };
  const usarPlanejadaTudo = () => {
    tocouMetragemRef.current = true;
    setTecidos((prev) => prev.map((t) => ({ ...t, variantes: t.variantes.map((v) => ({ ...v, metragem_enviada: v.metragem_planejada })) })));
  };

  // "Usar planejada" dos AVIAMENTOS e dos INSUMOS (T15): preenche o campo com a "Qtd necessária" da linha (COM perda, 2 casas — `planejadaParaUsar`), por linha
  // ou em tudo; SOBRESCREVE o que já estava (como o tecido). Não roda com a necessária desconhecida (BOM carregando) nem em grupo sem linha no CAD (não há onde
  // gravar; ficaria um número só na tela que o Salvar não leva). Marca a seção como tocada, como digitar. Sem a semeadura feita, não faz nada (ela sobrescreveria).
  const itensAviamento = (soChave?: string) =>
    aviGruposView.flatMap((grp) =>
      grp.linhas
        .map((l) => ({ chave: chaveVarianteAviamento(grp.aviamento_id, l.variante_aviamento_id), necessaria: l.quantidade, conferivel: !l.semLinhaCad }))
        .filter((it) => soChave === undefined || it.chave === soChave),
    );
  const aplicarPlanejadaAviamento = (soChave?: string) => {
    if (!aviSeeded) return;
    const novos = planejadasParaPreencher(itensAviamento(soChave));
    if (Object.keys(novos).length === 0) return;
    tocouAviRef.current = true;
    setAviSeparar((prev) => ({ ...prev, ...novos }));
  };
  const usarPlanejadaAviamento = (chave: string) => aplicarPlanejadaAviamento(chave);
  const usarPlanejadaAviamentosTudo = () => aplicarPlanejadaAviamento();
  const aplicarPlanejadaInsumo = (soId?: string) => {
    if (!etiSeeded) return;
    const novos = planejadasParaPreencher(
      // "por tamanho" preenchido: a baixa vale o mapa (o servidor não cobra o total), então um total copiado aqui seria um número que não é o que baixa
      insumosView
        .filter((l) => soId === undefined || l.id === soId)
        .map((l) => ({ chave: l.id, necessaria: l.quantidade, conferivel: !l.porTamanho })),
    );
    if (Object.keys(novos).length === 0) return;
    tocouEtiRef.current = true;
    setEtiEnviar((prev) => ({ ...prev, ...novos }));
  };
  const usarPlanejadaInsumo = (id: string) => aplicarPlanejadaInsumo(id);
  const usarPlanejadaInsumosTudo = () => aplicarPlanejadaInsumo();

  // As linhas que AINDA faltam conferir (nomes, na ordem da tela): o diálogo do Enviar lista e bloqueia — o servidor também recusa (`explosao_sem_conferencia`).
  // Vale para TODA origem (a revenda também). O 0 é conferido; grupo sem linha no CAD e insumo com "por tamanho" preenchido o servidor não cobra, a tela também não.
  // NÃO usa as somas (`totalAviamentos`/`totalInsumos` juntam vazio e 0).
  const faltam = useMemo(() => nomesSemConferencia(aviGruposView, insumosView), [aviGruposView, insumosView]);
  const faltamVisiveis = useMemo(() => listaFaltam(faltam), [faltam]);

  // ── Salvar de produto JÁ enviado (Deploy B, plano D1–D5, RF-4/RF-8) ──────────────────────────────────────────────────────────────────────────────────────
  // O Salvar de um produto enviado pode MUDAR a baixa de estoque. A tela ANTECIPA a pergunta ("isto muda a baixa?") comparando o que ficaria gravado com o que está gravado AGORA no CAD;
  // quem decide de verdade é o banco (`salvar_explosao`: `_enviar:false` + mudança = recusa `explosao_muda_baixa`). A base vem SEMPRE das leituras do CAD (valor CRU do banco:
  // NULL fica NULL — a tela coage a 0 em `tecidos`), nunca do estado digitado; o rascunho é exatamente o que os `build…Payload` mandariam.
  // 1) A situação do produto (o aviso em destaque da janela): serviço lançado, CQ Pré/Pós confirmados — a mesma conta de `_explosao_baixa_registrar` (o "lançado" vem do próprio `modelo`).
  const { data: situacaoProduto, isSuccess: situacaoLida, isError: situacaoErro } = useQuery({
    queryKey: ["producao-explosao-situacao", cadId],
    enabled: jaEnviado && !!cadId,
    queryFn: async () => {
      const [terc, cq] = await Promise.all([
        supabase.from("producao_terceirizados").select("id").eq("cad_id", cadId!).limit(1),
        supabase.from("controle_qualidade").select("status, status_pos").eq("cad_id", cadId!),
      ]);
      if (terc.error) throw terc.error;
      if (cq.error) throw cq.error;
      const cqs = (cq.data ?? []) as Array<{ status?: string | null; status_pos?: string | null }>;
      return {
        servico: (terc.data ?? []).length > 0,
        cqPre: cqs.some((r) => r.status === "confirmado"),
        cqPos: cqs.some((r) => r.status_pos === "confirmado"),
      };
    },
  });
  // Leitura que falhou/ainda não veio NUNCA vira "sem aviso" calado: no Salvar a janela diz que não conseguiu conferir e não deixa confirmar.
  const situacaoPronta = situacaoLida && !!situacaoProduto && modelo !== undefined;
  const situacaoFalhou = !situacaoPronta && (situacaoErro || modeloIsErr);
  const avisosSituacao = useMemo(
    () => (situacaoPronta ? avisosDaSituacao({ ...situacaoProduto!, lancado: modelo?.lancado === true }) : []),
    [situacaoPronta, situacaoProduto, modelo],
  );
  // 2) A base gravada (valor CRU). Tecido: só a cor COM `variante_tecido_id` (é a que a baixa lê); aviamento: o valor do GRUPO; insumo: o total + o mapa "por tamanho" gravados.
  const baixaBase = useMemo<BaixaBase | null>(() => {
    if (!jaEnviado || !cadTecidosFetched || !cadAviamentosFetched || !cadEtiquetasFetched) return null;
    return {
      tecido: (cadTecidos as any[]).flatMap((t) =>
        (t.cad_tecido_variantes ?? [])
          .filter((v: any) => !!v.variante_tecido_id)
          .map((v: any) => {
            const nome = t.artigos?.nome ?? `${t.tipo} ${t.numero}`;
            const lbl = varianteLabel({ nome: v.variantes_tecido?.nome_variante ?? v.variantes_tecido?.codigo_variante, cor: v.variantes_tecido?.cor?.nome ?? null, apelido: v.variantes_tecido?.apelido?.nome ?? null });
            return { chave: v.id as string, rotulo: lbl !== "—" ? `${nome} · ${lbl}` : nome, valor: v.metragem_enviada };
          }),
      ),
      aviamentos: aviamentosExplosao.flatMap((grp) =>
        grp.linhas.map((l) => {
          const chave = chaveVarianteAviamento(grp.aviamento_id, l.variante_aviamento_id);
          return { chave, rotulo: rotuloLinhaAviamento(grp.aviamento_nome, l.variante_aviamento_id, l.label), valor: separarPorVariante.get(chave) ?? null, conferivel: !l.semLinhaCad };
        }),
      ),
      insumos: (cadEtiquetas as any[]).map((e) => ({
        chave: e.id as string,
        rotulo: rotuloLinhaInsumo(e.etiquetas?.nome ?? "Etiqueta", e.cores?.nome ?? null),
        valor: e.quantidade_enviar,
        porTamanho: e.enviar_por_tamanho ?? null,
      })),
    };
  }, [jaEnviado, cadTecidosFetched, cadAviamentosFetched, cadEtiquetasFetched, cadTecidos, aviamentosExplosao, separarPorVariante, cadEtiquetas]);
  // 3) O que o Salvar mandaria (= os 3 payloads). A Explosão NÃO grava o mapa "por tamanho" do insumo (`insumosPorTamanho` ausente = conserva).
  const baixaRascunho = useMemo<BaixaRascunho>(
    () => ({
      tecido: Object.fromEntries(tecidos.flatMap((t) => t.variantes.filter((v) => !!v.id).map((v) => [v.id as string, v.metragem_enviada] as const))),
      aviamentos: Object.fromEntries(
        aviGruposView.flatMap((grp) => grp.linhas.filter((l) => !l.semLinhaCad).map((l) => [chaveVarianteAviamento(grp.aviamento_id, l.variante_aviamento_id), l.aSeparar] as const)),
      ),
      insumos: Object.fromEntries(insumosView.map((l) => [l.id, l.aEnviar] as const)),
    }),
    [tecidos, aviGruposView, insumosView],
  );
  const baixaMudanca = useMemo(() => (baixaBase ? mudancaDeEstoque(baixaBase, baixaRascunho) : null), [baixaBase, baixaRascunho]);
  const baixaBlocos = useMemo(() => (baixaMudanca ? resumoConfirmacao(baixaMudanca) : []), [baixaMudanca]);
  // "Pode confirmar?" = nenhuma linha de aviamento/insumo fica vazia DEPOIS do Salvar (o banco recusa `explosao_sem_conferencia` com `_enviar:true`), inclusive uma que ninguém tocou.
  const baixaFaltam = useMemo(() => (baixaBase ? semConferenciaDepois(baixaBase, baixaRascunho).map((l) => l.rotulo) : []), [baixaBase, baixaRascunho]);
  const baixaFaltamVisiveis = useMemo(() => listaFaltam(baixaFaltam), [baixaFaltam]);
  // 5) E2 (P2): card COMPRADO com a Explosão já enviada ao PCP e produto NÃO recebido: a planejada da Explosão pode estar diferente da grade do card (a OC ou o produto mudaram depois do envio). A Explosão enviada
  // NÃO muda sozinha (decisão do dono E-d5): a tela AVISA e o Salvar confirmado ("Isto muda a baixa de estoque") a leva ao card. A grade do card vem de `modelo_grades`; o "recebido" do item da OC do produto; o
  // CQ confirmado (`situacaoProduto.cqPre`) também é grade real. Leitura que falhou/ainda não veio NUNCA vira "igual": a tela diz que não conseguiu conferir (e o banco continua decidindo).
  const origemComprada = modelo?.origem === "revenda" || modelo?.origem === "importado";
  const { data: gradeCard, isError: gradeCardErro, refetch: relerGradeCard } = useQuery({
    queryKey: ["explosao-grade-card", modeloId, modelo?.origem],
    enabled: jaEnviado && origemComprada && !!modeloId,
    retry: 1, // o Confirmar do Salvar relê esta leitura e a janela espera: 1 nova tentativa, não as 3 do padrão (~7 s); o padrão global (`router.tsx`) não muda
    queryFn: async () => {
      const pa = modelo?.origem === "revenda";
      const mg = await supabase.from("modelo_grades").select("variante_numero, grades").eq("modelo_id", modeloId);
      if (mg.error) throw mg.error;
      // As cores do produto vêm na MESMA leitura (`variante_numero` = `ordem`): só dão NOME à cor na janela de confirmação; sem elas a janela diz "Cor <n>" (nunca muda o que se confere).
      const prod = await (supabase as any).from(pa ? "produtos_acabados" : "produtos_importados")
        .select(`id, variantes:${pa ? "produto_acabado_variantes" : "produto_importado_variantes"}(ordem, cor:cor_id(nome), apelido:cor_apelido_id(nome))`).eq("modelo_id", modeloId);
      if (prod.error) throw prod.error;
      const produto = ((prod.data ?? []) as Array<{ id: string; variantes?: Array<{ ordem: number; cor?: { nome?: string | null } | null; apelido?: { nome?: string | null } | null }> | null }>)[0] ?? null;
      const produtoId = produto?.id ?? null;
      const nomes: Record<string, string> = {};
      const ordens: number[] = [];   // a lista de cores do produto (com ou sem nome): a cor sem nome vira "Cor <posição nesta lista>"
      for (const v of produto?.variantes ?? []) {
        ordens.push(Number(v.ordem));
        if (v.cor?.nome || v.apelido?.nome) nomes[String(v.ordem)] = corApelidoLabel(v.cor?.nome, v.apelido?.nome);
      }
      let recebido = false;
      if (produtoId) {
        const it = await (supabase as any).from(pa ? "ocs_p_acabado_itens" : "ocs_importado_itens").select("status").eq(pa ? "produto_acabado_id" : "produto_importado_id", produtoId);
        if (it.error) throw it.error;
        recebido = ((it.data ?? []) as Array<{ status?: string | null }>).some((r) => r.status === "recebido");
      }
      return { temProduto: !!produtoId, recebido, card: gradesCanonicas(mg.data as any[], "grades"), nomes, ordens };
    },
  });
  const planejadaDaExplosao = useMemo(() => gradesCanonicas(cadGrades as any[], "grades_planejadas"), [cadGrades]);
  const gradeCardPronta = !!gradeCard && situacaoLida && !!situacaoProduto && cadGradesFetched && !cadGradesIsErr;
  const explosaoGradeDifere = jaEnviado && origemComprada && gradeCardPronta && gradeCard!.temProduto && !gradeCard!.recebido && !situacaoProduto!.cqPre
    && gradeDifereDoCard(planejadaDaExplosao, gradeCard!.card);
  const gradeCardNaoConferiu = jaEnviado && origemComprada && !gradeCardPronta && (gradeCardErro || situacaoErro || cadGradesIsErr);
  const linhasGradeDiferente = useMemo(() => (explosaoGradeDifere ? linhasDaDiferenca(planejadaDaExplosao, gradeCard!.card, (n) => gradeCard!.nomes?.[n], gradeCard!.ordens) : []), [explosaoGradeDifere, planejadaDaExplosao, gradeCard]);

  // Salvar com mudança de estoque: só confirma com a situação lida, nenhuma linha vazia depois do Salvar, algo para baixar (ou revenda) e alguma mudança de fato.
  // E2: só a grade pode diferir (o banco conta isso como "mudou"): a janela abre e o Confirmar manda `_enviar:true` — sem isso o banco recusaria `explosao_muda_baixa` e a pessoa ficaria em laço.
  const salvarPodeConfirmar = situacaoPronta && baixaFaltam.length === 0 && !nadaASeparar && (baixaBlocos.length > 0 || explosaoGradeDifere);
  // 4) "Baixa diferente da metragem": chip no cabeçalho + faixa (com o Reenviar para quem edita). Consulta que falha = sem aviso.
  const { data: divergencias } = useBaixaDiferente();
  const baixaDif = jaEnviado && cadId ? baixaDiferenteDoCad(divergencias, cadId) : null;


  // Erro do servidor da conferência → texto em PT (com os NOMES das linhas quando o DETAIL diz quais) + o que a tela precisa refazer. `true` = tratado.
  const nomeDaLinhaAviamento = (aviId: string, varId: string | null) => {
    const g = aviGruposView.find((x) => x.aviamento_id === aviId);
    const l = g?.linhas.find((x) => (x.variante_aviamento_id ?? null) === varId);
    return g && l ? rotuloLinhaAviamento(g.aviamento_nome, l.variante_aviamento_id, l.label) : null;
  };
  const nomeDaLinhaInsumo = (id: string) => {
    const l = insumosView.find((x) => x.id === id);
    return l ? rotuloLinhaInsumo(l.etiqueta_nome, l.cor_label) : null;
  };
  const tratarErroConferencia = (e: any): boolean => {
    if (e?.code !== "P0001") return false;
    const msg = String(e?.message ?? "");
    if (msg.startsWith(PREFIXO_EXPLOSAO_SEM_CONFERENCIA)) {
      toast.error(mensagemErro(e));
      // outra pessoa pode ter esvaziado uma linha depois que eu abri: relê as duas leituras (o 3-vias trata o que mudou)
      void qc.invalidateQueries({ queryKey: ["explosao-cad-aviamentos", cadRow?.id] });
      void qc.invalidateQueries({ queryKey: ["explosao-cad-etiquetas", cadRow?.id] });
      // a lista de aviamentos da tela vem do BOM do card e o servidor cobra pelo CAD: se o BOM mudou depois que a tela abriu, a linha que falta não estaria na lista
      void qc.invalidateQueries({ queryKey: ["explosao-modelo-aviamentos", modeloId] });
      return true;
    }
    if (msg.startsWith(PREFIXO_EXPLOSAO_ESVAZIAR_ENVIADO)) {
      const c = contagensExplosao(msg);
      const d = detalheExplosao(e?.details);
      const nomes = [
        ...d.aviamentos.map((a) => nomeDaLinhaAviamento(a.aviamento_id, a.variante_aviamento_id)),
        ...d.insumos.map((id) => nomeDaLinhaInsumo(id)),
      ];
      // só mostra os nomes se TODOS os ids foram reconhecidos (id de outra tela/loja = cai na contagem; nunca uma lista pela metade)
      const reconhecidos = nomes.length > 0 && nomes.every((n): n is string => n !== null);
      toast.error(textoExplosaoEsvaziarEnviado(c?.aviamentos ?? d.aviamentos.length, c?.insumos ?? d.insumos.length, reconhecidos ? (nomes as string[]) : undefined));
      return true;
    }
    if (msg.startsWith(PREFIXO_EXPLOSAO_VERSAO_ANTIGA)) {
      toast.error(mensagemErro(e));
      return true;
    }
    return false;
  };

  // A Explosão só edita metragem por variante — vai na RPC única `salvar_explosao`,
  // que dos tecidos atualiza APENAS cad_tecido_variantes.metragem_enviada/quantidade_folhas. NÃO chamar
  // salvar_cad_completo daqui: aquela RPC substitui TUDO e, com grade/aviamento/etiqueta vazios,
  // os APAGAVA (bug 1+4). A grade continua read-only na tela, sem ir no payload.
  const buildVariantesPayload = () =>
    tecidos.flatMap((t) =>
      t.variantes.map((v) => ({
        id: v.id,
        metragem_enviada: v.metragem_enviada,
        quantidade_folhas: v.quantidade_folhas,
      })),
    );

  // "A separar" do aviamento por aviamento×variante (estado por grupo, na mesma RPC
  // `salvar_explosao`, que dos aviamentos atualiza APENAS cad_aviamentos.quantidade_separar).
  // Grupo SEM linha no CAD não entra (não há onde gravar até o card ser salvo no Planejamento). `quantidade_separar: null` vai como null (vazio ≠ 0);
  // `fmt: 2` = site que distingue vazio de 0 (a RPC recusa a aba velha em grupo vazio).
  const buildAviamentoSepararPayload = () =>
    aviGruposView.flatMap((grp) =>
      grp.linhas
        .filter((l) => !l.semLinhaCad)
        .map((l) => ({
          aviamento_id: grp.aviamento_id,
          variante_aviamento_id: l.variante_aviamento_id,
          quantidade_separar: l.aSeparar,
          fmt: 2,
        })),
    );

  // Resolução de conflito do ColabBanner: "manter meu" só descarta o aviso da seção; "usar o
  // novo" adota o fresco daquela seção — REIDRATADO da árvore/mapas ao vivo (não do objeto de
  // comparação), igual ao "atualizados" automático. Como o merge é grão-grosso (a seção
  // inteira é uma unidade), path aqui é sempre uma das 3 chaves do blob.
  const rotuloConflitoExplosao = (path: string) => ROTULO_SECAO_EXPLOSAO[path] ?? path;
  const resolverConflitoExplosao = (path: string, escolha: "meu" | "dele") => {
    const c = conflitosRef.current.find((x) => x.path === path);
    if (c && escolha === "dele") {
      if (path === "metragemBlob") {
        setTecidos((prev) => aplicarMetragemBlobEmTecidos(prev, c.dele as MetragemBlob));
        tocouMetragemRef.current = false;
      } else if (path === "aviBlob") {
        setAviSeparar(c.dele as Record<string, Conferido>);
        tocouAviRef.current = false;
      } else if (path === "etiBlob") {
        setEtiEnviar(c.dele as Record<string, Conferido>);
        tocouEtiRef.current = false;
      }
    } else if (c && escolha === "meu") {
      // Mantém o meu: a seção segue "tocada" (o próximo save grava o meu valor por cima).
    }
    conflitosRef.current = conflitosRef.current.filter((x) => x.path !== path);
    setConflitos(conflitosRef.current);
    if (conflitosRef.current.length === 0) setUltimoMerge(null);
  };

  // Reconcilia um P0409 (alguém salvou o CAD no meio): recarrega cad+filhas e funde por seção,
  // igual ao effect de merge — mas síncrono aqui (roda uma vez, no onError) pois o efeito de
  // merge só dispara quando o REFETCH das queries chegar (a invalidação abaixo dispara esse
  // refetch, mas o merge em si é feito por aquele effect — aqui só reconhecemos o rev velho e
  // pedimos o refetch; o banner/conflito aparece assim que o effect processar).
  const reconciliarP0409 = async () => {
    toast.warning("Alguém salvou esta Explosão agora — confira os itens em conflito.");
    await qc.invalidateQueries({ queryKey: ["explosao-cad-row", modeloId] });
    await qc.invalidateQueries({ queryKey: ["explosao-cad-tecidos", cadRow?.id] });
    await qc.invalidateQueries({ queryKey: ["explosao-cad-aviamentos", cadRow?.id] });
    await qc.invalidateQueries({ queryKey: ["explosao-cad-etiquetas", cadRow?.id] });
  };

  // --- salvar (rascunho; ou, num produto JÁ enviado, "Salvar" — com `confirmar` = a pessoa viu a janela "Isto muda a baixa de estoque" e a baixa é refeita) ---
  // Trava SÍNCRONA do Salvar (com ou sem janela): o `isPending` do React só chega depois do 2º clique, e dois `salvar_explosao` com a mesma `_rev_base` dariam um P0409 falso ("Alguém salvou…").
  const salvandoRef = useRef(false);
  const salvarMut = useMutation({
    mutationFn: async (confirmar: boolean) => {
      if (!cadRow?.id) throw new Error("CAD não carregado");
      // Guard SÍNCRONO: não salvar com conflito pendente (o disabled do botão é state async —
      // um clique entre o merge chegar e o re-render não deve escapar por uma frame de corrida).
      if (conflitosRef.current.length > 0) throw erroValidacao("Resolva os conflitos antes de salvar.");
      // F6a: nunca manda o estado INTEIRO a partir de uma carga parcial/falha (as 3 RPCs gravam tudo que está na tela).
      if (!podeGravarRef.current) throw erroValidacao("Os dados da Explosão não foram carregados por completo. Use “Tentar de novo”.");
      // [Explosão RPC única] UMA chamada = UMA transação: metragem + "a separar" + "a enviar" gravam juntas
      // (ou nada), com o _rev_base REAL checado uma vez só (antes eram 3 RPCs, as 2 últimas com bypass).
      // Foto do que está sendo ENVIADO (mesmo instante do payload): o onSuccess re-basa o 3-vias nela.
      enviadoSalvarRef.current = {
        metragemBlob: metragemBlobDeTecidos(tecidosLiveRef.current),
        aviBlob: { ...aviSepararLiveRef.current },
        etiBlob: { ...etiEnviarLiveRef.current },
      };
      const { data, error } = await supabase.rpc("salvar_explosao" as any, {
        _cad_id: cadRow.id,
        _variantes: buildVariantesPayload(),
        _aviamentos: buildAviamentoSepararPayload(),
        _etiquetas: buildEtiquetaEnviarPayload(),
        _rev_base: cadRevRef.current,
        // `true` SÓ depois da janela de confirmação (produto já enviado com mudança de estoque): o banco refaz a baixa, exige a conferência e registra quem mudou.
        // `false` = salvar como sempre; num produto enviado, o banco RECUSA (`explosao_muda_baixa`) se algo mudar a baixa sem a confirmação.
        _enviar: confirmar === true,
      });
      if (error) throw error;
      return data as any; // { cad_id, rev, deficit, baixa }
    },
    onSuccess: (data: any, confirmar: boolean) => {
      if (confirmar) {
        // A baixa foi refeita: mesmo aviso de falta do Reenviar, mas a tela segue aberta (é "Salvar") e trava de novo, como depois de qualquer Salvar.
        const def: any[] = Array.isArray(data?.deficit) ? data.deficit : [];
        if (def.length > 0) {
          const linhas = def.map((d) => `${d.variante}: faltaram ${Number(d.deficit).toLocaleString("pt-BR", { maximumFractionDigits: 2 })} m`).join("; ");
          toast.warning(`Salvo, mas faltou estoque — ${linhas}`, { duration: 12000 });
        } else {
          toast.success("Salvo — baixa de estoque refeita");
        }
        for (const k of ["producao-explosao-list", CHAVE_BAIXA_DIFERENTE, "estoque-tecidos", "dash-estoque", "consumo-por-oc"]) qc.invalidateQueries({ queryKey: [k] });
        qc.invalidateQueries({ queryKey: ["producao-explosao-situacao", cadRow?.id] });
        // E2: a planejada pode ter ido ao card (o banco a leva no Salvar confirmado): relê as duas grades e a que a Ficha de Corte imprime.
        void qc.invalidateQueries({ queryKey: ["explosao-grade-card", modeloId] });
        void qc.refetchQueries({ queryKey: ["explosao-cad-grades", cadRow?.id] }).then(() => {
          const fresh = qc.getQueryData<any[]>(["explosao-cad-grades", cadRow?.id]);
          if (fresh) setGrades(fresh.map((g) => ({ variante_numero: g.variante_numero, grades: g.grades_planejadas ?? {}, grade_total: g.grade_total_planejada ?? 0 })));
        });
      } else {
        toast.success("Salvo");
      }
      markClean(); // limpa o indicador de "alterações não salvas"
      setEditing(false); // trava a edição após salvar (o lápis reabre)
      // Salvo com sucesso ⇒ nada mais "tocado" (o que estava em rascunho virou o novo base).
      tocouMetragemRef.current = false;
      tocouAviRef.current = false;
      tocouEtiRef.current = false;
      // [Explosão RPC única · R-02] Re-basa o 3-vias no ENVIADO (receita do OC Tecido): o rev devolvido pela RPC
      // vira a referência e a base do servidor passa a ser o que acabei de gravar — o eco do refetch (fresh ==
      // base, rev == cadRevRef) vira no-op e some o aviso falso "atualizada por outra pessoa" ao próprio autor.
      if (typeof data?.rev === "number") cadRevRef.current = data.rev;
      baseServidorRef.current = enviadoSalvarRef.current ?? {
        metragemBlob: metragemBlobDeTecidos(tecidosLiveRef.current),
        aviBlob: { ...aviSepararLiveRef.current },
        etiBlob: { ...etiEnviarLiveRef.current },
      };
      qc.invalidateQueries({ queryKey: ["explosao-cad-row", modeloId] });
      qc.invalidateQueries({ queryKey: ["explosao-cad-tecidos", cadRow?.id] });
      qc.invalidateQueries({ queryKey: ["explosao-cad-aviamentos", cadRow?.id] });
      qc.invalidateQueries({ queryKey: ["explosao-cad-etiquetas", cadRow?.id] });
      qc.invalidateQueries({ queryKey: ["cad-row", modeloId] });
    },
    onSettled: () => { salvandoRef.current = false; },
    onError: async (e: any, confirmar: boolean) => {
      if (e?.code === "P0409") { void reconciliarP0409(); return; }
      // Caiu a conexão DEPOIS de confirmar: o pedido pode ter chegado e gravado (só a resposta se perdeu). Nada de "tente novamente" às cegas — recarregar e conferir; repetir cairia num P0409 que confunde.
      if (confirmar === true && ehFalhaDeConexao(e)) { toast.error(TEXTO_CONEXAO_AO_CONFIRMAR_BAIXA, { duration: 12000 }); return; }
      if (tratarErroConferencia(e)) return;
      toast.error(mensagemErro(e, "Erro ao salvar"));
      // O banco viu mudança de estoque que a tela não viu (ela estava desatualizada) ou o Salvar veio sem a versão: relê o CAD, para a base e a próxima pergunta serem as de agora.
      const msg = String(e?.message ?? "");
      if (e?.code === "P0001" && (msg.startsWith(PREFIXO_EXPLOSAO_MUDA_BAIXA) || msg.startsWith(PREFIXO_EXPLOSAO_REV_OBRIGATORIA))) {
        void qc.invalidateQueries({ queryKey: ["explosao-cad-row", modeloId] });
        void qc.invalidateQueries({ queryKey: ["explosao-cad-tecidos", cadRow?.id] });
        void qc.invalidateQueries({ queryKey: ["explosao-cad-aviamentos", cadRow?.id] });
        void qc.invalidateQueries({ queryKey: ["explosao-cad-etiquetas", cadRow?.id] });
        // I1: a pergunta do próximo Salvar ("a grade do card difere?") também sai dessas duas leituras. Sem relê-las, a mudança do card feita por outra pessoa não chegava (a Explosão enviada não tem
        // assinatura ao vivo para ela) e o Salvar recusava de novo, sem a janela abrir. AGUARDA: o `onSettled` (que solta a trava do Salvar) só roda depois, com a pergunta já atualizada.
        await Promise.all([
          qc.refetchQueries({ queryKey: ["explosao-grade-card", modeloId] }),
          qc.refetchQueries({ queryKey: ["explosao-cad-grades", cadRow?.id] }),
        ]).catch(() => { /* a leitura que falhar fica como "não conferiu" (faixa da página); o banco segue decidindo */ });
      }
    },
  });

  // --- enviar para PCP (corte) ---
  // Salva a tela inteira e baixa o estoque numa RPC só (`enviar_explosao_pcp`: o banco a trata como `salvar_explosao` com `_enviar: true`, e ANTES confere os campos obrigatórios do card — Deploy E, Task 9).
  // Trava SÍNCRONA de envio em curso (Debugger 64º, NAV-A1 S2): clique duplo na janela de confirmação mandava 2 `salvar_explosao`; a 2ª voltava P0409 (o `_rev_base`
  // já era velho) e aparecia o aviso falso "Alguém salvou esta Explosão agora". O estado do React (`isPending`, `confirmEnviarOpen`) só chega depois do 2º clique,
  // então a trava é um ref: liga ao confirmar e só solta quando abre uma NOVA confirmação (`handleEnviar`) — não no fim do envio: se o erro voltar antes de a janela
  // acabar de fechar (animação de saída), o 2º clique no mesmo botão ainda cairia aqui. Conflito de verdade com outra pessoa segue avisando e a confirmação seguinte manda de novo.
  const enviandoRef = useRef(false);
  // Pré-checagem dos campos obrigatórios (Deploy E, Task 9, item D): a leitura ao servidor leva um tempo e tem um `await`, então o 2º clique e o resultado atrasado precisam de refs (o estado do React só chega no render seguinte):
  //  • `checandoEnvioRef` — a pré-checagem está no ar (ligado e conferido ANTES do 1º `await`; o 2º clique sai na hora);
  //  • `envioNoArRef` — um envio foi confirmado e ainda não terminou (liga no confirmar, solta no `onSettled`; `enviandoRef` não serve: o `handleEnviar` o zera);
  //  • `vivoRef` — a tela ainda está montada.
  const checandoEnvioRef = useRef(false);
  const envioNoArRef = useRef(false);
  const vivoRef = useRef(true);
  useEffect(() => {
    vivoRef.current = true;
    return () => { vivoRef.current = false; };
  }, []);
  const enviarCorte = useMutation({
    mutationFn: async () => {
      if (!cadRow?.id) throw new Error("CAD não carregado");
      // Guard SÍNCRONO: o Enviar baixa ESTOQUE FÍSICO — não pode rodar com conflito pendente
      // (invariante b: revenda com tudo zerado NÃO é bloqueada por isto — nadaASeparar é um
      // guard DIFERENTE, avaliado no dialog de confirmação; aqui só barra CONFLITO real).
      if (conflitosRef.current.length > 0) throw erroValidacao("Resolva os conflitos antes de enviar para o PCP.");
      // F6a: o Enviar grava a tela inteira e BAIXA estoque — nunca a partir de uma carga parcial/falha.
      if (!podeGravarRef.current) throw erroValidacao("Os dados da Explosão não foram carregados por completo. Use “Tentar de novo”.");
      // [Explosão RPC única] UMA transação: salva metragem + "a separar" + "a enviar" E baixa o estoque do corte. O _rev_base REAL é checado uma vez; o retorno já traz o `deficit` por variante.
      // `enviar_explosao_pcp` (5 argumentos, SEM `_enviar`) serve ao 1º envio e ao reenvio: é a porta do BOTÃO, que confere os campos obrigatórios do envio antes de gravar. O Salvar (`salvarMut`) segue em `salvar_explosao` (R5).
      const { data, error } = await supabase.rpc("enviar_explosao_pcp" as any, {
        _cad_id: cadRow.id,
        _variantes: buildVariantesPayload(),
        _aviamentos: buildAviamentoSepararPayload(),
        _etiquetas: buildEtiquetaEnviarPayload(),
        _rev_base: cadRevRef.current,
      });
      if (error) throw error;
      return data as any; // { cad_id, rev, deficit, baixa }
    },
    onSuccess: (res: any) => {
      setAvisoEnvioPcp(null);
      const def: any[] = Array.isArray(res?.deficit) ? res.deficit : [];
      if (def.length > 0) {
        const linhas = def
          .map((d) => `${d.variante}: faltaram ${Number(d.deficit).toLocaleString("pt-BR", { maximumFractionDigits: 2 })} m`)
          .join("; ");
        toast.warning(`Enviado para PCP, mas faltou estoque — ${linhas}`, { duration: 12000 });
      } else {
        toast.success("Enviado para PCP");
      }
      // Enviado com sucesso ⇒ o rascunho virou o novo base; nada mais "tocado".
      // [camada C4 · M3] Aqui NÃO se re-basa o 3-vias: o `onEnviado()` abaixo fecha o painel
      // (`closeSheet`) e desmonta este componente, então não há eco para engolir. Não "completar a simetria" — o único
      // outro caminho de envio (PlanejamentoDetail) usa outro hook (`useEnviarExplosao`).
      tocouMetragemRef.current = false;
      tocouAviRef.current = false;
      tocouEtiRef.current = false;
      qc.invalidateQueries({ queryKey: ["producao-explosao-list"] });
      qc.invalidateQueries({ queryKey: [CHAVE_BAIXA_DIFERENTE] }); // o Reenviar refaz a baixa: o aviso "Baixa diferente da metragem" some da lista
      qc.invalidateQueries({ queryKey: ["producao-cad-list"] });
      qc.invalidateQueries({ queryKey: ["explosao-cad-row", modeloId] });
      // Faltava invalidar a metragem em si — reabrir o MESMO Sheet (sem reload de página)
      // mostrava a metragem/resumo/rótulo do botão DEFASADOS (0 m, pré-envio) mesmo após
      // um envio bem-sucedido com metragem real. Antes disso passava despercebido (a UI
      // antiga não exibia total nenhum); a nova ("Enviar para PCP · X m" + resumo pré-envio)
      // torna o dado velho visível — achado ao vivo na QA desta tela.
      qc.invalidateQueries({ queryKey: ["explosao-cad-tecidos", cadRow?.id] });
      qc.invalidateQueries({ queryKey: ["explosao-cad-grades", cadRow?.id] });
      qc.invalidateQueries({ queryKey: ["explosao-cad-aviamentos", cadRow?.id] });
      qc.invalidateQueries({ queryKey: ["explosao-cad-etiquetas", cadRow?.id] });
      qc.invalidateQueries({ queryKey: ["cad-row", modeloId] });
      qc.invalidateQueries({ queryKey: ["estoque-tecidos"] });
      qc.invalidateQueries({ queryKey: ["dash-estoque"] });
      qc.invalidateQueries({ queryKey: ["consumo-por-oc"] });
      onEnviado();
    },
    onSettled: () => { envioNoArRef.current = false; },
    onError: (e: any) => {
      // A recusa do banco por campo obrigatório do card (a prévia passou, mas o card mudou, ou a conta do cliente é mais frouxa): o MESMO aviso da prévia, sem toast genérico e sem refazer a leitura da tela.
      const faltas = chavesDaRecusaDoEnvio(e, modeloId);
      if (faltas) { setAvisoEnvioPcp({ modo: jaEnviado ? "reenviar" : "enviar", chaves: faltas }); return; }
      if (e?.code === "P0409") { void reconciliarP0409(); return; }
      if (tratarErroConferencia(e)) return;
      toast.error(mensagemErro(e, "Erro ao enviar para PCP"));
    },
  });

  // --- voltar ao desenvolvimento ---
  const voltarMut = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.rpc("voltar_modelo_desenvolvimento" as any, {
        _modelo_id: modeloId,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Voltou ao Desenvolvimento");
      qc.invalidateQueries({ queryKey: ["producao-explosao-list"] });
      qc.invalidateQueries({ queryKey: ["modelos-desenvolvimento"] });
      qc.invalidateQueries({ queryKey: ["explosao-modelo", modeloId] });
      qc.invalidateQueries({ queryKey: ["explosao-cad-row", modeloId] });
      qc.invalidateQueries({ queryKey: ["modelo-detail", modeloId] });
      qc.invalidateQueries({ queryKey: ["etapas-afetadas", modeloId] });
      qc.invalidateQueries({ predicate: (q) => Array.isArray(q.queryKey) && (q.queryKey[0] as string).startsWith("ft-") });
      onEnviado(); // fecha o painel (mesma callback que enviarCorte usa)
    },
    onError: (e: any) => toast.error(mensagemErro(e, "Erro ao voltar ao Desenvolvimento")),
  });

  // Confirmação ANTES da baixa — sempre (Enviar E Reenviar), com o resumo do que vai baixar.
  // Total zero é bloqueado no próprio dialog (sem botão de confirmar).
  // O aviso de quem já passou do corte é o de AGORA: relê a situação (serviço/CQ) e o `lancado` do modelo ao abrir a janela. O que já está na tela fica até a leitura nova chegar (sem piscar).
  const atualizarSituacaoDoProduto = () => {
    void qc.invalidateQueries({ queryKey: ["producao-explosao-situacao", cadId] });
    void qc.invalidateQueries({ queryKey: ["explosao-modelo", modeloId] });
  };
  // Abre a janela de confirmação do envio (a mesma de sempre). Roda SÍNCRONO no caminho rápido e, depois da pré-checagem, no fim dela — nesse caso com os valores do render do clique (`faltam`, `editing`…).
  const abrirJanelaDoEnvio = () => {
    setConfirmModo("enviar");
    if (jaEnviado) atualizarSituacaoDoProduto();
    setTentouEnviar(true); // a partir da 1ª tentativa, as linhas vazias ficam âmbar
    // Linha sem conferência e a tela travada (ex.: depois do Salvar): quem PODE editar já volta à edição, para as linhas ficarem âmbar e o botão "Usar planejada"
    // estar lá quando o diálogo fechar (o diálogo manda usá-lo). NÃO liga em card já enviado (o lápis é o caminho), para quem só lê, sem o CAD carregado ou com envio em curso.
    if (faltam.length > 0 && !editing && !somenteLeitura && (cadRow as any)?.enviado_corte !== true && podeGravar && !!cadRow?.id && !enviarCorte.isPending) setEditing(true);
    setConfirmEnviarOpen(true);
  };
  const handleEnviar = () => {
    // (a) uma pré-checagem no ar, um envio já confirmado ou um Salvar no ar (confirmado e ainda esperando, ou gravando): o clique de agora não faz nada (o botão também fica desabilitado, mas só no render seguinte)
    if (checandoEnvioRef.current || envioNoArRef.current || salvandoRef.current) return;
    enviandoRef.current = false; // (b) nova confirmação: libera a trava da anterior. SÓ aqui, antes de qualquer `await` (depois da leitura o `enviandoRef` pode já ser de outro envio)
    setAvisoEnvioPcp(null);
    // Caminho rápido SÍNCRONO: sem a regra na loja (config não pronta, com erro, "Exigir também ao enviar" desligado, nenhum campo/coluna), nenhuma leitura e nenhuma espera.
    if (!precisaChecarEnvio(obrig, tenantId)) { abrirJanelaDoEnvio(); return; }
    checandoEnvioRef.current = true;
    const modo = jaEnviado ? "reenviar" : "enviar";
    // Depois do `await` só valem as REFS (o closure é o do clique): a tela saiu, um envio começou, um Salvar está no ar ou OUTRA janela já abriu = sai sem tocar em nada.
    const saiuDoCaminho = () => !vivoRef.current || envioNoArRef.current || salvandoRef.current || janelaAbertaRef.current;
    void (async () => {
      try {
        const leitura = await lerParaPrevia(modeloId, tenantId!);
        if (saiuDoCaminho()) return;
        const chaves = faltasDoEnvioNoCard(obrig, leitura);
        if (chaves.length > 0) { setAvisoEnvioPcp({ modo, chaves }); return; } // sem janela e sem chamar o servidor: o aviso diz o que preencher no card
        abrirJanelaDoEnvio();
      } catch {
        // A prévia nunca trava o botão: qualquer falha inesperada abre a janela e o banco decide.
        if (!saiuDoCaminho()) abrirJanelaDoEnvio();
      } finally {
        checandoEnvioRef.current = false;
      }
    })();
  };

  // "Salvar" do rodapé (desktop e celular: o MESMO handler). Produto que ainda não foi enviado, ou Salvar que NÃO mexe na baixa de estoque = salva como sempre (`_enviar:false`, sem janela).
  // Produto JÁ enviado com mudança de estoque = a janela "Isto muda a baixa de estoque" (a MESMA janela do Reenviar, ampliada) e só ela manda `_enviar:true`.
  const handleSalvar = () => {
    if (salvandoRef.current) return; // um Salvar em curso (o clique duplo chega antes do re-render): um só
    if (!jaEnviado || !(explosaoGradeDifere || (baixaMudanca && mudaEstoque(baixaMudanca)))) {
      salvandoRef.current = true;
      salvarMut.mutate(false);
      return;
    }
    enviandoRef.current = false; // nova confirmação: libera a trava da anterior (a mesma de `handleEnviar`)
    setConfirmModo("salvar");
    atualizarSituacaoDoProduto();
    setTentouEnviar(true); // as linhas ainda vazias ficam âmbar: a janela pede para conferi-las
    setConfirmEnviarOpen(true);
  };

  // Confirmar da janela "Isto muda a baixa de estoque" (modo "salvar"): o ÚNICO caminho que manda `_enviar:true` pelo Salvar.
  // E2 (M1 + T12-e da revisão final): o banco leva ao Salvar a grade do card de AGORA, não a que a janela mostrou. Por isso, num produto COMPRADO, o Confirmar SEMPRE relê o card antes de mandar — também quando a tela
  // achava que não havia diferença (leitor esquecido: outra pessoa pode ter mudado o card sem a tela saber) e quando a leitura nem tinha conferido. Só manda se o que a releitura mostra é o que a janela mostrou
  // (sem diferença e continua sem; ou a MESMA diferença); senão a janela fica aberta com a diferença nova e pede a confirmação de novo. Leitura que falha NÃO é "a grade mudou": a janela diz que não conferiu.
  // Card interno não tem grade de produto a conferir: confirma direto (e não lê tabela de produto à toa).
  const handleConfirmarSalvar = (ev: { preventDefault: () => void }) => {
    // 2º clique da MESMA confirmação (a releitura ainda está no ar, ou o clique chegou antes do re-render) ou outro Salvar em curso: um Salvar só. `preventDefault` ANTES do return: sem ele o `AlertDialogAction`
    // fecha a janela sozinho, o número da janela sobe e a releitura do 1º clique, ao voltar, acha que a pessoa cancelou e não manda nada, em silêncio (revisão final (d) · I-B).
    if (enviandoRef.current || salvandoRef.current) { ev.preventDefault(); return; }
    enviandoRef.current = true;
    salvandoRef.current = true;
    const minhaConfirmacao = confirmacaoSeqRef.current;
    donoDasTravasRef.current = minhaConfirmacao;
    if (!origemComprada) {
      setConfirmEnviarOpen(false);
      salvarMut.mutate(true);
      return;
    }
    ev.preventDefault(); // a janela só fecha quando a releitura deixa mandar
    const mostrada = explosaoGradeDifere ? chaveDaGrade(gradeCard!.card) : null; // `null` = a janela não mostrou diferença de grade (igual, ou ainda sem conferir)
    const planejadaMostrada = planejadaDaExplosao;
    const cqPre = situacaoProduto?.cqPre === true;
    // m-1: sem a leitura da planejada pronta (ela falhou depois de já carregada), a tela não sabe se a grade difere; o Confirmar relê TAMBÉM a planejada e usa a de agora. Se ela falhar, vale o "não conferiu".
    const relerPlanejada = !gradeCardPronta;
    setReleituraGradeFalhou(false); // esta releitura é nova: o "não conferiu" da anterior sai da janela enquanto a janela diz "Conferindo…"
    setConferindoGradeCard(true);
    void (async () => {
      let mandou = false;
      try {
        // As duas leituras saem juntas. A da planejada passa pelo MESMO cache da tela (`fetchQuery` na mesma chave: a tela vê o dado novo e o erro), com 1 nova tentativa (m-2); falha = `isError`, nunca lança.
        const idCad = cadRow?.id;
        const lendoPlanejada = !relerPlanejada ? null : !idCad
          ? Promise.resolve({ isError: true, data: undefined as any[] | undefined })
          : qc.fetchQuery({ queryKey: ["explosao-cad-grades", idCad], queryFn: () => lerCadGrades(idCad), staleTime: 0, retry: 1 })
            .then((data) => ({ isError: false, data: data as any[] | undefined }), () => ({ isError: true, data: undefined as any[] | undefined }));
        const r = await relerGradeCard();
        const rPlan = lendoPlanejada ? await lendoPlanejada : null;
        // Uma confirmação só: nesta espera a janela segue aberta, e Cancelar (ou Esc) é "não confirmei". Não basta "tem janela aberta": ela pode ser OUTRA (Cancelar, depois Reenviar para PCP),
        // que não foi confirmada para este Salvar. O número da janela mudou (fechou ou abriu) = nada é mandado. A trava só é solta se ainda é desta confirmação (um envio mais novo não é solto).
        if (confirmacaoSeqRef.current !== minhaConfirmacao || !vivoRef.current) return;
        if (r.isError || !r.data || (rPlan !== null && (rPlan.isError || !rPlan.data))) {
          setReleituraGradeFalhou(true);
          toast.warning(TEXTO_EXPLOSAO_NAO_CONFERIU_CARD);
          return;
        }
        setReleituraGradeFalhou(false);
        const lida = r.data;
        const planejada = rPlan?.data ? gradesCanonicas(rPlan.data as any[], "grades_planejadas") : planejadaMostrada;
        const difereAgora = lida.temProduto && !lida.recebido && !cqPre && gradeDifereDoCard(planejada, lida.card);
        if (difereAgora !== (mostrada !== null) || (difereAgora && chaveDaGrade(lida.card) !== mostrada)) {
          toast.warning("A grade do card mudou enquanto esta janela estava aberta. Confira a diferença e confirme de novo.");
          return;
        }
        mandou = true;
        setConfirmEnviarOpen(false);
        salvarMut.mutate(true);
      } finally {
        // Nada foi mandado (desistiu, não conferiu, o card mudou ou a leitura estourou): solta as travas, senão o Salvar e o Reenviar ficariam mortos. Mandou = o `onSettled` do Salvar solta `salvandoRef`.
        setConferindoGradeCard(false);
        if (!mandou) {
          salvandoRef.current = false;
          if (donoDasTravasRef.current === minhaConfirmacao) enviandoRef.current = false;
        }
      }
    })();
  };

  // Capa pela hierarquia do dono (foto do modelo > croqui > desenho técnico > referência; `src/lib/foto-principal.ts`). O select do modelo é `*`: as 4 colunas já vêm.
  const capaDoModelo = modelo ? fotoPrincipal(modelo) : null;

  return (
    <div className="flex h-full flex-col min-h-0">
      <div
        ref={colabScopeRef}
        className="flex-1 overflow-y-auto w-full p-3 sm:p-6 space-y-5 no-print"
        onFocusCapture={(e) => {
          const scope = colabScopeRef.current;
          setCampoFocadoColab(scope ? pathDoElemento(e.target as HTMLElement, scope) : null);
        }}
        onBlurCapture={() => setCampoFocadoColab(null)}
      >
        <ColabPresenceOverlay presentes={presentesColab} scopeRef={colabScopeRef} />
        <CursoresDoRegistro tela="explosao" registroId={modeloId} scopeRef={colabScopeRef} />
        {/* Cabeçalho (breadcrumb + título/status). Imprimir "Ficha de Corte" fica no
            topo-direita p/ o indicador global de "não salvo" cair logo abaixo dele. */}
        <div className="border-b pb-4">
          <div className="flex items-start gap-3">
            <Breadcrumb
              items={[
                { label: "Entrada e Saída" },
                { label: "Explosão" },
                { label: modelo?.ref ?? "…" },
              ]}
            />
            {/* ml-auto no WRAPPER (não no indicador, que some quando não há edição) —
                garante a Ficha de Corte sempre na direita. */}
            <div className="ml-auto flex items-center gap-3 shrink-0">
              <UnsavedIndicator show={seeded && dirty} className="shrink-0" />
              {/* Quem só VÊ segue SEM a Ficha de Corte (o dono ainda vai decidir): `|| somenteLeitura` deixa isso explícito — não depende do fieldset do Sheet. */}
              <Button variant="outline" size="sm" className="shrink-0" onClick={() => printWithImages()} disabled={falhaCarga || somenteLeitura}>
                <Printer className="h-4 w-4 mr-1.5" />
                Ficha de Corte
              </Button>
            </div>
          </div>

          {/* Banner de colaboração: presença + "alguém salvou agora" + resolução de conflito
              POR SEÇÃO (Metragem / Aviamentos a separar / Insumos a enviar). */}
          <ColabBanner
            presentes={presentesColab}
            ultimoMerge={ultimoMerge}
            conflitos={conflitos}
            onResolver={resolverConflitoExplosao}
            rotulo={rotuloConflitoExplosao}
          />
          {explosaoGradeDifere && (
            <div role="status" data-testid="aviso-explosao-difere-card" className="mt-2 text-xs rounded-md border border-warning/40 bg-warning/10 px-3 py-2 flex items-start gap-1.5 text-[var(--tone-warning-fg)] font-medium">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
              {TEXTO_EXPLOSAO_DIFERE_CARD}
            </div>
          )}
          {gradeCardNaoConferiu && (
            <div role="status" data-testid="aviso-explosao-grade-nao-conferiu" className="mt-2 text-xs text-muted-foreground flex items-center gap-2">
              Não foi possível conferir se a grade planejada está igual à do card.
              <Button type="button" variant="outline" size="sm" onClick={() => { void relerGradeCard(); void qc.invalidateQueries({ queryKey: ["producao-explosao-situacao", cadId] }); void qc.invalidateQueries({ queryKey: ["explosao-cad-grades", cadId] }); }}>Tentar de novo</Button>
            </div>
          )}

          {/* Identidade COMPRIMIDA: linha densa (thumb + nome + chips) + 1 linha muted com
              disclosure — substitui o card alto de foto 128px + 11 metadados (empurrava o
              hero de metragem, o trabalho de verdade da tela, pra baixo). */}
          <div className="flex items-center gap-3 flex-wrap mt-3">
            <div className="h-14 w-11 rounded-md bg-muted border overflow-hidden flex items-center justify-center shrink-0">
              {capaDoModelo ? (
                <ModeloPhoto path={capaDoModelo} expandable />
              ) : (
                <ImageIcon className="h-5 w-5 text-muted-foreground" />
              )}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <b className="font-display text-[17px]">{modelo?.nome ?? "—"}</b>
                <Badge variant="outline" className="font-mono">{modelo?.ref ?? "sem REF"}</Badge>
                <VersaoBadge versao={modelo?.versao} />
                <SituacaoChip situacao={situacao} />
                {baixaDif && <BaixaDiferenteChip />}
              </div>
              <div className="text-xs text-muted-foreground mt-0.5">
                {[modelo?.colecao, modelo?.cat_p?.nome, modelo?.linha?.nome, modelo?.estilista?.nome].filter(Boolean).join(" · ")}
                {" — "}
                {somenteLeitura ? (
                  // quem só VÊ: abrir/recolher é leitura — `span role="button"` (nenhum fieldset o desabilita; C-056). Quem edita segue com o <button> de sempre.
                  <BotaoNavegacao como="span" data-testid="explosao-mais-detalhes" className="text-primary hover:underline" onAtivar={() => setMaisDetalhes((v) => !v)} aria-expanded={maisDetalhes}>
                    {maisDetalhes ? "menos detalhes" : "mais detalhes"}
                  </BotaoNavegacao>
                ) : (
                  <button type="button" className="text-primary hover:underline" onClick={() => setMaisDetalhes((v) => !v)}>
                    {maisDetalhes ? "menos detalhes" : "mais detalhes"}
                  </button>
                )}
              </div>
            </div>
          </div>

          {maisDetalhes && (
            <div className="text-sm text-muted-foreground space-y-1 mt-3 pt-3 border-t">
              <div className="grid grid-cols-2 md:grid-cols-4 gap-x-6 gap-y-1 [&>span]:truncate">
                <span>{modelo?.subcolecao ? `Subcoleção: ${modelo.subcolecao}` : ""}</span>
                <span>{modelo?.semana ? `Lançamento: ${nomeLancamento(lancamentos, modelo.semana)}` : ""}</span>
                <span>{modelo?.mes?.mes ? `Mês: ${modelo.mes.mes}` : ""}</span>
                <span>{modelo?.ano?.ano ? `Ano: ${modelo.ano.ano}` : ""}</span>
              </div>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-x-6 gap-y-1 [&>span]:truncate">
                <span>{modelo?.cat_p?.grupo?.nome ? `Grupo: ${modelo.cat_p.grupo.nome}` : ""}</span>
                <span>{modelo?.sub1?.nome ? `Subcategoria 1: ${modelo.sub1.nome}` : ""}</span>
                <span>{modelo?.sub2?.nome ? `Subcategoria 2: ${modelo.sub2.nome}` : ""}</span>
              </div>
            </div>
          )}
        </div>

        {/* [camada C4 · F6a] Falha de carga: aviso + "Tentar de novo" no lugar do corpo (nunca mostra a tela vazia/zerada
            como se fosse o CAD real, e Salvar/Enviar ficam travados — `podeGravar`). */}
        {falhaCarga && (
          <Card role="alert" className="p-5 space-y-3 border-destructive/50 bg-destructive/5 text-sm">
            <p className="text-destructive font-medium">Não foi possível carregar os dados.</p>
            {/* "Tentar de novo" só RELÊ (nenhuma gravação): quem só VÊ a página também precisa dele — `BotaoLeitura` vive dentro do fieldset de leitura do Sheet (C-056). */}
            {somenteLeitura ? (
              <BotaoLeitura variant="outline" size="sm" desabilitado={recarregando} onAtivar={tentarDeNovo}>
                <RotateCcw className="h-4 w-4 mr-2" /> {recarregando ? "Tentando…" : "Tentar de novo"}
              </BotaoLeitura>
            ) : (
              <Button type="button" variant="outline" size="sm" disabled={recarregando} onClick={tentarDeNovo}>
                <RotateCcw className="h-4 w-4 mr-2" /> {recarregando ? "Tentando…" : "Tentar de novo"}
              </Button>
            )}
          </Card>
        )}
        {!falhaCarga && (<>
        {/* Recebimento confirmado na Expedição: aviso + atalho (a Explosão fica só para leitura até desmarcar a confirmação). */}
        {expTrava && <AvisoExpTrava modeloId={modeloId} />}
        {/* "Baixa diferente da metragem" (Deploy B, D7): a baixa de estoque não bate com a metragem enviada. Nada é corrigido sozinho — a saída é o Reenviar para PCP (refaz a baixa e fica
            registrado). Quem só VÊ lê o aviso, SEM o botão. */}
        {baixaDif && (
          <div data-testid="baixa-diferente-faixa" role="status" className="border border-warning/40 bg-warning/10 rounded-md px-3.5 py-2.5 text-sm space-y-1.5">
            <p className="font-medium text-[var(--tone-warning-fg)] flex items-center gap-1.5">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              {ROTULO_BAIXA_DIFERENTE}
            </p>
            <ul className="list-disc pl-6 space-y-0.5">
              {linhasBaixaDiferente(baixaDif).map((linha) => (
                <li key={linha.chave}>{linha.texto}</li>
              ))}
            </ul>
            <p className="text-xs text-muted-foreground">
              A baixa de estoque deste produto não bate com a metragem enviada. Reenviar para o PCP refaz a baixa (não soma) e fica registrado.
            </p>
            {!somenteLeitura && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleEnviar}
                disabled={enviarCorte.isPending || salvarMut.isPending || !cadRow?.id || !podeGravar || temConflito || expTrava}
                title={expTrava ? TEXTO_EXP_TRAVA : undefined}
              >
                <Send className="h-4 w-4 mr-1.5" />
                Reenviar para PCP
              </Button>
            )}
          </div>
        )}
        {/* Hero — "Quanto separar / enviar" (componente próprio da Explosão). */}
        <ExplosaoMetragemSection
          tecidos={tecidos}
          updateVar={updateVar}
          editing={editing}
          onUsarPlanejadaTecido={usarPlanejadaTecido}
          onUsarPlanejadaTudo={usarPlanejadaTudo}
        />

        {/* Resumo pré-envio — a consequência da baixa, à vista, antes de clicar Enviar. */}
        <div className="flex items-center gap-3.5 flex-wrap border rounded-md px-3.5 py-2.5 bg-muted/25 text-sm">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">A baixar do estoque</span>
          <span>
            <b className="text-[15px] tabular-nums">{fmtNum(totalGeral)} m</b> em{" "}
            <b>{tecidos.length} tecido{tecidos.length === 1 ? "" : "s"}</b>
          </span>
          {variantesZeradas > 0 && (
            <span className="text-xs text-warning inline-flex items-center gap-1">
              <AlertTriangle className="h-3.5 w-3.5" /> {variantesZeradas} variante{variantesZeradas > 1 ? "s" : ""} zerada{variantesZeradas > 1 ? "s" : ""}
            </span>
          )}
        </div>

        {/* Aviamentos necessários — agregado por aviamento × variante; "a separar" editável. */}
        <ExplosaoAviamentosSection
          grupos={aviGruposView}
          gradeTotalGeral={gradeTotalGeral}
          editing={editing}
          onSepararChange={updateAviSeparar}
          onUsarPlanejadaLinha={usarPlanejadaAviamento}
          onUsarPlanejadaTudo={usarPlanejadaAviamentosTudo}
          destacarVazias={tentouEnviar}
          marcarFalta={jaEnviado}
        />

        {/* Insumos / Etiquetas — cad_etiquetas; "a enviar" editável. Some se não há etiqueta.
            É onde a troca de etiqueta da revenda é separada. */}
        <ExplosaoInsumosSection
          linhas={insumosView}
          gradeTotalGeral={gradeTotalGeral}
          editing={editing}
          onEnviarChange={updateEtiEnviar}
          onUsarPlanejadaLinha={usarPlanejadaInsumo}
          onUsarPlanejadaTudo={usarPlanejadaInsumosTudo}
          destacarVazias={tentouEnviar}
          marcarFalta={jaEnviado}
        />
        </>)}
      </div>

      {/* Campos obrigatórios do card que o envio exige (Deploy E, Task 9): a prévia ou a recusa do banco. Fora da rolagem, logo acima dos botões; some no próximo clique em Enviar/Reenviar. */}
      {avisoEnvioPcp && (
        <div
          role="alert"
          data-testid="aviso-envio-pcp"
          className="shrink-0 border-t border-warning/40 bg-warning/10 px-3 py-2 text-xs font-medium text-[var(--tone-warning-fg)] flex items-start gap-1.5 no-print"
        >
          <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
          {textoAvisoEnvioPcp(avisoEnvioPcp.modo, rotulosDasFaltas(avisoEnvioPcp.chaves))}
        </div>
      )}
      {/* Rodapé sticky de ações — colado embaixo enquanto o corpo rola.
          Desktop: Voltar + Devolver (âmbar) à esquerda, LONGE do primário · Salvar
          rascunho/Editar + Enviar (com metragem) à direita.
          Mobile (<sm): barra única icon-only (pedido do dono) — mesma ordem/ações. */}
      <div className="shrink-0 border-t bg-background p-3 no-print">
        {/* Desktop */}
        <div className="hidden sm:flex flex-wrap items-center gap-2">
          <BotaoVoltar somenteLeitura={somenteLeitura} onVoltar={() => (onClose ?? onEnviado)()}>
            <ArrowLeft className="h-4 w-4 mr-1" />
            Voltar
          </BotaoVoltar>
          <Button
            variant="outline"
            size="sm"
            className="text-warning border-warning/40 hover:bg-warning/10 hover:text-warning"
            onClick={() => setVoltarOpen(true)}
            disabled={voltarMut.isPending || expTrava}
            title={expTrava ? TEXTO_EXP_TRAVA : undefined}
          >
            <RotateCcw className="h-4 w-4 mr-1.5" />
            Devolver ao Desenvolvimento
          </Button>
          <div className="ml-auto flex items-center gap-2">
            {editing ? (
              <Button
                variant="outline"
                size="sm"
                onClick={handleSalvar}
                disabled={salvarMut.isPending || enviarCorte.isPending || !cadRow?.id || !podeGravar || temConflito || expTrava}
                title={expTrava ? TEXTO_EXP_TRAVA : temConflito ? "Resolva os conflitos antes de salvar" : undefined}
              >
                <Save className="h-4 w-4 mr-1.5" />
                {/* produto já enviado: não é mais "rascunho" — o Salvar pode mexer na baixa de estoque */}
                {salvarMut.isPending ? "Salvando…" : jaEnviado ? "Salvar" : "Salvar rascunho"}
              </Button>
            ) : (
              <Button
                variant="outline"
                size="sm"
                onClick={() => setEditing(true)}
                disabled={enviarCorte.isPending || !cadRow?.id || expTrava}
                title={expTrava ? TEXTO_EXP_TRAVA : undefined}
              >
                <Pencil className="h-4 w-4 mr-1.5" />
                Editar
              </Button>
            )}
            {/* E2: a grade planejada difere do card ("Salve para atualizar"): o Salvar fica ao alcance mesmo com a edição travada (o lápis segue ao lado). */}
            {!editing && explosaoGradeDifere && !somenteLeitura && (
              <Button variant="outline" size="sm" onClick={handleSalvar} disabled={salvarMut.isPending || enviarCorte.isPending || !cadRow?.id || !podeGravar || temConflito || expTrava} title={expTrava ? TEXTO_EXP_TRAVA : undefined}>
                <Save className="h-4 w-4 mr-1.5" />
                {salvarMut.isPending ? "Salvando…" : "Salvar"}
              </Button>
            )}
            <Button
              onClick={handleEnviar}
              disabled={enviarCorte.isPending || salvarMut.isPending || !cadRow?.id || !podeGravar || temConflito || expTrava}
              title={expTrava ? TEXTO_EXP_TRAVA : temConflito ? "Resolva os conflitos antes de enviar" : undefined}
            >
              <Send className="h-4 w-4 mr-1.5" />
              {enviarCorte.isPending ? "Enviando…" : `${jaEnviado ? "Reenviar" : "Enviar"} para PCP · ${fmtNum(totalGeral)} m`}
            </Button>
          </div>
        </div>

        {/* Mobile — barra única, icon-only (aria-label + title). */}
        <div className="flex sm:hidden items-center gap-2">
          <BotaoVoltar somenteLeitura={somenteLeitura} icone className="h-11 w-11 shrink-0" rotulo="Voltar" onVoltar={() => (onClose ?? onEnviado)()}>
            <ArrowLeft className="h-4 w-4" />
          </BotaoVoltar>
          <Button
            variant="outline"
            size="icon"
            className="h-11 w-11 shrink-0 text-warning border-warning/40"
            title={expTrava ? TEXTO_EXP_TRAVA : "Devolver ao Desenvolvimento"}
            aria-label="Devolver ao Desenvolvimento"
            onClick={() => setVoltarOpen(true)}
            disabled={voltarMut.isPending || expTrava}
          >
            <RotateCcw className="h-4 w-4" />
          </Button>
          {editing ? (
            <Button
              variant="outline"
              size="icon"
              className="h-11 w-11 shrink-0 ml-auto"
              title={expTrava ? TEXTO_EXP_TRAVA : temConflito ? "Resolva os conflitos antes de salvar" : (jaEnviado ? "Salvar" : "Salvar rascunho")}
              aria-label={jaEnviado ? "Salvar" : "Salvar rascunho"}
              onClick={handleSalvar}
              disabled={salvarMut.isPending || enviarCorte.isPending || !cadRow?.id || !podeGravar || temConflito || expTrava}
            >
              <Save className="h-4 w-4" />
            </Button>
          ) : (
            <Button
              variant="outline"
              size="icon"
              className="h-11 w-11 shrink-0 ml-auto"
              title={expTrava ? TEXTO_EXP_TRAVA : "Editar"}
              aria-label="Editar"
              onClick={() => setEditing(true)}
              disabled={enviarCorte.isPending || !cadRow?.id || expTrava}
            >
              <Pencil className="h-4 w-4" />
            </Button>
          )}
          {!editing && explosaoGradeDifere && !somenteLeitura && (
            <Button
              variant="outline" size="icon" className="h-11 w-11 shrink-0" title={expTrava ? TEXTO_EXP_TRAVA : "Salvar"} aria-label="Salvar" onClick={handleSalvar}
              disabled={salvarMut.isPending || enviarCorte.isPending || !cadRow?.id || !podeGravar || temConflito || expTrava}
            >
              <Save className="h-4 w-4" />
            </Button>
          )}
          <Button
            size="icon"
            className="h-11 w-14 shrink-0"
            title={expTrava ? TEXTO_EXP_TRAVA : temConflito ? "Resolva os conflitos antes de enviar" : (jaEnviado ? "Reenviar para PCP" : "Enviar para PCP")}
            aria-label={jaEnviado ? "Reenviar para PCP" : "Enviar para PCP"}
            onClick={handleEnviar}
            disabled={enviarCorte.isPending || salvarMut.isPending || !cadRow?.id || !podeGravar || temConflito || expTrava}
          >
            <Send className="h-4 w-4" />
          </Button>
        </div>
      </div>

      {/* Ficha de Corte — sempre montada (oculta fora da impressão) */}
      <CadFichaCorte
        modelo={modelo}
        cadRow={cadRow}
        previsaoEntrega={(cadRow as any)?.data_previsao_corte ?? ""}
        observacoesMolde={(cadRow as any)?.observacoes_molde ?? ""}
        tecidos={tecidos}
        grades={grades}
        tamanhosAll={tamanhosAll}
        aviamentos={aviamentosPrint}
        gradeTotalGeral={gradeTotalGeral}
        labelByNumero={gradeLabelByNumero}
        ocLinksByKey={ocLinksByKey}
        tecido1LabelById={tecido1LabelById}
      />

      {/* Confirmação ANTES da baixa (Enviar E Reenviar) — resumo do que vai baixar, com
          "zerado" marcado por tecido; reenviar REFAZ a baixa (não soma). Total zero
          BLOQUEIA o envio: sem botão de confirmar, só Cancelar + aviso. */}
      <AlertDialog open={confirmEnviarOpen} onOpenChange={setConfirmEnviarOpen}>
        {/* Altura máxima da tela: título e botões ficam SEMPRE visíveis (inclusive em 360 px) e só o miolo rola (`janela-rolagem`). */}
        <AlertDialogContent className="flex max-h-[90dvh] flex-col">
          {confirmModo === "salvar" ? (
            <>
              {/* Salvar de um produto JÁ enviado que MUDA a baixa de estoque (Deploy B, D1–D5, §4.2): só os blocos que mudaram, o aviso em destaque de quem já passou do corte (RF-8) e a
                  conferência (RF-4). A nota "tecido será refeito" mora SÓ no bloco do tecido. Confirmar manda `_enviar:true`; o Cancelar não manda nada. */}
              <AlertDialogHeader className="shrink-0">
                <AlertDialogTitle>Isto muda a baixa de estoque</AlertDialogTitle>
                <AlertDialogDescription>
                  Este produto já foi enviado para o PCP. Ao salvar, a baixa de estoque é ajustada com as quantidades abaixo, e o sistema registra quem mudou.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <div data-testid="janela-rolagem" className={JANELA_ROLAGEM}>
              {situacaoPronta ? (
                avisosSituacao.length > 0 && <AvisosDaSituacao avisos={avisosSituacao} />
              ) : situacaoFalhou ? (
                <div role="alert" className="text-xs rounded-md border border-warning/40 bg-warning/10 px-3 py-2 flex items-start gap-1.5 text-[var(--tone-warning-fg)] font-medium">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                  Não foi possível conferir se este produto já passou do corte (serviço, CQ ou lançamento). Feche esta janela e salve de novo.
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">Conferindo se este produto já passou do corte…</p>
              )}
              <BlocosDaBaixa blocos={baixaBlocos} />
              {conferindoGradeCard && (
                <p data-testid="baixa-conferindo-grade" role="status" className="text-xs text-muted-foreground">Conferindo a grade do card…</p>
              )}
              {(gradeCardNaoConferiu || releituraGradeFalhou) && !conferindoGradeCard && (
                <div role="alert" data-testid="baixa-grade-nao-conferiu" className="text-xs rounded-md border border-warning/40 bg-warning/10 px-3 py-2 flex items-start gap-1.5 text-[var(--tone-warning-fg)] font-medium">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                  {TEXTO_EXPLOSAO_NAO_CONFERIU_CARD} Ao confirmar, o sistema tenta conferir de novo; se não conseguir, nada é salvo.
                </div>
              )}
              {explosaoGradeDifere && (
                <div data-testid="baixa-grade-bloco" className="space-y-1 text-sm">
                  <p className="font-semibold">Grade planejada da Explosão</p>
                  <p className="text-xs text-muted-foreground">{TEXTO_EXPLOSAO_DIFERE_CARD}</p>
                  <ul className="list-disc pl-6 space-y-0.5 tabular-nums">
                    {linhasGradeDiferente.map((l) => <li key={l}>{l}</li>)}
                  </ul>
                </div>
              )}
              {baixaFaltam.length > 0 ? (
                // O banco recusa `_enviar:true` com linha vazia (`explosao_sem_conferencia`) — também a que ninguém tocou: a janela lista e tira o botão de confirmar.
                <div role="alert" className="text-xs space-y-1.5">
                  <p className="text-[var(--tone-warning-fg)] font-medium flex items-start gap-1.5">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                    {textoFaltamConferir(baixaFaltam.length)}:
                  </p>
                  <ul className="list-disc pl-8 space-y-0.5 text-foreground">
                    {baixaFaltamVisiveis.itens.map((nome, i) => (
                      <li key={`${i}-${nome}`}>{nome}</li>
                    ))}
                    {baixaFaltamVisiveis.resto > 0 && <li className="list-none text-muted-foreground">e mais {baixaFaltamVisiveis.resto}</li>}
                  </ul>
                  <p className="text-muted-foreground">Cancele, digite a quantidade de cada uma (0 se não vai) ou use "Usar planejada", e salve de novo.</p>
                </div>
              ) : nadaASeparar ? (
                <p className="text-xs text-[var(--tone-warning-fg)] flex items-start gap-1.5">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                  Nada a separar — sem metragem, aviamento ou insumo a enviar. Cancele e preencha pelo menos uma quantidade antes de salvar.
                </p>
              ) : baixaBlocos.length === 0 && !explosaoGradeDifere ? (
                <p className="text-xs text-muted-foreground">Nenhuma mudança na baixa de estoque. Cancele e salve de novo.</p>
              ) : null}
              </div>
              <AlertDialogFooter className="shrink-0">
                <AlertDialogCancel>Cancelar</AlertDialogCancel>
                {salvarPodeConfirmar && (
                  <AlertDialogAction
                    onClick={handleConfirmarSalvar}
                    disabled={conferindoGradeCard}
                  >
                    <Save className="h-4 w-4 mr-1.5" />
                    Salvar e mudar a baixa
                  </AlertDialogAction>
                )}
              </AlertDialogFooter>
            </>
          ) : (<>
          <AlertDialogHeader className="shrink-0">
            <AlertDialogTitle>{jaEnviado ? "Reenviar" : "Enviar"} para PCP — dar baixa de estoque?</AlertDialogTitle>
            <AlertDialogDescription>
              Vai baixar do estoque a metragem abaixo. A baixa é registrada no PCP; você pode reenviar
              depois (refaz a baixa, não soma).
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div data-testid="janela-rolagem" className={JANELA_ROLAGEM}>
          {/* Reenviar: quem já passou do corte (serviço, CQ, lançado) vê o aviso em destaque; só informa (não trava o Reenviar). Se a leitura da situação FALHOU, diz isso (nunca "sem aviso" calado), também sem travar. */}
          {jaEnviado && situacaoPronta && avisosSituacao.length > 0 && <AvisosDaSituacao avisos={avisosSituacao} />}
          {jaEnviado && situacaoFalhou && (
            <div role="alert" className="text-xs rounded-md border border-warning/40 bg-warning/10 px-3 py-2 flex items-start gap-1.5 text-[var(--tone-warning-fg)] font-medium">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
              Não foi possível conferir se este produto já passou do corte (serviço, CQ ou lançamento). Você pode reenviar mesmo assim, ou fechar esta janela e tentar de novo.
            </div>
          )}
          {/* Reenviar com mudança ainda NÃO salva: o envio grava junto (`_enviar:true` manda os 3 payloads), então a pessoa vê o "de … para …" também aqui. */}
          {jaEnviado && baixaBlocos.length > 0 && (
            <BlocosDaBaixa blocos={baixaBlocos} titulo="Mudanças que ainda não foram salvas e que este envio também grava:" />
          )}
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-muted-foreground text-xs">
                  <th className="py-1 font-normal">Tecido</th>
                  <th className="py-1 font-normal text-right">m a baixar</th>
                </tr>
              </thead>
              <tbody>
                {porTecido.map((t) => (
                  <tr key={t.key} className="border-t">
                    <td className="py-1.5">
                      {t.label}
                      {t.total === 0 && (
                        <Badge variant="outline" className="ml-2 text-[10px] text-warning border-warning/40 py-0">zerado</Badge>
                      )}
                    </td>
                    <td className={cn("py-1.5 text-right tabular-nums", t.total === 0 && "text-muted-foreground")}>
                      {fmtNum(t.total)}
                    </td>
                  </tr>
                ))}
                <tr className="border-t font-semibold">
                  <td className="py-1.5">Total</td>
                  <td className="py-1.5 text-right tabular-nums">{fmtNum(totalGeral)} m</td>
                </tr>
              </tbody>
            </table>
          </div>
          {faltam.length > 0 ? (
            // Linha sem conferência BLOQUEIA o envio (o servidor também recusa): lista quais faltam e tira o botão de enviar. Vem ANTES dos outros avisos.
            <div role="alert" className="text-xs space-y-1.5">
              <p className="text-warning font-medium flex items-start gap-1.5">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                {textoFaltamConferir(faltam.length)}:
              </p>
              <ul className="list-disc pl-8 space-y-0.5 text-foreground">
                {faltamVisiveis.itens.map((nome, i) => (
                  <li key={`${i}-${nome}`}>{nome}</li>
                ))}
                {faltamVisiveis.resto > 0 && <li className="list-none text-muted-foreground">e mais {faltamVisiveis.resto}</li>}
              </ul>
              <p className="text-muted-foreground">Digite a quantidade de cada uma (0 se não vai) ou use "Usar planejada".</p>
            </div>
          ) : nadaASeparar ? (
            <p className="text-xs text-warning flex items-start gap-1.5">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
              Nada a separar — sem metragem, aviamento ou etiqueta a enviar. Preencha
              "Separar/Enviar" (ou use "Usar planejada") antes de enviar.
            </p>
          ) : ehRevenda && totalGeral === 0 ? (
            <p className="text-xs text-muted-foreground flex items-start gap-1.5">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5 text-warning" />
              Revenda — sem baixa de tecido. Este envio só encaminha a peça para o CQ
              {totalInsumos > 0 || totalAviamentos > 0 ? " e separa a etiqueta/aviamento a trocar" : ""}.
            </p>
          ) : totalGeral === 0 && (totalAviamentos > 0 || totalInsumos > 0) ? (
            <p className="text-xs text-muted-foreground flex items-start gap-1.5">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5 text-warning" />
              Sem baixa de tecido — este envio separa apenas aviamento/etiqueta.
            </p>
          ) : variantesZeradas > 0 ? (
            <p className="text-xs text-muted-foreground flex items-start gap-1.5">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5 text-warning" />
              {variantesZeradas} variante(s) zerada(s) não serão separadas. O restante segue normalmente.
            </p>
          ) : null}
          </div>
          <AlertDialogFooter className="shrink-0">
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            {!nadaASeparar && faltam.length === 0 && (
              <AlertDialogAction
                onClick={() => {
                  if (enviandoRef.current) return; // 2º clique da MESMA confirmação (a janela ainda está na tela fechando): um envio só
                  enviandoRef.current = true;
                  donoDasTravasRef.current = confirmacaoSeqRef.current;
                  envioNoArRef.current = true; // solta no `onSettled` do envio
                  setConfirmEnviarOpen(false);
                  enviarCorte.mutate();
                }}
              >
                <Send className="h-4 w-4 mr-1.5" />
                {jaEnviado ? "Reenviar" : "Enviar"} para PCP
              </AlertDialogAction>
            )}
          </AlertDialogFooter>
          </>)}
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={voltarOpen} onOpenChange={setVoltarOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Voltar ao Desenvolvimento?</AlertDialogTitle>
            <AlertDialogDescription>
              Voltar este modelo ao Desenvolvimento? Ele sai da Explosão e volta a ser editável.
              O CAD existente é mantido.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                setVoltarOpen(false);
                voltarMut.mutate();
              }}
            >
              Voltar ao Desenvolvimento
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

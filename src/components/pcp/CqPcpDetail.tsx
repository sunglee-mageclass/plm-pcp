// Sheet "Medidas da Peça" do CQ do PCP (Deploy F, Tarefa 14): onde se preenche, salva (rascunho), confirma e reabre as medidas de uma peça JÁ recebida na Expedição.
// Quem edita = `useAuth().canEdit("producao_cq_pcp")` (a mesma permissão preenche, confirma e reabre; o servidor também confere); quem só vê abre e navega (`SheetContentNavegavel`).
// A regra pura mora em `@/lib/cq-pcp` (limites, rótulo repetido, 5 linhas padrão, `podeConfirmar`) e `@/lib/cq-pcp-ficha` (estado em texto, assinatura, grade real); o servidor é a autoridade.
//
// ESTADO — o que importa para não perder o que a pessoa digitou:
//  • semeia UMA vez, do `item.registro` (a ficha é remontada por produto: `key` no pai) e NUNCA se re-sincroniza das props por efeito: o Salvar invalida a lista, e até a nova leitura
//    chegar a prop ainda tem o `rev` velho — sincronizar apagaria o retorno da RPC e o próximo Salvar bateria em P0409 contra a própria pessoa;
//  • depois de Salvar/Confirmar/Reabrir o estado passa a ser o RETORNO da RPC, inclusive o `rev` (rascunho idêntico mantém o mesmo `rev`; nada soma 1 por conta própria);
//  • "alguém salvou antes" (`rev` da lista MAIOR que o da ficha, ou P0409 / `cq_pcp_duplicado` no gravar) = aviso com "Recarregar"; o digitado continua na tela e nada regrava sozinho;
//  • o produto sair da lista com a ficha aberta (a Expedição foi desfeita, ou o CQ do tipo foi desligado na Config da Loja): o pai guarda o último item (a ficha não some) e manda `saiuDaLista` (só quando a lista foi relida
//    COM SUCESSO sem ele). A ficha mostra `TEXTO_SAIU_DA_LISTA` (aviso âmbar + motivo no rodapé), trava Salvar, Confirmar, Reabrir e as células, MANTÉM o digitado e deixa Cancelar/Voltar fechar (com digitação, "Descartar alterações?").
//    É derivado da prop, sem estado nem efeito: se o produto volta à lista o aviso some e o `defasado`/"Recarregar" de sempre segue. Quem gravar antes de a lista reler cai em `cq_pcp_expedicao_pendente` (mensagem, digitado mantido).
// Colaboração: `rev` + P0409 (acima) e, ao vivo (Tarefa 15), a presença e as setas de quem abriu o MESMO produto (`docs/regras/colaboracao-e-carga.md`):
//  • `useColabRegistro` escuta `producao_cq_pcp` filtrada por `modelo_id` (o id do produto existe antes do 1º gravar; ouvindo `modelos` o aviso de "outra pessoa salvou" nunca viria). Mudança alheia só RELÊ a lista: é ela que
//    faz o `defasado` acender (o aviso com "Recarregar"). Nada regrava nem relê a tabela sozinho: o digitado fica, e quem troca o estado pelo do servidor é a pessoa, no "Recarregar".
//  • o CORPO que rola é o `scope` do anel de presença e das setas (`colabScopeRef`); cada célula de medida leva `data-colab-path` (`cq:<chave>:<tamanho>` na linha padrão, `cq:m<n>:<tamanho>` na manual, `n` = a posição entre as manuais: o nome digitado nunca vai no caminho; `TabelaMedidas`); o foco da pessoa sobe para os outros pelo `campoFocado`.
//  • a faixa "X também está nesta tela" (`ColabBanner`) fica no topo, fora do corpo que rola. Aqui não há merge por campo (a ficha inteira é de quem salvou por último com o `rev` certo), então a faixa só mostra quem está junto.
//  • quem só vê também aparece e vê as setas (nenhuma das duas peças olha a permissão de edição).
import { useCallback, useMemo, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle } from "lucide-react";
import { toast } from "sonner";
import { Breadcrumb } from "@/components/shared/Breadcrumb";
import { ColabBanner } from "@/components/shared/ColabBanner";
import { ColabPresenceOverlay } from "@/components/shared/ColabPresenceOverlay";
import { CursoresDoRegistro } from "@/components/shared/CursoresDoRegistro";
import { BotaoLeitura, SheetContentNavegavel } from "@/components/shared/leitura-navegavel";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { UnsavedChangesGuard, useUnsavedGuard } from "@/components/shared/UnsavedChangesGuard";
import { UnsavedIndicator } from "@/components/shared/UnsavedIndicator";
import { Sheet, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { supabase } from "@/integrations/supabase/client";
import { CHAVE_LISTA_CQ_PCP, montarRegistro, type ModeloDoCq, type RegistroCru } from "@/hooks/useCqPcpLista";
import { useActiveTenantId } from "@/hooks/useActiveTenantId";
import { useAuth } from "@/hooks/useAuth";
import { useColabRegistro } from "@/hooks/useColabRegistro";
import { useDirtySnapshot } from "@/hooks/useDirtySnapshot";
import { useStoreTimezone } from "@/hooks/useStoreTimezone";
import { useTamanhosDaLoja } from "@/hooks/useTamanhosDaLoja";
import { fmtDataHoraFuso } from "@/lib/audit-legivel";
import { pathDoElemento } from "@/lib/colab/colab-field-path";
import {
  chavesComRotuloRepetido,
  colunasDoSheet,
  limitesDoEnvio,
  novaLinhaManual,
  paraRpc,
  podeConfirmar,
  proporcaoPorColuna,
  type CqPcpItem,
  type CqPcpRegistro,
} from "@/lib/cq-pcp";
import {
  assinaturaDaFicha,
  colunasDaGradeReal,
  deEdit,
  estadoInicial,
  gradeRealPorCor,
  rotuloDaColuna,
  textoNaSaida,
  type LinhaEdit,
  type ModeloParaGradeReal,
} from "@/lib/cq-pcp-ficha";
import { consumirFlag } from "@/lib/cq-status-tela";
import { TEXTOS_CQ_PCP, mensagemErro } from "@/lib/erro-mensagem";
import { ehGrupoAcessorio } from "@/lib/produto-acabado";
import { tamanhosVisiveis, tipoEfetivo } from "@/lib/tamanho-exibicao";
import { Cabecalho } from "./cq-pcp-detail/Cabecalho";
import { Rodape, TEXTO_CONFIRMAR_SEM_MEDIDA, TEXTO_CORRIJA_MEDIDAS, TEXTO_SAIU_DA_LISTA, type GravandoCq } from "./cq-pcp-detail/Rodape";
import { TabelaMedidas } from "./cq-pcp-detail/TabelaMedidas";

/** A página de permissão do CQ do PCP (a mesma do menu e da rota). */
const PAGINA = "producao_cq_pcp";

type Aviso = { texto: string; recarregar: boolean };

/** Os tamanhos com peso na proporção do produto (chaves cheias): entram em `tamanhosVisiveis` como "tem valor", para nenhum sumir. */
function chavesDaProporcao(p: unknown): string[] {
  if (!p || typeof p !== "object" || Array.isArray(p)) return [];
  return Object.entries(p as Record<string, unknown>).filter(([, v]) => Number(v) > 0).map(([k]) => k);
}

export function CqPcpDetail({ item, modelo, saiuDaLista = false, onClose: onCloseProp }: {
  item: CqPcpItem;
  modelo: ModeloDoCq;
  /** O produto estava na lista, a lista foi relida com sucesso e ele não está mais nela (a rota decide): avisa e trava o gravar. Nunca é estado da ficha. */
  saiuDaLista?: boolean;
  onClose: () => void;
}) {
  // A ficha abre empilhando `?modelo=` na URL: o "Voltar" do NAVEGADOR a desmonta, então o guarda também barra a navegação de rota (`blockNav`). O `onClose` da rota NAVEGA (limpa `?modelo=`) enquanto
  // `dirty` ainda é true (Cancelar → Descartar): sem a flag o roteador pediria a confirmação uma 2ª vez. A flag vale para UMA leitura (`consumirFlag`) e nunca vira bypass permanente — mesmo padrão
  // do `PlanejamentoDetail` (`fechandoRef`/`navPermitida`) e do `PlanTecidoSheet`/`ProdutoAcabadoSheet` (`justClosingRef`).
  const fechandoRef = useRef(false);
  const onClose = useCallback(() => { fechandoRef.current = true; onCloseProp(); }, [onCloseProp]);
  const navPermitida = useCallback(() => consumirFlag(fechandoRef), []);
  const qc = useQueryClient();
  const { canEdit } = useAuth();
  const podeEditar = canEdit(PAGINA);
  const tenantId = useActiveTenantId();
  const fuso = useStoreTimezone();
  const grade = useTamanhosDaLoja();
  const acessorio = ehGrupoAcessorio(item.grupoNome);
  const modeloId = item.modeloId;

  // ── Presença e setas ao vivo (Tarefa 15): quem abriu este produto, o campo que cada um foca e o aviso de "outra pessoa salvou" (só relê a lista; o `defasado` abaixo faz o resto) ──
  const colabScopeRef = useRef<HTMLDivElement>(null);
  const [campoFocadoColab, setCampoFocadoColab] = useState<string | null>(null);
  const { presentes } = useColabRegistro({
    canal: modeloId ? `colab:cq-pcp:${modeloId}` : null,
    tabela: "producao_cq_pcp",
    filtroColuna: "modelo_id",
    registroId: modeloId,
    campoFocado: campoFocadoColab,
    onMudancaServidor: () => { void qc.invalidateQueries({ queryKey: CHAVE_LISTA_CQ_PCP }); },
  });

  // ── O estado: semeado uma vez do registro da lista; depois só o retorno da RPC (ou "Recarregar") o troca ──
  const [registro, setRegistro] = useState<CqPcpRegistro | null>(item.registro);
  const [edit, setEdit] = useState<LinhaEdit[]>(() => estadoInicial(item.registro, acessorio));
  const [aviso, setAviso] = useState<Aviso | null>(null);
  const [recarregando, setRecarregando] = useState(false);
  const { dirty, reset } = useDirtySnapshot(assinaturaDaFicha(edit));
  const { requestClose, confirm } = useUnsavedGuard({ dirty, onClose, blockNav: true, navPermitida });

  const confirmado = registro?.status === "confirmado";
  // Outra pessoa já gravou uma versão MAIS NOVA que a desta ficha (o `rev` da lista passou o nosso): gravar daria P0409. (Prop mais VELHA = a nossa própria gravação ainda não refletida: ignora.)
  const defasado = (item.registro?.rev ?? 0) > (registro?.rev ?? 0);

  // ── As colunas (decisão do dono, 29/dez: A): UMA fonte só, `colunasGradeReal` = os tamanhos visíveis do produto (grade da LOJA no "Tamanho em" dele) + todo tamanho com peça que a grade da loja não tem mais.
  //    A Grade Real do cabeçalho usa essa lista como está; as Medidas partem dela (mesmas colunas, mesma ordem: o alinhamento de `ColunasFicha`) + o que o registro SALVO já tem (nunca o estado em edição:
  //    apagar a única célula de uma coluna extra não a faz sumir). Acessório: a Grade Real mostra o que tiver peça; as Medidas ficam em "UN" (+ o que já está salvo) ──
  const tipo = tipoEfetivo(modelo.tamanho_tipo);
  const gradeReal = useMemo(() => gradeRealPorCor(modelo as unknown as ModeloParaGradeReal), [modelo]);
  const visiveis = useMemo(() => {
    if (acessorio) return [];
    const comValor = new Set<string>([...chavesDaProporcao(modelo.proporcoes), ...Object.keys(gradeReal.porTamanho)]);
    return tamanhosVisiveis(grade.tamanhos, tipo, comValor).map((t) => t.chave);
  }, [acessorio, grade.tamanhos, tipo, modelo.proporcoes, gradeReal]);
  const colunasGradeReal = useMemo(() => colunasDaGradeReal(visiveis, gradeReal, acessorio), [visiveis, gradeReal, acessorio]);
  const colunas = useMemo(() => colunasDoSheet(colunasGradeReal, registro?.linhas ?? [], acessorio), [colunasGradeReal, registro, acessorio]);
  const rotuloTam = (tam: string) => rotuloDaColuna(tam, tipo);
  // A proporção por tamanho (linha da Grade Real, pedido do dono 29/dez): o peso de cada coluna pela chave cheia. Acessório (tamanho único) não tem proporção: `null` = sem a linha.
  const proporcaoPorTamanho = useMemo(
    () => (acessorio ? null : proporcaoPorColuna(modelo.proporcoes, colunasGradeReal)),
    [acessorio, modelo.proporcoes, colunasGradeReal],
  );

  // ── O que vai para o servidor e o que o impede (tudo avisado ANTES do Salvar) ──
  const { linhas, invalidas } = useMemo(() => deEdit(edit, colunas), [edit, colunas]);
  const repetidas = useMemo(() => chavesComRotuloRepetido(linhas, acessorio), [linhas, acessorio]);
  const avisosDeLimite = useMemo(() => limitesDoEnvio(paraRpc(linhas)), [linhas]);

  const hidratado = !!tenantId && !grade.erro && !grade.carregando;
  // Trava SÍNCRONA de gravação em curso (Debugger E1; precedente: `enviandoRef` da Explosão, `savingRef` do Planejamento). O `isPending` só chega no render seguinte: dois cliques no mesmo tick
  // (duplo clique rápido, máquina lenta) mandariam 2 RPCs com o MESMO `_rev_base`; a 2ª voltaria P0409 e a tela acusaria "outra pessoa" contra a própria pessoa. Vale para Salvar, Confirmar e Reabrir
  // (uma gravação por vez); liga ao disparar e solta no fim (`onSettled`: sucesso OU erro).
  const emVooRef = useRef(false);
  function disparar(comecar: () => void) {
    if (emVooRef.current) return;
    emVooRef.current = true;
    comecar();
  }
  const gravar = useMutation({
    mutationFn: async (confirmar: boolean): Promise<CqPcpRegistro> => {
      const { data, error } = await supabase.rpc("salvar_cq_pcp" as any, {
        _modelo_id: modeloId, _linhas: paraRpc(linhas), _confirmar: confirmar, _rev_base: registro?.rev ?? null,
      } as any);
      if (error) throw error;
      return lerRetorno(modeloId, data);
    },
    onMutate: () => setAviso(null),
    onSuccess: (reg, confirmar) => {
      adotar(reg);
      toast.success(confirmar ? "CQ confirmado." : "Medidas salvas.");
      void qc.invalidateQueries({ queryKey: CHAVE_LISTA_CQ_PCP });
    },
    onError: (e) => tratarErro(e, "Não foi possível salvar o CQ. Tente de novo."),
    onSettled: () => { emVooRef.current = false; },
  });
  const reabrir = useMutation({
    mutationFn: async (): Promise<CqPcpRegistro> => {
      const { data, error } = await supabase.rpc("reabrir_cq_pcp" as any, { _modelo_id: modeloId, _rev_base: registro?.rev ?? null } as any);
      if (error) throw error;
      return lerRetorno(modeloId, data);
    },
    onMutate: () => setAviso(null),
    onSuccess: (reg) => {
      adotar(reg);
      toast.success("CQ reaberto.");
      void qc.invalidateQueries({ queryKey: CHAVE_LISTA_CQ_PCP });
    },
    onError: (e) => tratarErro(e, "Não foi possível reabrir o CQ. Tente de novo."),
    onSettled: () => { emVooRef.current = false; },
  });
  const gravando: GravandoCq = gravar.isPending ? (gravar.variables ? "confirmar" : "salvar") : reabrir.isPending ? "reabrir" : null;
  const ocupado = gravando !== null;

  /** O registro passa a ser este (retorno da RPC, ou o lido do banco no "Recarregar"): estado, linha de base do "não salvo" e aviso. */
  function adotar(reg: CqPcpRegistro | null) {
    const novo = estadoInicial(reg, acessorio);
    setRegistro(reg);
    setEdit(novo);
    reset(assinaturaDaFicha(novo));
    setAviso(null);
  }
  function tratarErro(e: unknown, reserva: string) {
    const texto = mensagemErro(e, reserva);
    // Conflito = o registro mudou por baixo (outra pessoa salvou, confirmou ou reabriu; ou DUAS gravaram a 1ª vez do mesmo produto e a 2ª bateu em `cq_pcp_duplicado`): o caminho é "Recarregar".
    const conflito = (e as { code?: string } | null)?.code === "P0409"
      || texto === TEXTOS_CQ_PCP.conflito || texto === TEXTOS_CQ_PCP.ja_confirmado || texto === TEXTOS_CQ_PCP.nao_confirmado || texto === TEXTOS_CQ_PCP.duplicado;
    setAviso({ texto, recarregar: conflito });
    // O aviso mora no TOPO do corpo que rola: com a tabela rolada ele fica fora da vista, então o erro também sobe como toast (o MESMO texto). Vale para todo erro, conflito inclusive: o rodapé só
    // repete o motivo do conflito depois que a lista é relida (`defasado` vem da prop) e nunca repete `ja_confirmado`/`duplicado`/`expedicao_pendente`/erro desconhecido — no instante do erro ele não diz nada.
    // (A falha do "Recarregar" fica sem toast: quem clicou está olhando o aviso, que é onde o botão mora.)
    toast.error(texto);
    // O digitado fica; só a lista é relida (quem entra nela e o `rev` dela mudaram).
    if (conflito || texto === TEXTOS_CQ_PCP.expedicao_pendente) void qc.invalidateQueries({ queryKey: CHAVE_LISTA_CQ_PCP });
  }
  /** "Recarregar": lê o registro de AGORA direto da tabela (a lista pode ainda não ter chegado) e troca o estado por ele. O que estava digitado se perde — a pessoa escolheu isso. */
  async function recarregar() {
    setRecarregando(true);
    try {
      const { data, error } = await (supabase.from("producao_cq_pcp" as any) as any)
        .select("id, status, linhas, rev, confirmado_em, confirmado_por_nome, reaberto_em, reaberto_por_nome")
        .eq("modelo_id", modeloId)
        .maybeSingle();
      if (error) throw error;
      adotar(data ? montarRegistro(modeloId, data as RegistroCru) : null);
      void qc.invalidateQueries({ queryKey: CHAVE_LISTA_CQ_PCP });
    } catch (e) {
      setAviso({ texto: mensagemErro(e, "Não foi possível recarregar. Tente de novo."), recarregar: true });
    } finally {
      setRecarregando(false);
    }
  }

  // ── Edição ──
  const mexer = (fn: (l: LinhaEdit[]) => LinhaEdit[]) => setEdit(fn);
  const aoDigitar = (chave: string, tam: string, texto: string) =>
    mexer((ls) => ls.map((l) => (l.chave === chave ? { ...l, celulas: { ...l.celulas, [tam]: texto } } : l)));
  // Ao SAIR do campo o texto válido passa para o padrão brasileiro (92.5 → 92,5; 1234.5 → 1.234,5). Só muda a forma: o valor é o mesmo, a ficha não fica "alterada". Sem mudança de texto devolve a MESMA lista (nenhum render à toa).
  const aoSairDaCelula = (chave: string, tam: string) =>
    mexer((ls) => {
      const l = ls.find((x) => x.chave === chave);
      const atual = l?.celulas[tam];
      if (atual === undefined) return ls;
      const novo = textoNaSaida(atual);
      return novo === atual ? ls : ls.map((x) => (x.chave === chave ? { ...x, celulas: { ...x.celulas, [tam]: novo } } : x));
    });
  const aoRenomear = (chave: string, nome: string) => mexer((ls) => ls.map((l) => (l.chave === chave ? { ...l, rotulo: nome } : l)));
  const aoRemover = (chave: string) => mexer((ls) => ls.filter((l) => l.chave !== chave || !l.manual));
  const aoAdicionar = (nome: string): string | null => {
    try {
      const nova = novaLinhaManual(nome, edit.map((l) => ({ chave: l.chave, rotulo: l.rotulo, manual: l.manual, medidas: [] })));
      mexer((ls) => [...ls, { chave: nova.chave, rotulo: nova.rotulo, manual: true, celulas: {} }]);
      return null;
    } catch (e) {
      return mensagemErro(e, "Nome da linha inválido.");
    }
  };

  // ── O que cada botão pode ──
  const bloqueio: string | null =
    saiuDaLista ? TEXTO_SAIU_DA_LISTA
    : !hidratado ? "Aguarde: os tamanhos da loja ainda não chegaram."
    : defasado ? TEXTOS_CQ_PCP.conflito
    : invalidas.size > 0 ? TEXTO_CORRIJA_MEDIDAS
    : repetidas.size > 0 ? TEXTOS_CQ_PCP.rotulo_repetido
    : (avisosDeLimite[0] ?? null);
  const livre = podeEditar && !confirmado && !ocupado && !bloqueio;
  const semMedida = !podeConfirmar(linhas);
  const salvarDesabilitado = !livre || !dirty;
  const confirmarDesabilitado = !livre || semMedida;
  const reabrirDesabilitado = ocupado || !registro || defasado || saiuDaLista;
  // Confirmado não tem motivo de botão parado, a não ser o produto fora da lista (o `Reabrir` parado precisa dizer por quê).
  const motivo = saiuDaLista ? TEXTO_SAIU_DA_LISTA : confirmado ? null : (bloqueio ?? (semMedida ? TEXTO_CONFIRMAR_SEM_MEDIDA : null));

  const quando = registro?.confirmado_em ? fmtDataHoraFuso(registro.confirmado_em, fuso) : "";
  const selo = confirmado && registro
    ? `Confirmado${registro.confirmado_por_nome ? ` por ${registro.confirmado_por_nome}` : ""}${quando ? ` em ${quando}` : ""}`
    : null;
  const reabertoEm = !confirmado && registro?.reaberto_em ? fmtDataHoraFuso(registro.reaberto_em, fuso) : "";

  // Produto fora da lista vale mais que qualquer outro aviso (e sem "Recarregar": reler a tabela não o traz de volta). Voltando à lista, o aviso de antes (`aviso`/`defasado`) reaparece.
  const textoAviso: Aviso | null = saiuDaLista ? { texto: TEXTO_SAIU_DA_LISTA, recarregar: false } : (aviso ?? (defasado ? { texto: TEXTOS_CQ_PCP.conflito, recarregar: true } : null));

  return (
    <Sheet open onOpenChange={(o) => { if (!o) requestClose(); }}>
      <SheetContentNavegavel somenteLeitura={!podeEditar} side="right" size="editor" className="flex flex-col gap-0 p-0">
        <SheetHeader className="shrink-0 space-y-1 border-b p-4 pr-12 text-left">
          <Breadcrumb items={[{ label: "PCP" }, { label: "CQ", onClick: requestClose }, { label: item.ref ?? item.nome }]} />
          <div className="flex items-center gap-2">
            <SheetTitle>Medidas da Peça</SheetTitle>
            {confirmado ? <StatusBadge tone="success">Confirmado</StatusBadge> : <StatusBadge tone="warning">Pendente</StatusBadge>}
            <UnsavedIndicator show={dirty} className="ml-auto shrink-0" />
          </div>
          <SheetDescription className="sr-only">Confira e preencha as medidas da peça depois do recebimento na Expedição.</SheetDescription>
          {reabertoEm && (
            <p className="text-xs text-muted-foreground">
              Reaberto{registro?.reaberto_por_nome ? ` por ${registro.reaberto_por_nome}` : ""} em {reabertoEm}.
            </p>
          )}
          <ColabBanner presentes={presentes} ultimoMerge={null} />
        </SheetHeader>

        <div
          ref={colabScopeRef}
          data-testid="cq-pcp-corpo"
          className="min-h-0 flex-1 space-y-5 overflow-y-auto p-4"
          onFocusCapture={(e) => {
            const scope = colabScopeRef.current;
            setCampoFocadoColab(scope ? pathDoElemento(e.target as HTMLElement, scope) : null);
          }}
          onBlurCapture={() => setCampoFocadoColab(null)}
        >
          <ColabPresenceOverlay presentes={presentes} scopeRef={colabScopeRef} />
          <CursoresDoRegistro tela="cq-pcp" registroId={modeloId} scopeRef={colabScopeRef} />
          <Cabecalho item={item} modelo={modelo} proporcaoPorTamanho={proporcaoPorTamanho} grade={gradeReal} colunas={colunasGradeReal} rotuloTam={rotuloTam} />

          {textoAviso && (
            <div role="alert" className="flex flex-wrap items-center gap-3 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <p className="min-w-0 flex-1">{textoAviso.texto}</p>
              {textoAviso.recarregar && (
                <BotaoLeitura variant="outline" size="sm" desabilitado={recarregando} onAtivar={() => void recarregar()}>
                  {recarregando ? "Recarregando…" : "Recarregar"}
                </BotaoLeitura>
              )}
            </div>
          )}

          {grade.erro ? (
            <div role="alert" className="flex flex-wrap items-center gap-3 rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm">
              <AlertTriangle className="h-4 w-4 shrink-0 text-destructive" />
              <p className="min-w-0 flex-1">Não foi possível carregar os tamanhos da loja. As medidas só aparecem quando eles chegarem.</p>
              <BotaoLeitura variant="outline" size="sm" desabilitado={grade.tentando} onAtivar={grade.tentarDeNovo}>
                {grade.tentando ? "Tentando…" : "Tentar de novo"}
              </BotaoLeitura>
            </div>
          ) : grade.carregando ? (
            <p role="status" className="text-sm text-muted-foreground">Carregando…</p>
          ) : (
            <TabelaMedidas
              linhas={edit}
              colunas={colunas}
              rotuloTam={rotuloTam}
              invalidas={invalidas}
              repetidas={repetidas}
              travado={!podeEditar || confirmado || ocupado || saiuDaLista}
              editaLinhas={podeEditar && !confirmado}
              onCelula={aoDigitar}
              onCelulaSair={aoSairDaCelula}
              onAdicionar={aoAdicionar}
              onRenomear={aoRenomear}
              onRemover={aoRemover}
            />
          )}
        </div>

        <Rodape
          confirmado={confirmado}
          podeEditar={podeEditar}
          gravando={gravando}
          onVoltar={requestClose}
          onSalvar={() => disparar(() => gravar.mutate(false))}
          onConfirmar={() => disparar(() => gravar.mutate(true))}
          onReabrir={() => disparar(() => reabrir.mutate())}
          salvarDesabilitado={salvarDesabilitado}
          confirmarDesabilitado={confirmarDesabilitado}
          reabrirDesabilitado={reabrirDesabilitado}
          motivo={motivo}
          selo={selo}
        />
        <UnsavedChangesGuard confirm={confirm} message="Há medidas não salvas neste CQ." />
      </SheetContentNavegavel>
    </Sheet>
  );
}

/** O retorno de `salvar_cq_pcp`/`reabrir_cq_pcp` (um objeto com o registro inteiro) → `CqPcpRegistro`. Resposta que não é um registro = erro (nunca estado inventado). */
function lerRetorno(modeloId: string, data: unknown): CqPcpRegistro {
  if (!data || typeof data !== "object" || Array.isArray(data) || !("id" in data) || !("linhas" in data)) throw new Error("cq_pcp_retorno_invalido");
  return montarRegistro(modeloId, data as RegistroCru);
}

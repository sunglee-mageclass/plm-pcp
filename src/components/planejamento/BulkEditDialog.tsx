import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { mensagemErro, textoErroEditarEmMassa } from "@/lib/erro-mensagem";
import { useLancamentoOpcoes } from "@/hooks/useLancamentoOpcoes";
import { opcoesLancamento, nomeLancamento } from "@/lib/lancamentos-opcoes";
import { conferirCategoriaAcessorioPedido, RecusaEsperadaError, textoBloqueioCategoriaLote, type ClienteLeitura } from "@/lib/categoria-card-produto";
import { Dialog, DialogContent, DialogHeader, DialogBody, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { AlertTriangle, ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import { DateField } from "@/components/shared/DateField";
import { aplicarDataLancamentoNoPatch, aplicarDataLancamentoRealNoPatch } from "@/lib/lancar";
import { carregarColecoesParaData, planejarDatasEmMassa, type CardParaTroca, type ClienteDatas, type PlanoEmMassa } from "@/lib/data-do-lancamento";
import { useActiveTenantId } from "@/hooks/useActiveTenantId";
import { useObrigConfig } from "@/hooks/useObrigConfig";
import { lerKanbanAutoConfig } from "@/lib/kanban-auto";
import { faltasDoErro, rotulosDasFaltas, type TipoFaltas } from "@/lib/obrigatorios/erro";
import { lerCondicoesMassa, lerConfigKanbanDaLoja, lerLinhasMassa, type ClienteMassa } from "@/lib/obrigatorios/ler-massa";
import {
  LIMITE_CARDS_MASSA, TEXTO_LIMITE_MASSA, bloqueiosDaRecusa, cardsParaMassa, cfgPodeExigir, gruposParaServidor, ordemDoFluxo, ordenarBloqueios, patchDoCard,
  previaMassa, tituloBloqueioMassa, type BloqueioMassa,
} from "@/lib/obrigatorios/previa-massa";

type Opt = { id: string; nome: string };
const NONE = "__keep__"; // "não alterar"
const TEXTO_DATA_ACOMPANHA = "Ao trocar a Coleção, a Subcoleção ou o Lançamento, a data de lançamento (planejada) de cada card passa a ser a data do lançamento dele no destino escolhido (quem já está nesse destino ou não tem lançamento não muda). Para escolher outra data, marque \"Aplicar data de lançamento (planejada)\".";

/** A lista de cards que ficariam com campo obrigatório vazio (da prévia daqui ou da recusa do banco): vira o aviso do PRÓPRIO diálogo, não toast. `chave` = o estado do diálogo quando foi aplicado. */
type BloqueioDaMassa = { tipo: TipoFaltas; itens: BloqueioMassa[]; total: number; chave: string };
class BloqueioMassaError extends Error {
  constructor(readonly bloqueio: BloqueioDaMassa) {
    super("obrigatorios_faltando (editar em massa)");
    this.name = "BloqueioMassaError";
  }
}

export function BulkEditDialog({
  ids, otbOn, defaultColecaoId, colecoes, grupos, categorias, sub1, sub2, estilistas, linhas, meses, anos, statusOpts, onClose, onSaved,
}: {
  ids: string[]; otbOn: boolean;
  defaultColecaoId?: string | null;
  colecoes: (Opt & { mes_id?: string | null; ano_id?: string | null })[];
  grupos: Opt[]; categorias: (Opt & { grupo_id?: string | null })[];
  sub1: (Opt & { categoria_id?: string | null })[]; sub2: (Opt & { categoria_id?: string | null })[];
  estilistas: Opt[]; linhas: Opt[]; meses: Opt[]; anos: Opt[];
  statusOpts: Opt[];
  onClose: () => void; onSaved: () => void;
}) {
  const { lista: lancamentos, pronto: lancPronto } = useLancamentoOpcoes(); // Lançamento configurável: grava o NÚMERO, mostra o NOME
  // Campos obrigatórios (Deploy E, Task 10): a prévia só decide com a config PRONTA e sem erro (`pronto && !erro`); sem isso o diálogo manda direto e o banco decide.
  const tenantId = useActiveTenantId();
  const obrig = useObrigConfig(tenantId);
  const [bloqueio, setBloqueio] = useState<BloqueioDaMassa | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const bloqueioRef = useRef<HTMLDivElement | null>(null);
  const [colecaoId, setColecaoId] = useState(NONE);
  const [subcolecao, setSubcolecao] = useState(NONE);
  const [grupo, setGrupo] = useState(NONE); // só cascata, não persiste
  const [categoria, setCategoria] = useState(NONE);
  const [s1, setS1] = useState(NONE);
  const [s2, setS2] = useState(NONE);
  const [estilista, setEstilista] = useState(NONE);
  const [linha, setLinha] = useState(NONE);
  const [origem, setOrigem] = useState(NONE);
  const [semana, setSemana] = useState(NONE);
  const [mes, setMes] = useState(NONE);
  const [ano, setAno] = useState(NONE);
  const [status, setStatus] = useState(NONE);
  const [versao, setVersao] = useState(NONE);
  // Data de lançamento (planejada e real): NÃO são dropdown ("Não alterar" não existe num DateField, que vazio emite ""). Só vale com o FLAG ligado —
  // sem ele o patch nunca toca a coluna (zeraria os cards não mexidos). Ligado + vazio = LIMPAR a data.
  const [aplicarData, setAplicarData] = useState(false);
  const [dataLanc, setDataLanc] = useState("");
  const [aplicarDataReal, setAplicarDataReal] = useState(false);
  const [dataLancReal, setDataLancReal] = useState("");
  // Task 21: com a Coleção, a Subcoleção e/ou o Lançamento trocados e SEM "Aplicar data de lançamento (planejada)", a data de cada card passa a ser a do destino dele
  // (coleção + subcoleção + lançamento finais; igual ao Sheet) na coleção cadastrada (só com OTB: a data mora nas coleções cadastradas). O MESMO valor diz o aviso da tela e liga a gravação por data.
  const trocaDestino = semana !== NONE || (otbOn && (colecaoId !== NONE || subcolecao !== NONE));
  const dataAcompanha = otbOn && trocaDestino && !aplicarData;

  const catOpts = grupo === NONE ? categorias : categorias.filter((c) => c.grupo_id === grupo);
  const s1Opts = categoria === NONE ? [] : sub1.filter((s) => s.categoria_id === categoria);
  const s2Opts = categoria === NONE ? [] : sub2.filter((s) => s.categoria_id === categoria);

  // Subcoleção é conceito de OTB e depende da coleção: a escolhida no diálogo ou, se
  // nenhuma, a coleção comum dos cards selecionados. Cada subcoleção resolve suas semanas
  // de colecao_subcolecoes.semanas (PV) + colecao_semanas.semana (Orçamento); se der UMA só,
  // vira auto-preenchimento da Semana.
  const effColecaoId = colecaoId !== NONE ? colecaoId : (defaultColecaoId ?? null);
  const { data: subcolOpts = [] } = useQuery({
    queryKey: ["bulk-subcolecoes", effColecaoId],
    enabled: otbOn && !!effColecaoId,
    queryFn: async () => {
      const { data, error } = await supabase.from("colecao_subcolecoes")
        .select("nome, semanas, colecao_semanas(semana)").eq("colecao_id", effColecaoId!).order("ordem");
      if (error) throw error;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      return ((data ?? []) as any[]).map((s) => {
        const wk = new Set<number>();
        (s.semanas ?? []).forEach((w: number) => wk.add(Number(w)));
        (s.colecao_semanas ?? []).forEach((cs: any) => cs?.semana != null && wk.add(Number(cs.semana)));
        const weeks = [...wk].filter((n) => n >= 1 && n <= 5).sort((a, b) => a - b);
        return { nome: s.nome as string, autoWeek: weeks.length === 1 ? String(weeks[0]) : null };
      });
    },
  });
  const subcolAutoWeek = useMemo(() => Object.fromEntries(subcolOpts.map((s) => [s.nome, s.autoWeek])), [subcolOpts]);

  // O estado do diálogo como ele vai ser aplicado: a lista de bloqueios só vale para ESTE estado (mudou um campo, a lista antiga some).
  const chaveAtual = JSON.stringify([colecaoId, subcolecao, categoria, s1, s2, estilista, linha, origem, semana, mes, ano, status, versao, aplicarData, dataLanc, aplicarDataReal, dataLancReal]);
  const acimaDoLimite = ids.length > LIMITE_CARDS_MASSA;
  const bloqueioVisivel = bloqueio && bloqueio.chave === chaveAtual ? bloqueio : null;
  // a lista pode estar fora da janela de rolagem (o diálogo é alto): traz para a vista quando ela aparece
  useEffect(() => { if (bloqueioVisivel) bloqueioRef.current?.scrollIntoView?.({ block: "nearest" }); }, [bloqueioVisivel]);

  const apply = useMutation({
    // Colab (spec 2026-08-03, Task 2 — adoção Plan. Produto): edição em MASSA fica FORA do
    // escopo do padrão colaborativo (rev-check/merge/banner). É uma ação explícita do usuário
    // sobre N cards escolhidos deliberadamente — não há "meu rascunho" por card para mesclar,
    // e travar por `rev` individual exigiria buscar o rev de cada um antes (custo desproporcional
    // p/ uma ação em lote que o próprio usuário disparou de olhos abertos). Último-a-escrever-
    // vence aqui é aceitável (classe c do brief da Task 2).
    mutationFn: async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const patch: any = {};
      if (otbOn && colecaoId !== NONE) {
        patch.colecao_id = colecaoId;
        const col = colecoes.find((c) => c.id === colecaoId);
        if (col) patch.colecao = col.nome;
      }
      if (otbOn && subcolecao !== NONE) patch.subcolecao = subcolecao;
      if (categoria !== NONE) {
        patch.categoria_principal_id = categoria;
        patch.subcategoria1_id = null;
        patch.subcategoria2_id = null;
      }
      if (s1 !== NONE) patch.subcategoria1_id = s1;
      if (s2 !== NONE) patch.subcategoria2_id = s2;
      if (estilista !== NONE) patch.estilista_id = estilista;
      if (linha !== NONE) patch.linha_id = linha;
      if (origem !== NONE) patch.origem = origem;
      if (semana !== NONE) patch.semana = semana;
      if (mes !== NONE) patch.mes_id = mes;
      if (ano !== NONE) patch.ano_id = ano;
      if (status !== NONE) patch.status_planejamento = status;
      // versao é numérica (os demais campos são uuid/text) → Number(). 2+ = repetição (o sistema
      // deriva "repetição" de versao>1). O `field` grava a string; convertemos aqui.
      if (versao !== NONE) patch.versao = Number(versao);
      aplicarDataLancamentoNoPatch(patch, aplicarData, dataLanc);
      aplicarDataLancamentoRealNoPatch(patch, aplicarDataReal, dataLancReal);
      if (Object.keys(patch).length === 0) throw new Error("Nada para alterar. Preencha ao menos um campo.");
      // P-137 A — pré-checagem SÓ-LEITURA (mesma regra do gatilho fn_modelo_espelho_categoria): um card comprado cujo
      // produto TEM pedido não pode trocar de Categoria se o grupo mudar entre Acessórios e outro grupo. O UPDATE abaixo
      // é UM statement só — o banco recusaria o lote inteiro (P0001, traduzido por mensagemErro); aqui a recusa vem
      // ANTES e NOMEIA os cards, para o usuário tirá-los da seleção. Nada é gravado.
      if (patch.categoria_principal_id) {
        const bloqueados = await conferirCategoriaAcessorioPedido(supabase as unknown as ClienteLeitura, {
          modeloIds: ids, categoriaNova: patch.categoria_principal_id, origemNova: patch.origem ?? null,
        });
        if (bloqueados.length > 0) throw new RecusaEsperadaError(textoBloqueioCategoriaLote(bloqueados));
      }
      // Teto por operação (ruling da Task 5): a RPC é tudo ou nada e o `statement_timeout` de 8 s do banco estoura perto de 650 a 900 cards. O botão já fica desabilitado; esta é a rede de segurança.
      if (ids.length > LIMITE_CARDS_MASSA) throw new RecusaEsperadaError(TEXTO_LIMITE_MASSA);
      const cliente = supabase as unknown as ClienteMassa;
      // Prévia dos obrigatórios (Deploy E, Task 10): só com a config da loja PRONTA e sem erro e alguma coisa a exigir. A leitura dos cards e das condições falhando é ERRO (nada é gravado).
      const previaAtiva = !!tenantId && obrig.pronto && !obrig.erro && cfgPodeExigir(obrig.cfg);
      // Task 21 (dono, 23/dez: "a data deve mudar sozinha"): trocar a Coleção, a Subcoleção ou o Lançamento troca a data de lançamento (planejada) DE CADA CARD pela data do
      // lançamento dele no destino final (a mesma regra do Sheet e do Mural). Quem marcou "Aplicar data de lançamento (planejada)" escolheu a data: ela vale. Os cards são lidos uma
      // vez só (a data e a prévia usam a mesma leitura; nada é gravado se ela falhar); um GRUPO por data na mesma chamada (o caso comum é um só).
      const lidas = dataAcompanha || previaAtiva ? await lerLinhasMassa(cliente, ids) : [];
      let plano: PlanoEmMassa = { grupos: [{ ids }], acompanharam: 0, semDataNoDestino: 0 };
      if (dataAcompanha) {
        const cards: CardParaTroca[] = lidas.map((l) => ({
          id: l.id, colecao_id: (l.colecao_id ?? null) as string | null, subcolecao: (l.subcolecao ?? null) as string | null,
          semana: (l.semana ?? null) as string | null, data_lancamento: (l.data_lancamento ?? null) as string | null,
        }));
        const colecaoIds = cards.map((c) => (patch.colecao_id ?? c.colecao_id) as string | null).filter((x): x is string => !!x);
        const colecaoPorId = await carregarColecoesParaData(supabase as unknown as ClienteDatas, colecaoIds);
        plano = planejarDatasEmMassa({
          ids, cards, colecaoPorId,
          troca: { semana: patch.semana, colecao_id: patch.colecao_id, subcolecao: patch.subcolecao }, // `undefined` = o diálogo não troca aquele campo
        });
      }
      const gruposRpc = gruposParaServidor(plano, patch);
      if (previaAtiva) {
        const [linhaKanban, condPorId] = await Promise.all([lerConfigKanbanDaLoja(cliente, tenantId), lerCondicoesMassa(cliente, ids)]);
        const kanbanCfg = lerKanbanAutoConfig(linhaKanban);
        const cards = cardsParaMassa({ linhas: lidas, condPorId, kanbanCfg, obrigCfg: obrig.cfg });
        const bloqueados = previaMassa({ cards, patchPorCard: patchDoCard(gruposRpc), cfg: obrig.cfg, ordem: ordemDoFluxo(kanbanCfg) });
        if (bloqueados.length > 0) throw new BloqueioMassaError({ tipo: "salvar", itens: ordenarBloqueios(bloqueados), total: bloqueados.length, chave: chaveAtual });
      }
      // UMA chamada, UMA transação: o banco confere os obrigatórios no estado FINAL de todos os grupos e desfaz tudo se algum card ficar vazio (a prévia acima só poupa a ida).
      try {
        const { error } = await supabase.rpc("editar_cards_em_massa" as any, { _grupos: gruposRpc } as any);
        if (error) throw error;
      } catch (e) {
        const faltas = faltasDoErro(e); // só P0001 `obrigatorios_faltando[_mover]`: qualquer outro erro segue para o texto de sempre
        if (!faltas) throw e;
        const nomes = new Map(lidas.map((l) => [l.id, { nome: l.nome, ref: l.ref }] as const));
        if (lidas.length === 0) {
          // a recusa só traz os ids: lê o nome e a REF deles (falhando, a lista mostra "Card sem nome" em vez de perder o aviso)
          try {
            for (const l of await lerLinhasMassa(cliente, Object.keys(faltas.porCard), "id, nome, ref")) nomes.set(l.id, { nome: l.nome, ref: l.ref });
          } catch { /* sem nomes: a lista segue com os campos */ }
        }
        const itens = bloqueiosDaRecusa(faltas, nomes);
        throw new BloqueioMassaError({ tipo: faltas.tipo, itens, total: itens.length + faltas.aMais, chave: chaveAtual });
      }
      return { n: ids.length, acompanharam: plano.acompanharam, semDataNoDestino: plano.semDataNoDestino };
    },
    onSuccess: ({ n, acompanharam, semDataNoDestino }) => {
      toast.success(`${n} card(s) atualizado(s)`);
      if (acompanharam > 0) toast.info(`A data de lançamento (planejada) acompanhou o novo destino em ${acompanharam} card(s).`);
      if (semDataNoDestino > 0) toast.warning(`${semDataNoDestino} card(s) ficaram com a data de lançamento (planejada) que já tinham: o lançamento deles não tem data cadastrada no destino escolhido.`);
      onSaved();
      onClose();
    },
    onError: (e: unknown) => {
      if (e instanceof BloqueioMassaError) {
        // campo obrigatório vazio: a lista fica NO diálogo (não some como um toast) e a confirmação fecha para ela aparecer; nada foi gravado
        setBloqueio(e.bloqueio);
        setConfirmOpen(false);
        return;
      }
      toast.error(textoErroEditarEmMassa(e) ?? mensagemErro(e, "Erro ao atualizar cards"));
    },
  });

  // Campo destacado quando SAI de "Não alterar" (laudo jul/2026): 13 dropdowns idênticos não davam
  // pista do que muda. `persiste=false` (Grupo) = só filtra, não grava.
  const field = (label: string, value: string, set: (v: string) => void, opts: Opt[], persiste = true) => {
    const changed = persiste && value !== NONE;
    return (
      <div className="grid gap-1">
        <Label className={`text-xs ${changed ? "font-semibold text-primary" : ""}`}>{label}{changed ? " ✦" : ""}</Label>
        <Select value={value} onValueChange={set}>
          <SelectTrigger className={`h-8 text-sm ${changed ? "border-primary/50 bg-primary/5 font-medium text-primary" : ""}`}><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={NONE}>Não alterar</SelectItem>
            {opts.map((o) => <SelectItem key={o.id} value={o.id}>{o.nome}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>
    );
  };
  // Campos que GRAVAM (Grupo não entra — só filtra). Rótulo em pt-BR p/ o resumo da confirmação.
  const alterados: string[] = [
    otbOn && colecaoId !== NONE ? "Coleção" : "",
    otbOn && subcolecao !== NONE ? "Subcoleção" : "",
    categoria !== NONE ? "Categoria" : "", s1 !== NONE ? "Subcategoria 1" : "", s2 !== NONE ? "Subcategoria 2" : "",
    estilista !== NONE ? "Estilista" : "", linha !== NONE ? "Linha" : "", origem !== NONE ? "Origem" : "",
    semana !== NONE ? "Lançamento" : "", mes !== NONE ? "Mês" : "", ano !== NONE ? "Ano" : "", status !== NONE ? "Status" : "",
    versao !== NONE ? "Versão" : "",
    aplicarData ? (dataLanc ? "Data de lançamento (planejada)" : "Data de lançamento (planejada — limpar)") : "",
    aplicarDataReal ? (dataLancReal ? "Data de lançamento real" : "Data de lançamento real (limpar)") : "",
  ].filter(Boolean);

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent fixedFooter mobileFull className="max-w-2xl">
        <DialogHeader><DialogTitle>Definir em massa · {ids.length} card(s)</DialogTitle></DialogHeader>
        <DialogBody className="space-y-3">
          {acimaDoLimite && (
            <p role="alert" data-testid="massa-limite" className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm text-destructive">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{TEXTO_LIMITE_MASSA} Você escolheu {ids.length}.</span>
            </p>
          )}
          {bloqueioVisivel && (
            <div
              ref={bloqueioRef} role="alert" data-testid="massa-bloqueio"
              className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100"
            >
              <p className="flex items-start gap-2 font-medium">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{tituloBloqueioMassa(bloqueioVisivel.tipo, bloqueioVisivel.total)}</span>
              </p>
              <ul className="mt-2 max-h-48 list-disc space-y-1 overflow-y-auto pl-9 pr-1 text-xs">
                {bloqueioVisivel.itens.map((it) => (
                  <li key={it.id}><span className="font-medium">{it.nome}{it.ref ? ` (${it.ref})` : ""}</span> → {rotulosDasFaltas(it.faltam).join(", ")}</li>
                ))}
              </ul>
              {bloqueioVisivel.total > bloqueioVisivel.itens.length && (
                <p className="mt-1 pl-6 text-xs">… e mais {bloqueioVisivel.total - bloqueioVisivel.itens.length} card(s).</p>
              )}
            </div>
          )}
          <p className="text-xs text-muted-foreground">Só os campos que você mudar de "Não alterar" são aplicados.{alterados.length > 0 && <> <b className="text-primary">{alterados.length} alterado{alterados.length > 1 ? "s" : ""}</b>.</>}</p>
          <div className="grid sm:grid-cols-2 gap-3">
            {otbOn && field("Coleção", colecaoId, (v) => { setColecaoId(v); setSubcolecao(NONE); }, colecoes)}
            {otbOn && (
              <div className="grid gap-1">
                <Label className="text-xs">Subcoleção</Label>
                <Select
                  value={subcolecao}
                  onValueChange={(v) => {
                    setSubcolecao(v);
                    const aw = v !== NONE ? subcolAutoWeek[v] : null; // uma semana só → auto-preenche
                    if (aw) setSemana(aw);
                  }}
                  disabled={!effColecaoId}
                >
                  <SelectTrigger className="h-8 text-sm"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>{effColecaoId ? "Não alterar" : "Escolha a coleção"}</SelectItem>
                    {subcolOpts.map((o) => (
                      <SelectItem key={o.nome} value={o.nome}>{o.nome}{o.autoWeek ? ` · Lan ${nomeLancamento(lancamentos, o.autoWeek)}` : ""}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
            {field("Grupo (só filtra categoria)", grupo, (v) => { setGrupo(v); setCategoria(NONE); setS1(NONE); setS2(NONE); }, grupos, false)}
            {field("Categoria", categoria, (v) => { setCategoria(v); setS1(NONE); setS2(NONE); }, catOpts)}
            {field("Subcategoria 1", s1, setS1, s1Opts)}
            {field("Subcategoria 2", s2, setS2, s2Opts)}
            {field("Estilista", estilista, setEstilista, estilistas)}
            {field("Linha", linha, setLinha, linhas)}
            {field("Origem", origem, setOrigem, [{ id: "interno", nome: "Interno" }, { id: "revenda", nome: "Revenda" }])}
            <div className="grid gap-1">
              {field("Lançamento", semana, setSemana, lancPronto ? opcoesLancamento(lancamentos) : [] /* M2: sem a lista da loja não oferece o padrão 1..5 */)}
              {dataAcompanha && <p className="text-[11px] text-muted-foreground">{TEXTO_DATA_ACOMPANHA}</p>}
            </div>
            {field("Mês", mes, setMes, meses)}
            {field("Ano", ano, setAno, anos)}
            {field("Status", status, setStatus, statusOpts)}
            {field("Versão", versao, setVersao, ["1","2","3","4","5","6"].map((s) => ({ id: s, nome: s })))}
            <div className="grid gap-1">
              <Label className={`flex cursor-pointer items-center gap-2 text-xs ${aplicarData ? "font-semibold text-primary" : ""}`}>
                <Checkbox checked={aplicarData} onCheckedChange={(v) => setAplicarData(v === true)} aria-label="Aplicar data de lançamento (planejada)" />
                Aplicar data de lançamento (planejada){aplicarData ? " ✦" : ""}
              </Label>
              <DateField
                value={dataLanc}
                onChange={(e) => setDataLanc(e.target.value)}
                disabled={!aplicarData}
                aria-label="Data de lançamento (planejada)"
                title={aplicarData ? "Deixe vazio para limpar a data planejada dos cards selecionados" : "Marque \"Aplicar data de lançamento (planejada)\" para editar"}
              />
              {aplicarData && !dataLanc && <p className="text-[11px] text-amber-600">Vazio: vai LIMPAR a data planejada dos cards selecionados.</p>}
            </div>
            <div className="grid gap-1">
              <Label className={`flex cursor-pointer items-center gap-2 text-xs ${aplicarDataReal ? "font-semibold text-primary" : ""}`}>
                <Checkbox checked={aplicarDataReal} onCheckedChange={(v) => setAplicarDataReal(v === true)} aria-label="Aplicar data de lançamento real" />
                Aplicar data de lançamento real{aplicarDataReal ? " ✦" : ""}
              </Label>
              <DateField
                value={dataLancReal}
                onChange={(e) => setDataLancReal(e.target.value)}
                disabled={!aplicarDataReal}
                aria-label="Data de lançamento real"
                title={aplicarDataReal ? "Deixe vazio para limpar a data real dos cards selecionados" : "Marque \"Aplicar data de lançamento real\" para editar"}
              />
              {aplicarDataReal && !dataLancReal && <p className="text-[11px] text-amber-600">Vazio: vai LIMPAR a data de lançamento real dos cards selecionados.</p>}
            </div>
          </div>
        </DialogBody>
        <DialogFooter className="border-t bg-background -mx-4 sm:-mx-6 -mb-4 sm:-mb-6 px-4 sm:px-6 py-3">
          <span className="mr-auto self-center text-xs text-muted-foreground max-sm:hidden">
            {alterados.length === 0 ? "Nada a aplicar" : `Vai gravar ${alterados.join(", ")} em ${ids.length} card(s)`}
          </span>
          <Button variant="ghost" onClick={onClose}><ArrowLeft className="h-4 w-4 mr-1" />Voltar</Button>
          {/* Confirma antes de gravar em N cards — simétrico com o Excluir em massa (laudo). */}
          <Button onClick={() => setConfirmOpen(true)} disabled={apply.isPending || alterados.length === 0 || acimaDoLimite} title={acimaDoLimite ? TEXTO_LIMITE_MASSA : undefined}>
            {apply.isPending ? "Aplicando…" : "Aplicar…"}
          </Button>
        </DialogFooter>
      </DialogContent>
      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Aplicar em {ids.length} card(s)?</AlertDialogTitle>
            <AlertDialogDescription>
              Vai gravar <b>{alterados.join(", ")}</b> em <b>{ids.length}</b> card(s). Os demais campos não mudam.
              {dataAcompanha && <> {TEXTO_DATA_ACOMPANHA}</>}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={(e) => { e.preventDefault(); setBloqueio(null); apply.mutate(); }}>Aplicar</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Dialog>
  );
}

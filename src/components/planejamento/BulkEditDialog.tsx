import { useMemo, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { mensagemErro } from "@/lib/erro-mensagem";
import { useLancamentoOpcoes } from "@/hooks/useLancamentoOpcoes";
import { opcoesLancamento, nomeLancamento } from "@/lib/lancamentos-opcoes";
import { conferirCategoriaAcessorioPedido, RecusaEsperadaError, textoBloqueioCategoriaLote, type ClienteLeitura } from "@/lib/categoria-card-produto";
import { Dialog, DialogContent, DialogHeader, DialogBody, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import { DateField } from "@/components/shared/DateField";
import { aplicarDataLancamentoNoPatch, aplicarDataLancamentoRealNoPatch } from "@/lib/lancar";
import {
  carregarColecoesParaData, gravarPlano, GravacaoParcialError, lerCardsParaTroca, planejarDatasEmMassa, type ClienteDatas, type PlanoEmMassa,
} from "@/lib/data-do-lancamento";

type Opt = { id: string; nome: string };
const NONE = "__keep__"; // "não alterar"
const TEXTO_DATA_ACOMPANHA = "Ao trocar a Coleção, a Subcoleção ou o Lançamento, a data de lançamento (planejada) de cada card passa a ser a data do lançamento dele no destino escolhido (quem já está nesse destino ou não tem lançamento não muda). Para escolher outra data, marque \"Aplicar data de lançamento (planejada)\".";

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
      // Task 21 (dono, 23/dez: "a data deve mudar sozinha"): trocar a Coleção, a Subcoleção ou o Lançamento troca a data de lançamento (planejada) DE CADA CARD pela data do
      // lançamento dele no destino final (a mesma regra do Sheet e do Mural). Quem marcou "Aplicar data de lançamento (planejada)" escolheu a data: ela vale. Os cards
      // são lidos antes (nada é gravado se a leitura falhar); um UPDATE por data (o caso comum é um só). Fora disso, o UPDATE único de sempre.
      let plano: PlanoEmMassa = { grupos: [{ ids }], acompanharam: 0, semDataNoDestino: 0 };
      if (dataAcompanha) {
        const cliente = supabase as unknown as ClienteDatas;
        const cards = await lerCardsParaTroca(cliente, ids);
        const colecaoIds = cards.map((c) => (patch.colecao_id ?? c.colecao_id) as string | null).filter((x): x is string => !!x);
        const colecaoPorId = await carregarColecoesParaData(cliente, colecaoIds);
        plano = planejarDatasEmMassa({
          ids, cards, colecaoPorId,
          troca: { semana: patch.semana, colecao_id: patch.colecao_id, subcolecao: patch.subcolecao }, // `undefined` = o diálogo não troca aquele campo
        });
      }
      try {
        await gravarPlano({
          plano, patch,
          atualizar: (patch, grupoIds) => supabase.from("modelos").update(patch as any).in("id", grupoIds),
        });
      } catch (e) {
        if (!(e instanceof GravacaoParcialError)) throw e;
        // as gravações anteriores ficaram: a lista é recarregada e o diálogo continua aberto (repetir é seguro: card que já está no lançamento novo não é tocado)
        onSaved();
        throw new RecusaEsperadaError(`Só ${e.gravados} de ${e.total} card(s) foram atualizados; o restante não foi (${mensagemErro(e.causa, "erro ao gravar")}). Confira a lista e aplique de novo nos que faltam.`);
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
    onError: (e: unknown) => toast.error(mensagemErro(e, "Erro ao atualizar cards")),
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
  const [confirmOpen, setConfirmOpen] = useState(false);

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent fixedFooter mobileFull className="max-w-2xl">
        <DialogHeader><DialogTitle>Definir em massa · {ids.length} card(s)</DialogTitle></DialogHeader>
        <DialogBody className="space-y-3">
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
          <Button onClick={() => setConfirmOpen(true)} disabled={apply.isPending || alterados.length === 0}>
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
            <AlertDialogAction onClick={(e) => { e.preventDefault(); apply.mutate(); }}>Aplicar</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Dialog>
  );
}

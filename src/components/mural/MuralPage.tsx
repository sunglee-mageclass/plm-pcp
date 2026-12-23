// Mural em Estilo & Engenharia: a coleção "na parede" (peças por lançamento e tecido). Casca da página (Task 1) + o QUADRO (Task 4): cabeçalho com o filtro de coleção
// e os interruptores, e as faixas › painéis › lançamentos › filas › peças, numa janela com zoom e arrastar (Task 5; a vista é guardada por pessoa e por conjunto de coleções).
// Clicar numa peça abre o painel lateral (Task 6); quem tem a opção "Mover card para outro lançamento" ganha nele a área "Mover para outro lançamento" (Task 15: pedido de troca, com o contorno amarelo na peça que tem
// pedido pendente; Task 16C: vermelho/verde até quem pediu confirmar o resultado, que o painel mostra também para quem não tem a opção, só leitura). A aba "Aprovações" (Task 16) lista os pedidos da loja inteira e quem tem a opção "Aprovar troca de lançamento" aprova ou recusa; o nome da aba leva o número de pedidos esperando.
// VAGAS (Task 10): o "+ vaga" no fim de cada fila de tecido (e um por grupo, com seletor de tecido), a vaga tracejada que vira card ("Deseja criar este card?" › "Card criado": Ficar no Mural ou Ir para o Plan. Tecido) e, na Repetição, o card base
// (`MuralVagasHost`, `CriarCardDaVagaDialog`). Pela opção Vagas (+ a BASE: editar o Planejamento ou o Desenvolvimento): criar, excluir e virar card; a vaga de Repetição abre para quem tem Vagas OU Duplicar (Editar do Mural + do Planejamento) e só duplica com o Duplicar.
// Quem não tem a opção VÊ as vagas, mas não abre, não exclui e não cria (o controle some); com a opção e sem a BASE o controle fica à vista, desligado, com o aviso.
// Quem tem a opção Mover também ARRASTA a peça até outro lançamento (Task 15B; D29–D32): o quadro entrega `pecas` ao hook do zoom, e soltar sobre um destino válido abre o `MuralTrocaDialog`.
// Quem NÃO tem a opção (Ver ou Editar do Mural, sozinhos, não bastam; Task 9) recebe `pecas` do mesmo jeito, mas toda peça leva `sem_permissao` (`pegaDaPeca`): arrastar não move a peça nem o quadro e o aviso `AVISO_SEM_MOVER` aparece (toast de id fixo "mural-perm").
// Soltar fora de um lançamento (Task 16E): sobre o painel da subcoleção = essa subcoleção, sem lançamento; sobre a faixa da coleção = essa coleção, sem subcoleção e sem lançamento; fora de qualquer faixa = nada.
// Cada peça escreve, abaixo da REF, a etapa dela no kanban de Desenvolvimento e nas Etapas PL (Task 16E; `useMuralEtapas`, `MuralEtapasPeca`); o painel lateral, que fica fora do Provider, as recebe por prop e escreve o nome inteiro.
// ADESIVOS (Task 12): anotações coladas no quadro, presas à subcoleção ou à coleção (`MuralAdesivosHost`: o contexto do quadro e os diálogos de criar/editar/excluir, fora da janela com zoom). Todo mundo que vê o Mural VÊ o adesivo e o nome de quem colou;
// colar exige a opção Adesivos + a BASE (editar o Planejamento ou o Desenvolvimento; sem a BASE a ferramenta fica à vista, desligada, com o aviso); editar, mover e excluir é só do autor (ou de quem administra a loja). Qualquer pessoa RECOLHE o adesivo na própria vista (Task 12R2; preferência dela, `mostraTodasAsColecoes` só deixa o Host limpar ids de adesivo excluído quando o quadro mostra todas as coleções).
// CELULAR (Task 12R3; decisão do dono, 22/dez: "não deve existir a tela do mural em celular"): num CELULAR (`useEhCelular`: ponteiro de toque E sem hover E menor lado da tela abaixo de 600 px; não é a largura da janela nem o zoom, então o celular deitado continua bloqueado, o tablet pequeno em retrato abre e o computador nunca é bloqueado) a rota só mostra o aviso "O Mural só abre no computador ou no tablet." com o Voltar para Estilo & Engenharia;
// NADA do Mural é montado nem consultado lá (a casca `MuralPage` decide ANTES de qualquer hook do Mural, inclusive o das Aprovações), e o item "Mural" sai do menu e do hub (`LINKS_EXTRAS`, `soComputador`). O tablet e o computador (mesmo com a janela estreita) abrem normal.
// PERMISSÃO PRÓPRIA (23/dez): a página `criacao_mural` (Ver abre o Mural; Editar vale só para o Duplicar da vaga de Repetição) e 6 opções (`src/lib/mural/permissoes.ts`: mover, aprovar, vagas, adesivos, referências, aparência). A rota exige o Ver do Mural
// (quem só vê o Planejamento de Produto não o abre); `permissoesDoMural` / `useMuralPermissoes` dão a bandeira de cada área. Já leem a própria bandeira: Mover (pedir, cancelar, arrastar, "Confirmar" o resultado: `mover`), Aprovar (aba Aprovações: `aprovar`), a ficha do card (`abrirFicha`, no painel), as vagas e o Duplicar (`vagas`, `duplicar` e o aviso da BASE: `MuralVagasHost`). Os adesivos (`adesivos` + o aviso da BASE: `MuralAdesivosHost`), as fotos de referência (`referencias`: `MuralReferenciasDialog`) e a aparência (`aparencia`: `MuralPincel`) também. Quem não tem a opção da área vê o resultado (adesivos, fotos, cores) do mesmo jeito; só o controle some (ou, com a opção e sem a BASE, fica desligado e avisa). Nenhuma área lê mais o "somente leitura" da página.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Monitor } from "lucide-react";
import { toast } from "sonner";
import { MuralAprovacoes } from "@/components/mural/MuralAprovacoes";
import { MuralAdesivosHost } from "@/components/mural/MuralAdesivosHost";
import { MuralCabecalho } from "@/components/mural/MuralCabecalho";
import { MuralPecaSheet } from "@/components/mural/MuralPecaSheet";
import { MuralQuadro, type EstadoQuadro } from "@/components/mural/MuralQuadro";
import { MuralTrocaArea, MuralTrocaLeitura } from "@/components/mural/MuralTrocaArea";
import { MuralTrocaDialog } from "@/components/mural/MuralTrocaDialog";
import { MuralVagasHost } from "@/components/mural/MuralVagasHost";
import { MuralEtapasContext } from "@/components/mural/mural-etapas-contexto";
import { MuralTrocaContext, type MuralTroca } from "@/components/mural/mural-troca-contexto";
import { ReadOnlyScope } from "@/components/RequirePermission";
import { Breadcrumb } from "@/components/shared/Breadcrumb";
import { UnsavedChangesGuard, type UnsavedConfirm } from "@/components/shared/UnsavedChangesGuard";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useEhCelular } from "@/hooks/useEhCelular";
import { useMuralColecoes } from "@/hooks/useMuralColecoes";
import { useMuralDados } from "@/hooks/useMuralDados";
import { useMuralEtapas } from "@/hooks/useMuralEtapas";
import { useMuralPedidos } from "@/hooks/useMuralPedidos";
import { useMuralPermissoes } from "@/hooks/useMuralPermissoes";
import type { PecasDoQuadro } from "@/hooks/useVistaQuadro";
import { useUserPref } from "@/hooks/useUiPrefs";
import { filtroComTodas } from "@/lib/mural/filtro";
import type { MuralCard } from "@/lib/mural/tipos";
import { AVISO_PEGA, destinosDeTroca, mesmoLugar, resultadosDoQuadro, type DestinoTroca, type PedidoTroca } from "@/lib/mural/troca";
import { chaveDaVista } from "@/lib/mural/vista";

export type AbaMural = "quadro" | "aprovacoes";

/** Nenhum resultado para a peça aberta (a lista é sempre a MESMA: o painel não se redesenha à toa). */
const SEM_RESULTADOS_DA_PECA: readonly PedidoTroca[] = [];

/**
 * A aba do quadro. O filtro de coleção é guardado por usuário (`filtro:mural:colecoes`, as CHAVES das coleções) e pode ter coleção que não existe mais: só o que está nas
 * opções vai para a leitura, e a pref NUNCA é regravada com o resultado (só quando a própria pessoa muda o filtro).
 * Nada marcado = TODAS as coleções que o filtro oferece (uma faixa por coleção, na ordem do filtro); o convite só existe para a loja sem coleção nenhuma.
 */
function AbaQuadro() {
  const colecoes = useMuralColecoes();
  // As etapas da peça ("Dev: …", "PL: …"; Task 16E): a config da loja é lida UMA vez para o quadro todo (nada por peça) e vai às peças por contexto. Falha ao ler = erro do quadro, nunca "sem etapas" calado.
  const etapas = useMuralEtapas();
  const [guardadas, setGuardadas] = useUserPref("filtro", "mural", "colecoes", []);
  const [mostrarDatas, setMostrarDatas] = useState(true);
  const [mostrarReprovados, setMostrarReprovados] = useState(false);
  // O FILTRO de coleção troca a vista e remonta o quadro, e a janela de aparência (não modal: o filtro segue à mão) some junto com o rascunho: com mudança não salva ele pergunta "Descartar alterações?" antes de trocar.
  // A janela avisa por `onAparenciaSuja` (função ESTÁVEL: o quadro é `memo`); o menu, as abas e o Voltar do navegador a janela guarda sozinha (`blockNav`). Aqui NÃO há `useBlocker` (rota não muda): só a pergunta, no mesmo diálogo do guarda.
  const [aparenciaSuja, setAparenciaSuja] = useState(false);
  const [colecoesPendentes, setColecoesPendentes] = useState<string[] | null>(null);
  const selecionarColecoes = useCallback((chaves: string[]) => (aparenciaSuja ? setColecoesPendentes(chaves) : setGuardadas(chaves)), [aparenciaSuja, setGuardadas]);
  const confirmaTroca = useMemo<UnsavedConfirm>(() => ({
    open: colecoesPendentes !== null,
    onKeepEditing: () => setColecoesPendentes(null),
    // fechar a pergunta e trocar (que desmonta a janela) em momentos diferentes: o mesmo cuidado do `useUnsavedGuard` com o foco e o `pointer-events` do corpo
    onDiscard: () => { const chaves = colecoesPendentes; setColecoesPendentes(null); if (chaves) queueMicrotask(() => setGuardadas(chaves)); },
  }), [colecoesPendentes, setGuardadas]);

  const opcoes = colecoes.opcoes;
  const { chaves, filtro, todas } = useMemo(() => filtroComTodas(guardadas, opcoes ?? []), [guardadas, opcoes]);
  // Coleção nova (de outra pessoa) em "todas" muda a chave da leitura, mas não a da vista: o quadro mantém o desenho até a leitura nova chegar (sem "carregando", sem desmontar).
  const chaveVista = chaveDaVista(chaves);
  const dados = useMuralDados(filtro, mostrarReprovados, chaveVista);

  // A peça aberta guarda só o ID: o card vem SEMPRE da leitura de agora (outra pessoa pode salvar com o painel aberto) e, se ele sumir, o painel fecha.
  // `abrirPeca` é ESTÁVEL de propósito: o quadro é `memo` e a aba re-renderiza a cada gravação da vista; função nova a cada render redesenharia as ~300 peças.
  const [abertaId, setAbertaId] = useState<string | null>(null);
  const abrirPeca = useCallback((card: MuralCard) => setAbertaId(card.id), []);
  const fecharPeca = useCallback(() => setAbertaId(null), []);
  const entrada = dados.entrada;
  // Pedido de troca de lançamento (Parte 3): o quadro só precisa saber QUAIS peças têm pedido pendente (contorno amarelo), QUAIS têm o resultado ainda não confirmado (verde ou vermelho; Task 16C)
  // e se quem olha pode pedir; o `value` é estável (`useMemo` sobre referências estáveis) para não redesenhar as ~300 peças à toa. Só a opção Mover pede, cancela, arrasta e confirma (não monta a área do painel sem ela).
  // Só o BOOLEANO entra nos `useMemo`s: o objeto das bandeiras de `useMuralPermissoes` muda quando as permissões mudam, e a árvore das ~300 peças não pode se redesenhar por isso.
  // Vagas e Duplicar entram igual: só primitivos (booleanos e o texto do aviso) saem do objeto, para o valor do contexto das vagas ficar estável.
  // Os adesivos entram igual (23/dez): a opção Adesivos + a BASE e o aviso de quando só falta a BASE. As fotos de referência e a aparência leem a própria bandeira onde são usadas (`MuralReferenciasDialog`, `MuralPincel`).
  const { mover: podePedir, vagas: podeVagas, duplicar: podeDuplicar, adesivos: podeAdesivos, aviso: { vagas: avisoVagas, adesivos: avisoAdesivos } } = useMuralPermissoes();
  const pedidosPendentes = dados.pedidosPendentes;
  const resultadosTroca = dados.resultadosTroca;
  const resultadosNoQuadro = useMemo(() => resultadosDoQuadro(resultadosTroca), [resultadosTroca]);
  const trocaNoQuadro = useMemo<MuralTroca>(
    () => ({ pendentes: new Set(Object.keys(pedidosPendentes)), resultados: resultadosNoQuadro, podePedir, avisaSemMover: !podePedir }),
    [pedidosPendentes, resultadosNoQuadro, podePedir],
  );
  const destinos = useMemo(() => destinosDeTroca(dados.faixas), [dados.faixas]);
  // Arrastar a peça (Task 15B): o gesto vive no hook do zoom e chama `pecas`, que tem de ser ESTÁVEL (o hook o guarda numa ref e o quadro é `memo`); por isso `pecas` lê o que muda por REFS.
  const destinosRef = useRef(destinos);
  const entradaRef = useRef(entrada);
  const moverRef = useRef(podePedir);
  useEffect(() => { destinosRef.current = destinos; entradaRef.current = entrada; moverRef.current = podePedir; });
  // a peça solta e o bloco onde caiu: abre o Dialog do pedido. Só o id da peça e o destino (a peça vem sempre da leitura de agora, como no painel)
  const [solta, setSolta] = useState<{ cardId: string; destino: DestinoTroca } | null>(null);
  const pecas = useMemo<PecasDoQuadro>(() => ({
    // destino que existe (bloco, painel ou faixa) E que não é onde a peça já está: soltar no mesmo lugar não faz nada (nem moldura azul, nem pedido). Sem a opção Mover nada é destino
    // (a peça já leva `sem_permissao` e nem é pega; esta é a segunda trava).
    destinoValido: (blocoChave, pecaId) => {
      if (!moverRef.current) return false;
      const destino = destinosRef.current.get(blocoChave);
      const card = entradaRef.current?.cards.find((c) => c.id === pecaId);
      return !!destino && !!card && !mesmoLugar(card, destino);
    },
    aoAvisar: (pega) => { toast.info(AVISO_PEGA[pega], { id: pega === "sem_permissao" ? "mural-perm" : "mural-pega" }); }, // id fixo: o aviso repetido não empilha
    aoSoltar: (pecaId, blocoChave) => {
      if (!moverRef.current) return;
      const card = entradaRef.current?.cards.find((c) => c.id === pecaId);
      const destino = destinosRef.current.get(blocoChave);
      if (!card || !destino || mesmoLugar(card, destino)) return;
      setSolta({ cardId: card.id, destino });
    },
  }), []);
  const aberta = useMemo(() => (abertaId && entrada ? entrada.cards.find((c) => c.id === abertaId) ?? null : null), [abertaId, entrada]);
  useEffect(() => { if (abertaId && entrada && !aberta) setAbertaId(null); }, [abertaId, entrada, aberta]);
  const cardSolto = useMemo(() => (solta && entrada ? entrada.cards.find((c) => c.id === solta.cardId) ?? null : null), [solta, entrada]);
  // a peça sumiu da leitura com o Dialog aberto (outra pessoa a moveu, excluiu ou a leitura mudou): fecha, o pedido não teria mais o que pedir
  useEffect(() => { if (solta && entrada && !cardSolto) setSolta(null); }, [solta, entrada, cardSolto]);
  const fecharSolta = useCallback(() => setSolta(null), []);
  // O painel da peça: quem tem a opção Mover ganha a área de troca (com os resultados dentro, um bloco por pedido); quem não a tem não pede, mas vê os RESULTADOS ainda não confirmados e o pedido esperando (um, outro ou os dois),
  // só leitura e sem botões (todos devem saber por que a peça está verde, vermelha ou amarela). Só sem pedido e sem resultado esse rodapé nem existe.
  const resultadosAbertos = aberta ? resultadosTroca[aberta.id] ?? SEM_RESULTADOS_DA_PECA : SEM_RESULTADOS_DA_PECA;
  const pedidoAberto = aberta ? pedidosPendentes[aberta.id] ?? null : null;
  const rodape = !aberta || !entrada ? undefined
    : podePedir ? <MuralTrocaArea card={aberta} pedido={pedidoAberto} resultados={resultadosAbertos} destinos={destinos} lancamentos={entrada.lancamentos} />
    : resultadosAbertos.length > 0 || pedidoAberto ? <MuralTrocaLeitura pedido={pedidoAberto} resultados={resultadosAbertos} lancamentos={entrada.lancamentos} />
    : undefined;

  // Ordem importa: erro e carregamento vêm ANTES do convite. Depois deles `opcoes === null` só quer dizer que a leitura nem foi pedida (loja resolvida e sem loja ativa, ex.: super
  // admin sem loja em visualização): é "loja sem coleção", e não carregamento eterno. `pronto` só com a leitura concluída (`entrada !== null`).
  const lojaSemColecao = (opcoes ?? []).length === 0;
  const estado: EstadoQuadro =
    colecoes.erro || dados.erro || etapas.erro ? "erro"
    : colecoes.carregando ? "carregando"
    : lojaSemColecao ? "convite"
    : dados.carregando || dados.entrada === null || etapas.carregando ? "carregando"   // as linhas de etapa só nascem com a config lida: sem isso o quadro mudaria de altura ao chegar
    : "pronto";

  const tentarDeNovo = () => {
    if (colecoes.erro) colecoes.tentarDeNovo();
    if (dados.erro) dados.tentarDeNovo();
    if (etapas.erro) etapas.tentarDeNovo();
  };

  return (
    <div className="space-y-4">
      <MuralCabecalho
        opcoes={opcoes ?? []}
        selecionadas={chaves}
        onSelecionar={selecionarColecoes}
        mostrarDatas={mostrarDatas}
        onMostrarDatas={setMostrarDatas}
        mostrarReprovados={mostrarReprovados}
        onMostrarReprovados={setMostrarReprovados}
      />
      <MuralEtapasContext.Provider value={etapas.etapas}>
        <MuralTrocaContext.Provider value={trocaNoQuadro}>
          {/* as VAGAS (Task 10): o contexto do quadro (quem pode, o aviso e os 3 cliques) e os diálogos, fora da janela com zoom. A de Repetição abre para quem tem Vagas OU Duplicar */}
          <MuralAdesivosHost adesivos={dados.adesivos} podeEditar={podeAdesivos} aviso={avisoAdesivos} mostraTodasAsColecoes={todas}>
            <MuralVagasHost entrada={entrada} podeEditar={podeVagas} podeAbrirRepeticao={podeVagas || podeDuplicar} aviso={avisoVagas}>
              <MuralQuadro estado={estado} faixas={dados.faixas} mostrarDatas={mostrarDatas} chavePref={chaveVista} onAbrirPeca={abrirPeca} pecas={pecas} selecionadaId={aberta?.id ?? null} referencias={dados.referencias} arranjos={dados.arranjos} aparencias={dados.aparencias} onAparenciaSuja={setAparenciaSuja} onTentarDeNovo={tentarDeNovo} />
            </MuralVagasHost>
          </MuralAdesivosHost>
        </MuralTrocaContext.Provider>
      </MuralEtapasContext.Provider>
      {entrada && <MuralPecaSheet card={aberta} entrada={entrada} onFechar={fecharPeca} rodape={rodape} etapas={etapas.etapas} />}
      {/* o pedido vale pela opção Mover, não pela trava de "somente leitura" da PÁGINA (o `Dialog` se desabilita sozinho sob ela) */}
      <ReadOnlyScope value={!podePedir}>
        <MuralTrocaDialog card={cardSolto} destino={solta?.destino ?? null} onFechar={fecharSolta} entrada={entrada ?? undefined} />
      </ReadOnlyScope>
      <UnsavedChangesGuard confirm={confirmaTroca} message="As cores e a letra escolhidas para um título do quadro não foram salvas." />
    </div>
  );
}

/**
 * O que o celular vê no lugar do Mural: só o aviso, centralizado, e o Voltar. O Voltar é um LINK (`<a>`), não um `<button>`: quem só lê a página (o `fieldset disabled` do `RequirePermission`) também precisa conseguir sair.
 * Alvo de toque de 44 px (`h-11`).
 */
function MuralSoNoComputador() {
  return (
    <div data-testid="mural-so-computador" className="flex min-h-[60vh] flex-col items-center justify-center gap-4 px-6 text-center">
      <div className="grid h-12 w-12 place-items-center rounded-full bg-muted text-muted-foreground">
        <Monitor className="h-6 w-6" aria-hidden />
      </div>
      <p role="status" className="max-w-xs font-medium">O Mural só abre no computador ou no tablet.</p>
      <Button asChild variant="outline" className="h-11 px-6">
        <Link to="/criacao">Voltar</Link>
      </Button>
    </div>
  );
}

/** A casca: no celular só o aviso (nenhum hook do Mural roda); do tablet para cima, a página inteira. */
export function MuralPage(props: { aba: AbaMural; onAba: (aba: AbaMural) => void }) {
  const celular = useEhCelular();
  return celular ? <MuralSoNoComputador /> : <MuralPaginaCompleta {...props} />;
}

function MuralPaginaCompleta({ aba, onAba }: { aba: AbaMural; onAba: (aba: AbaMural) => void }) {
  // O número de pedidos esperando no nome da aba (a mesma leitura do "Esperando" da aba: uma consulta só). Sem dado (carregando ou erro) o nome fica sem número: nunca "(0)" no escuro.
  const esperando = useMuralPedidos("pendente").itens?.length ?? 0;
  return (
    <div className="space-y-4">
      <Breadcrumb items={[{ label: "Estilo & Engenharia", to: "/criacao" }, { label: "Mural" }]} />
      <div>
        <h1 className="text-2xl font-semibold">Mural</h1>
        <p className="text-sm text-muted-foreground">A coleção como na parede: peças por lançamento e tecido.</p>
      </div>
      <Tabs value={aba} onValueChange={(v) => onAba(v === "aprovacoes" ? "aprovacoes" : "quadro")}>
        <TabsList>
          <TabsTrigger value="quadro">Quadro</TabsTrigger>
          <TabsTrigger value="aprovacoes">{esperando > 0 ? `Aprovações (${esperando})` : "Aprovações"}</TabsTrigger>
        </TabsList>
        <TabsContent value="quadro">
          <AbaQuadro />
        </TabsContent>
        <TabsContent value="aprovacoes">
          <MuralAprovacoes />
        </TabsContent>
      </Tabs>
    </div>
  );
}

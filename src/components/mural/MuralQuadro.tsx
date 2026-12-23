// Mural — a ÁREA do quadro: decide o que a pessoa vê (convite · carregando · erro · quadro) e, com o quadro pronto, desenha as faixas lado a lado, em fluxo normal (flex),
// dentro de uma JANELA com zoom e arrastar (Task 5). A janela (`alvoRef`, `overflow-clip`) recorta; o quadro dentro dela recebe `transform` (`useVistaQuadro`).
// A janela é também a RAIZ do `IntersectionObserver` das fotos (`MuralRaizContext`): sem isso a margem de 600 px não valeria dentro do recorte.
// ⚠️ "vazio" NUNCA é decidido aqui por `faixas.length === 0` sozinho: o estado `pronto` só existe com a leitura concluída (`entrada !== null`, decidido por quem chama).
// A caixa (janela + barra) tem o modo TELA CHEIA (`useTelaCheia`): mesma árvore, só a classe muda (`fixed inset-0`), para as ~300 peças não serem refeitas. Em tela cheia a legenda vira um cabeçalho FIXO no alto da caixa (Task 12L): a janela fica com o resto da altura.
// Abaixo de 35% de zoom as peças não pedem foto (`MuralFotosLigadasContext`; ver `MuralFoto`).
// A peça aberta no painel lateral ganha `data-selecionada` por um efeito no DOM (a borda azul): passar o id por `ConteudoDoQuadro` redesenharia todas as peças.
// ADESIVOS (Task 12): uma CAMADA irmã das faixas, dentro do quadro que recebe o zoom (`MuralAdesivosCamada`), e a ferramenta "Adesivo" da barra (só para quem tem a opção Adesivos + a BASE, 23/dez; quem tem a opção e não a BASE a vê desligada, com o aviso; quem não a tem nem a vê): com ela ligada, o clique no quadro abre o diálogo do
// adesivo novo no lugar do clique (o hook do zoom entrega o clique; ver `AdesivosDoQuadro`). Os dados e os 3 cliques vêm por `MuralAdesivosContext` (o quadro solto, sem Provider, não tem adesivo). Os retângulos dos painéis e das faixas
// (a âncora de cada adesivo) são medidos só quando o quadro muda (`useRetangulosDoQuadro`), nunca a cada pan/zoom.
// Os adesivos NUNCA se sobrepõem (Task 12R3; `@/lib/mural/sem-sobrepor`, 8 px de folga, o retângulo cheio do DADO de cada adesivo, recolhido ou não, com o tamanho padrão fixo de 176 × 104 quando não há tamanho guardado): colar e soltar vão para
// o lugar livre mais perto do ponto (sem lugar na faixa da coleção: aviso e nada é gravado), e esticar para onde encosta no vizinho (`limitarEstica`). As contas usam as medidas de AGORA (`medirRef`) e a lista de agora (`adesivosRef`), nunca a medida
// de uma nota na tela. O que nasce sem gesto (um painel que cresce e passa uma nota por cima de outra) é resolvido NO DESENHO, sem gravar: `desenhadas` (`posicoesDesenhadas`, em `useMemo` sobre os dados e as medidas: o zoom e o arrasto não a refazem)
// diz onde cada nota é desenhada, e a nota mais antiga fica. Mover, colar e esticar partem dessa posição DESENHADA e os vizinhos são os desenhados.
// FOTOS DE REFERÊNCIA (Task 12B): o mapa "painel › fotos subidas + arranjo" (`escoposDeReferencias`) é montado UMA vez por leitura e vai aos painéis por contexto (`MuralReferenciasContext`: o zoom e o arrasto não os redesenham); clicar na área das fotos de um painel abre a
// janela dele (`MuralReferenciasDialog`), cuja chave (a do painel) mora aqui, num `onAbrir` estável. A janela fica FORA da janela com zoom (um diálogo ali dentro herdaria o `transform`) e some se o painel sumir do quadro.
// SETAS AO VIVO (Task 13L): a seta e o nome de quem mais está no quadro (`MuralCursores`, filho pequeno DENTRO do conteúdo que recebe o zoom, logo depois da camada dos adesivos): ele é o único que chama o hook da presença, para as setas (~8 mudanças por segundo)
// nunca redesenharem o `QuadroComZoom` nem as faixas. Âncora = painel ou faixa (`@/lib/mural/ancora`); nada disso grava no banco.
// APARÊNCIA (Task 12C): as cores e a letra do título de cada faixa e painel chegam por UM `<style data-mural-aparencia>` (`MuralAparenciaEstilo`), irmão do `ConteudoDoQuadro` (que é `memo`): mudar a aparência ou a prévia só troca o texto dele e nunca
// redesenha uma peça. O estado da janela de aparência (`aparenciaAberta`, o alvo; `previa`, o rascunho dela) mora aqui; `onAbrirAparencia` é estável e desce até o pincel de cada título (com a janela aberta ele não troca o alvo). Com a janela aberta a janela
// do quadro leva `data-mural-aparencia-aberta` (o CSS apaga os pincéis). Se o alvo sumir do quadro (subcoleção apagada, filtro mudou) a janela fecha e a prévia é jogada fora.
import { memo, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useIsFetching } from "@tanstack/react-query";
import { Hand, LayoutGrid, Maximize2, Minimize2, Minus, Plus, StickyNote, WifiOff } from "lucide-react";
import { toast } from "sonner";
import { MuralAdesivosCamada } from "@/components/mural/MuralAdesivosCamada";
import { MuralAdesivosContext, podeMexerNoAdesivo } from "@/components/mural/mural-adesivos-contexto";
import { MuralAparenciaDialog } from "@/components/mural/MuralAparenciaDialog";
import { MuralAparenciaEstilo } from "@/components/mural/MuralAparenciaEstilo";
import { MuralLegenda } from "@/components/mural/MuralCabecalho";
import { MuralCursores } from "@/components/mural/MuralCursores";
import { MuralFaixa } from "@/components/mural/MuralFaixa";
import { MuralFotosLigadasContext, MuralRaizContext } from "@/components/mural/MuralFoto";
import type { AlvoDaAparencia } from "@/components/mural/MuralPincel";
import { cardsDoPainel, escopoDasFotos } from "@/components/mural/MuralPainel";
import { referenciasDoPainel } from "@/components/mural/MuralReferencias";
import { MuralReferenciasDialog } from "@/components/mural/MuralReferenciasDialog";
import { MuralReferenciasContext, type MuralReferenciasNoQuadro } from "@/components/mural/mural-referencias-contexto";
import { MuralTrocaContext } from "@/components/mural/mural-troca-contexto";
import { ReadOnlyScope } from "@/components/RequirePermission";
import { EmptyState } from "@/components/shared/EmptyState";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useActiveTenant } from "@/hooks/useActiveTenantId";
import { useTelaCheia } from "@/hooks/useTelaCheia";
import { useRetangulosDoQuadro, type Medidas } from "@/hooks/useRetangulosDoQuadro";
import { useVistaQuadro, type AdesivosDoQuadro, type PecasDoQuadro } from "@/hooks/useVistaQuadro";
import { ancoraParaPonto, chaveDaAncoraDoAdesivo, lugarDoAdesivo, type Ponto } from "@/lib/mural/ancora";
import { escoposDeReferencias } from "@/lib/mural/referencias";
import { FOLGA_ADESIVOS, MEDIDA_ADESIVO_NOVO, acharLugarDoAdesivo, caixasDosAdesivos, limitarTamanhoPelosVizinhos, medidaDoAdesivo, posicoesDesenhadas } from "@/lib/mural/sem-sobrepor";
import type { AparenciaDoAlvo } from "@/lib/mural/aparencia";
import type { FaixaMural, MuralAparencia, MuralArranjoReferencias, MuralCard, MuralReferencia, ValoresAparencia } from "@/lib/mural/tipos";
import { fotosLigadasNoZoom } from "@/lib/mural/vista";
import { cn } from "@/lib/utils";

export type EstadoQuadro = "convite" | "carregando" | "erro" | "pronto";

export type MuralQuadroProps = {
  estado: EstadoQuadro;
  faixas: readonly FaixaMural[];
  mostrarDatas: boolean;
  /** Chave da vista guardada (zoom e posição) por pessoa: `chaveDaVista(chaves das coleções)`. Trocou a seleção de coleções = outra vista. */
  chavePref: string;
  onAbrirPeca?: (card: MuralCard) => void;
  /**
   * Arrastar a peça para outro lançamento (Task 15B). OBJETO ESTÁVEL (`useMemo`): o hook o guarda numa ref. Sem ele o quadro não deixa arrastar peça (só o fundo move o quadro) e a
   * dica do botão Mover não fala da peça — é o caso de quem só vê o Planejamento.
   */
  pecas?: PecasDoQuadro;
  /** O id da peça aberta no painel lateral (ganha a borda azul); `null` = nenhuma. */
  selecionadaId?: string | null;
  /**
   * As fotos de referência SUBIDAS no Mural e o arranjo (ordem, escondidas, `rev`) de cada painel (Task 12B; `useMuralDados`). Sem elas o quadro mostra só as fotos dos cards, na ordem dos cards. O quadro monta o mapa por painel uma vez por leitura:
   * passe listas com a MESMA referência enquanto a leitura não muda.
   */
  referencias?: readonly MuralReferencia[];
  arranjos?: readonly MuralArranjoReferencias[];
  /**
   * A aparência (cores e letra do título) das faixas e dos painéis (Task 12C; `useMuralDados`). Sem ela o quadro fica como sempre foi. Passe a MESMA lista enquanto a leitura não muda: ela só refaz o `<style>` do quadro, nunca as peças.
   */
  aparencias?: readonly MuralAparencia[];
  /**
   * A janela de aparência está aberta com mudança não salva? Trocar o filtro de coleção remonta o quadro (`key={chavePref}`) e a janela some junto: quem guarda o filtro (a página) precisa saber (`MuralAparenciaDialog` › `onSuja`).
   * Passe uma função ESTÁVEL (o quadro é `memo`).
   */
  onAparenciaSuja?: (suja: boolean) => void;
  onTentarDeNovo: () => void;
};

/**
 * "Tentar de novo" do estado de erro. Fica num componente PRÓPRIO porque `useIsFetching` assina o cache inteiro: qualquer leitura do Mural em andamento (as opções
 * e o quadro compartilham o token `mural-dados`, e o Realtime refaz a leitura quando outra pessoa salva) re-renderiza quem o chama. Aqui só re-renderiza o botão.
 */
function BotaoTentarDeNovo({ onTentarDeNovo }: { onTentarDeNovo: () => void }) {
  const loja = useActiveTenant();
  // "Tentando…": qualquer leitura do Mural em andamento ou a loja sendo relida
  const tentando = useIsFetching({ queryKey: ["mural-dados"] }) > 0 || loja.tentando;
  return (
    <Button type="button" onClick={onTentarDeNovo} disabled={tentando}>
      {tentando ? "Tentando…" : "Tentar de novo"}
    </Button>
  );
}

type ConteudoProps = { faixas: readonly FaixaMural[]; mostrarDatas: boolean; onAbrirPeca?: (card: MuralCard) => void };

/** As faixas. `memo`: o zoom e o arrasto mudam a vista dezenas de vezes por segundo e NÃO podem re-renderizar as ~300 peças (a vista é só o `transform` do pai). */
const ConteudoDoQuadro = memo(function ConteudoDoQuadro({ faixas, mostrarDatas, onAbrirPeca, onAbrirAparencia }: ConteudoProps & { onAbrirAparencia?: (alvo: AlvoDaAparencia) => void }) {
  return (
    <div className="flex w-max items-start gap-8">
      {faixas.map((f) => <MuralFaixa key={f.chave} faixa={f} mostrarDatas={mostrarDatas} onAbrirPeca={onAbrirPeca} onAbrirAparencia={onAbrirAparencia} />)}
    </div>
  );
});

/**
 * A ferramenta "Adesivo" da barra: só quem tem a opção Adesivos a recebe. `ligada` = o próximo clique no quadro cola um adesivo.
 * `aviso` (a opção sem a BASE): a ferramenta fica à vista mas DESLIGADA (`aria-disabled`, nunca `disabled`: o clique precisa chegar para mostrar o aviso) e `onAlternar` só mostra o aviso. O visual do desligado é o SÓLIDO de token (`bg-muted` + `text-muted-foreground`, sem `pointer-events-none`), nunca `opacity`: `docs/design/ui-padroes.md`.
 */
type FerramentaAdesivo = { ligada: boolean; aviso: string | null; onAlternar: () => void };
type BarraProps = {
  zoom: number; onAproximar: () => void; onAfastar: () => void; onCaber: () => void; telaCheia: boolean; onTelaCheia: () => void; arrastaPeca: boolean;
  adesivo?: FerramentaAdesivo; onMover: () => void;
};

const DICA_MOVER = "Arraste para mover. Pinça ou Ctrl/⌘ + roda para aproximar.";
const DICA_MOVER_COM_PECAS = "Arraste o fundo para mover. Arraste uma peça até outro lançamento para pedir a troca. Pinça ou Ctrl/⌘ + roda para aproximar.";
/** Quem NÃO tem a opção Mover: arrastar uma peça só avisa (não move a peça nem o quadro); o fundo move o quadro. Nada de "pedir a troca". */
const DICA_MOVER_SO_FUNDO = "Arraste o fundo para mover. Pinça ou Ctrl/⌘ + roda para aproximar.";

/** A barra do quadro (desenho § 5.7; mockup aprovado): Mover (a única ferramenta desta parte, sempre marcada), "+", o zoom em %, "−", "Tudo" e "Tela cheia". Fica FORA da janela que arrasta. */
function BarraDoQuadro({ zoom, onAproximar, onAfastar, onCaber, telaCheia, onTelaCheia, arrastaPeca, adesivo, onMover }: BarraProps) {
  // `avisaSemMover` (o `MuralPage` o liga quando falta a opção Mover): a peça avisa em vez de arrastar, então a dica não promete o pedido de troca. Lido AQUI (e não no quadro `memo`) para só a barra se redesenhar.
  const { avisaSemMover } = useContext(MuralTrocaContext);
  const dicaMover = !arrastaPeca ? DICA_MOVER : avisaSemMover ? DICA_MOVER_SO_FUNDO : DICA_MOVER_COM_PECAS;
  const botao = "h-11 w-11";
  const rotuloTela = telaCheia ? "Sair da tela cheia" : "Tela cheia";
  const IconeTela = telaCheia ? Minimize2 : Maximize2;
  return (
    <div role="toolbar" aria-label="Ferramentas do quadro" className="absolute left-3 top-3 z-10 flex flex-col items-center gap-1 rounded-xl border bg-card p-1.5 text-card-foreground shadow-md">
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-pressed={!adesivo?.ligada}
        aria-label="Mover o quadro"
        title={dicaMover}
        onClick={onMover}
        className={cn(botao, !adesivo?.ligada && "bg-accent text-accent-foreground")}
      >
        <Hand aria-hidden />
      </Button>
      {adesivo && (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-pressed={adesivo.ligada}
          aria-disabled={adesivo.aviso ? true : undefined}
          aria-label="Adesivo: clique no quadro para colar"
          title={adesivo.aviso ? `Adesivo — ${adesivo.aviso}` : "Adesivo: ligue e clique no quadro para colar uma anotação"}
          onClick={adesivo.onAlternar}
          className={cn(botao, adesivo.ligada && "bg-accent text-accent-foreground", "aria-disabled:cursor-not-allowed aria-disabled:border-transparent aria-disabled:bg-muted aria-disabled:text-muted-foreground aria-disabled:shadow-none aria-disabled:hover:bg-muted aria-disabled:hover:text-muted-foreground")}
        >
          <StickyNote aria-hidden />
        </Button>
      )}
      <div className="my-0.5 h-px w-8 bg-border" aria-hidden />
      <Button type="button" variant="ghost" size="icon" aria-label="Aproximar" title="Aproximar" onClick={onAproximar} className={botao}>
        <Plus aria-hidden />
      </Button>
      <span data-testid="mural-zoom-pct" title="Zoom atual" className="text-[11px] tabular-nums text-muted-foreground">{Math.round(zoom * 100)}%</span>
      <Button type="button" variant="ghost" size="icon" aria-label="Afastar" title="Afastar" onClick={onAfastar} className={botao}>
        <Minus aria-hidden />
      </Button>
      <Button type="button" variant="ghost" aria-label="Ver o quadro inteiro" title="Ver o quadro inteiro" onClick={onCaber} className={cn(botao, "px-0 text-[11px]")}>
        Tudo
      </Button>
      <div className="my-0.5 h-px w-8 bg-border" aria-hidden />
      <Button type="button" variant="ghost" size="icon" aria-label={rotuloTela} aria-pressed={telaCheia} title={rotuloTela} onClick={onTelaCheia} className={botao}>
        <IconeTela aria-hidden />
      </Button>
    </div>
  );
}

/**
 * Põe `data-selecionada="true"` no botão da peça aberta e tira ao fechar/trocar (a classe `data-[selecionada=true]:border-primary` da peça pinta a borda). É DOM direto, sem estado:
 * o quadro é `memo` e abrir/fechar o painel não pode redesenhar as ~300 peças. Depende de `faixas` porque uma releitura (outra pessoa salva) pode refazer o botão da peça
 * aberta (mudou de lançamento): o botão novo precisa da marca de novo, com o painel ainda aberto.
 */
function useMarcarPecaAberta(janela: { current: HTMLElement | null }, selecionadaId: string | null | undefined, faixas: readonly FaixaMural[]) {
  useEffect(() => {
    if (!selecionadaId || !janela.current) return;
    const peca = Array.from(janela.current.querySelectorAll<HTMLElement>("button[data-mural-peca]")).find((b) => b.getAttribute("data-mural-peca") === selecionadaId);
    if (!peca) return;
    peca.setAttribute("data-selecionada", "true");
    return () => peca.removeAttribute("data-selecionada");
  }, [janela, selecionadaId, faixas]);
}

/** Antes da primeira conta (e para o gesto de um quadro sem adesivos): ninguém é desenhado em lugar nenhum. */
const SEM_POSICOES: ReadonlyMap<string, Ponto> = new Map();

/** O que o toast diz quando não dá para colar (ou mover) o adesivo ali. */
const MOTIVO_COLAR = {
  fora: "Cole o adesivo sobre uma coleção do quadro.",
  sem_cadastro: "Esta coleção não está cadastrada: não dá para colar adesivo nela.",
  sem_espaco: "Não há espaço livre para o adesivo aqui.",
} as const;

/** As MESMAS listas vazias de antes de a leitura trazer as fotos (o mapa dos painéis depende da referência). */
const SEM_REFERENCIAS: readonly MuralReferencia[] = [];
const SEM_ARRANJOS: readonly MuralArranjoReferencias[] = [];
const SEM_DOCARD: ReturnType<typeof referenciasDoPainel> = [];
/** A MESMA lista vazia de antes de a leitura trazer a aparência. */
const SEM_APARENCIAS: readonly MuralAparencia[] = [];

/** O nome atual do alvo da janela de aparência no quadro de AGORA, ou `null` se ele não está mais lá (a faixa/painel sumiu, ou o painel virou "subcoleção não cadastrada", que não tem onde gravar). */
function nomeDoAlvoNoQuadro(faixas: readonly FaixaMural[], a: AlvoDaAparencia): string | null {
  for (const f of faixas) {
    if (f.colecaoId !== a.colecaoId) continue;
    if (a.alvo === "faixa") return f.nome;
    const p = f.paineis.find((x) => x.tipo !== "nao_cadastrada" && x.subcolecaoId === a.subcolecaoId);
    if (p) return p.nome;
  }
  return null;
}

/** O quadro pronto, com zoom e arrastar. Componente próprio (e com `key={chavePref}` em quem o usa) para o hook só existir com a janela montada e a vista recomeçar ao trocar de coleção. */
function QuadroComZoom({ faixas, mostrarDatas, onAbrirPeca, chavePref, selecionadaId, pecas, referencias, arranjos, aparencias, onAparenciaSuja }: ConteudoProps & { chavePref: string; selecionadaId?: string | null; pecas?: PecasDoQuadro; referencias?: readonly MuralReferencia[]; arranjos?: readonly MuralArranjoReferencias[]; aparencias?: readonly MuralAparencia[]; onAparenciaSuja?: (suja: boolean) => void }) {
  const adesivos = useContext(MuralAdesivosContext);
  // A aparência: o alvo da janela aberta (um por vez; clicar em outro pincel com ela aberta não troca o alvo nem joga fora o rascunho) e a PRÉVIA (o rascunho dela), que o `<style>` aplica por cima da gravada. Fechar tira as duas.
  const listaDeAparencias = aparencias ?? SEM_APARENCIAS;
  const [aparenciaAberta, setAparenciaAberta] = useState<AlvoDaAparencia | null>(null);
  const [previa, setPrevia] = useState<ValoresAparencia | null>(null);
  const abrirAparencia = useCallback((alvo: AlvoDaAparencia) => setAparenciaAberta((atual) => atual ?? alvo), []);
  const fecharAparencia = useCallback(() => { setAparenciaAberta(null); setPrevia(null); }, []);
  // o alvo da janela vem SEMPRE do quadro de agora; se ele sumir, a janela fecha e a prévia vai embora (o painel que voltar depois não herda uma prévia velha)
  const tituloDaAparencia = useMemo(() => (aparenciaAberta ? nomeDoAlvoNoQuadro(faixas, aparenciaAberta) : null), [aparenciaAberta, faixas]);
  useEffect(() => { if (aparenciaAberta && tituloDaAparencia === null) fecharAparencia(); }, [aparenciaAberta, tituloDaAparencia, fecharAparencia]);
  const aparenciaDaJanela = aparenciaAberta && tituloDaAparencia !== null ? aparenciaAberta : null;
  const salvaDaJanela = useMemo(
    () => (aparenciaDaJanela ? listaDeAparencias.find((a) => a.alvo === aparenciaDaJanela.alvo && a.colecaoId === aparenciaDaJanela.colecaoId && a.subcolecaoId === aparenciaDaJanela.subcolecaoId) ?? null : null),
    [aparenciaDaJanela, listaDeAparencias],
  );
  const previaDoAlvo = useMemo<AparenciaDoAlvo | null>(
    () => (aparenciaDaJanela && previa ? { ...previa, alvo: aparenciaDaJanela.alvo, colecaoId: aparenciaDaJanela.colecaoId, subcolecaoId: aparenciaDaJanela.subcolecaoId } : null),
    [aparenciaDaJanela, previa],
  );
  // As fotos de referência: o mapa por painel (uma vez por leitura) e a chave do painel cuja janela está aberta. `abrirReferencias` é ESTÁVEL: o contexto só muda quando a leitura das fotos muda.
  const escopos = useMemo(() => escoposDeReferencias(referencias ?? SEM_REFERENCIAS, arranjos ?? SEM_ARRANJOS), [referencias, arranjos]);
  const [painelAberto, setPainelAberto] = useState<string | null>(null);
  const abrirReferencias = useCallback((chave: string) => setPainelAberto(chave), []);
  const fecharReferencias = useCallback(() => setPainelAberto(null), []);
  const referenciasNoQuadro = useMemo<MuralReferenciasNoQuadro>(() => ({ porEscopo: escopos, onAbrir: abrirReferencias }), [escopos, abrirReferencias]);
  // o painel da janela vem SEMPRE da leitura de agora; se ele sumir (outra pessoa apagou a subcoleção, o filtro mudou), a janela some
  const painelDasFotos = useMemo(() => {
    if (!painelAberto) return null;
    for (const faixa of faixas) {
      const painel = faixa.paineis.find((p) => p.chave === painelAberto);
      if (painel) return { faixa, painel };
    }
    return null;
  }, [painelAberto, faixas]);
  useEffect(() => { if (painelAberto && !painelDasFotos) setPainelAberto(null); }, [painelAberto, painelDasFotos]);
  const doCardDaJanela = useMemo(() => (painelDasFotos ? referenciasDoPainel(cardsDoPainel(painelDasFotos.painel)) : SEM_DOCARD), [painelDasFotos]);
  const chaveEscopoDaJanela = painelDasFotos ? escopoDasFotos(painelDasFotos.painel, painelDasFotos.faixa.colecaoId) : null;
  const escopoDaJanela = chaveEscopoDaJanela ? escopos.get(chaveEscopoDaJanela) : undefined;
  const [ferramenta, setFerramenta] = useState<"mover" | "adesivo">("mover");
  // O que o gesto precisa saber de agora (o hook guarda `doQuadro` numa ref e nunca refaz os ouvintes por ele): por REFS, para o objeto ser estável.
  const ferramentaRef = useRef(ferramenta);
  const adesivosRef = useRef(adesivos);
  const faixasRef = useRef(faixas);
  const desenhadasRef = useRef<ReadonlyMap<string, Ponto>>(SEM_POSICOES);
  const medirRef = useRef<() => Medidas>(() => ({ paineis: [], faixas: [] }));
  const doQuadro = useMemo<AdesivosDoQuadro>(() => ({
    colando: () => ferramentaRef.current === "adesivo" && adesivosRef.current.podeEditar,
    aoColar: (p) => {
      const m = medirRef.current();
      // o adesivo novo nasce no lugar livre mais perto do clique (Task 12R3: os adesivos não se sobrepõem), com o tamanho padrão que a nota nova desenha: o lugar que se confere aqui é o que se grava, sem reconferir ao Salvar
      const r = acharLugarDoAdesivo(p, MEDIDA_ADESIVO_NOVO, adesivosRef.current.lista, m, faixasRef.current, null, desenhadasRef.current);
      if ("motivo" in r) {
        toast.info(MOTIVO_COLAR[r.motivo], { id: "mural-adesivo-aviso" });
        return;
      }
      setFerramenta("mover");
      adesivosRef.current.aoNovo(r.lugar);
    },
    aoSoltar: (id, p) => {
      const a = adesivosRef.current.lista.find((x) => x.id === id);
      if (!a || !podeMexerNoAdesivo(adesivosRef.current, a)) return;
      const m = medirRef.current();
      const pedido = lugarDoAdesivo(p, m.paineis, m.faixas, faixasRef.current);
      if ("motivo" in pedido) {
        // fora de qualquer faixa: o adesivo volta (não grava); coleção só em texto: avisa
        if (pedido.motivo === "sem_cadastro") toast.info(MOTIVO_COLAR.sem_cadastro, { id: "mural-adesivo-aviso" });
        return;
      }
      // o servidor só muda o adesivo DENTRO da coleção dele (subcoleção ↔ faixa): outra coleção seria recusada, então nem pede
      if (pedido.lugar.colecaoId !== a.colecaoId) {
        toast.info("O adesivo fica na coleção em que foi colado: arraste-o só dentro dela.", { id: "mural-adesivo-aviso" });
        return;
      }
      const mesmoQue = (l: { subcolecaoId: string | null; x: number; y: number }) => l.subcolecaoId === a.subcolecaoId && Math.abs(l.x - a.x) < 1 && Math.abs(l.y - a.y) < 1;
      // soltar onde ele já está (onde é DESENHADO agora) não grava nem desloca: um adesivo que já estava sobreposto (criado antes da regra) fica como está até alguém o mover de verdade
      const desenhada = desenhadasRef.current.get(a.id);
      if (desenhada ? Math.abs(p.x - desenhada.x) < 1 && Math.abs(p.y - desenhada.y) < 1 : mesmoQue(pedido.lugar)) return;
      // Os adesivos não se sobrepõem (Task 12R3): se o lugar pedido pega outro adesivo (do jeito que está desenhado), vai para o lugar livre mais perto, na faixa da mesma coleção; sem lugar, fica onde estava e avisa
      const r = acharLugarDoAdesivo(p, medidaDoAdesivo(a), adesivosRef.current.lista, m, faixasRef.current, a.id, desenhadasRef.current);
      if ("motivo" in r) {
        toast.info(MOTIVO_COLAR.sem_espaco, { id: "mural-adesivo-aviso" });
        return;
      }
      if (!mesmoQue(r.lugar)) adesivosRef.current.aoMover(a, r.lugar);
    },
    // soltou a alça de tamanho (Task 12R): o adesivo de agora (o `rev` que o cache já tem), só se a pessoa ainda pode mexer nele
    aoEsticar: (id, tamanho) => {
      const a = adesivosRef.current.lista.find((x) => x.id === id);
      if (!a || !podeMexerNoAdesivo(adesivosRef.current, a)) return false;
      return adesivosRef.current.aoRedimensionar(a, tamanho);
    },
    // ao pegar a alça (Task 12R3): o canto do adesivo (onde ele é DESENHADO) e os vizinhos (também os desenhados) são resolvidos UMA vez (o quadro fica parado durante o gesto); o corte vale a cada passo e ao soltar.
    // Vizinho que já encostava na partida (dado antigo) não limita e esticar nunca encolhe (`inicial`)
    limitarEstica: (id) => {
      const a = adesivosRef.current.lista.find((x) => x.id === id);
      if (!a) return undefined;
      const m = medirRef.current();
      const todos = [...m.paineis, ...m.faixas];
      const canto = desenhadasRef.current.get(id) ?? ancoraParaPonto({ chave: chaveDaAncoraDoAdesivo(a), dx: a.x, dy: a.y }, todos);
      if (!canto) return undefined;
      const vizinhos = caixasDosAdesivos(adesivosRef.current.lista, todos, id, desenhadasRef.current);
      const { w, h } = medidaDoAdesivo(a);
      return (pedido) => limitarTamanhoPelosVizinhos(canto, pedido, vizinhos, FOLGA_ADESIVOS, { largura: w, altura: h });
    },
  }), []);
  const { vista, alvoRef, conteudoRef, sombraRef, aproximar, afastar, caber, arrastando, vistaAtual } = useVistaQuadro(chavePref, pecas, doQuadro);
  const { retangulos, medir } = useRetangulosDoQuadro(alvoRef, conteudoRef, vistaAtual, faixas, adesivos.lista.length > 0);
  // Onde cada nota é DESENHADA: o canto da âncora, e as mais novas que bateriam numa mais antiga vão para o lugar livre mais perto (sem gravar nada). Só os dados e as medidas a refazem; o zoom e o arrasto da vista não
  const desenhadas = useMemo(() => posicoesDesenhadas(adesivos.lista, retangulos, faixas), [adesivos.lista, retangulos, faixas]);
  useEffect(() => { ferramentaRef.current = ferramenta; adesivosRef.current = adesivos; faixasRef.current = faixas; desenhadasRef.current = desenhadas; });
  useEffect(() => { medirRef.current = medir; }, [medir]);
  // a ferramenta só vale com a opção Adesivos + a BASE: se a pessoa a perde com ela ligada (a permissão muda ao vivo), o quadro deixa de colar e a mira some
  const colando = ferramenta === "adesivo" && adesivos.podeEditar;
  const avisoDoAdesivo = adesivos.aviso;
  const ferramentaAdesivo: FerramentaAdesivo | undefined = adesivos.podeEditar
    ? { ligada: colando, aviso: null, onAlternar: () => setFerramenta((f) => (f === "adesivo" ? "mover" : "adesivo")) }
    : avisoDoAdesivo ? { ligada: false, aviso: avisoDoAdesivo, onAlternar: () => { toast.info(avisoDoAdesivo, { id: "mural-perm" }); } } : undefined;
  const { cheia, alternar: alternarTelaCheia } = useTelaCheia();
  // a janela em ESTADO (não só em ref): as fotos só começam a observar depois que ela existe (`MuralRaizContext` = `null` espera)
  const [raiz, setRaiz] = useState<HTMLDivElement | null>(null);
  useLayoutEffect(() => { setRaiz(alvoRef.current); }, [alvoRef]);
  useMarcarPecaAberta(alvoRef, selecionadaId, faixas);
  // Fotos só a partir de 35% de zoom. É um BOOLEANO: o contexto só muda ao cruzar o limiar (as fotos redesenham uma vez), não a cada passo de zoom nem a cada arrasto.
  const fotosLigadas = fotosLigadasNoZoom(vista.zoom);

  // Tela cheia: `fixed inset-0` acima do topo (z-30) e do menu, e abaixo do painel da peça e dos avisos (Sheet/AlertDialog = z-50, portais no `body`). A vista (zoom e posição) fica como está.
  // A LEGENDA vira um cabeçalho FIXO no alto da caixa (Task 12L): a MESMA `MuralLegenda` da página (que a tela cheia cobre), numa faixa de largura inteira ANTES da área do quadro. Ela é irmã da janela que recebe os gestos (`alvoRef`), fora dela e do conteúdo com zoom:
  // não rola, não se aproxima nem se afasta, não começa arrasto do quadro nem cola adesivo (todos os ouvintes do hook estão na janela). Só existe com a tela cheia ligada; fora dela quem mostra a legenda é o cabeçalho da página, então nunca aparece duas vezes.
  // A ÁREA (`data-mural-area`) é o pai da janela, da sombra, da barra e do aviso do adesivo: ela existe nos dois modos (a árvore não muda, as peças não são refeitas) e em tela cheia ocupa o que sobra da altura (`flex-1`). Assim a janela, e portanto "Tudo" e o centro do zoom (que medem a janela),
  // já usam a altura ÚTIL, sem a faixa, e a sombra da peça arrastada e a barra continuam presas ao canto da janela (as coordenadas do clone partem dele).
  return (
    <div data-mural-caixa data-tela-cheia={cheia ? "true" : "false"} className={cheia ? "fixed inset-0 z-40 flex flex-col bg-background" : "relative"}>
      {cheia && <MuralLegenda data-mural-legenda-fixa="" className="shrink-0 touch-none select-none rounded-none border-x-0 border-t-0 px-4" />}
      <div data-mural-area className={cheia ? "relative min-h-0 flex-1" : "relative"}>
        <div
          ref={alvoRef}
          role="region"
          aria-label="Quadro do Mural"
          data-testid="mural-quadro"
          data-mural-aparencia-aberta={aparenciaDaJanela ? "" : undefined}
          className={cn(
            "relative touch-none select-none overflow-clip bg-muted/30 [-webkit-touch-callout:none]",
            cheia ? "h-full" : "h-[75vh] min-h-[24rem] rounded-lg border",
            colando ? "cursor-crosshair" : arrastando ? "cursor-grabbing" : "cursor-grab",
          )}
        >
          <MuralRaizContext.Provider value={raiz}>
            <MuralFotosLigadasContext.Provider value={fotosLigadas}>
              <div ref={conteudoRef} data-testid="mural-conteudo" className="absolute left-0 top-0 w-max p-4">
                <MuralReferenciasContext.Provider value={referenciasNoQuadro}>
                  <ConteudoDoQuadro faixas={faixas} mostrarDatas={mostrarDatas} onAbrirPeca={onAbrirPeca} onAbrirAparencia={abrirAparencia} />
                </MuralReferenciasContext.Provider>
                {/* a aparência de cada faixa e painel: UM `<style>`, irmão do conteúdo com `memo` (nenhuma peça se redesenha quando ele muda) */}
                <MuralAparenciaEstilo aparencias={listaDeAparencias} previa={previaDoAlvo} />
                <MuralAdesivosCamada
                  adesivos={adesivos.lista}
                  retangulos={retangulos}
                  posicoes={desenhadas}
                  podeEditar={adesivos.podeEditar}
                  usuarioId={adesivos.usuarioId}
                  ehAdmin={adesivos.ehAdmin}
                  onAbrir={adesivos.aoAbrir}
                  recolhidos={adesivos.recolhidos}
                  onRecolher={adesivos.aoRecolher}
                />
                {/* as setas ao vivo de quem mais está no quadro: UM filho pequeno (ele chama o hook da presença; as setas mexem ~8 vezes por segundo e NÃO podem redesenhar o `QuadroComZoom`) */}
                <MuralCursores alvoRef={alvoRef} conteudoRef={conteudoRef} vistaAtual={vistaAtual} faixas={faixas} zoom={vista.zoom} />
              </div>
            </MuralFotosLigadasContext.Provider>
          </MuralRaizContext.Provider>
        </div>
        {/* a sombra da peça arrastada (o hook põe o clone aqui): irmã da janela e FORA do quadro que recebe o zoom, vazia e sem ponteiro. A camada tem o tamanho da área da janela e RECORTA (`overflow-clip`, não rola):
            a sombra da peça arrastada para a borda não sai da janela nem aumenta a área de rolagem da página (as coordenadas do clone partem do canto da janela, o mesmo da camada). */}
        <div
          ref={sombraRef}
          data-testid="mural-sombra"
          aria-hidden="true"
          className={cn("pointer-events-none absolute inset-0 z-20 overflow-clip", !cheia && "rounded-lg")}
        />
        {colando && (
          <p role="status" className="pointer-events-none absolute left-1/2 top-3 z-10 -translate-x-1/2 rounded-full border bg-card px-3 py-1 text-xs text-card-foreground shadow-md">
            Clique no quadro para colar o adesivo
          </p>
        )}
        <BarraDoQuadro
          adesivo={ferramentaAdesivo}
          onMover={() => setFerramenta("mover")}
          arrastaPeca={pecas !== undefined} zoom={vista.zoom} onAproximar={aproximar} onAfastar={afastar} onCaber={caber} telaCheia={cheia} onTelaCheia={alternarTelaCheia} />
      </div>
      {/* a janela das fotos do painel: irmã da janela com zoom (e fora do quadro que recebe o `transform`); só existe aberta, então cada abertura nasce com o estado de agora */}
      {painelDasFotos && (
        <MuralReferenciasDialog
          key={painelDasFotos.painel.chave}
          titulo={`Fotos de referência — ${painelDasFotos.painel.nome}`}
          colecaoId={painelDasFotos.faixa.colecaoId}
          subcolecaoId={painelDasFotos.painel.subcolecaoId}
          editavel={chaveEscopoDaJanela !== null}
          doCard={doCardDaJanela}
          doMural={escopoDaJanela?.doMural ?? SEM_REFERENCIAS}
          arranjo={escopoDaJanela?.arranjo ?? null}
          onFechar={fecharReferencias}
        />
      )}
      {/* a janela de aparência: irmã da janela com zoom (fora do quadro que recebe o `transform`), sem película; só existe aberta, então cada abertura nasce com a aparência de agora. Só abre pelo pincel, que só vale com a opção Aparência + a BASE:
          fora da trava de "somente leitura" da PÁGINA (que o `Dialog` herdaria e desligaria por cima da opção) */}
      {aparenciaDaJanela && tituloDaAparencia !== null && (
        <ReadOnlyScope value={false}>
          <MuralAparenciaDialog
            key={`${aparenciaDaJanela.alvo}:${aparenciaDaJanela.colecaoId}:${aparenciaDaJanela.subcolecaoId ?? ""}`}
            alvo={aparenciaDaJanela.alvo}
            colecaoId={aparenciaDaJanela.colecaoId}
            subcolecaoId={aparenciaDaJanela.subcolecaoId}
            titulo={tituloDaAparencia}
            salva={salvaDaJanela}
            onPrevia={setPrevia}
            onFechar={fecharAparencia}
            onSuja={onAparenciaSuja}
          />
        </ReadOnlyScope>
      )}
    </div>
  );
}

export function MuralQuadro({ estado, faixas, mostrarDatas, chavePref, onAbrirPeca, pecas, selecionadaId, referencias, arranjos, aparencias, onAparenciaSuja, onTentarDeNovo }: MuralQuadroProps) {
  if (estado === "convite") {
    // "convite" = a loja não tem coleção nenhuma (com o filtro vazio o quadro mostra TODAS; ele nunca pede para escolher)
    return (
      <EmptyState
        icon={LayoutGrid}
        title="Nenhuma coleção cadastrada."
        description="Cadastre uma coleção para ver o quadro do Mural."
        className="min-h-[40vh]"
      />
    );
  }
  if (estado === "carregando") {
    return (
      <div role="status" aria-busy="true" className="space-y-3">
        <p className="text-sm text-muted-foreground">Carregando o quadro…</p>
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }
  if (estado === "erro") {
    return (
      <div role="alert" className="flex min-h-[40vh] flex-col items-center justify-center gap-3">
        <EmptyState
          icon={WifiOff}
          title="Não foi possível carregar o quadro"
          description="Tente de novo. Se continuar, verifique a conexão ou entre outra vez."
          className="max-w-lg"
        />
        <BotaoTentarDeNovo onTentarDeNovo={onTentarDeNovo} />
      </div>
    );
  }
  if (faixas.length === 0) {
    return <EmptyState icon={LayoutGrid} title="Nada para mostrar" description="As coleções escolhidas não têm subcoleção nem peça." className="min-h-[40vh]" />;
  }
  return <QuadroComZoom key={chavePref} faixas={faixas} mostrarDatas={mostrarDatas} onAbrirPeca={onAbrirPeca} chavePref={chavePref} selecionadaId={selecionadaId} pecas={pecas} referencias={referencias} arranjos={arranjos} aparencias={aparencias} onAparenciaSuja={onAparenciaSuja} />;
}

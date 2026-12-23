// Mural — o PAINEL LATERAL da peça (desenho § 5.3; mockup "Detalhe da peça"): abre ao clicar numa peça do quadro. Só LEITURA: foto maior com a fonte, REF · nome · versão · origem,
// Tecido 1 (só peça interna: comprado não tem) e lançamento, as 4 datas (desenho técnico, aprovação, piloto 1, lacre) e "Abrir card no Planejamento" (pergunta antes de sair do Mural).
// Quem só VÊ o Mural também abre este painel e navega (`SheetContentNavegavel`: o fieldset do Sheet fica livre; ver `ui-edicao.md`, "Somente leitura que NAVEGA"):
//   · "Abrir card no Planejamento" é `BotaoLeitura` (role=button): um `<button>` morreria sob a trava de leitura, e abrir o card só NAVEGA (a tela de destino trava a escrita). Quem NÃO vê o Planejamento de Produto
//     (`abrirFicha` de `useMuralPermissoes`) vê a peça, mas o botão fica DESLIGADO (`desabilitado`, aria-disabled) com o aviso `AVISO_ABRIR_FICHA` logo abaixo: a rota de destino lhe daria "acesso negado";
//   · o aviso de sair vai dentro de `ReadOnlyScope value={false}`: o `AlertDialogAction` se desabilita sozinho no modo leitura, e o leitor ficaria sem o "Abrir";
//   · `rodape` (a troca de lançamento) vai dentro de um `fieldset disabled={somenteLeitura}`: com o fieldset do Sheet livre, controle novo nasceria VIVO para o leitor. `somenteLeitura` é `!mover` (a opção "Mover card para
//     outro lançamento"), não a trava de "somente leitura" da PÁGINA: Ver ou Editar do Mural, sozinhos, não destravam o rodapé, e quem tem a opção sem editar a página (ou o Planejamento) o usa.
// Etapa (Task 16E, rodada 1): "Etapa no Desenvolvimento: <nome inteiro>" e, com o módulo Etapas PL ligado e a peça com etapa, "Etapa PL: <nome inteiro>". A peça de 80 px corta o nome em 2 linhas e no toque não há `title`:
//   o painel é onde o nome inteiro se lê. A config da loja chega por prop (`etapas`; o painel fica FORA do Provider do quadro); sem ela (ainda não lida) as 2 linhas não aparecem.
// A foto é SEMPRE a da hierarquia (`useFotoUrl` ← `fotoPrincipal`); este arquivo nunca escolhe foto, só mostra de onde ela veio.
import { useId, useRef, useState, type ReactNode } from "react";
import { useNavigate } from "@tanstack/react-router";
import { ExternalLink, ImageOff } from "lucide-react";
import { ReadOnlyScope } from "@/components/RequirePermission";
import { ConfirmarAcaoDialog, type PedidoConfirmacao } from "@/components/shared/ConfirmarAcaoDialog";
import { BotaoLeitura, SheetContentNavegavel } from "@/components/shared/leitura-navegavel";
import { Sheet, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useFotoUrl } from "@/hooks/useFotoUrl";
import { useMuralPermissoes } from "@/hooks/useMuralPermissoes";
import { MURAL_TAG } from "@/lib/chart-colors";
import { nomeLancamento } from "@/lib/lancamentos-opcoes";
import { etapaDev, etapaPl, type EtapasDoQuadro } from "@/lib/mural/etapas";
import { dataBrLocal, dataBrTexto, rotuloDaFonteFoto } from "@/lib/mural/formatar";
import type { EntradaMural, MuralCard, OrigemMural } from "@/lib/mural/tipos";

export type MuralPecaSheetProps = {
  /** A peça aberta; `null` = painel fechado. */
  card: MuralCard | null;
  /** O que alimentou o quadro (nome do tecido, da coleção e do lançamento). */
  entrada: EntradaMural;
  onFechar: () => void;
  /** Ponto de extensão: a área "Mover para outro lançamento" (Parte 3). Nasce travada para quem não tem a opção Mover. */
  rodape?: ReactNode;
  /** As etapas da loja (nomes das colunas do Desenvolvimento e das Etapas PL) para escrever a etapa da peça INTEIRA; `null`/ausente = config ainda não lida: sem as linhas. */
  etapas?: EtapasDoQuadro | null;
};

const ORIGEM_NOME: Record<OrigemMural, string> = { interno: "Interno", revenda: "Acabado", importado: "Importado" };
const TEXTO_FOTO_ORDEM = "Ordem da foto: modelo › croqui › desenho técnico › referência (a 1ª que existir).";
const ROTULO_ABRIR = "Abrir card no Planejamento";
const SEM_DATA = "—";
const SEM_TECIDO = "—";
const LACRE_SEM_DATA = "Lacrado (sem data)"; // lacre antigo: `lacrado` sem `lacrado_em` (a peça do quadro mostra "Lacrado")

/** "FALL 27 · Fall 1 · Lançamento 1 (18/02/2026)": a data REAL do lançamento vence a prevista (como na peça) e leva o aviso "real". */
function textoDoLancamento(card: MuralCard, entrada: EntradaMural): string {
  const chave = card.colecaoChave;
  const colecao =
    entrada.colecoes.find((c) => c.chave === chave)?.nome ?? (chave.startsWith("txt:") ? chave.slice(4).trim() : "");
  const sub = (card.subcolecao ?? "").trim();
  const semana = (card.semana ?? "").trim();
  const lancamento = semana ? `Lançamento ${nomeLancamento(entrada.lancamentos, semana)}` : "Sem lançamento";
  const real = dataBrTexto(card.dataLancamentoReal);
  const data = real ?? dataBrTexto(card.dataLancamento);
  const partes = [colecao, sub, lancamento].filter(Boolean).join(" · ");
  return data ? `${partes} (${data}${real ? " · real" : ""})` : partes;
}

function FotoDaPeca({ card, alt }: { card: MuralCard; alt: string }) {
  const { url, path } = useFotoUrl(card.fontesFoto);
  const fonte = url ? rotuloDaFonteFoto(path, card.fontesFoto) : null;
  return (
    <div className="relative h-64 w-full shrink-0 overflow-hidden rounded-lg bg-muted">
      {path === null ? (
        <div className="grid h-full w-full place-items-center text-muted-foreground">
          <span className="flex items-center gap-1.5 text-sm"><ImageOff className="h-4 w-4" aria-hidden />Sem foto</span>
        </div>
      ) : (
        url && <img src={url} alt={alt} draggable={false} className="h-full w-full object-contain" />
      )}
      {fonte && <span className="absolute left-2 top-2 rounded bg-background/85 px-1.5 py-0.5 text-[11px] text-muted-foreground">{`foto: ${fonte}`}</span>}
    </div>
  );
}

function ConteudoDaPeca({ card, entrada, rodape, somenteLeitura, etapas }: { card: MuralCard; entrada: EntradaMural; rodape: ReactNode; somenteLeitura: boolean; etapas: EtapasDoQuadro | null }) {
  const navigate = useNavigate();
  const { abrirFicha, aviso } = useMuralPermissoes();
  const idAvisoFicha = useId();
  const [perguntando, setPerguntando] = useState(false);
  const nome = card.ref ? `${card.nome} (REF ${card.ref})` : card.nome;
  // Comprado (PA/PI) não tem Tecido 1: a linha nem aparece (só a peça interna a mostra, com "—" quando falta o tecido)
  const mostrarTecido = card.origem === "interno";
  const tecido = (card.artigoTecido1 && entrada.artigos[card.artigoTecido1]) || SEM_TECIDO;
  const dev = etapas ? etapaDev(card, etapas) : null;
  const pl = etapas ? etapaPl(card, etapas) : null;
  const datas: Array<[string, string]> = [
    ["Desenho técnico", dataBrTexto(card.dataDesenhoTecnico) ?? SEM_DATA],
    ["Aprovação", dataBrTexto(card.dataAprovacao) ?? SEM_DATA],
    ["Piloto 1", dataBrTexto(card.dataPiloto1) ?? SEM_DATA],
    ["Lacre (fechado em)", dataBrLocal(card.lacradoEm) ?? (card.lacrado ? LACRE_SEM_DATA : SEM_DATA)],
  ];
  const pedido: PedidoConfirmacao | null = perguntando
    ? {
        titulo: "Sair do Mural e abrir o card no Planejamento?",
        descricao: "O Mural fecha e o card abre na página do Planejamento de Produto.",
        confirmar: "Abrir o card",
        cancelar: "Cancelar",
        destrutivo: false,
        onConfirmar: () => { void navigate({ to: "/criacao/planejamento", search: { modelo: card.id } }); },
      }
    : null;

  return (
    <>
      <SheetHeader className="pr-8">
        <SheetTitle>Peça</SheetTitle>
        <SheetDescription className="sr-only">Dados da peça no Mural.</SheetDescription>
      </SheetHeader>
      <FotoDaPeca card={card} alt={nome} />
      <p className="text-[11px] text-muted-foreground">{TEXTO_FOTO_ORDEM}</p>
      <p className="text-sm">
        {card.ref ? <b>{card.ref}</b> : <span className="text-muted-foreground">sem REF</span>}
        {` · ${card.nome}`}
        {Number.isFinite(card.versao) ? ` · versão ${card.versao}` : ""}
        {` · ${ORIGEM_NOME[card.origem]} (${MURAL_TAG[card.origem].sigla})`}
      </p>
      <div className="space-y-0.5 text-sm text-muted-foreground">
        {mostrarTecido && <p>{`Tecido 1: ${tecido}`}</p>}
        <p>{`Lançamento: ${textoDoLancamento(card, entrada)}`}</p>
        {dev !== null && <p>{`Etapa no Desenvolvimento: ${dev}`}</p>}
        {pl !== null && <p>{`Etapa PL: ${pl}`}</p>}
      </div>
      <dl className="space-y-1.5 text-sm">
        {datas.map(([rotulo, valor]) => (
          <div key={rotulo} className="flex items-baseline justify-between gap-3">
            <dt className="text-muted-foreground">{rotulo}</dt>
            <dd className="text-right tabular-nums">{valor}</dd>
          </div>
        ))}
      </dl>
      <BotaoLeitura variant="outline" onAtivar={() => setPerguntando(true)} desabilitado={!abrirFicha} aria-describedby={aviso.abrirFicha ? idAvisoFicha : undefined} className="w-full">
        <ExternalLink aria-hidden />
        {ROTULO_ABRIR}
      </BotaoLeitura>
      {aviso.abrirFicha && <p id={idAvisoFicha} className="text-xs text-muted-foreground">{aviso.abrirFicha}</p>}
      {rodape ? (
        <div data-mural-rodape className="flex flex-col gap-3 border-t pt-4">
          <fieldset disabled={somenteLeitura} className="contents">{rodape}</fieldset>
        </div>
      ) : null}
      {/* só NAVEGA (não grava): o confirmar não pode herdar a trava de leitura */}
      <ReadOnlyScope value={false}>
        <ConfirmarAcaoDialog pedido={pedido} onClose={() => setPerguntando(false)} />
      </ReadOnlyScope>
    </>
  );
}

export function MuralPecaSheet({ card, entrada, onFechar, rodape, etapas = null }: MuralPecaSheetProps) {
  // o rodapé (a troca de lançamento) vale pela opção Mover, e não pela trava de "somente leitura" da página
  const somenteLeitura = !useMuralPermissoes().mover;
  // guarda a última peça: durante a animação de fechar o conteúdo não pisca vazio
  const ultima = useRef<MuralCard | null>(null);
  if (card) ultima.current = card;
  const mostrada = card ?? ultima.current;
  return (
    <Sheet open={card !== null} onOpenChange={(aberto) => { if (!aberto) onFechar(); }}>
      <SheetContentNavegavel somenteLeitura={somenteLeitura} side="right" className="flex w-full flex-col gap-4 overflow-y-auto sm:max-w-md">
        {mostrada && <ConteudoDaPeca card={mostrada} entrada={entrada} rodape={rodape} somenteLeitura={somenteLeitura} etapas={etapas} />}
      </SheetContentNavegavel>
    </Sheet>
  );
}

// Mural — o CABEÇALHO do quadro: filtro de coleção (uma ou mais), interruptores "Mostrar datas nas peças" e "Mostrar reprovados" e a legenda.
// Só desenha: quem guarda o filtro (`useUserPref`) e lê os dados é a `MuralPage`. A legenda traz o que existe no quadro (a vaga tracejada entrou na Task 10a).
// Task 16E: a legenda ganha as cores do contorno da peça (amarelo = pedido esperando; verde = aprovada; vermelho = recusada; borda verde grossa à esquerda = lacrada). Cada uma é uma AMOSTRA com as mesmas
// classes da peça (`TROCA_DA_PECA`, `CONTORNO_LACRADA`) e o estado em palavras: nunca só cor (ui-padroes R3; vermelho × verde é o par pior para daltonismo).
import type { ComponentProps } from "react";
import { CONTORNO_LACRADA, TROCA_DA_PECA } from "@/components/mural/MuralPeca";
import { CONTORNO_VAGA } from "@/components/mural/MuralVagaCartao";
import { FilterButton } from "@/components/shared/filters";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { MURAL_TAG, TONE_FG } from "@/lib/chart-colors";
import type { OrigemMural, MuralColecao } from "@/lib/mural/tipos";
import { cn } from "@/lib/utils";

export type MuralCabecalhoProps = {
  /** As coleções que o filtro pode escolher (cadastradas e só em texto). */
  opcoes: readonly MuralColecao[];
  /** As chaves escolhidas que ainda existem. Vazia = nada marcado = o quadro mostra TODAS as coleções. */
  selecionadas: readonly string[];
  onSelecionar: (chaves: string[]) => void;
  mostrarDatas: boolean;
  onMostrarDatas: (v: boolean) => void;
  mostrarReprovados: boolean;
  onMostrarReprovados: (v: boolean) => void;
};

const ORIGENS: Array<{ origem: OrigemMural; nome: string }> = [
  { origem: "interno", nome: "interno" },
  { origem: "revenda", nome: "Acabado" },
  { origem: "importado", nome: "Importado" },
];

function Interruptor({ id, rotulo, marcado, onMudar }: { id: string; rotulo: string; marcado: boolean; onMudar: (v: boolean) => void }) {
  return (
    <div className="flex items-center gap-2">
      <Switch id={id} checked={marcado} onCheckedChange={onMudar} />
      <Label htmlFor={id} className="cursor-pointer text-sm font-normal">{rotulo}</Label>
    </div>
  );
}

/** Os 5 itens do contorno (os 4 estados da peça + a vaga): o `id` (marca do teste), a classe da amostra (a MESMA da peça) e o texto. */
const CONTORNOS: Array<{ id: string; classe: string; texto: string }> = [
  { id: "pedido", classe: TROCA_DA_PECA.pendente.contorno, texto: "Amarelo = pedido de troca esperando" },
  { id: "aprovada", classe: TROCA_DA_PECA.aprovado.contorno, texto: "Verde = troca aprovada (até quem pediu confirmar)" },
  { id: "recusada", classe: TROCA_DA_PECA.recusado.contorno, texto: "Vermelho = troca recusada (até quem pediu confirmar)" },
  { id: "lacrada", classe: cn("border-border", CONTORNO_LACRADA), texto: "Borda verde grossa à esquerda = peça lacrada" },
  // Task 10a (M1): a vaga (peça que ainda não existe) é tracejada; a amostra usa a classe do `MuralVagaCartao`.
  { id: "vaga", classe: CONTORNO_VAGA, texto: "Tracejado = vaga (peça que ainda não existe)" },
];

/**
 * A legenda do quadro. É UM componente só, com dois lugares: o cabeçalho da página (aqui embaixo) e, com o quadro em TELA CHEIA, o cabeçalho fixo no alto da caixa (Task 12L; `MuralQuadro`),
 * que a cobre. O segundo lugar só muda o jeito da faixa (`className`, marcas `data-*`); as amostras e os textos são os mesmos.
 */
export function MuralLegenda({ className, ...resto }: ComponentProps<"div">) {
  return (
    <div data-mural-legenda {...resto} className={cn("flex flex-wrap items-center gap-x-5 gap-y-1 rounded-lg border bg-card px-3 py-2 text-xs text-muted-foreground", className)}>
      <span><b style={{ color: TONE_FG.success }}>NOVIDADES</b> = versão v1</span>
      <span><b style={{ color: TONE_FG.danger }}>REPETIÇÕES</b> = v2 em diante (selo ↻ vN)</span>
      <span className="flex items-center gap-1.5">
        {ORIGENS.map(({ origem, nome }) => (
          <span key={origem} className="flex items-center gap-1">
            <b style={{ backgroundColor: MURAL_TAG[origem].cor }} className="rounded-sm px-1 text-[11px] leading-tight text-white">{MURAL_TAG[origem].sigla}</b>
            {nome}
          </span>
        ))}
      </span>
      {CONTORNOS.map(({ id, classe, texto }) => (
        <span key={id} data-mural-legenda-item={id} className="flex items-center gap-1.5">
          <span data-mural-legenda-amostra aria-hidden="true" className={cn("inline-block h-3.5 w-5 shrink-0 rounded-sm border-2 bg-card", classe)} />
          {texto}
        </span>
      ))}
    </div>
  );
}

export function MuralCabecalho({ opcoes, selecionadas, onSelecionar, mostrarDatas, onMostrarDatas, mostrarReprovados, onMostrarReprovados }: MuralCabecalhoProps) {
  const nomes = opcoes.filter((o) => selecionadas.includes(o.chave)).map((o) => o.nome);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
        <FilterButton
          filters={[{ label: "Coleção", value: [...selecionadas], onChange: onSelecionar, options: opcoes.map((o) => ({ id: o.chave, nome: o.nome })) }]}
        />
        <span className="text-sm text-muted-foreground">{nomes.length > 0 ? `Coleção: ${nomes.join(" · ")}` : "Coleção: todas"}</span>
        <Interruptor id="mural-mostrar-datas" rotulo="Mostrar datas nas peças" marcado={mostrarDatas} onMudar={onMostrarDatas} />
        <Interruptor id="mural-mostrar-reprovados" rotulo="Mostrar reprovados" marcado={mostrarReprovados} onMudar={onMostrarReprovados} />
      </div>
      <MuralLegenda />
    </div>
  );
}

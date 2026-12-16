import { Fragment, useEffect, useRef, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { NumberInput } from "@/components/shared/NumberInput";
import { ReadOnlyScope } from "@/components/RequirePermission";
import { ModeloThumb } from "@/components/plan-tecido/ModeloThumb";
import { proporcaoDoTamanho, tipoDoProduto } from "@/lib/distribuicao-produto";
import { rotuloDoTamanho } from "@/lib/tamanho-exibicao";
import { caminhoImagemIrma, ehPdfPath } from "@/lib/pdf-para-imagem";
import {
  CLASSE_ESTADO,
  TEXTOS_SOBRA,
  gradeDoItem,
  proporcaoTexto,
  resultadoDoDialogo,
  sobraDoItem,
  textoEstado,
  totalDoItem,
  type ItemSobra,
} from "@/lib/grade-sobra";

/**
 * DIÁLOGO ÚNICO da confirmação da SOBRA pela proporção (E1, delta da sobra §13.3) — um por Salvar, nos DOIS caminhos (Sheet do Planejamento e Plan. Tecido, também no "Criar card").
 * Lista TODAS as cores com sobra: foto (hierarquia modelo > croqui > desenho técnico > referência — `fotoPrincipal`), nome do modelo, SKU (= REF; vaga sem card "—"), cor, proporção, TOTAL EDITÁVEL
 * (inteiro ≥ 1), a grade (tamanho: qtd) e a mensagem "Sobram X peças pela proporção nesse total". Editar o total refaz a grade ali mesmo (a conta nova); a cor que fica SEM sobra SAI da lista
 * (a edição dela vale) — saindo quando o campo perde o foco, para não sumir no meio da digitação ("72" a caminho de "729").
 *  - Confirmar → `onConfirmar({ totais, confirmadas })` UMA vez (clique duplo em < 1 s é ignorado): `totais` = só os totais editados, `confirmadas` = as chaves que ainda têm sobra (vão ao servidor com `confirma_sobra: true`).
 *  - Cancelar / Esc / clique fora → `onCancelar()`: NADA é gravado e nada muda na tela. `pendente` (o Salvar em voo) desabilita os botões e o fechar.
 * `itens` null = fechado. Componente NOVO (e não `ConfirmarAcaoDialog`): lista por cor com total editável que recalcula a grade; os textos moram em `TEXTOS_SOBRA` (`grade-sobra.ts`) — vão à
 * aprovação do dono na prévia, por isso NÃO ficam em `confirmacoes-textos.ts`. Renderize FORA de qualquer `<fieldset disabled>`/`ReadOnlyScope` de página (aqui o escopo já é solto por dentro).
 */
export function ConfirmarSobraDialog({
  itens,
  onConfirmar,
  onCancelar,
  pendente = false,
}: {
  itens: ItemSobra[] | null;
  onConfirmar: (r: { totais: Record<string, number>; confirmadas: string[] }) => void;
  onCancelar: () => void;
  pendente?: boolean;
}) {
  // Guarda a última lista: durante a animação de fechar o conteúdo não pisca vazio.
  const ultimo = useRef<ItemSobra[] | null>(null);
  if (itens) ultimo.current = itens;
  const lista = itens ?? ultimo.current ?? [];
  // Lista nova (outro Salvar) = estado novo: o corpo remonta pela assinatura.
  const assinatura = lista.map((i) => `${i.chave}:${i.total}`).join("|");
  return (
    <ReadOnlyScope value={false}>
      <Dialog open={itens !== null} onOpenChange={(o) => { if (!o && !pendente) onCancelar(); }}>
        <DialogContent fixedFooter mobileFull className="md:max-w-2xl" data-testid="confirmar-sobra-dialog">
          <CorpoSobra key={assinatura} itens={lista} onConfirmar={onConfirmar} onCancelar={onCancelar} pendente={pendente} />
        </DialogContent>
      </Dialog>
    </ReadOnlyScope>
  );
}

function CorpoSobra({
  itens,
  onConfirmar,
  onCancelar,
  pendente,
}: {
  itens: ItemSobra[];
  onConfirmar: (r: { totais: Record<string, number>; confirmadas: string[] }) => void;
  onCancelar: () => void;
  pendente: boolean;
}) {
  const [editados, setEditados] = useState<Record<string, number>>({});
  const [emFoco, setEmFoco] = useState<string | null>(null);
  // a cor com o campo em foco fica na lista mesmo sem sobra (sai ao perder o foco)
  const visiveis = itens.filter((it) => sobraDoItem(it, totalDoItem(it, editados)) > 0 || emFoco === it.chave);

  // O 1º CLIQUE no rodapé nunca pode se perder porque a linha sumiu: tirar a cor sem sobra encolhe o diálogo e o rodapé SOBE entre o mousedown e o mouseup — o navegador então entrega o
  // click ao ancestral comum e o botão não recebe nada (quem edita 74 → 72 e vai direto ao Confirmar). Duas camadas: (1) `mousedown` no rodapé é cancelado — o campo MANTÉM o foco (e a
  // linha na tela) até o clique rodar; (2) se o blur chegar mesmo assim (toque: o pointerdown vem antes de tudo), a saída da linha fica ADIADA enquanto o botão está apertado e só roda
  // ~300 ms depois de soltar (o clique já aconteceu; sem clique, a linha sai então).
  const rodapeApertado = useRef(false);
  const saidaAdiada = useRef<string | null>(null);
  const limpezas = useRef<(() => void)[]>([]);
  useEffect(() => () => limpezas.current.forEach((l) => l()), []);
  const aoMudarFoco = (chave: string, ganhou: boolean) => {
    if (ganhou) {
      saidaAdiada.current = null;
      setEmFoco(chave);
    } else if (rodapeApertado.current) {
      saidaAdiada.current = chave;
    } else {
      setEmFoco((atual) => (atual === chave ? null : atual));
    }
  };
  const aoApertarRodape = () => {
    rodapeApertado.current = true;
    const soltar = () => {
      window.removeEventListener("pointerup", soltar);
      window.removeEventListener("pointercancel", soltar);
      const t = setTimeout(() => {
        rodapeApertado.current = false;
        const chave = saidaAdiada.current;
        saidaAdiada.current = null;
        if (chave) setEmFoco((atual) => (atual === chave ? null : atual));
      }, 300);
      limpezas.current.push(() => clearTimeout(t));
    };
    window.addEventListener("pointerup", soltar);
    window.addEventListener("pointercancel", soltar);
    limpezas.current.push(() => {
      window.removeEventListener("pointerup", soltar);
      window.removeEventListener("pointercancel", soltar);
    });
  };
  // Confirmar UMA vez: o clique duplo (o pai ainda não marcou `pendente`) não grava 2×. Janela de 1 s — o retry depois dela segue valendo.
  const ultimoConfirmar = useRef(0);
  const confirmar = () => {
    const agora = Date.now();
    if (agora - ultimoConfirmar.current < 1000) return;
    ultimoConfirmar.current = agora;
    onConfirmar(resultadoDoDialogo(itens, editados));
  };

  return (
    <>
      <DialogHeader className="space-y-1.5 text-left">
        <DialogTitle>{TEXTOS_SOBRA.titulo}</DialogTitle>
        <DialogDescription>{TEXTOS_SOBRA.descricao}</DialogDescription>
      </DialogHeader>
      <div className="min-h-0 overflow-y-auto py-1" data-testid="confirmar-sobra-corpo">
        {visiveis.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground" data-testid="confirmar-sobra-vazio">{TEXTOS_SOBRA.vazio}</p>
        ) : (
          <ul className="space-y-3">
            {visiveis.map((it) => (
              <LinhaSobra
                key={it.chave}
                item={it}
                total={totalDoItem(it, editados)}
                desabilitado={pendente}
                onTotal={(n) => setEditados((e) => ({ ...e, [it.chave]: n }))}
                onFoco={(f) => aoMudarFoco(it.chave, f)}
              />
            ))}
          </ul>
        )}
      </div>
      <DialogFooter
        className="-mx-4 -mb-4 border-t bg-background px-4 py-3 sm:-mx-6 sm:-mb-6 sm:px-6"
        onPointerDownCapture={aoApertarRodape}
        onMouseDown={(e) => e.preventDefault()}
      >
        <Button variant="outline" disabled={pendente} onClick={onCancelar}>{TEXTOS_SOBRA.cancelar}</Button>
        <Button className="ml-auto" disabled={pendente} onClick={confirmar}>{TEXTOS_SOBRA.confirmar}</Button>
      </DialogFooter>
    </>
  );
}

function LinhaSobra({
  item,
  total,
  desabilitado,
  onTotal,
  onFoco,
}: {
  item: ItemSobra;
  total: number;
  desabilitado: boolean;
  onTotal: (n: number) => void;
  onFoco: (emFoco: boolean) => void;
}) {
  const grade = gradeDoItem(item, total);
  const sobra = sobraDoItem(item, total);
  const tipo = tipoDoProduto(item.tipo);
  // a grade em linha "tamanho qtd": só os tamanhos que a proporção usa, no rótulo do "Tamanho em"
  const usados = item.tamanhos.filter((t) => proporcaoDoTamanho(item.proporcoes, t) > 0);
  const msg = sobra > 0 ? textoEstado({ tipo: "sobra", sobra }, () => null, (iso) => iso) : null;
  // croqui/desenho podem ser PDF: usa a imagem-irmã (55º); sem ela o ModeloThumb cai no ícone
  const foto = item.fotoPath ? (ehPdfPath(item.fotoPath) ? caminhoImagemIrma(item.fotoPath) : item.fotoPath) : null;
  const idTotal = `sobra-total-${item.chave}`;
  return (
    <li className="flex gap-3 rounded-md border p-3" data-testid={`sobra-item-${item.chave}`}>
      <ModeloThumb path={foto} className="h-24 w-[72px] shrink-0" zoom alt={item.nome} />
      <div className="min-w-0 flex-1 space-y-1.5">
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
          <span className="break-words text-sm font-medium">{item.nome}</span>
          <span className="text-xs text-muted-foreground">{TEXTOS_SOBRA.sku} {item.sku?.trim() ? item.sku : "—"}</span>
        </div>
        <p className="text-xs">
          <span className="text-muted-foreground">{TEXTOS_SOBRA.cor} </span><span className="font-medium">{item.cor}</span>
          <span className="text-muted-foreground"> · {TEXTOS_SOBRA.proporcao} </span><span className="font-medium tabular-nums">{proporcaoTexto(item.proporcoes, item.tamanhos)}</span>
        </p>
        <div className="flex items-center gap-2">
          <Label htmlFor={idTotal} className="text-xs">{TEXTOS_SOBRA.total}</Label>
          <NumberInput
            id={idTotal}
            integer
            className="h-8 w-24"
            value={total}
            disabled={desabilitado}
            onFocus={() => onFoco(true)}
            onBlur={() => onFoco(false)}
            onChange={(e) => onTotal(Math.max(0, Math.round(Number(e.target.value)) || 0))}
          />
        </div>
        <p className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs tabular-nums" data-testid={`sobra-grade-${item.chave}`}>
          {usados.map((t, i) => (
            <Fragment key={t}>
              {i > 0 ? " " : null}
              <span>
                <span className="text-muted-foreground">{rotuloDoTamanho(t, tipo)}</span> <span className="font-medium">{grade[t] ?? 0}</span>
              </span>
            </Fragment>
          ))}
        </p>
        {msg ? <p className={`text-xs font-medium ${CLASSE_ESTADO.sobra}`} data-testid={`sobra-msg-${item.chave}`}>{msg}</p> : null}
      </div>
    </li>
  );
}

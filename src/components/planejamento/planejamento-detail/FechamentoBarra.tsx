// Barra de fechamento da seção "Preço e Custos" do Sheet do Planejamento (dez/2026, Task 4): 3 selos (Custo · Preço varejo · Preço atacado,
// verde quando FECHADO) + 3 botões Fechar/Reabrir. Só props — o estado vem do card (`modelos.*_fechado_*`), as chamadas à RPC e a
// confirmação de "Reabrir custo" são do orquestrador. Regras de habilitação em `@/lib/fechamento` (puras, testadas).
// O botão some para quem não tem a permissão nova (`fechar_custo`/`fechar_preco` + editar o Planejamento); fechar preço fica desabilitado
// com o custo aberto ("Feche o custo primeiro") e fechar qualquer coisa fica desabilitado com alteração não salva (fecha o número do servidor).
import { Lock, LockOpen } from "lucide-react";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { Button } from "@/components/ui/button";
import {
  CHAVES_FECHAMENTO_UI, ROTULO_CURTO_FECHAMENTO, estadoBotaoCusto, estadoBotaoPreco, estaFechado, textoHoverFechamento, textoSeloFechamento,
  tomSeloFechamento, type AcaoFechamento, type ChaveFechamento, type EstadoBotao, type EstadoFechamento,
} from "@/lib/fechamento";

const ACAO_DE: Record<ChaveFechamento, { fechar: AcaoFechamento; reabrir: AcaoFechamento }> = {
  custo: { fechar: { tipo: "fechar_custo" }, reabrir: { tipo: "reabrir_custo" } },
  preco_varejo: { fechar: { tipo: "fechar_preco", canal: "varejo" }, reabrir: { tipo: "reabrir_preco", canal: "varejo" } },
  preco_atacado: { fechar: { tipo: "fechar_preco", canal: "atacado" }, reabrir: { tipo: "reabrir_preco", canal: "atacado" } },
};

function FechamentoItemCard({ k, par, fechado, b, hover, corvoAlvo, onAcao }: {
  k: ChaveFechamento;
  par: EstadoFechamento[ChaveFechamento];
  fechado: boolean;
  b: EstadoBotao;
  hover: string;
  corvoAlvo: string;
  onAcao: (a: AcaoFechamento) => void;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5 rounded-md border bg-card px-3 py-2" data-testid={`fechamento-${k}`} data-fechado={fechado ? "sim" : "nao"} data-corvo-alvo={corvoAlvo}>
      <div className="flex items-center justify-between gap-2">
        <span className="truncate text-sm font-medium">{ROTULO_CURTO_FECHAMENTO[k]}</span>
        <StatusBadge
          tone={tomSeloFechamento(par)}
          title={hover}
          aria-label={`${ROTULO_CURTO_FECHAMENTO[k]}: ${hover}`}
          className="gap-1 rounded-full px-2 py-0.5 normal-case tracking-normal"
          data-testid={`selo-${k}`}
        >
          {fechado ? <Lock className="h-3 w-3 shrink-0" /> : <LockOpen className="h-3 w-3 shrink-0" />}
          {textoSeloFechamento(par)}
        </StatusBadge>
      </div>
      {/* Legenda visível (no celular não há hover): quem fechou e quando. */}
      <p className="min-h-4 text-[11px] leading-4 text-muted-foreground">{fechado ? hover : "\u00A0"}</p>
      {b.visivel && (
        // O `title` mora no <span>: botão desabilitado não recebe hover/ponteiro, o texto do porquê precisa de um irmão que receba.
        <span title={b.motivo ?? undefined} className="inline-flex">
          <Button
            type="button"
            size="sm"
            variant={fechado ? "outline" : "default"}
            disabled={b.desabilitado}
            className="w-full max-sm:h-11"
            data-testid={`btn-${k}`}
            onClick={() => onAcao(fechado ? ACAO_DE[k].reabrir : ACAO_DE[k].fechar)}
          >
            {b.rotulo} {k === "custo" ? "custo" : k === "preco_varejo" ? "preço varejo" : "preço atacado"}
          </Button>
        </span>
      )}
    </div>
  );
}

export function FechamentoBarra({ estado, tz, podeFecharCusto, podeFecharPreco, sujo, ocupado, onAcao }: {
  estado: EstadoFechamento;
  /** Fuso da loja (a data do hover é dd/mm/aa NESTE fuso). */
  tz?: string;
  /** `canEdit("…:fechar_custo")` E editar o Planejamento (o servidor exige as duas). */
  podeFecharCusto: boolean;
  podeFecharPreco: boolean;
  /** Há alteração não salva no card. */
  sujo: boolean;
  /** Uma chamada de fechamento (ou o Salvar) está em voo. */
  ocupado: boolean;
  /** Dispara a ação; o orquestrador decide se confirma antes (reabrir o custo pede confirmação). */
  onAcao: (a: AcaoFechamento) => void;
}) {
  const custoFechado = estaFechado(estado.custo);
  const propsDe = (k: ChaveFechamento) => {
    const par = estado[k];
    const fechado = estaFechado(par);
    const b = k === "custo"
      ? estadoBotaoCusto({ fechado, permitido: podeFecharCusto, sujo, ocupado })
      : estadoBotaoPreco({ fechado, permitido: podeFecharPreco, custoFechado, sujo, ocupado });
    return { k, par, fechado, b, hover: textoHoverFechamento(par, tz), onAcao };
  };
  return (
    <div className="grid gap-2 sm:grid-cols-3" data-testid="fechamento-barra">
      <FechamentoItemCard {...propsDe("custo")} corvoAlvo="custo_fechado" />
      <FechamentoItemCard {...propsDe("preco_varejo")} corvoAlvo="preco_varejo_fechado" />
      <FechamentoItemCard {...propsDe("preco_atacado")} corvoAlvo="preco_atacado_fechado" />
    </div>
  );
}

/** Resumo do CABEÇALHO da seção (recolhida por padrão): uma bolinha por fechamento — verde quando fechado, apagada quando aberto, hover com quem/quando. */
export function FechamentoResumoSelo({ estado, tz }: { estado: EstadoFechamento; tz?: string }) {
  return (
    <span className="inline-flex items-center gap-1" data-testid="fechamento-resumo">
      {CHAVES_FECHAMENTO_UI.map((k) => {
        const par = estado[k];
        const fechado = estaFechado(par);
        const dica = `${ROTULO_CURTO_FECHAMENTO[k]}: ${textoHoverFechamento(par, tz)}`;
        return (
          <span
            key={k}
            role="img"
            aria-label={dica}
            title={dica}
            data-testid={`bolinha-${k}`}
            data-fechado={fechado ? "sim" : "nao"}
            className={fechado ? "h-2.5 w-2.5 rounded-full bg-[var(--tone-success-fg)]" : "h-2.5 w-2.5 rounded-full border border-muted-foreground/40"}
          />
        );
      })}
    </span>
  );
}

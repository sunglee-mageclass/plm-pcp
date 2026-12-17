// Preço anterior e Título por versão (I1 da revisão front, fix round 1): a RPC `modelos_versao_anterior` falhou e NÃO há dado
// em cache — mostra a falha com "Tentar de novo" (padrão P-57 da casa: erro de carga nunca vira um "carregando" eterno).
// Também serve a falha de carga das Keywords da loja (`KeywordsCampo`, `texto` próprio + `tentando`).
// Usado no Sheet do Planejamento (Título, Preço anterior) e na Integração › Produtos (faixa acima da tabela).
import { BotaoLeitura } from "@/components/shared/leitura-navegavel";
import { cn } from "@/lib/utils";
import { TEXTO_FALHA_VERSAO_ANTERIOR } from "@/lib/versao-anterior";

export function FalhaVersaoAnterior({
  onTentar,
  texto = TEXTO_FALHA_VERSAO_ANTERIOR,
  tentando = false,
  className,
}: {
  onTentar: () => void;
  texto?: string;
  /** Releitura em andamento: o botão vira "Tentando…" e fica desabilitado (a falha não some para o branco). */
  tentando?: boolean;
  className?: string;
}) {
  return (
    <span
      role="alert"
      className={cn("inline-flex flex-wrap items-center gap-1 text-xs text-destructive", className)}
    >
      {texto}
      {/* BotaoLeitura (span role="button"), NÃO <button>: ler de novo é só leitura e mora em fieldset de somente leitura (Sheet do Planejamento, C-056). `como="span"`:
          este aviso mora dentro de `<p>` (RevendaSetores, "Preço anterior") e do `span role="alert"` acima — um `div` ali é HTML inválido (I-1). */}
      <BotaoLeitura
        como="span"
        variant="link"
        size="sm"
        className="h-auto p-0 text-xs"
        onAtivar={onTentar}
        desabilitado={tentando}
      >
        {tentando ? "Tentando…" : "Tentar de novo"}
      </BotaoLeitura>
    </span>
  );
}

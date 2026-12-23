// Mural — o ANFITRIÃO das vagas (Task 10): dá ao quadro o contexto (`MuralVagasContext`: quem pode, o aviso e os 3 cliques) e é dono dos diálogos, FORA da janela com zoom do quadro (um diálogo ali dentro herdaria o `transform`):
// "Nova vaga" (`+ vaga`), "Deseja criar este card?" / "Deseja criar esta repetição?" (a vaga) e o "Tem certeza?" do "×". Cada diálogo só é montado enquanto aberto (nada de vaga é lido, nem o cliente de permissão
// é pedido, com tudo fechado); cada um guarda só o PEDIDO (a vaga é uma foto de quando abriu; o resto vem sempre da leitura de agora).
// QUEM PODE (23/dez, a decisão é DAQUI; o servidor confere de novo): "+ vaga" e "×" e a vaga de Novidade = `podeEditar` (a opção Vagas + a BASE); a vaga de Repetição = `podeAbrirRepeticao` (Vagas OU Duplicar). O clique que
// não vale mostra o `aviso` (toast de id fixo "mural-perm": o aviso repetido não empilha) e nada abre; sem `aviso` (a pessoa nem tem a opção) nada acontece. A pessoa que NÃO pode duplicar abre a vaga de Repetição, mas o
// diálogo a barra antes de gravar qualquer coisa (`CriarCardDaVagaDialog`).
// Os diálogos vão em `ReadOnlyScope value={false}`: quem abre um deles já foi liberado pelas bandeiras acima e a trava de "somente leitura" da PÁGINA (que o `Dialog` herda) não pode desligá-los por cima delas.
// O `value` do Provider é estável: as 3 funções são `useCallback` e o resto são primitivos.
import { useCallback, useMemo, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { CriarCardDaVagaDialog } from "@/components/mural/CriarCardDaVagaDialog";
import { MuralNovaVagaDialog } from "@/components/mural/MuralNovaVagaDialog";
import { MuralVagasContext, type MuralVagas, type PedidoNovaVaga } from "@/components/mural/mural-vagas-contexto";
import { ReadOnlyScope } from "@/components/RequirePermission";
import { ConfirmarAcaoDialog, type PedidoConfirmacao } from "@/components/shared/ConfirmarAcaoDialog";
import { useMuralAcoes } from "@/hooks/useMuralAcoes";
import { mensagemErro } from "@/lib/erro-mensagem";
import type { EntradaMural, MuralVaga } from "@/lib/mural/tipos";

/** O "×" da vaga: pergunta antes (o servidor também confere: só o autor ou o administrador exclui). */
function ExcluirVagaConfirmar({ vaga, onFechar }: { vaga: MuralVaga; onFechar: () => void }) {
  const { excluirVaga } = useMuralAcoes();
  const emVoo = useRef(false);
  const nome = vaga.nomeProvisorio?.trim();

  async function excluir() {
    if (emVoo.current) return;
    emVoo.current = true;
    try {
      await excluirVaga.mutateAsync({ vagaId: vaga.id });
      toast.success("Vaga excluída.");
    } catch (e) {
      toast.error(mensagemErro(e, "Não foi possível excluir a vaga."));
    } finally {
      emVoo.current = false;
    }
  }

  const pedido: PedidoConfirmacao = {
    titulo: "Excluir esta vaga?",
    descricao: `A vaga${nome ? ` “${nome}”` : ""} sai do Mural. Nenhum card é apagado.`,
    confirmar: "Excluir vaga",
    cancelar: "Cancelar",
    destrutivo: true,
    onConfirmar: () => { void excluir(); },
  };
  return <ConfirmarAcaoDialog pedido={pedido} onClose={onFechar} />;
}

type Props = {
  entrada: EntradaMural | null;
  /** A opção Vagas + a BASE (`permissoesDoMural().vagas`). */
  podeEditar: boolean;
  /** Vagas OU Duplicar (`vagas || duplicar`): a vaga de Repetição abre. */
  podeAbrirRepeticao: boolean;
  /** O que falta (`permissoesDoMural().aviso.vagas`): só com a opção Vagas e sem a BASE. */
  aviso: string | null;
  children: ReactNode;
};

export function MuralVagasHost({ entrada, podeEditar, podeAbrirRepeticao, aviso, children }: Props) {
  const [nova, setNova] = useState<PedidoNovaVaga | null>(null);
  const [aberta, setAberta] = useState<MuralVaga | null>(null);
  const [paraExcluir, setParaExcluir] = useState<MuralVaga | null>(null);
  /** O clique que não vale: mostra o aviso (se há) e devolve `false`; o que vale devolve `true`. */
  const libera = useCallback((vale: boolean) => {
    if (!vale && aviso) toast.info(aviso, { id: "mural-perm" });
    return vale;
  }, [aviso]);
  const aoNovaVaga = useCallback((pedido: PedidoNovaVaga) => { if (libera(podeEditar)) setNova(pedido); }, [libera, podeEditar]);
  const aoAbrirVaga = useCallback((vaga: MuralVaga) => { if (libera(vaga.grupo === "repeticao" ? podeAbrirRepeticao : podeEditar)) setAberta(vaga); }, [libera, podeEditar, podeAbrirRepeticao]);
  const aoExcluirVaga = useCallback((vaga: MuralVaga) => { if (libera(podeEditar)) setParaExcluir(vaga); }, [libera, podeEditar]);
  const fecharNova = useCallback(() => setNova(null), []);
  const fecharAberta = useCallback(() => setAberta(null), []);
  const fecharExcluir = useCallback(() => setParaExcluir(null), []);
  const valor = useMemo<MuralVagas>(
    () => ({ podeEditar, podeAbrirRepeticao, aviso, aoNovaVaga, aoAbrirVaga, aoExcluirVaga }),
    [podeEditar, podeAbrirRepeticao, aviso, aoNovaVaga, aoAbrirVaga, aoExcluirVaga],
  );
  const existe = !!aberta && !!entrada && entrada.vagas.some((v) => v.id === aberta.id);
  return (
    <MuralVagasContext.Provider value={valor}>
      {children}
      <ReadOnlyScope value={false}>
        <MuralNovaVagaDialog pedido={nova} entrada={entrada} onFechar={fecharNova} />
        {aberta && entrada && <CriarCardDaVagaDialog vaga={aberta} entrada={entrada} existe={existe} onFechar={fecharAberta} />}
        {paraExcluir && <ExcluirVagaConfirmar vaga={paraExcluir} onFechar={fecharExcluir} />}
      </ReadOnlyScope>
    </MuralVagasContext.Provider>
  );
}

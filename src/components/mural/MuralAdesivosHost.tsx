// Mural — o ANFITRIÃO dos adesivos (Task 12): dá ao quadro o contexto (`MuralAdesivosContext`: a lista, quem edita e os 3 cliques) e é dono dos diálogos e das gravações, FORA da janela com zoom do quadro (um diálogo ali dentro
// herdaria o `transform`): "Novo adesivo" / "Editar adesivo" (`MuralAdesivoDialog`), o "Tem certeza?" do excluir e o MOVER (arrastar o adesivo para outro lugar grava na hora, sem diálogo).
// Cada diálogo só é montado enquanto aberto e guarda só o PEDIDO (o adesivo aberto é pelo id: se outra pessoa o excluir com o diálogo aberto, ele fecha).
// ABRIR a nota é de qualquer pessoa (revisão da Task 12R, I2): quem pode mexer no adesivo (`podeMexerNoAdesivo`) abre "Editar adesivo"; os outros (o leitor, ou o editor que não é o autor nem administrador) abrem a MESMA janela só para ler (`tipo: "ler"`). Só o
// "Novo adesivo" exige `podeEditar` (a ferramenta que o cria já é só de quem edita). O `value` do Provider só muda quando a lista muda.
// Mover e ESTICAR (Task 12R, a alça de tamanho; `redimensionarAdesivo`): um adesivo por vez (`movendo`, o mesmo para os dois: os dois gravam com o `rev` do adesivo); o cache já recebe o resultado (`useMuralAcoes`), então a nota não pula de volta.
// Recusa do servidor (não é o autor, versão velha: P0409, adesivo excluído) vira toast em PT, a releitura do quadro é da gravação (`onSettled`) e a nota fica como o servidor a tem.
import { useCallback, useMemo, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { MuralAdesivoDialog, type PedidoAdesivo } from "@/components/mural/MuralAdesivoDialog";
import { MuralAdesivosContext, podeMexerNoAdesivo, type MuralAdesivos } from "@/components/mural/mural-adesivos-contexto";
import { ConfirmarAcaoDialog, type PedidoConfirmacao } from "@/components/shared/ConfirmarAcaoDialog";
import { useAuth } from "@/hooks/useAuth";
import { useMuralAcoes } from "@/hooks/useMuralAcoes";
import { mensagemErro } from "@/lib/erro-mensagem";
import type { LugarDoAdesivo } from "@/lib/mural/ancora";
import type { TamanhoAdesivo } from "@/lib/mural/estica";
import type { MuralAdesivo } from "@/lib/mural/tipos";

/** O "Excluir adesivo" do diálogo: pergunta antes (o servidor também confere: só o autor ou o administrador exclui). */
function ExcluirAdesivoConfirmar({ adesivo, onFechar, onExcluido }: { adesivo: MuralAdesivo; onFechar: () => void; onExcluido: () => void }) {
  const { excluirAdesivo } = useMuralAcoes();
  const emVoo = useRef(false);

  async function excluir() {
    if (emVoo.current) return;
    emVoo.current = true;
    try {
      await excluirAdesivo.mutateAsync({ adesivoId: adesivo.id });
      toast.success("Adesivo excluído.");
      onExcluido();
    } catch (e) {
      toast.error(mensagemErro(e, "Não foi possível excluir o adesivo."), { id: "mural-adesivo-erro" });
    } finally {
      emVoo.current = false;
    }
  }

  const pedido: PedidoConfirmacao = {
    titulo: "Excluir este adesivo?",
    descricao: "O adesivo sai do Mural para todos. Nenhum card é apagado.",
    confirmar: "Excluir adesivo",
    cancelar: "Cancelar",
    destrutivo: true,
    onConfirmar: () => { void excluir(); },
  };
  return <ConfirmarAcaoDialog pedido={pedido} onClose={onFechar} />;
}

const SEM_ADESIVOS: readonly MuralAdesivo[] = [];

export function MuralAdesivosHost({ adesivos: adesivosRecebidos, podeEditar, children }: { adesivos?: readonly MuralAdesivo[]; podeEditar: boolean; children: ReactNode }) {
  const adesivos = adesivosRecebidos ?? SEM_ADESIVOS; // leitura que ainda não trouxe a lista (ou testes com a leitura simulada): quadro sem adesivos, nunca erro
  const { user, isTenantAdmin, isSuperAdmin } = useAuth();
  const acoes = useMuralAcoes();
  const { mutateAsync: salvar } = acoes.salvarAdesivo; // estável: o `value` do Provider só muda quando a lista muda
  const { mutateAsync: redimensionar } = acoes.redimensionarAdesivo;
  const usuarioId = user?.id ?? null;
  const ehAdmin = !!(isTenantAdmin || isSuperAdmin);
  // o diálogo guarda só o pedido: "novo" = o lugar; "editar" = o id (o adesivo vem SEMPRE da lista de agora)
  const [novo, setNovo] = useState<LugarDoAdesivo | null>(null);
  const [abertoId, setAbertoId] = useState<string | null>(null);
  const [paraExcluir, setParaExcluir] = useState<MuralAdesivo | null>(null);
  const movendo = useRef(new Set<string>());

  const aoNovo = useCallback((lugar: LugarDoAdesivo) => setNovo(lugar), []);
  const aoAbrir = useCallback((a: MuralAdesivo) => setAbertoId(a.id), []);
  const aoMover = useCallback((a: MuralAdesivo, lugar: LugarDoAdesivo) => {
    if (movendo.current.has(a.id)) return;
    movendo.current.add(a.id);
    salvar({ id: a.id, colecaoId: lugar.colecaoId, subcolecaoId: lugar.subcolecaoId, x: lugar.x, y: lugar.y, texto: a.texto, cor: a.cor, revBase: a.rev })
      .catch((e) => { toast.error(mensagemErro(e, "Não foi possível mover o adesivo."), { id: "mural-adesivo-erro" }); })
      .finally(() => { movendo.current.delete(a.id); });
  }, [salvar]);

  const aoRedimensionar = useCallback(async (a: MuralAdesivo, t: TamanhoAdesivo): Promise<boolean> => {
    if (movendo.current.has(a.id)) return false;
    movendo.current.add(a.id);
    try {
      await redimensionar({ adesivo: a, largura: t.largura, altura: t.altura });
      return true;
    } catch (e) {
      toast.error(mensagemErro(e, "Não foi possível mudar o tamanho do adesivo."), { id: "mural-adesivo-erro" });
      return false;
    } finally {
      movendo.current.delete(a.id);
    }
  }, [redimensionar]);

  const valor = useMemo<MuralAdesivos>(
    () => ({ lista: adesivos, podeEditar, usuarioId, ehAdmin, aoNovo, aoAbrir, aoMover, aoRedimensionar }),
    [adesivos, podeEditar, usuarioId, ehAdmin, aoNovo, aoAbrir, aoMover, aoRedimensionar],
  );

  const aberto = abertoId ? adesivos.find((a) => a.id === abertoId) ?? null : null;
  const pedido: PedidoAdesivo | null = novo && podeEditar
    ? { tipo: "novo", lugar: novo }
    : aberto ? { tipo: podeMexerNoAdesivo({ podeEditar, usuarioId, ehAdmin }, aberto) ? "editar" : "ler", adesivo: aberto } : null;
  const fecharDialogo = useCallback(() => { setNovo(null); setAbertoId(null); }, []);
  const fecharExcluir = useCallback(() => setParaExcluir(null), []);
  return (
    <MuralAdesivosContext.Provider value={valor}>
      {children}
      {/* a `key` refaz o formulário quando o pedido muda de adesivo ou de tipo (nunca mostra o texto de um no outro, nem a leitura vira edição com o estado da outra) */}
      {pedido && <MuralAdesivoDialog key={pedido.tipo === "novo" ? "novo" : `${pedido.tipo}-${pedido.adesivo.id}`} pedido={pedido} onFechar={fecharDialogo} onExcluir={setParaExcluir} />}
      {paraExcluir && <ExcluirAdesivoConfirmar adesivo={paraExcluir} onFechar={fecharExcluir} onExcluido={() => { setParaExcluir(null); fecharDialogo(); }} />}
    </MuralAdesivosContext.Provider>
  );
}

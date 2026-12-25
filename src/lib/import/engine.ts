// Motor de gravação: SÓ roda na confirmação. Por entidade gravável:
//  0) decide o que fazer (`decisaoParaEnvio`): "Não importar" e pendência NÃO vão ao servidor (saem "pulado")
//  1) sobe a foto (se houver, casada+confirmada no match visual) via uploadToBucket
//  2) chama a RPC transacional do descritor (cabeçalho + variantes atômico), que leva o alvo/`_criar_novo` da decisão
//  2b) (Fase C) shooting por cor = 2º canal, passo À PARTE: DEPOIS de o produto gravar, `shooting_definir` só do que mudou (ver
//      `shooting-envio.ts`); sem CQ / falha = aviso no item (`avisoShooting`) — o produto segue gravado e as outras entidades também
//  3) isola o erro POR ENTIDADE — uma falha não derruba as outras
// Devolve o resultado POR ENTIDADE (`ImportReportItem`: chave, tipo, status, motivo, alvoId, variantesRecusadas, shootingCores, avisoShooting) + os
// contadores. Contrato usado pela tela (relatório) e pela planilha dos itens que ficaram de fora (Task 6):
//   gravado = criado | complementado | so_foto | inalterado   (inalterado = o servidor conferiu e nada mudou: é OK)
//   de fora = pulado (Não importar, pendência, erro bloqueante, duplicata) | erro (a RPC recusou)

import type { SupabaseClient } from "@supabase/supabase-js";
import { uploadToBucket } from "@/lib/storage-tenant";
import { mensagemErro, textoRecusaObrigatoriosNoImportar } from "@/lib/erro-mensagem";
import type {
  AcaoImport,
  EntidadeAgregada,
  EntityImportDescriptor,
  ImportReport,
  ImportReportItem,
  VarianteRecusada,
} from "./types";
import { ehDuplicata, gravaveis, temErroBloqueante, nomeEntidade } from "./aggregate";
import { decisaoParaEnvio } from "./decisao";
import { alvosDeFoto, type AlvoFoto } from "./foto-match";
import { enviarShootingDaEntidade } from "./shooting-envio";

// Foto confirmada pelo usuário no match visual: chave do ALVO (entidade ou variante) → File.
export type FotosConfirmadas = Map<string, File>;

export type ProgressoCb = (feito: number, total: number, nomeAtual: string) => void;

/**
 * Executa a importação. Grava só as entidades sem erro, não-duplicata e com decisão resolvida; as demais entram no
 * relatório como "pulado" com o MOTIVO (erro bloqueante, duplicata, "Você marcou Não importar", pendência não resolvida).
 */
export async function importar(
  sb: SupabaseClient,
  desc: EntityImportDescriptor,
  entidades: EntidadeAgregada[],
  fotos: FotosConfirmadas,
  onProgress?: ProgressoCb,
): Promise<ImportReport> {
  const itens: ImportReportItem[] = [];
  let criados = 0;
  let complementados = 0;
  let soFoto = 0;
  let inalterados = 0;
  let pulados = 0;
  let erros = 0;

  const base = (e: EntidadeAgregada) => ({ chave: e.chave, tipo: desc.entidade, nome: nomeEntidade(desc, e) });
  const pular = (e: EntidadeAgregada, motivo: string) => {
    itens.push({ ...base(e), status: "pulado", motivo });
    pulados++;
  };

  // registra os pulados (erro bloqueante / duplicata) sem tentar gravar
  for (const e of entidades) {
    if (temErroBloqueante(e)) pular(e, e.problemas.find((p) => p.nivel === "erro")?.mensagem ?? "Dados inválidos");
    else if (ehDuplicata(e)) pular(e, "Duplicata");
  }

  // decisão de cada entidade gravável: "Não importar" e pendência não vão ao servidor.
  const paraGravar: EntidadeAgregada[] = [];
  for (const e of gravaveis(entidades)) {
    const env = decisaoParaEnvio(e, desc);
    if (env.enviar) paraGravar.push(e);
    else pular(e, env.motivo);
  }
  const total = paraGravar.length;

  // alvos por entidade (modo variante = 1 por cor; modo entidade = 1 por registro).
  const alvosPorEnt = new Map<string, AlvoFoto[]>();
  for (const a of alvosDeFoto(desc, paraGravar)) {
    const arr = alvosPorEnt.get(a.entChave) ?? [];
    arr.push(a);
    alvosPorEnt.set(a.entChave, arr);
  }
  const modoVariante = (desc.fotoModo ?? "entidade") === "variante";

  let feito = 0;
  for (const e of paraGravar) {
    onProgress?.(feito, total, nomeEntidade(desc, e));
    try {
      // 1) foto(s) — SÓ na confirmação (sem lixo no storage se o usuário cancelar antes).
      let fotoPath: string | null = null;
      let fotoPathVariante: (string | null)[] | undefined;
      if (desc.temFoto && desc.bucket) {
        const alvos = alvosPorEnt.get(e.chave) ?? [];
        // upload da foto é TOLERANTE a falha: se o upload falhar, cria o item SEM a foto (a foto
        // é secundária — não deve derrubar o cadastro inteiro). Só o insert do dado é crítico.
        const subir = async (file: File): Promise<string | null> => {
          try { return await uploadToBucket(desc.bucket!, desc.fotoPrefix ?? "importacao", file); }
          catch { return null; }
        };
        if (modoVariante) {
          fotoPathVariante = new Array(e.variantes.length).fill(null);
          for (const a of alvos) {
            const file = fotos.get(a.chave);
            if (file && a.varIdx != null) fotoPathVariante[a.varIdx] = await subir(file);
          }
        } else {
          const file = fotos.get(e.chave);
          if (file) fotoPath = await subir(file);
        }
      }
      // 2) RPC transacional — devolve a AÇÃO (criado/complementado/so_foto/inalterado) ou {acao, alvoId, variantesRecusadas};
      //    void = trata como "criado" (retrocompat).
      const res = (await desc.rpc(sb, { ...e, fotoPath, fotoPathVariante })) ?? "criado";
      const acao: AcaoImport = typeof res === "string" ? res : res.acao;
      const alvoDecidido = e.decisao?.tipo === "complementar" ? e.decisao.alvoId : undefined;
      const alvoId = (typeof res === "string" ? undefined : res.alvoId) ?? alvoDecidido;
      const recusadas: VarianteRecusada[] | undefined = typeof res === "string" ? undefined : res.variantesRecusadas;
      // 2b) shooting por cor (Fase C): passo à parte, nunca lança (falha vira aviso) e nunca muda o status do produto.
      const env = decisaoParaEnvio(e, desc);
      const dec = env.enviar ? env.decisao : undefined;
      const alvoCadastro = dec?.tipo === "complementar" ? e.itensCitados?.find((i) => i.id === dec.alvoId) : undefined;
      const sh = await enviarShootingDaEntidade(sb, e, alvoCadastro);
      itens.push({
        ...base(e),
        status: acao,
        ...(alvoId ? { alvoId } : {}),
        ...(recusadas && recusadas.length > 0 ? { variantesRecusadas: recusadas } : {}),
        ...(sh?.cores !== undefined ? { shootingCores: sh.cores } : {}),
        ...(sh?.aviso ? { avisoShooting: sh.aviso } : {}),
      });
      if (acao === "complementado") complementados++;
      else if (acao === "so_foto") soFoto++;
      else if (acao === "inalterado") inalterados++;
      else criados++;
    } catch (err) {
      // Campos obrigatórios (Deploy E, R7): item JÁ existente recusado pelo banco por obrigatório vazio = ERRO daquela linha (nunca "pulado"), com os campos e a saída
      // ("trazer todos de uma vez"). Vem ANTES do teste de duplicata: o texto traduzido leva rótulos de campo e não pode cair nele por acaso. As outras linhas seguem.
      const obrig = textoRecusaObrigatoriosNoImportar(err);
      if (obrig) {
        itens.push({ ...base(e), status: "erro", motivo: obrig });
        erros++;
      } else {
        // duplicata do banco (23505) vira "pulado"; o resto é "erro". Em ambos o motivo é a mensagem TRADUZIDA.
        const msg = mensagemErro(err, "Erro ao importar.");
        const dup = /duplicat|já exist|23505/i.test(String((err as { code?: string })?.code ?? "") + msg);
        if (dup) pular(e, msg);
        else {
          itens.push({ ...base(e), status: "erro", motivo: msg });
          erros++;
        }
      }
    }
    feito++;
  }
  onProgress?.(feito, total, "");

  return { entidade: desc.entidade, criados, complementados, soFoto, inalterados, pulados, erros, itens };
}

# Mural com permissão própria por usuário — design curto

**Data:** 23/dez/2026 · **Branch:** `mural/integra` (base = código no ar do 68º, `7619d737`) · **Pedido do dono:** "não tem permissionamento por usuário do mural, aprovação, etc".

## Por quê
Hoje o Mural não aparece na tela de permissões do usuário: quem tem "Planejamento de Produto" vê e mexe no Mural inteiro, e "Aprovar troca de lançamento" fica escondida dentro do Planejamento de Produto. O admin da loja não consegue deixar alguém só olhar o Mural, nem dar o Mural sem dar o Planejamento, nem controlar cada ação.

## Decidido pelo dono
1. **Opção A:** o Mural vira um **item próprio** na tela de permissões (módulo Estilo & Engenharia), com **Ver** e **Editar** separados do Planejamento de Produto.
2. **Ver** abre o Mural sem mexer em nada. **Editar** cobre o uso normal: arrastar card, pedir e cancelar troca, Duplicar.
3. **5 opções dentro do Mural:**
   1. **Aprovar troca de lançamento** (já existe; muda de lugar);
   2. **Vagas** (criar, excluir, concluir o "+ vaga", virar card);
   3. **Adesivos** (colar, mudar, apagar). Mexer no adesivo de outra pessoa continua só para o autor e o admin;
   4. **Fotos de referência** (adicionar, tirar, mudar a ordem);
   5. **Aparência** (cores e fontes da coleção e da subcoleção).

## Decisões minhas (o dono pode corrigir)
- **Ninguém perde acesso no dia do deploy:** quem tem "Planejamento de Produto" recebe o Mural no mesmo nível (Leitor → Leitor, Editor → Editor). As opções Vagas, Adesivos, Fotos e Aparência vêm no mesmo nível do Planejamento, porque hoje editar o Planejamento já dá todas elas. Quem tem "Aprovar troca" no Planejamento recebe a nova no Mural. As linhas antigas ficam no banco, sem uso, para a volta do deploy ser simples.
- **Admin da loja e super admin** continuam podendo tudo, como hoje.
- **O servidor confere** cada ação com a chave nova (as funções `mural_*` trocam a chave que conferem). A tela só esconde ou desliga os botões.
- **Opções de ação** valem só pelo "Editar" (botão liga/desliga, como "Aprovar M.O."). Quem vê o Mural vê os adesivos, as vagas, as fotos e as cores.
- **Abrir o card** a partir do Mural continua exigindo o Planejamento de Produto. Quem tem só o Mural vê o card no quadro, mas não abre a ficha; o aviso explica o motivo.
- **Duplicar e "virar card"** criam card do Planejamento: passam a aceitar a permissão do Mural (Editar ou Vagas) quando chamados do Mural, sem abrir outras portas do Planejamento.
- Mudança de permissão já vai para a Auditoria pelo caminho atual (`admin_trocar_acesso`). Manual, `docs/regras/mural.md` e `modulos-e-papeis.md` são atualizados junto.

## Fora do escopo
- Mudar quem aprova (continua valendo "quem pediu pode aprovar o próprio").
- Permissão por coleção ou por loja de destino.
- Qualquer outra tela além do Mural e da tela de permissões.

## Caminhos considerados
- **A (escolhida pelo dono):** página própria + 5 opções. Fácil de achar e separa Ver de Editar.
- **B:** mais seções dentro do Planejamento de Produto. Mais rápida, mas continua escondida e sem separar Ver de Editar.

## Entrega
Construção → revisão do banco (Opus) e das telas (Sonnet) → prévia 5190 para o dono conferir → deploy pequeno próprio (69º), **antes** dos campos obrigatórios do Deploy E, com liberação do dono.

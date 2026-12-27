# Tarefa 14 — Passo 0 e seção do kit (executor Sonnet 5.5, 27/dez)

**Status: DONE_WITH_CONCERNS** (Passos 1 a 4 feitos; 2 preocupações abaixo).

## O que entrou
- `supabase/consultas/seg_b_passo0.sql` (novo, só leitura, uma consulta só, última linha = VEREDITO). Nove blocos (RLS e `_bkp_`; `modelos`/`parcelas`/`modelo_servico_mo`; ACL dos produtos; 40 pares de loja por coluna; md5; informativas; Realtime; aplicação pela metade; Storage). Usa `to_regclass`/`to_regprocedure`/`has_table_privilege` + `query_to_xml` (sem CREATE FUNCTION, sem tabela temporária, sem nome fixo de `realtime.*`/`storage.*`), então produção sem a tabela dá PARE-RT em vez de morrer. Três situações: ANTES / DEPOIS / MISTO (MISTO = PARE, inclui o FREIO pós-volta). Pinos md5 conferidos contra as migrations e `e2-grade-helpers.ts`/`obrig-5b-md5.ts`: 802 (`pg_get_functiondef`, ANTES/DEPOIS), 7 dependências (`pg_get_functiondef`), 7 funções da (b) (`prosrc`). Itens do carries incluídos: Storage, `_bkp_` com dono/grants, Realtime (CREATE POLICY, LOCK TABLE em tabela e partições, versão, search_path), categorias com grupo de outra loja (dentro dos 40 pares), `relacl`/`attacl`, `trg_aac_real_produto_excluir` e a chave 999890 na aplicação pela metade.
- `docs/regras/deploys-e-volta.md`: subseção "Kit da parte (b)" (Passo 0, ida com travas, 805 em horário calmo, conferências antes da chave com os itens do carries, chave `999890`, "Allow public access" fica ligado, P2b no ar, volta). Troquei a frase "é da Tarefa 14" por ponteiro.
- **Correção pedida pelo coordenador (task-13-review I-1), linha ~176:** a frase "Com a `999802` desfeita, o Regerar volta a poder propor letras de grupo de outra loja" agora diz que isso acontece com a `999801` em FREIO (gatilho de loja em `categorias_produto.grupo_id`) e que a `999802` não muda o Regerar (`_regerar_ref_calcular`). A subseção nova repete a versão correta.

## Passo 0 na cópia (somente leitura, `PGOPTIONS='-c default_transaction_read_only=on'`; ver nota: cópia = (b) já aplicada)
Veredito da cópia: **OK: (b) JA APLICADA (alertas=0, avisos=0)**. Saída completa:

```
parte | item | valor | estado
1 | tabelas de public sem RLS | 0 | OK
1 | tabelas _bkp_ (todas) | 29 (sem RLS: 0) | INFO
1 | _bkp_: _bkp_cad_tecido_orfao_20261209 | ~n/d linhas; RLS=t; dono=postgres; grants a PUBLIC/anon/authenticated=-; papel do kit pode mexer=t | OK
1 | _bkp_: _bkp_cc_a1_vencimento_manual | ~n/d linhas; RLS=t; dono=postgres; grants a PUBLIC/anon/authenticated=-; papel do kit pode mexer=t | OK
1 | _bkp_: _bkp_cc_a2_valor_pago | ~n/d linhas; RLS=t; dono=postgres; grants a PUBLIC/anon/authenticated=-; papel do kit pode mexer=t | OK
1 | _bkp_: _bkp_consumo_limpeza_20261220 | ~14 linhas; RLS=t; dono=postgres; grants a PUBLIC/anon/authenticated=-; papel do kit pode mexer=t | OK
1 | _bkp_: _bkp_custo_previsto | ~289 linhas; RLS=t; dono=postgres; grants a PUBLIC/anon/authenticated=-; papel do kit pode mexer=t | OK
1 | _bkp_: _bkp_e1_grade | ~186 linhas; RLS=t; dono=postgres; grants a PUBLIC/anon/authenticated=-; papel do kit pode mexer=t | OK
1 | _bkp_: _bkp_e2_grade_acerto | ~0 linhas; RLS=t; dono=postgres; grants a PUBLIC/anon/authenticated=-; papel do kit pode mexer=t | OK
1 | _bkp_: _bkp_financeiro_servicos_backfill | ~5 linhas; RLS=t; dono=postgres; grants a PUBLIC/anon/authenticated=-; papel do kit pode mexer=t | OK
1 | _bkp_: _bkp_funcoes_contas_certas | ~n/d linhas; RLS=t; dono=postgres; grants a PUBLIC/anon/authenticated=-; papel do kit pode mexer=t | OK
1 | _bkp_: _bkp_i3c_reprocesso | ~n/d linhas; RLS=t; dono=postgres; grants a PUBLIC/anon/authenticated=-; papel do kit pode mexer=t | OK
1 | _bkp_: _bkp_integracao_tecav_reprocesso | ~0 linhas; RLS=t; dono=postgres; grants a PUBLIC/anon/authenticated=-; papel do kit pode mexer=t | OK
1 | _bkp_: _bkp_l9_preco_congelado | ~n/d linhas; RLS=t; dono=postgres; grants a PUBLIC/anon/authenticated=-; papel do kit pode mexer=t | OK
1 | _bkp_: _bkp_modelo_skus_avrara_20261113_1302 | ~3457 linhas; RLS=t; dono=postgres; grants a PUBLIC/anon/authenticated=-; papel do kit pode mexer=t | OK
1 | _bkp_: _bkp_modelo_skus_avrara_20261113_1303 | ~3457 linhas; RLS=t; dono=postgres; grants a PUBLIC/anon/authenticated=-; papel do kit pode mexer=t | OK
1 | _bkp_: _bkp_mpt_reforma_20261129 | ~n/d linhas; RLS=t; dono=postgres; grants a PUBLIC/anon/authenticated=-; papel do kit pode mexer=t | OK
1 | _bkp_: _bkp_msm_dup_20261113 | ~n/d linhas; RLS=t; dono=postgres; grants a PUBLIC/anon/authenticated=-; papel do kit pode mexer=t | OK
1 | _bkp_: _bkp_ncm_digitos | ~n/d linhas; RLS=t; dono=postgres; grants a PUBLIC/anon/authenticated=-; papel do kit pode mexer=t | OK
1 | _bkp_: _bkp_p137_backfill | ~3 linhas; RLS=t; dono=postgres; grants a PUBLIC/anon/authenticated=-; papel do kit pode mexer=t | OK
1 | _bkp_: _bkp_p214_deficit | ~0 linhas; RLS=t; dono=postgres; grants a PUBLIC/anon/authenticated=-; papel do kit pode mexer=t | OK
1 | _bkp_: _bkp_r13_oc_vinculo | ~70 linhas; RLS=t; dono=postgres; grants a PUBLIC/anon/authenticated=-; papel do kit pode mexer=t | OK
1 | _bkp_: _bkp_r8_titulo_sublinha | ~n/d linhas; RLS=t; dono=postgres; grants a PUBLIC/anon/authenticated=-; papel do kit pode mexer=t | OK
1 | _bkp_: _bkp_r9_exige_pl | ~n/d linhas; RLS=t; dono=postgres; grants a PUBLIC/anon/authenticated=-; papel do kit pode mexer=t | OK
1 | _bkp_: _bkp_r9_pt_legado | ~n/d linhas; RLS=t; dono=postgres; grants a PUBLIC/anon/authenticated=-; papel do kit pode mexer=t | OK
1 | _bkp_: _bkp_urg_r1_tamanho_legado | ~n/d linhas; RLS=t; dono=postgres; grants a PUBLIC/anon/authenticated=-; papel do kit pode mexer=t | OK
1 | _bkp_: _bkp_urg_r1b_enviar | ~527 linhas; RLS=t; dono=postgres; grants a PUBLIC/anon/authenticated=-; papel do kit pode mexer=t | OK
1 | _bkp_: _bkp_vagas_fantasma_2026_11_09_ids | ~112 linhas; RLS=t; dono=postgres; grants a PUBLIC/anon/authenticated=-; papel do kit pode mexer=t | OK
1 | _bkp_: _bkp_vagas_fantasma_2026_11_09_materiais | ~167 linhas; RLS=t; dono=postgres; grants a PUBLIC/anon/authenticated=-; papel do kit pode mexer=t | OK
1 | _bkp_: _bkp_vagas_fantasma_2026_11_09_slots | ~112 linhas; RLS=t; dono=postgres; grants a PUBLIC/anon/authenticated=-; papel do kit pode mexer=t | OK
1 | _bkp_: _bkp_vagas_fantasma_2026_11_09_variantes | ~326 linhas; RLS=t; dono=postgres; grants a PUBLIC/anon/authenticated=-; papel do kit pode mexer=t | OK
1 | sequencias _bkp_*_id_seq | 7 (com grant a PUBLIC/anon/authenticated: 5); decisao: sem REVOKE | INFO
2 | tabela modelo_servico_mo | RLS=t; FORCE=f; policies=0 | INFO
2 | tabela modelos | RLS=t; FORCE=f; policies=7 | INFO
2 | tabela parcelas | RLS=t; FORCE=f; policies=7 | INFO
2 | policy modelos.modgate_del | DELETE para public; USING=tenant_module_enabled('criacao'::text); CHECK=- | INFO
2 | policy modelos.modgate_ins | INSERT para public; USING=-; CHECK=tenant_module_enabled('criacao'::text) | INFO
2 | policy modelos.modgate_upd | UPDATE para public; USING=tenant_module_enabled('criacao'::text); CHECK=- | INFO
2 | policy modelos.tenant_delete | DELETE para authenticated; USING=(tenant_id = get_user_tenant_id()); CHECK=- | INFO
2 | policy modelos.tenant_insert | INSERT para authenticated; USING=-; CHECK=(tenant_id = get_user_tenant_id()) | INFO
2 | policy modelos.tenant_select | SELECT para authenticated; USING=(tenant_id = get_user_tenant_id()); CHECK=- | INFO
2 | policy modelos.tenant_update | UPDATE para authenticated; USING=(tenant_id = get_user_tenant_id()); CHECK=(tenant_id = get_user_tenant_id()) | INFO
2 | policy parcelas.modgate_del | DELETE para public; USING=tenant_module_enabled('financeiro'::text); CHECK=- | INFO
2 | policy parcelas.modgate_ins | INSERT para public; USING=-; CHECK=tenant_module_enabled('financeiro'::text) | INFO
2 | policy parcelas.modgate_upd | UPDATE para public; USING=tenant_module_enabled('financeiro'::text); CHECK=- | INFO
2 | policy parcelas.tenant_delete | DELETE para authenticated; USING=(tenant_id = get_user_tenant_id()); CHECK=- | INFO
2 | policy parcelas.tenant_insert | INSERT para authenticated; USING=-; CHECK=(tenant_id = get_user_tenant_id()) | INFO
2 | policy parcelas.tenant_select | SELECT para authenticated; USING=(tenant_id = get_user_tenant_id()); CHECK=- | INFO
2 | policy parcelas.tenant_update | UPDATE para authenticated; USING=(tenant_id = get_user_tenant_id()); CHECK=(tenant_id = get_user_tenant_id()) | INFO
3 | ACL produtos_acabados | formato=SEM UPDATE de modelo_id (chave ja viva?); relacl={postgres=arwdDxtm/postgres,authenticated=r/postgres,service_role=arwdDxtm/postgres}; attacl(modelo_id/mix_id)=mix_id={authenticated=w/postgres} | INFO
3 | ACL produtos_importados | formato=SEM UPDATE de modelo_id (chave ja viva?); relacl={postgres=arwdDxtm/postgres,authenticated=r/postgres,service_role=arwdDxtm/postgres}; attacl(modelo_id/mix_id)=mix_id={authenticated=w/postgres} | INFO
4 | pares de loja verificados (esperado 40, fora as 6 proprias) | 40 (FK que nao aponta para id: 0; as 6 proprias: 6) | OK
4 | linhas cruzadas (total nos 40 pares) | 0 | OK
4 | categorias com grupo de outra loja (so categorias_produto.grupo_id) | 0 | OK
4 | colunas com gatilho proprio (informativo): produtos_acabados.categoria_tecido_id -> categorias_tecido | 0 linhas cruzadas | INFO
4 | colunas com gatilho proprio (informativo): produtos_acabados.material_aviamento_id -> materiais_aviamento | 0 linhas cruzadas | INFO
4 | colunas com gatilho proprio (informativo): produtos_acabados.modelo_id -> modelos | 0 linhas cruzadas | INFO
4 | colunas com gatilho proprio (informativo): produtos_importados.categoria_tecido_id -> categorias_tecido | 0 linhas cruzadas | INFO
4 | colunas com gatilho proprio (informativo): produtos_importados.material_aviamento_id -> materiais_aviamento | 0 linhas cruzadas | INFO
4 | colunas com gatilho proprio (informativo): produtos_importados.modelo_id -> modelos | 0 linhas cruzadas | INFO
4 | gatilhos proprios vivos (segb801_propria_ausente) | 6 de 6 | OK
5 | 999802: public._ref_montar_sigla(uuid,text,uuid,uuid,uuid,uuid) | DEPOIS (60ef45d2) | OK
5 | 999802: public.fn_modelo_markup_congela() | DEPOIS (c76e5c54) | OK
5 | 999802: public.fn_modelo_ref_auto() | DEPOIS (665defd8) | OK
5 | dependencia: public._grade_comprado_dono(text,uuid) | igual ao esperado (03b53cc3) | OK
5 | dependencia: public._grade_comprado_travar(uuid[],text,uuid[]) | igual ao esperado (94c7861e) | OK
5 | dependencia: public._obrig_antes(uuid[]) | igual ao esperado (c26e4ef1) | OK
5 | dependencia: public._obrig_depois(jsonb,boolean) | igual ao esperado (baabe990) | OK
5 | dependencia: public._salvar_produto_acabado_core(uuid,jsonb,jsonb) | igual ao esperado (56b69738) | OK
5 | dependencia: public._salvar_produto_importado_core(uuid,jsonb,jsonb,jsonb) | igual ao esperado (bed58cba) | OK
5 | dependencia: public._seg_exige_pagina(text[]) | igual ao esperado (ee2e3b2e) | OK
5 | funcao da (b) 801: public.fn_seg_loja_fk() | DEPOIS (237c956e) | OK
5 | funcao da (b) 803: public.fn_seg_card_com_oc() | DEPOIS (e4169028) | OK
5 | funcao da (b) 804: public._criar_produto_no_card_core(text,uuid,jsonb) | DEPOIS (c7e94617) | OK
5 | funcao da (b) 804: public.criar_produto_no_card(text,uuid,jsonb) | DEPOIS (e1bae043) | OK
5 | funcao da (b) 804: public.fn_seg_oc_card_interno() | DEPOIS (ec88802f) | OK
5 | funcao da (b) 804: public.fn_seg_vinculo_origem() | DEPOIS (e048b0ed) | OK
5 | funcao da (b) 807: public.fn_seg_produto_grade_real() | DEPOIS (bc6964dd) | OK
5 | pre-requisito: public._audit_acao(text,text,text,uuid,uuid,text,jsonb,boolean) | existe | OK
5 | pre-requisito: public.get_user_tenant_id() | existe | OK
5 | pre-requisito: public.is_super_admin() | existe | OK
5 | pre-requisito: public.tenant_module_enabled(text) | existe | OK
5 | pre-requisito: tabelas users e user_roles | existem | OK
6 | cards com produto em OC (hoje excluiveis; passam a recusar com card_com_oc) | 146 | INFO
6 | produtos em OC sem card | 3 | INFO
6 | produtos ligados a card de origem INTERNO em qualquer estado (PA / PI) | 0 / 0 (passam a nao entrar em pedido; a linha antiga nao e revalidada) | OK
6 | produtos em estado real sem OC (PA / PI; passam a nao excluir) | 0 / 0 | OK
7 | realtime.messages existe | sim | OK
7 | realtime.messages com RLS ligada | true | OK
7 | realtime.topic() existe | sim | OK
7 | policies no esquema realtime / em realtime.messages / as 2 da (b) (ALERTA = ha policy que nao e da (b): olhar antes) | 2 / 2 / 2 | OK
7 | policy estranha em realtime.messages (segb805_policy_desconhecida) | nenhuma | OK
7 | maior versao de realtime.schema_migrations | 20260606110000 | INFO
7 | dono de realtime.messages | supabase_realtime_admin | INFO
7 | papel do kit pode CREATE POLICY em realtime.messages (e dono, ou superusuario) | true | OK
7 | papel do kit pode LOCK TABLE (UPDATE/DELETE/TRUNCATE) na tabela e nas particoes | 8 de 8 | OK
7 | md5 de realtime.apply_rls | 0335e7b08cfc7e9a188c598586510d32 (copia local: 0335e7b08cfc7e9a188c598586510d32) | OK
7 | private_only de _realtime.tenants | false | INFO
7 | versao do Postgres / search_path do papel do kit | 17.6 / "\$user", public, extensions (a ida compara o texto exato da policy) | INFO
7 | esquema realtime: USAGE de anon / authenticated (conferir tambem no painel: realtime e _realtime FORA da API exposta) | true / true | INFO
8 | modulo 801 | 13 de 13 objetos presentes (completo) | INFO
8 | modulo 802 | 3 de 3 objetos presentes (completo) | INFO
8 | modulo 803 | 3 de 3 objetos presentes (completo) | INFO
8 | modulo 804 | 8 de 8 objetos presentes (completo) | INFO
8 | modulo 805 | 4 de 4 objetos presentes (completo) | INFO
8 | modulo 807 | 3 de 3 objetos presentes (completo) | INFO
8 | chave 999890 (UPDATE de modelo_id revogado de authenticated) | VIVA | INFO
8 | SITUACAO da (b) | DEPOIS (as 6 migrations 801..807 ja estao; chave viva) | OK
9 | storage: buckets publicos / total de buckets | nenhum / 1 | INFO
9 | storage.objects: policies (DELETE) | previa_local_apagar_modelos para authenticated | INFO
9 | storage.objects: policies (INSERT) | previa_local_inserir_modelos para authenticated | INFO
9 | storage.objects: policies (SELECT) | previa_local_ver_modelos para authenticated | INFO
- | resumo | PARE=0; PARE-RT=0; ALERTA=0; AVISO=0; situacao=DEPOIS | INFO
- | VEREDITO | OK: (b) JA APLICADA (alertas=0, avisos=0) | OK
```

## Ensaio de ciclo (banco `segb_ensaio` no mesmo servidor; nada na cópia compartilhada além do `pg_dump`)
Preparo: `CREATE DATABASE segb_ensaio` + `pg_dump -Fc` (cliente do próprio container, PG 17.6; o `pg_dump` 15 do host recusaria) + `pg_restore` com dono e ACL (sem `--no-owner`). 2 erros de restauração, ambos FK de `ocs_etiqueta_itens` (dado, fora da (b)). Comparação ensaio × cópia: 191 tabelas, 1103 funções, 598 gatilhos, 575 policies de `public`, 2 policies e dono/RLS de `realtime.messages`, `realtime.topic()`, `auth.uid()`, 7 extensões, md5 geral das funções de `public` e ACL de anon/authenticated/service_role IGUAIS (única diferença: 110 entradas "só dono" em `relacl`, que o dump grava como NULL; sem efeito).
Passo a passo (cada arquivo com `psql -v ON_ERROR_STOP=1 -f`, código de saída 0 em todos; Passo 0 rodado em cada fase):
1. Ao nascer (chave viva): `OK: (b) JA APLICADA`.
2. Volta LIFO: `999890_down → 999807_down → 999805_down → 999804_down → 999803_down → 999802_down → 999801_down` (rc 0). Passo 0: PARE (FREIO detectado: funções da (b) com texto passa-direto).
3. `_down_drop` com `SET app.confirmo_apagar_seg_b='sim'` de sessão, LIFO `807 → 805 → 804 → 803 → 801` (rc 0). Passo 0: `OK: PONTO DE PARTIDA CERTO para a 999800 (alertas=0, avisos=0)` (ramo ANTES de produção exercitado).
4. Ida `999800 → 801 → 802 → 803 → 804 → 805 → 807` (rc 0; inclui a ida da 804 depois do `_down_drop`, carry da T6). Passo 0: `OK: (b) JA APLICADA` (chave ainda não). Chave `999890` (rc 0): idem, chave viva.
5. Volta só com `_down` (FREIO), mesma ordem (rc 0). Passo 0: PARE (MISTO/FREIO).
6. Ida de novo sobre o FREIO + chave (rc 0). Passo 0: `OK: (b) JA APLICADA`. Contagens finais iguais às do início.
7. Ramos de PARE/AVISO provados com defeitos plantados e depois removidos: tabela sem RLS fora de `_bkp_` = PARE; policy em `modelo_servico_mo` = AVISO; `categorias_produto.grupo_id` com grupo de outra loja (gatilho desligado no ensaio) = PARE com a coluna nomeada; depois de limpar, volta a OK. Plantar linha cruzada com o gatilho ligado dá `loja_diferente: grupo_id` (prova a mais da 999801).
Vitest contra `segb_ensaio`, um arquivo por vez, caminho literal: seg-b-rls-todas 8, seg-b-loja-fk 24, seg-b-loja-fk-drift 4, seg-b-loja-leituras 13, seg-b-card-com-oc 18, seg-b-card-com-oc-corrida 7, seg-b-criar-e-ligar 22, seg-b-criar-e-ligar-corrida 13, seg-b-produto-grade-real 28, seg-b-vinculo-so-rpc 17, seg-b-presenca-policy 13 (tudo verde, 167) e unit erro-mensagem-seg-b 13/13.
Limpeza: `DROP DATABASE segb_ensaio WITH (FORCE)`; a lista de bancos (`pg_database`) depois: `_supabase postgres storage_vectors template0 template1` (o `\l` do psql 15 falha contra PG 17 por coluna `daticulocale`; usei `pg_database`).

## Preocupações
1. **`seg-s1` (14 falhas) e `seg-s5` (9) falham no banco de ensaio** com `s3a_gates: public.salvar_oc_tecido(...) com texto inesperado (md5 ausente)` (guarda da S3a, fora da (b)). Não rodei na cópia compartilhada (regra: nada de DDL de teste lá nesta tarefa); a verificação final da frente precisa rodá-los na cópia para saber se falham lá também. Não foi isolado se é defeito do ensaio ou pré-existente.
2. **Não rodei `seg-b-realtime-e2e`** (depende do serviço Realtime do container, ligado ao banco da cópia, não ao ensaio). A P2b/P1c continuam sendo conferências do roteiro.
3. Decisão do coordenador: depois de uma volta só de `_down` o Passo 0 dá PARE (MISTO); a ida de novo sobre o FREIO funciona, então reaplicar exige o coordenador passar por cima do PARE. Se preferir, dá para reconhecer o FREIO como situação própria.
4. Pré-requisito do Passo 0: roda depois das partes (a), (c) e (d) (os md5 das dependências são do estado pós-E2).

-- Inverso da 20261231650000_auditoria_leitura (Auditoria global, Task 4): apaga as 20 funcoes de leitura. A extensao pg_trgm FICA (o indice da 660000 depende dela; o inverso dos
-- indices e o _down_drop da 660000, que sai ANTES deste). Guarda: cada funcao ou nao existe ou esta no texto DEPOIS (md5); texto desconhecido = P0001 `audg650_down_texto`, NADA muda.
-- Volta LIFO: SITE -> 20261231660000_down_drop (se foi aplicada) -> ESTE. Aplicar FORA de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>.
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';

DO $guarda$
DECLARE
  r record;
  v text;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('public._auditoria_area(text)', '8ee7861b2df3a8b3aeadf4355534a1ea', '_auditoria_area'),
      ('public._auditoria_campo_sensivel(text,text)', '603f7775eecab6da9b4bdb9b9dcfb117', '_auditoria_campo_sensivel'),
      ('public._auditoria_sem_valor(text)', '6015d8b07910c3ae76e698e50fd41c40', '_auditoria_sem_valor'),
      ('public._auditoria_numjson_ok(text,text)', '1f3a33d954cb328b28f2df9bb5e8bfb5', '_auditoria_numjson_ok'),
      ('public._auditoria_dados_mascarados(text,jsonb,integer)', '9fa66f4d249d319e2fd0daf70a3dd992', '_auditoria_dados_mascarados'),
      ('public._auditoria_rotulo_ef(text,text)', '1b7467e4f96ba1ab45b4db1f10dff00d', '_auditoria_rotulo_ef'),
      ('public._auditoria_descricao_segura(text,text,text,text)', '200b6e979a9117e1a2d8d70d266eb9ac', '_auditoria_descricao_segura'),
      ('public._auditoria_origem_ef(text,uuid)', '82c514c73786cc117e91f0d64434e027', '_auditoria_origem_ef'),
      ('public._auditoria_pessoa_nome(uuid,text,text,text,text)', 'b17a9580cfcf02b8d059a731287f92bb', '_auditoria_pessoa_nome'),
      ('public._auditoria_chave(uuid,timestamp with time zone,uuid,text,uuid)', '076e8caa0deb7ed4d527893ef811c0bf', '_auditoria_chave'),
      ('public._auditoria_verbo_ef(text,text,text,jsonb)', '8ad42d761e8daf02791b8a3bf6d21506', '_auditoria_verbo_ef'),
      ('public._auditoria_verbo_grupo(text[])', 'b3faff98bf58ffcac51d8e05d575ccb3', '_auditoria_verbo_grupo'),
      ('public._auditoria_busca_modelos(text,boolean,uuid,uuid)', 'c0cdca5648f3657097f64422b1182c26', '_auditoria_busca_modelos'),
      ('public._auditoria_pode_loja()', '58cb0d3d4a38dc2cf3548a1d72d75811', '_auditoria_pode_loja'),
      ('public._auditoria_where(jsonb,boolean,uuid,boolean)', '0baee379c7df50313d4135225f6d64fe', '_auditoria_where'),
      ('public._auditoria_sql_chaves(text,timestamp with time zone,timestamp with time zone,timestamp with time zone,text,integer)', 'dd18aed86c4ea3ef86645d3a19228e9a', '_auditoria_sql_chaves'),
      ('public._auditoria_sql_linhas(text,text[],timestamp with time zone,timestamp with time zone,boolean,integer)', '328513ff0eb4b4afef848a2c4bf0e6a3', '_auditoria_sql_linhas'),
      ('public.auditoria_listar(jsonb,jsonb,integer)', '67306c6e65933479a6b64829f869e43f', 'auditoria_listar'),
      ('public.auditoria_pessoas(uuid)', '996d490cefbf8243ef0869a850033e70', 'auditoria_pessoas'),
      ('public.auditoria_falhas_listar(integer,uuid)', 'ab5c2139c88b80e1aee8c7a599f2a03d', 'auditoria_falhas_listar')
    ) AS x(sig, depois, nome) LOOP
    IF to_regprocedure(r.sig) IS NOT NULL THEN
      v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
      IF v <> r.depois THEN
        RAISE EXCEPTION 'audg650_down_texto: % esta com texto desconhecido (md5 %) - nada foi mudado', r.sig, v USING ERRCODE = 'P0001';
      END IF;
    END IF;
  END LOOP;
END
$guarda$;

DROP FUNCTION IF EXISTS public.auditoria_falhas_listar(integer,uuid);
DROP FUNCTION IF EXISTS public.auditoria_pessoas(uuid);
DROP FUNCTION IF EXISTS public.auditoria_listar(jsonb,jsonb,integer);
DROP FUNCTION IF EXISTS public._auditoria_sql_linhas(text,text[],timestamp with time zone,timestamp with time zone,boolean,integer);
DROP FUNCTION IF EXISTS public._auditoria_sql_chaves(text,timestamp with time zone,timestamp with time zone,timestamp with time zone,text,integer);
DROP FUNCTION IF EXISTS public._auditoria_where(jsonb,boolean,uuid,boolean);
DROP FUNCTION IF EXISTS public._auditoria_pode_loja();
DROP FUNCTION IF EXISTS public._auditoria_busca_modelos(text,boolean,uuid,uuid);
DROP FUNCTION IF EXISTS public._auditoria_verbo_grupo(text[]);
DROP FUNCTION IF EXISTS public._auditoria_verbo_ef(text,text,text,jsonb);
DROP FUNCTION IF EXISTS public._auditoria_chave(uuid,timestamp with time zone,uuid,text,uuid);
DROP FUNCTION IF EXISTS public._auditoria_pessoa_nome(uuid,text,text,text,text);
DROP FUNCTION IF EXISTS public._auditoria_origem_ef(text,uuid);
DROP FUNCTION IF EXISTS public._auditoria_descricao_segura(text,text,text,text);
DROP FUNCTION IF EXISTS public._auditoria_rotulo_ef(text,text);
DROP FUNCTION IF EXISTS public._auditoria_dados_mascarados(text,jsonb,integer);
DROP FUNCTION IF EXISTS public._auditoria_numjson_ok(text,text);
DROP FUNCTION IF EXISTS public._auditoria_sem_valor(text);
DROP FUNCTION IF EXISTS public._auditoria_campo_sensivel(text,text);
DROP FUNCTION IF EXISTS public._auditoria_area(text);

DO $pos$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname IN ('_auditoria_area', '_auditoria_campo_sensivel', '_auditoria_sem_valor', '_auditoria_numjson_ok', '_auditoria_dados_mascarados', '_auditoria_rotulo_ef', '_auditoria_descricao_segura', '_auditoria_origem_ef', '_auditoria_pessoa_nome', '_auditoria_chave', '_auditoria_verbo_ef', '_auditoria_verbo_grupo', '_auditoria_busca_modelos', '_auditoria_pode_loja', '_auditoria_where', '_auditoria_sql_chaves', '_auditoria_sql_linhas', 'auditoria_listar', 'auditoria_pessoas', 'auditoria_falhas_listar')) THEN
    RAISE EXCEPTION 'audg650_down_pos: sobrou funcao da 650000' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';
COMMIT;

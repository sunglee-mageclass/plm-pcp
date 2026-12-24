-- DROP opcional das 10 funcoes da 994000 (regua, veredito e limite da D9): _obrig_unidades, _obrig_cfg, _obrig_ativo, _obrig_na_comprado, _obrig_colunas_efetivas, _obrig_exigidos, _obrig_veredito, _obrig_limite_puro,
-- _obrig_destino_ok, _obrig_capar_derivacao (todas com argumentos; nenhum dado e apagado: sao funcoes puras ou de leitura).
-- Rode SO depois dos _down_drop das migrations seguintes (998000, 997000, 996000, 995700, 995000) e dos _down de 998500 e 995500 (elas CITAM estas funcoes): a guarda abaixo recusa enquanto QUALQUER outra funcao de public
-- ainda citar o NOME de uma das 10 seguido de abre-parenteses. Nao procura o prefixo solto: as 3 funcoes da 993000 (catalogo, o _core e o wrapper) existem ate o _down_drop da 993000, que e o ULTIMO da fila.
-- Idempotente (DROP IF EXISTS; 2x = no-op). Sem trava de tabela: qualquer horario.
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

DO $guarda$
DECLARE
  n text;
BEGIN
  SELECT string_agg(p.oid::regprocedure::text, ', ' ORDER BY p.proname) INTO n
    FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace AND p.prokind = 'f'
     AND p.proname <> ALL (ARRAY['_obrig_unidades', '_obrig_na_comprado', '_obrig_cfg', '_obrig_ativo', '_obrig_colunas_efetivas', '_obrig_exigidos', '_obrig_veredito', '_obrig_limite_puro', '_obrig_destino_ok', '_obrig_capar_derivacao'])
     AND p.prosrc ~ '\m(_obrig_unidades|_obrig_na_comprado|_obrig_cfg|_obrig_ativo|_obrig_colunas_efetivas|_obrig_exigidos|_obrig_veredito|_obrig_limite_puro|_obrig_destino_ok|_obrig_capar_derivacao)\s*\(';
  IF n IS NOT NULL THEN
    RAISE EXCEPTION 'obrig994_down_drop: funcoes ainda citam as da 994000 (%) - rode antes os _down_drop das migrations seguintes (LIFO)', n USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

DROP FUNCTION IF EXISTS public._obrig_capar_derivacao(jsonb, text[], jsonb, jsonb);
DROP FUNCTION IF EXISTS public._obrig_destino_ok(text[], text, text);
DROP FUNCTION IF EXISTS public._obrig_limite_puro(text[], jsonb, jsonb, text);
DROP FUNCTION IF EXISTS public._obrig_veredito(text[], jsonb, text[], boolean);
DROP FUNCTION IF EXISTS public._obrig_exigidos(uuid, boolean, text);
DROP FUNCTION IF EXISTS public._obrig_colunas_efetivas(uuid, boolean, text[]);
DROP FUNCTION IF EXISTS public._obrig_ativo(uuid);
DROP FUNCTION IF EXISTS public._obrig_cfg(uuid);
DROP FUNCTION IF EXISTS public._obrig_na_comprado();
DROP FUNCTION IF EXISTS public._obrig_unidades();

COMMIT;

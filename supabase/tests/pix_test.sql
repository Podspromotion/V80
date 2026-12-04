-- Permissões e troca atômica das credenciais Pix. Rode com: npx supabase test db
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

-- Começa do zero mesmo com dados locais (tudo volta no rollback do fim).
delete from public.pix_historico;
delete from public.pix_credenciais;
delete from public.admins;

-- Usuários de teste: um admin e um comum.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'pgtap-admin@teste.invalid'),
  ('00000000-0000-0000-0000-0000000000b2', 'pgtap-comum@teste.invalid');
insert into public.admins (user_id) values ('00000000-0000-0000-0000-0000000000a1');

-- Chaves e códigos usados abaixo.
-- K1 = chave do exemplo do manual do Banco Central; EX = copia-e-cola desse exemplo.
create temp table t (k1 uuid, k2 uuid, ex text, ex_bad_crc text);
insert into t values (
  '123e4567-e12b-12d1-a456-426655440000',
  '0f0e0d0c-0b0a-4908-8706-050403020100',
  '00020126580014br.gov.bcb.pix0136123e4567-e12b-12d1-a456-4266554400005204000053039865802BR5913Fulano de Tal6008BRASILIA62070503***63041D3D',
  '00020126580014br.gov.bcb.pix0136123e4567-e12b-12d1-a456-4266554400005204000053039865802BR5913Fulano de Tal6008BRASILIA62070503***63040000'
);
grant select on t to anon, authenticated;

-- CRC no banco igual ao do navegador.
select is(public.pix_crc16('123456789'), '29B1', 'crc16 vetor padrão');
select is(public.pix_chave_de((select ex from t)), '123e4567-e12b-12d1-a456-426655440000', 'lê a chave do copia-e-cola');

-- Bucket do PNG.
select is((select public from storage.buckets where id = 'pix-qr'), false, 'bucket pix-qr é privado');
select is((select file_size_limit from storage.buckets where id = 'pix-qr'), 1048576::bigint, 'bucket pix-qr até 1 MB');
select is((select allowed_mime_types from storage.buckets where id = 'pix-qr'), array['image/png'], 'bucket pix-qr só PNG');

-- 1. Visitante (anon): só a visão pública.
set local role anon;
set local request.jwt.claims = '{"role":"anon"}';
select lives_ok('select * from public.pix_ativo', 'anon lê pix_ativo');
select is((select count(*) from public.pix_ativo), 0::bigint, 'sem credencial ativa ainda');
select throws_ok('select * from public.pix_credenciais', '42501', null, 'anon não lê pix_credenciais');
select throws_ok('select * from public.pix_historico', '42501', null, 'anon não lê pix_historico');
select throws_ok('select * from public.pix_historico_lista', '42501', null, 'anon não lê o histórico do painel');
select throws_ok($$insert into public.pix_credenciais (chave, titular, cidade, banco, ativa) values ('123e4567-e12b-12d1-a456-426655440000', 'A', 'B', 'C', true)$$, '42501', null, 'anon não insere credencial');
select throws_ok($$select public.trocar_pix('123e4567-e12b-12d1-a456-426655440000', 'A', 'B', 'Banco')$$, '42501', null, 'anon não chama trocar_pix');
reset role;

-- 2. Usuário logado que não é admin, mesmo com 2FA.
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000b2","role":"authenticated","aal":"aal2"}';
select throws_ok($$select public.trocar_pix('123e4567-e12b-12d1-a456-426655440000', 'A', 'B', 'Banco')$$, 'P0001', 'nao_autorizado', 'comum não troca');
select is((select count(*) from public.pix_historico_lista), 0::bigint, 'comum não vê o histórico');
select throws_ok($$insert into storage.objects (bucket_id, name) values ('pix-qr', 'x.png')$$, '42501', null, 'comum não envia PNG');
reset role;

-- 3. Admin sem 2FA.
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated","aal":"aal1"}';
select throws_ok($$select public.trocar_pix('123e4567-e12b-12d1-a456-426655440000', 'A', 'B', 'Banco')$$, 'P0001', 'sem_2fa', 'admin sem 2FA não troca');
reset role;

-- 4 a 7. Admin com 2FA.
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated","aal":"aal2"}';

select throws_ok($$select public.trocar_pix((select k2 from t), 'Loja', 'Milano', 'Banco', (select ex from t))$$, 'P0001', 'chave_diferente', 'copia-e-cola de outra chave');
select throws_ok($$select public.trocar_pix((select k1 from t), 'Loja', 'Milano', 'Banco', (select ex_bad_crc from t))$$, 'P0001', 'copia_cola_invalido', 'copia-e-cola com CRC errado');
select throws_ok($$select public.trocar_pix((select k1 from t), 'Loja', 'Milano', 'Banco', 'https://example.com')$$, 'P0001', 'copia_cola_invalido', 'copia-e-cola que não é Pix');
select throws_ok($$select public.trocar_pix((select k1 from t), repeat('A', 26), 'Milano', 'Banco')$$, 'P0001', 'titular_invalido', 'titular com 26 caracteres');
select throws_ok($$select public.trocar_pix((select k1 from t), '   ', 'Milano', 'Banco')$$, 'P0001', 'titular_invalido', 'titular vazio');
select throws_ok($$select public.trocar_pix((select k1 from t), 'Loja', repeat('B', 16), 'Banco')$$, 'P0001', 'cidade_invalida', 'cidade com 16 caracteres');
select throws_ok($$select public.trocar_pix((select k1 from t), 'Loja', 'Milano', '')$$, 'P0001', 'banco_invalido', 'banco vazio');

select lives_ok($$insert into storage.objects (bucket_id, name) values ('pix-qr', 'a.png')$$, 'admin envia PNG');
select lives_ok($$select public.trocar_pix((select k1 from t), 'Fulano de Tal', 'BRASILIA', 'Banco A', (select ex from t), 'a.png')$$, 'primeira troca');
select lives_ok($$select public.trocar_pix((select k2 from t), 'Loja', 'Milano', 'Banco B')$$, 'segunda troca');
reset role;

set local role anon;
set local request.jwt.claims = '{"role":"anon"}';
select results_eq(
  'select chave, titular, cidade from public.pix_ativo',
  $$values ('0f0e0d0c-0b0a-4908-8706-050403020100'::uuid, 'Loja'::text, 'Milano'::text)$$,
  'pix_ativo mostra a segunda'
);
reset role;

select is((select count(*) from public.pix_credenciais where ativa), 1::bigint, 'uma só ativa');
select is((select copia_cola_enviado from public.pix_credenciais where chave = (select k1 from t)), (select ex from t), 'copia-e-cola guardado');
select is((select png_path from public.pix_credenciais where chave = (select k1 from t)), 'a.png', 'caminho do PNG guardado');
select results_eq(
  'select acao from public.pix_historico order by id',
  $$values ('ativada'::text), ('desativada'::text), ('ativada'::text)$$,
  'histórico na ordem da troca'
);

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated","aal":"aal2"}';
select results_eq(
  'select acao, banco, feito_por_email from public.pix_historico_lista',
  $$values ('ativada'::text, 'Banco B'::text, 'pgtap-admin@teste.invalid'::text), ('desativada'::text, 'Banco A'::text, 'pgtap-admin@teste.invalid'::text), ('ativada'::text, 'Banco A'::text, 'pgtap-admin@teste.invalid'::text)$$,
  'histórico do painel, mais recente primeiro'
);
select is((select chave_mascarada from public.pix_historico_lista limit 1), '0f0e0d0c…0100', 'chave mascarada');
select throws_ok('update public.pix_historico set acao = $$x$$', '42501', null, 'histórico não aceita update');
select throws_ok('delete from public.pix_historico', '42501', null, 'histórico não aceita delete');
select throws_ok('update public.pix_credenciais set ativa = false', '42501', null, 'admin não edita credencial direto');
reset role;

select * from finish();
rollback;

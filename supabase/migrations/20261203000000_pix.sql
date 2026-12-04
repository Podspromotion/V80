-- Credenciais Pix trocadas pelo painel, com histórico só de inclusão.
-- O site público lê só a visão pix_ativo; a escrita passa só por trocar_pix (admin + 2FA).

-- ---------------------------------------------------------------- tabelas

create table public.admins (
  user_id uuid primary key references auth.users (id) on delete cascade
);

create table public.pix_credenciais (
  id bigint generated always as identity primary key,
  chave uuid not null,
  titular text not null check (titular ~ '^[A-Za-z0-9 ]{1,25}$'),
  cidade text not null check (cidade ~ '^[A-Za-z0-9 ]{1,15}$'),
  banco text not null check (char_length(banco) between 2 and 60),
  copia_cola_enviado text,
  png_path text,
  ativa boolean not null default false,
  criada_em timestamptz not null default now(),
  criada_por uuid references auth.users (id) on delete set null
);

-- No máximo uma credencial ativa.
create unique index pix_credenciais_uma_ativa on public.pix_credenciais (ativa) where ativa;

create table public.pix_historico (
  id bigint generated always as identity primary key,
  credencial_id bigint not null references public.pix_credenciais (id),
  acao text not null check (acao in ('ativada', 'desativada')),
  feito_em timestamptz not null default now(),
  feito_por uuid references auth.users (id) on delete set null,
  antes jsonb,
  depois jsonb
);

alter table public.admins enable row level security;
alter table public.pix_credenciais enable row level security;
alter table public.pix_historico enable row level security;

-- Ninguém de fora acessa as tabelas direto (o Supabase concede tudo por padrão).
revoke all on table public.admins, public.pix_credenciais, public.pix_historico from anon, authenticated;
revoke update, delete, truncate on table public.pix_historico from service_role;

-- ---------------------------------------------------------------- funções auxiliares

-- CRC16-CCITT-FALSE do BR Code, igual a js/pix.js.
create function public.pix_crc16(t text) returns text
language plpgsql immutable set search_path = pg_catalog
as $$
declare
  b bytea := convert_to(t, 'UTF8');
  crc int := 65535;
begin
  for i in 0 .. length(b) - 1 loop
    crc := crc # (get_byte(b, i) << 8);
    for j in 1 .. 8 loop
      if (crc & 32768) <> 0 then
        crc := ((crc << 1) # 4129) & 65535;
      else
        crc := (crc << 1) & 65535;
      end if;
    end loop;
  end loop;
  return upper(lpad(to_hex(crc), 4, '0'));
end
$$;

-- Valor do campo `wanted` numa sequência TLV (id 2 dígitos + tamanho 2 dígitos); null se quebrada ou ausente.
create function public.pix_tlv(s text, wanted text) returns text
language plpgsql immutable set search_path = pg_catalog
as $$
declare
  i int := 1;
  len int;
begin
  if s is null then return null; end if;
  while i <= length(s) loop
    if i + 3 > length(s) or substr(s, i + 2, 2) !~ '^\d{2}$' then return null; end if;
    len := substr(s, i + 2, 2)::int;
    if i + 3 + len > length(s) then return null; end if;
    if substr(s, i, 2) = wanted then return substr(s, i + 4, len); end if;
    i := i + 4 + len;
  end loop;
  return null;
end
$$;

-- Chave do Pix estático dentro de um copia-e-cola (campo 26, subcampo 01).
create function public.pix_chave_de(code text) returns text
language sql immutable set search_path = pg_catalog, public
as $$
  select public.pix_tlv(public.pix_tlv(code, '26'), '01')
$$;

create function public.is_admin() returns boolean
language sql stable security definer set search_path = public, pg_temp
as $$
  select coalesce(auth.jwt() ->> 'aal', '') = 'aal2'
     and exists (select 1 from public.admins where user_id = auth.uid())
$$;

-- ---------------------------------------------------------------- troca atômica

create function public.trocar_pix(
  p_chave uuid,
  p_titular text,
  p_cidade text,
  p_banco text,
  p_copia_cola text default null,
  p_png_path text default null
) returns bigint
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_titular text := btrim(coalesce(p_titular, ''));
  v_cidade text := btrim(coalesce(p_cidade, ''));
  v_banco text := btrim(coalesce(p_banco, ''));
  v_code text := nullif(regexp_replace(coalesce(p_copia_cola, ''), '^\s+|\s+$', '', 'g'), '');
  v_acc text;
  v_old public.pix_credenciais;
  v_new public.pix_credenciais;
begin
  if not exists (select 1 from public.admins where user_id = auth.uid()) then
    raise exception 'nao_autorizado' using errcode = 'P0001';
  end if;
  if coalesce(auth.jwt() ->> 'aal', '') <> 'aal2' then
    raise exception 'sem_2fa' using errcode = 'P0001';
  end if;

  if p_chave is null then raise exception 'chave_invalida' using errcode = 'P0001'; end if;
  if v_titular !~ '^[A-Za-z0-9 ]{1,25}$' then raise exception 'titular_invalido' using errcode = 'P0001'; end if;
  if v_cidade !~ '^[A-Za-z0-9 ]{1,15}$' then raise exception 'cidade_invalida' using errcode = 'P0001'; end if;
  if char_length(v_banco) not between 2 and 60 then raise exception 'banco_invalido' using errcode = 'P0001'; end if;

  if v_code is not null then
    v_acc := public.pix_tlv(v_code, '26');
    if v_code !~ '^000201' or v_code !~ '6304[0-9A-Fa-f]{4}$'
       or public.pix_tlv(v_code, '63') is null
       or public.pix_crc16(left(v_code, -4)) <> upper(right(v_code, 4))
       or lower(coalesce(public.pix_tlv(v_acc, '00'), '')) <> 'br.gov.bcb.pix'
       or public.pix_tlv(v_acc, '01') is null then
      raise exception 'copia_cola_invalido' using errcode = 'P0001';
    end if;
    if lower(public.pix_tlv(v_acc, '01')) <> p_chave::text then
      raise exception 'chave_diferente' using errcode = 'P0001';
    end if;
  end if;

  if p_png_path is not null and not exists (
    select 1 from storage.objects where bucket_id = 'pix-qr' and name = p_png_path
  ) then
    raise exception 'png_invalido' using errcode = 'P0001';
  end if;

  perform pg_advisory_xact_lock(hashtext('trocar_pix'));

  update public.pix_credenciais set ativa = false where ativa returning * into v_old;
  if found then
    insert into public.pix_historico (credencial_id, acao, feito_por, antes)
    values (v_old.id, 'desativada', auth.uid(), to_jsonb(v_old) - 'copia_cola_enviado');
  end if;

  insert into public.pix_credenciais (chave, titular, cidade, banco, copia_cola_enviado, png_path, ativa, criada_por)
  values (p_chave, v_titular, v_cidade, v_banco, v_code, p_png_path, true, auth.uid())
  returning * into v_new;

  insert into public.pix_historico (credencial_id, acao, feito_por, depois)
  values (v_new.id, 'ativada', auth.uid(), to_jsonb(v_new) - 'copia_cola_enviado');

  return v_new.id;
end
$$;

revoke execute on function public.pix_crc16(text), public.pix_tlv(text, text), public.pix_chave_de(text)
  from public, anon, authenticated;
revoke execute on function public.is_admin(), public.trocar_pix(uuid, text, text, text, text, text) from public, anon;
grant execute on function public.is_admin(), public.trocar_pix(uuid, text, text, text, text, text) to authenticated;

-- ---------------------------------------------------------------- visões

-- Única coisa que o site público lê.
create view public.pix_ativo with (security_barrier = true) as
  select chave, titular, cidade, criada_em as atualizada_em
  from public.pix_credenciais
  where ativa;

revoke all on public.pix_ativo from anon, authenticated;
grant select on public.pix_ativo to anon, authenticated;

-- Histórico para o painel: só aparece para admin com 2FA.
create view public.pix_historico_lista with (security_barrier = true) as
  select h.feito_em,
         u.email::text as feito_por_email,
         h.acao,
         c.banco,
         c.titular,
         left(c.chave::text, 8) || '…' || right(c.chave::text, 4) as chave_mascarada
  from public.pix_historico h
  join public.pix_credenciais c on c.id = h.credencial_id
  left join auth.users u on u.id = h.feito_por
  where public.is_admin()
  order by h.id desc;

revoke all on public.pix_historico_lista from anon, authenticated;
grant select on public.pix_historico_lista to authenticated;

-- ---------------------------------------------------------------- PNG do QR

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('pix-qr', 'pix-qr', false, 1048576, array['image/png'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

create policy "pix-qr: admin envia" on storage.objects
  for insert to authenticated with check (bucket_id = 'pix-qr' and public.is_admin());
create policy "pix-qr: admin vê" on storage.objects
  for select to authenticated using (bucket_id = 'pix-qr' and public.is_admin());
create policy "pix-qr: admin apaga" on storage.objects
  for delete to authenticated using (bucket_id = 'pix-qr' and public.is_admin());

-- =====================================================================
-- SM Express — FECHAMENTO DO BANCO (RLS + RPCs) — 13/12/2026
-- Projeto Supabase de produção: pblyfswgaskqgsbnkquy (conta suporte)
--
-- O QUE FAZ
--   Fecha as 6 tabelas que hoje têm policy pública "for all using(true)":
--   - anon (chave pública do site): só INSERT restrito em pedido novo,
--     cadastro de prestador pendente e avaliação. Sem leitura/alteração.
--   - authenticated: só lê/altera quem for admin (e-mail na lista de
--     public.is_sm_admin()). Login comum não enxerga nada.
--   - prestador aprovado e cliente acompanhando pedido: via RPCs
--     security definer que devolvem só campos sanitizados.
--
-- NÃO apaga dados (os prestadores pendentes continuam lá).
-- Idempotente: pode rodar de novo. Transacional: ou aplica tudo, ou nada.
-- Rollback: fechamento-banco-rollback-2026-12-13.sql
--
-- ⚠️ PRÉ-REQUISITOS NO APP (aplicar SÓ junto com o app adaptado, senão
-- o site quebra — hoje ele lê/escreve tudo com a chave pública):
--   1. Painel admin logado de verdade no Supabase Auth com um dos
--      e-mails de is_sm_admin() (senão o painel fica vazio).
--   2. Pedido do cliente: INSERT simples (upsert exige UPDATE e vai
--      falhar para anon). Avaliação: idem, INSERT simples.
--   3. Cadastro/atualização de prestador: chamar a RPC
--      submit_professional_profile(p) em vez de upsert direto.
--   4. Quadro do prestador / envio de proposta / acompanhamento do
--      cliente: RPCs get_provider_board, submit_provider_quote e
--      get_client_request_summary.
--   Antes de aplicar: backup/exportação e teste em cópia do projeto.
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- 1. Quem é admin: e-mail do JWT do Supabase Auth
-- ---------------------------------------------------------------------
create or replace function public.is_sm_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select lower(coalesce(auth.jwt() ->> 'email', '')) in (
    'suportesmservicos@gmail.com',
    'rmonteir75@gmail.com'
  );
$$;

revoke all on function public.is_sm_admin() from public;
grant execute on function public.is_sm_admin() to authenticated;

-- ---------------------------------------------------------------------
-- 2. RLS ligado nas 6 tabelas e remoção das policies públicas antigas
--    (nomes do schema atual e das versões antigas do repo/modal)
-- ---------------------------------------------------------------------
alter table public.users enable row level security;
alter table public.professional_profiles enable row level security;
alter table public.service_requests enable row level security;
alter table public.commission_charges enable row level security;
alter table public.payment_gateway_settings enable row level security;
alter table public.service_reviews enable row level security;

drop policy if exists "Allow public access on users" on public.users;
drop policy if exists "Public Read/Write users" on public.users;
drop policy if exists "Allow public read access on users" on public.users;
drop policy if exists "Allow public insert/update on users" on public.users;
drop policy if exists "SM admin full access on users" on public.users;

drop policy if exists "Allow public access on professional_profiles" on public.professional_profiles;
drop policy if exists "Public Read/Write professional_profiles" on public.professional_profiles;
drop policy if exists "SM admin full access on professional_profiles" on public.professional_profiles;
drop policy if exists "SM anon insert professional_profiles" on public.professional_profiles;

drop policy if exists "Allow public access on service_requests" on public.service_requests;
drop policy if exists "Public Read/Write service_requests" on public.service_requests;
drop policy if exists "SM admin full access on service_requests" on public.service_requests;
drop policy if exists "SM anon insert service_requests" on public.service_requests;

drop policy if exists "Allow public access on commission_charges" on public.commission_charges;
drop policy if exists "Public Read/Write commission_charges" on public.commission_charges;
drop policy if exists "SM admin full access on commission_charges" on public.commission_charges;

drop policy if exists "Allow public access on payment_gateway_settings" on public.payment_gateway_settings;
drop policy if exists "Public Read/Write payment_gateway_settings" on public.payment_gateway_settings;
drop policy if exists "SM admin full access on payment_gateway_settings" on public.payment_gateway_settings;

drop policy if exists "Allow public access on service_reviews" on public.service_reviews;
drop policy if exists "Public Read/Write service_reviews" on public.service_reviews;
drop policy if exists "SM admin full access on service_reviews" on public.service_reviews;
drop policy if exists "SM anon insert service_reviews" on public.service_reviews;

-- ---------------------------------------------------------------------
-- 3. Admin autenticado: acesso total nas 6 tabelas
-- ---------------------------------------------------------------------
create policy "SM admin full access on users"
  on public.users for all to authenticated
  using (public.is_sm_admin()) with check (public.is_sm_admin());

create policy "SM admin full access on professional_profiles"
  on public.professional_profiles for all to authenticated
  using (public.is_sm_admin()) with check (public.is_sm_admin());

create policy "SM admin full access on service_requests"
  on public.service_requests for all to authenticated
  using (public.is_sm_admin()) with check (public.is_sm_admin());

create policy "SM admin full access on commission_charges"
  on public.commission_charges for all to authenticated
  using (public.is_sm_admin()) with check (public.is_sm_admin());

create policy "SM admin full access on payment_gateway_settings"
  on public.payment_gateway_settings for all to authenticated
  using (public.is_sm_admin()) with check (public.is_sm_admin());

create policy "SM admin full access on service_reviews"
  on public.service_reviews for all to authenticated
  using (public.is_sm_admin()) with check (public.is_sm_admin());

-- ---------------------------------------------------------------------
-- 4. Anon: INSERT apenas, restrito. Sem policy de leitura/alteração.
--    users, commission_charges e payment_gateway_settings: nada p/ anon.
-- ---------------------------------------------------------------------

-- Pedido novo do cliente: nasce aguardando orçamento, sem preço,
-- sem prestador atribuído e sem propostas pré-injetadas.
create policy "SM anon insert service_requests"
  on public.service_requests for insert to anon, authenticated
  with check (
    status in ('aguardando_orcamentos', 'pendente_orcamento', 'solicitado')
    and quoted_price is null
    and provider_amount is null
    and margin_amount is null
    and (margin_percent is null or margin_percent = 20)
    and assigned_professional is null
    and assigned_professional_id is null
    and selected_quote_id is null
    and work_order is null
    and admin_notes is null
    and rating is null
    and client_feedback is null
    and provider_confirmed_at is null
    and provider_confirmation is null
    and (provider_quotes is null or provider_quotes = '[]'::jsonb)
  );

-- Cadastro de prestador: nasce pendente/em análise, sem reputação
-- forjada (rating até 5 e nenhum serviço concluído — o app manda 5/0).
create policy "SM anon insert professional_profiles"
  on public.professional_profiles for insert to anon, authenticated
  with check (
    status in ('pendente_aprovacao', 'em_analise')
    and (rating is null or (rating >= 0 and rating <= 5))
    and (completed_services is null or completed_services = 0)
    and cpf_cnpj is null and rg_ie is null
    and doc_front_url is null and doc_back_url is null
    and proof_address_url is null and criminal_record_url is null
    and bank_name is null and bank_agency is null
    and bank_account_number is null and bank_pix_key is null
    and digital_signature is null
  );

-- Avaliação: insert livre (stars/rating 1–5 já são check da tabela).
create policy "SM anon insert service_reviews"
  on public.service_reviews for insert to anon, authenticated
  with check (true);

-- ---------------------------------------------------------------------
-- 4b. Grants de tabela: tirar o padrão aberto do Supabase e conceder
--     só o necessário. authenticated ganha DML nas 6 (a RLS filtra
--     quem é admin); NÃO ganha "all privileges" de propósito, porque
--     TRUNCATE não passa por RLS. service_role não é tocado (bypassa
--     RLS por desenho — chave secreta, nunca vai ao site).
-- ---------------------------------------------------------------------
revoke all on table public.users from public, anon, authenticated;
revoke all on table public.professional_profiles from public, anon, authenticated;
revoke all on table public.service_requests from public, anon, authenticated;
revoke all on table public.commission_charges from public, anon, authenticated;
revoke all on table public.payment_gateway_settings from public, anon, authenticated;
revoke all on table public.service_reviews from public, anon, authenticated;

grant insert on table public.service_requests to anon;
grant insert on table public.professional_profiles to anon;
grant insert on table public.service_reviews to anon;

grant select, insert, update, delete on table public.users to authenticated;
grant select, insert, update, delete on table public.professional_profiles to authenticated;
grant select, insert, update, delete on table public.service_requests to authenticated;
grant select, insert, update, delete on table public.commission_charges to authenticated;
grant select, insert, update, delete on table public.payment_gateway_settings to authenticated;
grant select, insert, update, delete on table public.service_reviews to authenticated;

-- =====================================================================
-- 5. RPCs (security definer, search_path fixo)
--    Telefone é comparado só pelos dígitos, últimos 11 (aceita com ou
--    sem o 55): right(regexp_replace(coalesce(x,''),'\D','','g'),11)
-- =====================================================================

-- ---------------------------------------------------------------------
-- 5a. submit_professional_profile(p jsonb) -> id
--     Cadastro/atualização pública do prestador (substitui o upsert).
--     Aceita chaves do payload atual do app (full_name, main_category,
--     sub_categories, zip_code, neighborhood, bio, photo_url...) e as
--     camelCase do perfil (fullName, categories, cep, notes, photoUrl).
--     - Novo: entra pendente_aprovacao/em_analise, rating 5, 0 serviços.
--     - Existente: só atualiza se o WhatsApp conferir com o gravado;
--       NUNCA altera status/rating/serviços (aprovação é do admin).
--     - Campos sensíveis vindos do público são IGNORADOS: cpf_cnpj,
--       rg_ie, documentos, endereço completo (rua/número), banco/Pix,
--       assinatura. Isso só o admin grava, pelo painel logado.
-- ---------------------------------------------------------------------
create or replace function public.submit_professional_profile(p jsonb)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id          text := nullif(btrim(coalesce(p ->> 'id', '')), '');
  v_full_name   text := nullif(btrim(coalesce(p ->> 'full_name', p ->> 'fullName', '')), '');
  v_trade_name  text := nullif(btrim(coalesce(p ->> 'trade_name', p ->> 'tradeName', '')), '');
  v_phone       text := nullif(btrim(coalesce(p ->> 'phone', '')), '');
  v_whatsapp    text := nullif(btrim(coalesce(p ->> 'whatsapp', p ->> 'phone', '')), '');
  v_digits      text := right(regexp_replace(coalesce(v_whatsapp, ''), '\D', '', 'g'), 11);
  v_email       text := nullif(btrim(coalesce(p ->> 'email', '')), '');
  v_city        text := nullif(btrim(coalesce(p ->> 'city', '')), '');
  v_state       text := case
                           when btrim(coalesce(p ->> 'state', '')) ~ '^[A-Za-z]{2}$'
                           then upper(btrim(p ->> 'state'))
                         end;
  v_zip         text := nullif(btrim(coalesce(p ->> 'zip_code', p ->> 'cep', '')), '');
  v_neighborhood text := nullif(btrim(coalesce(p ->> 'neighborhood', '')), '');
  v_main        text := nullif(btrim(coalesce(
                           p ->> 'main_category', p ->> 'mainCategory',
                           p ->> 'category_id', p ->> 'category', '')), '');
  v_bio         text := nullif(coalesce(p ->> 'bio', p ->> 'notes', ''), '');
  v_photo       text := nullif(btrim(coalesce(
                           p ->> 'photo_url', p ->> 'photoUrl',
                           p ->> 'photo_3x4_url', p ->> 'photo3x4Url', '')), '');
  v_categories  text[];
  v_existing    public.professional_profiles%rowtype;
  v_stored_digits text;
begin
  if v_id is null or length(v_id) > 64 then
    raise exception 'id_invalido' using errcode = '22023';
  end if;

  -- Categorias: sub_categories ou categories (array JSON de textos)
  if jsonb_typeof(coalesce(p -> 'sub_categories', p -> 'categories')) = 'array' then
    select array_agg(left(elem, 100) order by ord)
      into v_categories
      from jsonb_array_elements_text(coalesce(p -> 'sub_categories', p -> 'categories'))
           with ordinality as t(elem, ord)
     where ord <= 20 and btrim(elem) <> '';
  end if;
  if v_main is null and v_categories is not null and cardinality(v_categories) > 0 then
    v_main := v_categories[1];
  end if;

  select * into v_existing
    from public.professional_profiles
   where id = v_id
   for update;

  if found then
    -- Atualização pública só de quem prova o WhatsApp gravado
    v_stored_digits := right(regexp_replace(
      coalesce(nullif(v_existing.whatsapp, ''), v_existing.phone, ''), '\D', '', 'g'), 11);
    if length(v_digits) < 10 or v_stored_digits = '' or v_digits <> v_stored_digits then
      raise exception 'whatsapp_nao_confere' using errcode = '42501';
    end if;

    update public.professional_profiles set
      full_name       = coalesce(left(v_full_name, 255), full_name),
      trade_name      = coalesce(left(v_trade_name, 255), trade_name),
      phone           = coalesce(left(v_phone, 32), phone),
      whatsapp        = coalesce(left(v_whatsapp, 32), whatsapp),
      email           = coalesce(left(v_email, 255), email),
      city            = coalesce(left(v_city, 100), city),
      state           = coalesce(v_state, state),
      zip_code        = coalesce(left(v_zip, 16), zip_code),
      neighborhood    = coalesce(left(v_neighborhood, 100), neighborhood),
      main_category   = coalesce(left(v_main, 100), main_category),
      sub_categories  = coalesce(v_categories, sub_categories),
      bio             = coalesce(v_bio, bio),
      photo_url       = coalesce(v_photo, photo_url),
      photo_3x4_url   = coalesce(v_photo, photo_3x4_url),
      updated_at      = now()
      -- status, rating, completed_services e campos sensíveis: intactos
    where id = v_id;

    return v_id;
  end if;

  -- Cadastro novo: nome e WhatsApp válidos são obrigatórios
  if v_full_name is null or length(v_digits) < 10 then
    raise exception 'dados_invalidos' using errcode = '22023';
  end if;

  insert into public.professional_profiles (
    id, full_name, trade_name, phone, whatsapp, email,
    zip_code, neighborhood, city, state,
    main_category, sub_categories, bio, photo_url, photo_3x4_url,
    status, rating, completed_services
  ) values (
    v_id,
    left(v_full_name, 255),
    left(coalesce(v_trade_name, v_full_name), 255),
    left(coalesce(v_phone, v_whatsapp), 32),
    left(v_whatsapp, 32),
    left(v_email, 255),
    left(v_zip, 16),
    left(v_neighborhood, 100),
    left(coalesce(v_city, 'Taubaté'), 100),
    coalesce(v_state, 'SP'),
    left(coalesce(v_main, 'outros_servicos'), 100),
    coalesce(v_categories, array[left(coalesce(v_main, 'outros_servicos'), 100)]),
    v_bio,
    v_photo,
    v_photo,
    case when p ->> 'status' in ('pendente_aprovacao', 'em_analise')
         then p ->> 'status' else 'pendente_aprovacao' end,
    5.00,
    0
  );

  return v_id;
end;
$$;

-- ---------------------------------------------------------------------
-- 5b. get_provider_board(p_whatsapp) -> jsonb
--     Quadro do prestador APROVADO, identificado pelo WhatsApp.
--     Pedidos aguardando orçamento da categoria dele (ou
--     outros_servicos), SEM nome/telefone/WhatsApp/endereço do cliente,
--     sem admin_notes, history e work_order. provider_quotes traz só
--     as propostas do próprio prestador.
--     Não aprovado / WhatsApp desconhecido: exception
--     'prestador_nao_aprovado' (não revela se o número existe).
-- ---------------------------------------------------------------------
create or replace function public.get_provider_board(p_whatsapp text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_digits     text := right(regexp_replace(coalesce(p_whatsapp, ''), '\D', '', 'g'), 11);
  v_prof       public.professional_profiles%rowtype;
  v_categories text[];
  v_result     jsonb;
begin
  if length(v_digits) < 10 then
    raise exception 'prestador_nao_aprovado' using errcode = '42501';
  end if;

  select * into v_prof
    from public.professional_profiles
   where status = 'aprovado'
     and right(regexp_replace(
           coalesce(nullif(whatsapp, ''), phone, ''), '\D', '', 'g'), 11) = v_digits
   order by created_at asc nulls last, id asc
   limit 1;

  if not found then
    raise exception 'prestador_nao_aprovado' using errcode = '42501';
  end if;

  v_categories := case
    when v_prof.sub_categories is not null and cardinality(v_prof.sub_categories) > 0
    then v_prof.sub_categories
    else array[coalesce(v_prof.main_category, 'outros_servicos')]
  end;

  select jsonb_build_object(
    'professional', jsonb_build_object(
      'id',             v_prof.id,
      'full_name',      v_prof.full_name,
      'main_category',  v_prof.main_category,
      'categories',     to_jsonb(v_categories),
      'phone',          v_prof.phone,
      'city',           v_prof.city,
      'state',          v_prof.state,
      'status',         v_prof.status,
      'rating',         v_prof.rating,
      'completed_jobs', v_prof.completed_services
    ),
    'requests', coalesce((
      select jsonb_agg(s.req order by s.created_at desc)
        from (
          select r.created_at,
                 jsonb_build_object(
                   'id',               r.id,
                   'category_id',      r.category_id,
                   'category_title',   r.category_title,
                   'specific_service', r.specific_service,
                   'description',      r.description,
                   'city',             r.city,
                   'state',            r.state,
                   'urgency',          r.urgency,
                   'status',           r.status,
                   'scheduled_date',   r.scheduled_date,
                   'created_at',       r.created_at,
                   'media_urls',       to_jsonb(coalesce(r.media_urls, '{}'::text[])),
                   'provider_quotes',  coalesce((
                     select jsonb_agg(q order by ord)
                       from jsonb_array_elements(
                              case when jsonb_typeof(r.provider_quotes) = 'array'
                                   then r.provider_quotes else '[]'::jsonb end)
                            with ordinality as t(q, ord)
                      where q ->> 'professionalId' = v_prof.id
                   ), '[]'::jsonb)
                 ) as req
            from public.service_requests r
           where r.status in ('aguardando_orcamentos', 'pendente_orcamento')
             and (r.category_id = any (v_categories)
                  or r.category_id = 'outros_servicos')
           order by r.created_at desc
           limit 200
        ) s
    ), '[]'::jsonb)
  ) into v_result;

  return v_result;
end;
$$;

-- ---------------------------------------------------------------------
-- 5c. submit_provider_quote(p_whatsapp, p_request_id, p_quote) -> true
--     Prestador aprovado orça quanto quer RECEBER (providerAmount).
--     A proposta é montada no servidor: cliente = valor x 1,20 e
--     margem = valor x 0,20 (o que vier pronto no p_quote é ignorado,
--     exceto providerAmount, estimatedHours, availability e notes).
--     Reenviar substitui a proposta anterior do mesmo prestador.
-- ---------------------------------------------------------------------
create or replace function public.submit_provider_quote(
  p_whatsapp text,
  p_request_id text,
  p_quote jsonb
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_digits     text := right(regexp_replace(coalesce(p_whatsapp, ''), '\D', '', 'g'), 11);
  v_prof       public.professional_profiles%rowtype;
  v_categories text[];
  v_req        public.service_requests%rowtype;
  v_amount_txt text := coalesce(p_quote ->> 'providerAmount', p_quote ->> 'provider_amount');
  v_amount     numeric;
  v_quote      jsonb;
  v_quotes     jsonb;
  v_history    jsonb;
begin
  if length(v_digits) < 10 then
    raise exception 'prestador_nao_aprovado' using errcode = '42501';
  end if;

  select * into v_prof
    from public.professional_profiles
   where status = 'aprovado'
     and right(regexp_replace(
           coalesce(nullif(whatsapp, ''), phone, ''), '\D', '', 'g'), 11) = v_digits
   order by created_at asc nulls last, id asc
   limit 1;

  if not found then
    raise exception 'prestador_nao_aprovado' using errcode = '42501';
  end if;

  if v_amount_txt is null
     or v_amount_txt !~ '^[0-9]+(\.[0-9]{1,2})?$' then
    raise exception 'valor_invalido' using errcode = '22023';
  end if;
  v_amount := v_amount_txt::numeric;
  if v_amount <= 0 or v_amount > 1000000 then
    raise exception 'valor_invalido' using errcode = '22023';
  end if;

  select * into v_req
    from public.service_requests
   where id = p_request_id
   for update;

  if not found then
    raise exception 'pedido_nao_encontrado' using errcode = 'P0002';
  end if;

  if v_req.status not in ('aguardando_orcamentos', 'pendente_orcamento') then
    raise exception 'pedido_nao_aceita_propostas' using errcode = '42501';
  end if;

  v_categories := case
    when v_prof.sub_categories is not null and cardinality(v_prof.sub_categories) > 0
    then v_prof.sub_categories
    else array[coalesce(v_prof.main_category, 'outros_servicos')]
  end;

  if v_req.category_id <> 'outros_servicos'
     and not (v_req.category_id = any (v_categories)) then
    raise exception 'categoria_incompativel' using errcode = '42501';
  end if;

  v_quote := jsonb_build_object(
    'id',               left('Q-' || p_request_id || '-' || v_prof.id, 128),
    'professionalId',   v_prof.id,
    'professionalName', v_prof.full_name,
    'providerAmount',   round(v_amount, 2),
    'clientPrice',      round(v_amount * 1.2, 2),
    'marginAmount',     round(v_amount * 0.2, 2),
    'estimatedHours',   left(coalesce(p_quote ->> 'estimatedHours',
                                      p_quote ->> 'estimated_hours', ''), 100),
    'availability',     left(coalesce(p_quote ->> 'availability', ''), 100),
    'notes',            left(coalesce(p_quote ->> 'notes', ''), 2000),
    'status',           'recebida',
    'createdAt',        now()
  );

  -- Mantém as propostas dos outros; substitui a deste prestador
  select coalesce(jsonb_agg(q order by ord), '[]'::jsonb)
    into v_quotes
    from jsonb_array_elements(
           case when jsonb_typeof(v_req.provider_quotes) = 'array'
                then v_req.provider_quotes else '[]'::jsonb end)
         with ordinality as t(q, ord)
   where coalesce(q ->> 'professionalId', '') <> v_prof.id;
  v_quotes := v_quotes || jsonb_build_array(v_quote);

  select coalesce(jsonb_agg(h order by ord), '[]'::jsonb)
    into v_history
    from jsonb_array_elements(
           case when jsonb_typeof(v_req.history) = 'array'
                then v_req.history else '[]'::jsonb end)
         with ordinality as t(h, ord);
  v_history := v_history || jsonb_build_array(jsonb_build_object(
    'at',    now(),
    'event', 'Proposta recebida de ' || v_prof.full_name,
    'by',    'prestador'
  ));

  update public.service_requests set
    provider_quotes = v_quotes,
    history         = v_history,
    status          = 'aguardando_orcamentos',
    updated_at      = now()
  where id = p_request_id;

  return true;
end;
$$;

-- ---------------------------------------------------------------------
-- 5d. get_client_request_summary(p_request_id, p_phone) -> jsonb|null
--     Cliente acompanha o próprio pedido: só devolve o resumo se o
--     telefone conferir (phone ou whatsapp do pedido). Sem telefone do
--     prestador, sem endereço, sem a divisão prestador/margem.
--     Telefone errado ou pedido inexistente: null (não revela qual).
-- ---------------------------------------------------------------------
create or replace function public.get_client_request_summary(
  p_request_id text,
  p_phone text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_digits text := right(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g'), 11);
  v_req    public.service_requests%rowtype;
  v_first  text;
begin
  if length(v_digits) < 10 then
    return null;
  end if;

  select * into v_req
    from public.service_requests
   where id = p_request_id
     and (right(regexp_replace(coalesce(phone, ''), '\D', '', 'g'), 11) = v_digits
          or right(regexp_replace(coalesce(whatsapp, ''), '\D', '', 'g'), 11) = v_digits)
   limit 1;

  if not found then
    return null;
  end if;

  v_first := nullif(split_part(btrim(coalesce(v_req.assigned_professional, '')), ' ', 1), '');

  return jsonb_build_object(
    'id',                              v_req.id,
    'status',                          v_req.status,
    'category_id',                     v_req.category_id,
    'category_title',                  v_req.category_title,
    'quoted_price',                    v_req.quoted_price,
    'scheduled_date',                  v_req.scheduled_date,
    'city',                            v_req.city,
    'assigned_professional',           v_first,
    'assigned_professional_first_name', v_first,
    'created_at',                      v_req.created_at
  );
end;
$$;

-- RPCs chamáveis pela chave pública e por usuário logado; ninguém mais.
revoke all on function public.submit_professional_profile(jsonb) from public;
revoke all on function public.get_provider_board(text) from public;
revoke all on function public.submit_provider_quote(text, text, jsonb) from public;
revoke all on function public.get_client_request_summary(text, text) from public;

grant execute on function public.submit_professional_profile(jsonb) to anon, authenticated;
grant execute on function public.get_provider_board(text) to anon, authenticated;
grant execute on function public.submit_provider_quote(text, text, jsonb) to anon, authenticated;
grant execute on function public.get_client_request_summary(text, text) to anon, authenticated;

commit;

-- =====================================================================
-- 6. Conferências (rodar de novo separadas se o editor mostrar só a
--    última): RLS ligado, grants, prestadores preservados e policies
-- =====================================================================
select c.relname as tabela, c.relrowsecurity as rls_ligado
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'public'
   and c.relname in ('users', 'professional_profiles', 'service_requests',
                     'commission_charges', 'payment_gateway_settings',
                     'service_reviews')
 order by c.relname;

select grantee, table_name, privilege_type
  from information_schema.role_table_grants
 where table_schema = 'public'
   and grantee in ('anon', 'authenticated', 'public')
   and table_name in ('users', 'professional_profiles', 'service_requests',
                      'commission_charges', 'payment_gateway_settings',
                      'service_reviews')
 order by table_name, grantee, privilege_type;

select status, count(*) as prestadores
  from public.professional_profiles
 group by status
 order by status;

select tablename, policyname, cmd, roles, qual, with_check
  from pg_policies
 where schemaname = 'public'
   and tablename in ('users', 'professional_profiles', 'service_requests',
                     'commission_charges', 'payment_gateway_settings',
                     'service_reviews')
 order by tablename, policyname;

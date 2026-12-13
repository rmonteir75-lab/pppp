-- =====================================================================
-- SM Express — Intermediação com margem de 20% (aprovado 13/12/2026)
-- Projeto Supabase de produção: pblyfswgaskqgsbnkquy (conta suporte)
-- Idempotente: pode rodar de novo. NÃO apaga dados.
-- Regra: preço do cliente = valor do prestador x 1,20
--        (prestador R$ 250 -> cliente R$ 300 -> SM fica com R$ 50)
-- =====================================================================

-- Novas colunas do fluxo de intermediação em service_requests
alter table public.service_requests add column if not exists provider_amount numeric(10,2);
alter table public.service_requests add column if not exists margin_percent numeric(5,2) default 20;
alter table public.service_requests add column if not exists margin_amount numeric(10,2);
alter table public.service_requests add column if not exists assigned_professional_id varchar(64);
alter table public.service_requests add column if not exists provider_quotes jsonb default '[]'::jsonb;
alter table public.service_requests add column if not exists selected_quote_id varchar(128);
alter table public.service_requests add column if not exists work_order jsonb;
alter table public.service_requests add column if not exists history jsonb default '[]'::jsonb;
alter table public.service_requests add column if not exists provider_confirmed_at timestamptz;
alter table public.service_requests add column if not exists provider_confirmation varchar(32);
alter table public.service_requests add column if not exists client_reminded_at timestamptz;
alter table public.service_requests add column if not exists provider_reminded_at timestamptz;

-- Status do fluxo (inclui os que o app já usava: em_execucao, avaliado)
alter table public.service_requests drop constraint if exists service_requests_status_check;
alter table public.service_requests add constraint service_requests_status_check
  check (status in ('solicitado','pendente_orcamento','aguardando_orcamentos',
    'analise_orcamento','orcamento_enviado','orcamento_recebido',
    'aguardando_aprovacao','aprovado','agendado','confirmado',
    'em_andamento','em_execucao','concluido','avaliado','cancelado'));

-- Margem de 20% como padrão nas cobranças e configurações
alter table public.commission_charges alter column commission_percent set default 20;
alter table public.payment_gateway_settings alter column commission_rate set default 20;
update public.payment_gateway_settings set commission_rate = 20 where commission_rate = 30;

-- Conferência
select column_name from information_schema.columns
 where table_schema = 'public' and table_name = 'service_requests'
   and column_name in ('provider_amount','margin_percent','margin_amount',
     'assigned_professional_id','provider_quotes','selected_quote_id',
     'work_order','history','provider_confirmed_at','provider_confirmation',
     'client_reminded_at','provider_reminded_at')
 order by column_name;
select (select count(*) from public.service_requests) as pedidos,
       (select count(*) from public.professional_profiles) as prestadores,
       (select count(*) from public.commission_charges) as cobrancas;

create table public.campanas_pasteleria (
  id uuid primary key default gen_random_uuid(),
  titulo text not null check (length(btrim(titulo)) between 1 and 120),
  anio integer not null check (anio between 1900 and 9999),
  inicio date,
  fin date,
  notas text not null default '',
  compras jsonb not null default '[]' check (jsonb_typeof(compras) = 'array'),
  produccion jsonb not null default '[]' check (jsonb_typeof(produccion) = 'array'),
  sobrantes jsonb not null default '[]' check (jsonb_typeof(sobrantes) = 'array'),
  personal jsonb not null default '[]' check (jsonb_typeof(personal) = 'array'),
  ventas jsonb check (ventas is null or jsonb_typeof(ventas) = 'object'),
  revision integer not null default 0 check (revision >= 0),
  check (inicio is null or fin is null or fin >= inicio),
  check (inicio is null or extract(year from inicio) = anio)
);

create unique index campanas_pasteleria_titulo_anio
on public.campanas_pasteleria (anio, lower(btrim(titulo)));

alter table public.campanas_pasteleria enable row level security;
revoke all on table public.campanas_pasteleria from public, anon, authenticated;
grant select, insert, update on table public.campanas_pasteleria to authenticated;

create policy administrador_total on public.campanas_pasteleria
for all to authenticated
using ((select public.es_administrador()))
with check ((select public.es_administrador()));

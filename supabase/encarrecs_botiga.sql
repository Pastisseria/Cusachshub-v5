-- Taula independent: no modifica comandes de càtering, campanyes ni APPCC.
begin;
create table public.encarrecs_botiga (
  id uuid primary key default gen_random_uuid(),
  numero integer not null check (numero between 1 and 999999),
  client text not null check (length(btrim(client)) between 1 and 200),
  telefon text not null default '',
  data_recollida date not null,
  hora_recollida time,
  campanya text not null default '',
  notes text not null default '',
  pagament text not null default 'pendent' check (pagament in ('pendent','parcial','pagat')),
  estat text not null default 'actiu' check (estat in ('actiu','lliurat','cancel_lat')),
  linies jsonb not null check (jsonb_typeof(linies)='array' and jsonb_array_length(linies)>0),
  revisio integer not null default 0,
  actualitzat timestamptz not null default now()
);
create unique index encarrecs_botiga_data_numero on public.encarrecs_botiga (data_recollida, numero);
alter table public.encarrecs_botiga enable row level security;
revoke all on table public.encarrecs_botiga from public, anon, authenticated;
grant select,insert,update on table public.encarrecs_botiga to authenticated;
create policy administrador_total on public.encarrecs_botiga for all to authenticated
using ((select public.es_administrador())) with check ((select public.es_administrador()));

-- Assigna numeració automàtica per data, preservant números manuals i tickets.
-- El bloqueig serialitza els nous números d'una mateixa data; l'índex únic impedeix duplicats.
create function public.encarrecs_botiga_validar() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare
  clau_data integer := new.data_recollida - date '2000-01-01';
  l jsonb;
begin
  if tg_op='INSERT' then
    perform pg_advisory_xact_lock(18344721,clau_data);
    if new.numero is null then
      select coalesce(max(numero),0)+1 into new.numero from public.encarrecs_botiga
      where data_recollida=new.data_recollida;
    end if;
    new.revisio := 0;
  else
    if new.id <> old.id then raise exception 'No es pot canviar l’identificador'; end if;
    if new.numero <> old.numero or old.data_recollida <> new.data_recollida then
      perform pg_advisory_xact_lock(18344721,clau_data);
    end if;
    new.revisio := old.revisio+1;
  end if;
  for l in select value from jsonb_array_elements(new.linies) loop
    if jsonb_typeof(l) is distinct from 'object'
      or coalesce(l->>'id','')=''
      or coalesce(l->>'area','') not in ('pastisseria','cuina','canapes','pasta_salada')
      or coalesce(btrim(l->>'producte'),'')=''
      or coalesce(l->>'unitat','') not in ('u','racions','kg','g','safates')
      or jsonb_typeof(l->'quantitat') is distinct from 'number'
      or (l->>'quantitat')::numeric <= 0 or (l->>'quantitat')::numeric > 999999
      or round((l->>'quantitat')::numeric,3) <> (l->>'quantitat')::numeric
      or jsonb_typeof(l->'notes') is distinct from 'string'
      or jsonb_typeof(l->'preparat') is distinct from 'boolean'
    then raise exception 'Línia d’encàrrec no vàlida'; end if;
  end loop;
  if (select count(distinct value->>'id') from jsonb_array_elements(new.linies)) <> jsonb_array_length(new.linies)
    then raise exception 'Identificador de línia duplicat'; end if;
  if new.estat='lliurat' and exists(select from jsonb_array_elements(new.linies) where value->>'preparat' <> 'true')
    then raise exception 'No es pot lliurar un encàrrec pendent de preparar'; end if;
  new.actualitzat := now();
  return new;
end $$;
revoke all on function public.encarrecs_botiga_validar() from public, anon, authenticated;
create trigger encarrecs_botiga_validar before insert or update on public.encarrecs_botiga
for each row execute function public.encarrecs_botiga_validar();
-- Color de recollida, compartit per tots els encàrrecs del mateix dia.
create table public.encarrecs_botiga_colors (
  data_recollida date primary key,
  color text not null check (color in ('groc','verd','blau','taronja','rosa','lila','blanc'))
);
alter table public.encarrecs_botiga_colors enable row level security;
revoke all on table public.encarrecs_botiga_colors from public, anon, authenticated;
grant select,insert,update on table public.encarrecs_botiga_colors to authenticated;
create policy administrador_total on public.encarrecs_botiga_colors for all to authenticated
using ((select public.es_administrador())) with check ((select public.es_administrador()));
insert into public.encarrecs_botiga_colors(data_recollida,color)
values ('2026-12-31','groc'),('2027-01-01','verd');
commit;

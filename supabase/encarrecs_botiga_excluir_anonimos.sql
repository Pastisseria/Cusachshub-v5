begin;
alter policy administrador_total on public.encarrecs_botiga using ((select public.es_administrador()) and not coalesce((select (auth.jwt()->>'is_anonymous')::boolean),false)) with check ((select public.es_administrador()) and not coalesce((select (auth.jwt()->>'is_anonymous')::boolean),false));
alter policy administrador_total on public.encarrecs_botiga_colors using ((select public.es_administrador()) and not coalesce((select (auth.jwt()->>'is_anonymous')::boolean),false)) with check ((select public.es_administrador()) and not coalesce((select (auth.jwt()->>'is_anonymous')::boolean),false));
commit;

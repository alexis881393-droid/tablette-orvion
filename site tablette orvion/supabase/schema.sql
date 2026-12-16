-- ORVION tablette : schema unique partage par tous les comptes de la tablette.
-- A executer une fois dans Supabase > SQL Editor.

create table if not exists public.profiles (
  id         uuid primary key references auth.users (id) on delete cascade,
  pseudo     text not null unique,
  created_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

drop policy if exists "profil lisible par son proprietaire" on public.profiles;
create policy "profil lisible par son proprietaire"
  on public.profiles for select
  to authenticated
  using ((select auth.uid()) = id);

-- Cree automatiquement le profil a chaque inscription.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, pseudo)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'pseudo', split_part(new.email, '@', 1)));
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

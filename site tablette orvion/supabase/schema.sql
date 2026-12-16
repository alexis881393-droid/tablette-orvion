-- ORVION tablette : comptes stockes dans une simple table (pas de Supabase Auth, pas d'e-mail).
-- A executer une fois dans Supabase > SQL Editor > New query > Run.
-- Les tables sont fermees (RLS sans policy) : le site passe uniquement par les fonctions ci-dessous.

create extension if not exists pgcrypto with schema extensions;

create table if not exists public.tablet_accounts (
  id         uuid primary key default gen_random_uuid(),
  pseudo     text not null,
  pass_hash  text not null,
  created_at timestamptz not null default now()
);
alter table public.tablet_accounts add column if not exists layout jsonb;
create unique index if not exists tablet_accounts_pseudo_key on public.tablet_accounts (lower(pseudo));

create table if not exists public.tablet_sessions (
  token      uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.tablet_accounts (id) on delete cascade,
  expires_at timestamptz not null default now() + interval '30 days'
);

alter table public.tablet_accounts enable row level security;
alter table public.tablet_sessions enable row level security;
revoke all on public.tablet_accounts, public.tablet_sessions from anon, authenticated;

-- Creation de compte -> renvoie { token, pseudo, created_at }
create or replace function public.tablet_signup(p_pseudo text, p_password text)
returns json
language plpgsql
security definer
set search_path = ''
as $$
declare
  acc public.tablet_accounts;
  tok uuid;
begin
  if p_pseudo !~ '^[a-zA-Z0-9_.-]{3,20}$' then raise exception 'PSEUDO_INVALIDE'; end if;
  if length(p_password) < 6 then raise exception 'MDP_TROP_COURT'; end if;
  if exists (select 1 from public.tablet_accounts where lower(pseudo) = lower(p_pseudo)) then
    raise exception 'PSEUDO_PRIS';
  end if;

  insert into public.tablet_accounts (pseudo, pass_hash)
  values (p_pseudo, extensions.crypt(p_password, extensions.gen_salt('bf')))
  returning * into acc;

  insert into public.tablet_sessions (account_id) values (acc.id) returning token into tok;
  return json_build_object('token', tok, 'pseudo', acc.pseudo, 'created_at', acc.created_at, 'layout', acc.layout);
end;
$$;

-- Connexion -> renvoie { token, pseudo, created_at }
create or replace function public.tablet_login(p_pseudo text, p_password text)
returns json
language plpgsql
security definer
set search_path = ''
as $$
declare
  acc public.tablet_accounts;
  tok uuid;
begin
  select * into acc from public.tablet_accounts where lower(pseudo) = lower(p_pseudo);
  if acc.id is null or acc.pass_hash <> extensions.crypt(p_password, acc.pass_hash) then
    raise exception 'IDENTIFIANTS_INCORRECTS';
  end if;

  delete from public.tablet_sessions where expires_at < now();
  insert into public.tablet_sessions (account_id) values (acc.id) returning token into tok;
  return json_build_object('token', tok, 'pseudo', acc.pseudo, 'created_at', acc.created_at, 'layout', acc.layout);
end;
$$;

-- Session en cours -> renvoie { pseudo, created_at } ou null
create or replace function public.tablet_session(p_token uuid)
returns json
language sql
security definer
set search_path = ''
as $$
  select json_build_object('pseudo', a.pseudo, 'created_at', a.created_at, 'layout', a.layout)
  from public.tablet_sessions s
  join public.tablet_accounts a on a.id = s.account_id
  where s.token = p_token and s.expires_at > now();
$$;

-- Deconnexion
create or replace function public.tablet_logout(p_token uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.tablet_sessions where token = p_token;
$$;

-- Disposition de l'ecran d'accueil (icones, dock) enregistree sur le compte
create or replace function public.tablet_save_layout(p_token uuid, p_layout jsonb)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.tablet_accounts a
  set layout = p_layout
  from public.tablet_sessions s
  where s.token = p_token and s.expires_at > now() and a.id = s.account_id
    and length(p_layout::text) < 4000;
$$;

revoke execute on function public.tablet_signup(text, text), public.tablet_login(text, text),
  public.tablet_session(uuid), public.tablet_logout(uuid), public.tablet_save_layout(uuid, jsonb) from public;
grant execute on function public.tablet_signup(text, text), public.tablet_login(text, text),
  public.tablet_session(uuid), public.tablet_logout(uuid), public.tablet_save_layout(uuid, jsonb) to anon, authenticated;

-- Nettoyage de l'ancienne version (Supabase Auth), sans effet si elle n'a jamais ete installee.
drop trigger if exists on_auth_user_created on auth.users;
drop function if exists public.handle_new_user();

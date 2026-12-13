# Seitenwerk – Google-Login & Sync einrichten

Seitenwerk nutzt dasselbe Supabase-Projekt wie Schulspeicher (`bzrxvnbujeuplayqpqha`), aber eine eigene Tabelle.

## 1. Tabelle anlegen (Supabase → SQL Editor → Run)

```sql
create table if not exists public.seitenwerk_pages (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  id text not null,
  data jsonb,
  deleted boolean not null default false,
  updated bigint not null,
  primary key (user_id, id)
);

alter table public.seitenwerk_pages enable row level security;

create policy "sw lesen"     on public.seitenwerk_pages for select using (auth.uid() = user_id);
create policy "sw anlegen"   on public.seitenwerk_pages for insert with check (auth.uid() = user_id);
create policy "sw ändern"    on public.seitenwerk_pages for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "sw löschen"   on public.seitenwerk_pages for delete using (auth.uid() = user_id);

alter publication supabase_realtime add table public.seitenwerk_pages;
```

## 2. Google-Anmeldung einschalten

1. **Google Cloud Console** (console.cloud.google.com) → neues Projekt → *APIs & Dienste* → *OAuth-Zustimmungsbildschirm*: Typ „Extern“, App-Name „Seitenwerk“, deine E-Mail eintragen, speichern.
2. *Anmeldedaten* → *Anmeldedaten erstellen* → *OAuth-Client-ID* → Typ **Webanwendung**.
   - Autorisierte Weiterleitungs-URI:
     `https://bzrxvnbujeuplayqpqha.supabase.co/auth/v1/callback`
3. Client-ID und Clientschlüssel kopieren.
4. **Supabase** → *Authentication* → *Sign In / Providers* → **Google** aktivieren, Client-ID und Schlüssel einfügen, speichern.

## 3. Erlaubte Adressen in Supabase

*Authentication* → *URL Configuration* → **Redirect URLs** ergänzen:

- die Adresse, unter der Notara online liegt: `https://energyplayyt.github.io/notara/**` (früher `/seitenwerk/`)
- zum lokalen Testen: `http://localhost:5191/`

## Wie der Sync funktioniert

- Jede Seite ist eine Zeile in `seitenwerk_pages`. Die neuere Version gewinnt.
- Änderungen gehen ~1,5 s nach dem Tippen hoch; andere Geräte bekommen sie live (Realtime) oder spätestens nach 30 s.
- Gelöschte Seiten werden als „deleted“ markiert, damit sie auch auf anderen Geräten verschwinden.
- Ohne Anmeldung bleibt alles nur im Browser gespeichert.
- In der claude.ai-Vorschau geht der Login nicht (dort sind Verbindungen zu fremden Servern gesperrt) – nur in der online gehosteten Version.

## Bilder und Teilen (bereits eingerichtet)

```sql
create table if not exists public.seitenwerk_shares (
  token text primary key,
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  page_id text not null, data jsonb, updated bigint not null);
alter table public.seitenwerk_shares enable row level security;
-- Policies: select/insert/update/delete nur für auth.uid() = user_id
create or replace function public.seitenwerk_get_share(t text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('data', data, 'updated', updated) from public.seitenwerk_shares where token = t $$;
grant execute on function public.seitenwerk_get_share(text) to anon, authenticated;

insert into storage.buckets (id, name, public, file_size_limit) values ('seitenwerk','seitenwerk',true,5242880)
on conflict (id) do nothing;
-- Policies auf storage.objects: hochladen/löschen nur im eigenen Ordner (<user-id>/...)
```

## Update: Mitbearbeiten, Versionsverlauf, Dateien (Notara)

Schon ausgeführt im Projekt. Bei einem neuen Projekt im SQL Editor ausführen:

```sql
alter table public.seitenwerk_shares add column if not exists edit boolean not null default false;

drop function if exists public.seitenwerk_get_share(text);
create function public.seitenwerk_get_share(t text) returns jsonb
language sql security definer set search_path = public stable as $f$
  select jsonb_build_object('data', to_jsonb(s.data) - 'share' - 'shareEdit', 'updated', s.updated, 'edit', s.edit)
  from seitenwerk_shares s where s.token = t
$f$;
grant execute on function public.seitenwerk_get_share(text) to anon, authenticated;

create or replace function public.seitenwerk_put_share(t text, d jsonb, u bigint) returns bigint
language plpgsql security definer set search_path = public as $f$
declare s record; pg jsonb; nd jsonb; k text;
begin
  select * into s from seitenwerk_shares where token = t;
  if not found or not s.edit or length(d::text) > 3000000 then return -1; end if;
  if s.updated >= u then return s.updated; end if;
  select data into pg from seitenwerk_pages where user_id = s.user_id and id = s.page_id;
  if pg is null then pg := to_jsonb(s.data); end if;
  nd := d - 'parent' - 'share' - 'shareEdit' - 'tpl' - 'fav' - 'open' - 'trashed' - 'id' - '_synced' - 'ord';
  foreach k in array array['parent','share','shareEdit','tpl','fav','open','trashed','ord'] loop
    if pg ? k then nd := nd || jsonb_build_object(k, pg -> k); end if;
  end loop;
  nd := nd || jsonb_build_object('id', s.page_id, 'updated', u);
  update seitenwerk_pages set data = nd, updated = u where user_id = s.user_id and id = s.page_id;
  update seitenwerk_shares set data = nd - 'share' - 'shareEdit', updated = u where user_id = s.user_id and page_id = s.page_id;
  return u;
end $f$;
revoke all on function public.seitenwerk_put_share(text, jsonb, bigint) from public;
grant execute on function public.seitenwerk_put_share(text, jsonb, bigint) to anon, authenticated;

create table if not exists public.seitenwerk_versions (
  id bigserial primary key,
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  page_id text not null, at bigint not null, data jsonb not null
);
create index if not exists seitenwerk_versions_pg on public.seitenwerk_versions (user_id, page_id, at desc);
alter table public.seitenwerk_versions enable row level security;
create policy "own versions" on public.seitenwerk_versions for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
grant select, insert, delete on public.seitenwerk_versions to authenticated;
grant usage on sequence public.seitenwerk_versions_id_seq to authenticated;

update storage.buckets set file_size_limit = 20971520, allowed_mime_types = null where id = 'seitenwerk';
```

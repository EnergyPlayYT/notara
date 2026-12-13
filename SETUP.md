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

- die Adresse, unter der Seitenwerk online liegt (z. B. `https://energyplayyt.github.io/seitenwerk/`)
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

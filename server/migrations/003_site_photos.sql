-- Pictures the founder manages from Admin > Pictures. "hero" is the home page plate; "dish" pictures appear on the
-- home row and stand in for dishes whose name contains one of the keywords and which have no photo of their own.
create table site_photos (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('hero','dish')),
  name text not null check (length(name) between 2 and 40),
  keywords text[] not null default '{}',
  url text not null,
  sort int not null default 0,
  updated_at timestamptz not null default now()
);
create unique index one_hero on site_photos(kind) where kind = 'hero';
alter table site_photos enable row level security;
do $$ declare r text; begin
  for r in select rolname from pg_roles where rolname in ('anon','authenticated') loop
    execute format('revoke all on public.site_photos from %I', r);
  end loop;
end $$;
insert into site_photos(kind, name, keywords, url, sort) values
  ('hero', 'Home page', '{}', '/food/waakye.webp', 0),
  ('dish', 'Jollof', '{jollof}', '/food/jollof.webp', 1),
  ('dish', 'Waakye', '{waakye}', '/food/waakye.webp', 2),
  ('dish', 'Fufu', '{fufu}', '/food/fufu.webp', 3),
  ('dish', 'Pizza', '{pizza}', '/food/pizza.webp', 4),
  ('dish', 'Grills', '{grill,grills,chicken}', '/food/grill.webp', 5);

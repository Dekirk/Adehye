-- All money is integer pesewas. Row-level security is on for every table (default deny);
-- the app reads user data as the restricted role "app_user" and performs privileged writes as the owner.
-- Runs unchanged on Supabase Postgres and on the bundled local Postgres (PGlite).

create table users (
  id uuid primary key default gen_random_uuid(),
  email text not null unique check (email = lower(email)),
  phone text not null unique,
  full_name text not null check (length(full_name) between 2 and 80),
  password_hash text not null,
  status text not null default 'active' check (status in ('active','suspended','deleted')),
  email_verified_at timestamptz,
  mfa_secret text, mfa_enabled boolean not null default false, mfa_last_step int not null default 0,
  created_at timestamptz not null default now()
);
create table user_roles (
  user_id uuid not null references users on delete cascade,
  role text not null check (role in ('admin_super','admin_ops','admin_finance')),
  granted_by uuid references users, created_at timestamptz not null default now(),
  primary key (user_id, role)
);
create table sessions (
  token_hash text primary key, user_id uuid not null references users on delete cascade,
  mfa boolean not null default false, created_at timestamptz not null default now(), expires_at timestamptz not null
);
create index on sessions(user_id);
create table otps (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references users on delete cascade,
  purpose text not null check (purpose in ('verify','reset')), code_hash text not null,
  attempts int not null default 0, expires_at timestamptz not null, used_at timestamptz, created_at timestamptz not null default now()
);
create index on otps(user_id);
create table settings (key text primary key, value jsonb not null, updated_at timestamptz not null default now());

create table zones (
  id uuid primary key default gen_random_uuid(), name text not null unique,
  center_lat float8 not null, center_lng float8 not null, radius_m int not null check (radius_m between 200 and 50000),
  base_fee int not null check (base_fee >= 0), per_km_fee int not null check (per_km_fee >= 0),
  max_active_orders int not null default 50 check (max_active_orders > 0), active boolean not null default true
);
create table vendors (
  id uuid primary key default gen_random_uuid(), name text not null, slug text not null unique,
  description text not null default '', phone text not null, address text not null,
  lat float8 not null, lng float8 not null, zone_id uuid references zones,
  cuisines text[] not null default '{}', cover_url text,
  status text not null default 'pending' check (status in ('pending','approved','suspended','rejected')),
  accepting boolean not null default false, commission_bps int check (commission_bps between 0 and 5000),
  prep_minutes int not null default 25 check (prep_minutes between 5 and 180), min_order int not null default 0 check (min_order >= 0),
  permit_no text, created_at timestamptz not null default now()
);
create index on vendors(status, zone_id);
-- Payout details are kept apart from the public vendor row.
create table payout_accounts (
  party text not null check (party in ('vendor','rider')), party_id uuid not null,
  network text not null, number text not null, holder text not null, updated_at timestamptz not null default now(),
  primary key (party, party_id)
);
create table vendor_members (
  vendor_id uuid not null references vendors on delete cascade, user_id uuid not null references users on delete cascade,
  role text not null check (role in ('owner','staff')), primary key (vendor_id, user_id)
);
create index on vendor_members(user_id);
create table vendor_hours (
  vendor_id uuid not null references vendors on delete cascade, dow int not null check (dow between 0 and 6),
  open_min int not null check (open_min between 0 and 1439), close_min int not null check (close_min between 0 and 1440),
  primary key (vendor_id, dow)
);
create table categories (
  id uuid primary key default gen_random_uuid(), vendor_id uuid not null references vendors on delete cascade,
  name text not null, sort int not null default 0, unique (vendor_id, name)
);
create table menu_items (
  id uuid primary key default gen_random_uuid(), vendor_id uuid not null references vendors on delete cascade,
  category_id uuid references categories on delete set null, name text not null, description text not null default '',
  price int not null check (price > 0), image_url text, available boolean not null default true,
  stock int check (stock >= 0), archived boolean not null default false, created_at timestamptz not null default now()
);
create index on menu_items(vendor_id) where not archived;
create table addresses (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references users on delete cascade,
  label text not null, line text not null, landmark text not null default '', digital_address text not null default '',
  lat float8 not null, lng float8 not null, notes text not null default '', created_at timestamptz not null default now()
);
create index on addresses(user_id);

create table orders (
  id uuid primary key default gen_random_uuid(), code text not null unique,
  customer_id uuid not null references users, vendor_id uuid not null references vendors, zone_id uuid not null references zones,
  status text not null default 'pending_payment' check (status in
    ('pending_payment','payment_failed','paid','accepted','preparing','ready','picked_up','delivered','rejected','cancelled','refunded')),
  subtotal int not null check (subtotal > 0), delivery_fee int not null check (delivery_fee >= 0), service_fee int not null check (service_fee >= 0),
  discount int not null default 0 check (discount >= 0), tax int not null default 0 check (tax >= 0), total int not null check (total > 0),
  commission int not null, vendor_payable int not null, rider_payable int not null,
  distance_m int not null, note text not null default '', idempotency_key text not null, stock_released boolean not null default false,
  payment_id uuid, promised_at timestamptz,
  dispatch_state text not null default 'none' check (dispatch_state in ('none','offering','assigned','manual')),
  dispatch_round int not null default 0, offer_expires_at timestamptz,
  created_at timestamptz not null default now(), paid_at timestamptz, accepted_at timestamptz, ready_at timestamptz,
  picked_up_at timestamptz, delivered_at timestamptz, closed_at timestamptz,
  check (total = subtotal + delivery_fee + service_fee + tax - discount),
  unique (customer_id, idempotency_key)
);
create index on orders(vendor_id, status);
create index on orders(customer_id, created_at desc);
create index on orders(status);
-- Split out so row policies can hide the address from vendors and the PIN from riders.
create table order_delivery (
  order_id uuid primary key references orders on delete cascade, recipient text not null, phone text not null,
  line text not null, landmark text not null, digital_address text not null, notes text not null, lat float8 not null, lng float8 not null
);
create table order_secrets (order_id uuid primary key references orders on delete cascade, pin text not null, attempts int not null default 0);
create table order_items (
  id uuid primary key default gen_random_uuid(), order_id uuid not null references orders on delete cascade,
  menu_item_id uuid not null references menu_items, name text not null, unit_price int not null check (unit_price > 0),
  qty int not null check (qty between 1 and 50), note text not null default ''
);
create index on order_items(order_id);
create function forbid_change() returns trigger language plpgsql as $$ begin raise exception '% rows are immutable', tg_table_name; end $$;
create trigger order_items_immutable before update or delete on order_items for each row execute function forbid_change();

create table payments (
  id uuid primary key default gen_random_uuid(), order_id uuid not null references orders, reference text not null unique,
  provider text not null, amount int not null check (amount > 0), currency text not null default 'GHS',
  status text not null default 'initiated' check (status in ('initiated','success','failed','mismatch')),
  authorization_url text, channel text, fee int not null default 0, detail text,
  created_at timestamptz not null default now(), verified_at timestamptz
);
create index on payments(order_id);
alter table orders add foreign key (payment_id) references payments;
create table payment_events (
  event_key text primary key, type text not null, reference text, received_at timestamptz not null default now(),
  processed_at timestamptz, error text
);
create table refunds (
  id uuid primary key default gen_random_uuid(), order_id uuid not null references orders, payment_id uuid not null references payments,
  amount int not null check (amount > 0), reason text not null, charge_to text not null default 'platform' check (charge_to in ('platform','vendor')),
  status text not null default 'requested' check (status in ('requested','approved','processing','completed','failed','rejected')),
  automatic boolean not null default false, requested_by uuid references users, approved_by uuid references users,
  provider_ref text unique, detail text, created_at timestamptz not null default now(), completed_at timestamptz
);
create index on refunds(payment_id);
create table riders (
  user_id uuid primary key references users on delete cascade, vehicle text not null check (vehicle in ('motorbike','bicycle','car')),
  plate text not null default '', licence_no text not null default '', id_no text not null,
  zone_id uuid references zones, status text not null default 'pending' check (status in ('pending','approved','suspended','rejected')),
  online boolean not null default false, last_lat float8, last_lng float8, last_seen_at timestamptz, created_at timestamptz not null default now()
);
create table assignments (
  id uuid primary key default gen_random_uuid(), order_id uuid not null references orders, rider_id uuid not null references riders,
  status text not null default 'offered' check (status in ('offered','declined','expired','accepted','picked_up','delivered','released','cancelled')),
  round int not null default 0, offered_at timestamptz not null default now(), expires_at timestamptz,
  accepted_at timestamptz, picked_up_at timestamptz, delivered_at timestamptz
);
-- The database itself guarantees one live rider per order and one live order per rider.
create unique index one_rider_per_order on assignments(order_id) where status in ('accepted','picked_up','delivered');
create unique index one_order_per_rider on assignments(rider_id) where status in ('accepted','picked_up');
create index on assignments(rider_id, status);
create index on assignments(order_id);
create table rider_locations (
  id bigint generated always as identity primary key, assignment_id uuid not null references assignments on delete cascade,
  lat float8 not null, lng float8 not null, accuracy float8, recorded_at timestamptz not null default now()
);
create index on rider_locations(assignment_id, recorded_at desc);
create index on rider_locations(recorded_at);

-- Double entry: positive = debit, negative = credit; every transaction sums to zero (checked at commit).
create table ledger_entries (
  id bigint generated always as identity primary key, txn_key text not null, kind text not null,
  account text not null check (account in ('provider_clearing','customer_funds','vendor_payable','rider_payable','commission',
    'delivery_margin','service_fee','processing_fee','refund_expense')),
  party_id uuid, order_id uuid references orders, amount int not null check (amount <> 0), created_at timestamptz not null default now(),
  unique (txn_key, account)
);
create index on ledger_entries(account, party_id);
create index on ledger_entries(order_id);
create trigger ledger_immutable before update or delete on ledger_entries for each row execute function forbid_change();
create function ledger_balanced() returns trigger language plpgsql as $$
declare s bigint; begin
  select sum(amount) into s from ledger_entries where txn_key = new.txn_key;
  if s <> 0 then raise exception 'ledger txn % does not balance (%)', new.txn_key, s; end if;
  return null;
end $$;
create constraint trigger ledger_balance after insert on ledger_entries deferrable initially deferred for each row execute function ledger_balanced();
create table settlements (
  id uuid primary key default gen_random_uuid(), party text not null check (party in ('vendor','rider')), party_id uuid not null,
  amount int not null check (amount > 0), status text not null default 'requested' check (status in ('requested','paid','rejected')),
  external_ref text, created_by uuid not null references users, approved_by uuid references users,
  created_at timestamptz not null default now(), paid_at timestamptz
);
create unique index one_open_settlement on settlements(party, party_id) where status = 'requested';

create table status_events (
  id bigint generated always as identity primary key, order_id uuid not null references orders, from_status text, to_status text not null,
  actor_id uuid references users, actor_role text not null, note text not null default '', created_at timestamptz not null default now()
);
create index on status_events(order_id);
create trigger status_events_immutable before update or delete on status_events for each row execute function forbid_change();
create table audit_logs (
  id bigint generated always as identity primary key, actor_id uuid references users, action text not null, target text not null,
  detail jsonb not null default '{}', created_at timestamptz not null default now()
);
create trigger audit_immutable before update or delete on audit_logs for each row execute function forbid_change();
create table notifications (
  id bigint generated always as identity primary key, user_id uuid not null references users on delete cascade,
  order_id uuid references orders, title text not null, body text not null, url text not null default '/', read_at timestamptz,
  created_at timestamptz not null default now()
);
create index on notifications(user_id, id desc);
create table push_subscriptions (
  endpoint text primary key, user_id uuid not null references users on delete cascade, keys jsonb not null, created_at timestamptz not null default now()
);
create table support_cases (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references users, order_id uuid references orders,
  subject text not null, wants_refund boolean not null default false, status text not null default 'open' check (status in ('open','pending','closed')),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table support_messages (
  id bigint generated always as identity primary key, case_id uuid not null references support_cases on delete cascade,
  author_id uuid not null references users, from_staff boolean not null, body text not null, created_at timestamptz not null default now()
);
create table reviews (
  order_id uuid primary key references orders, vendor_id uuid not null references vendors, customer_id uuid not null references users,
  rating int not null check (rating between 1 and 5), comment text not null default '', created_at timestamptz not null default now()
);
create index on reviews(vendor_id);

-- ---------- Row-level security ----------
do $$ begin if not exists (select 1 from pg_roles where rolname = 'app_user') then create role app_user nologin; end if; end $$;
do $$ begin execute format('grant app_user to %I', current_user); end $$;
create schema app;
grant usage on schema app to app_user;
grant usage on schema public to app_user;
create function app.uid() returns uuid language sql stable as $$ select nullif(current_setting('app.uid', true), '')::uuid $$;
create function app.is_admin() returns boolean language sql stable security definer set search_path = public as
 $$ select coalesce(current_setting('app.mfa', true), '') = 'on' and exists (select 1 from user_roles where user_id = app.uid()) $$;
create function app.is_member(v uuid) returns boolean language sql stable security definer set search_path = public as
 $$ select exists (select 1 from vendor_members where vendor_id = v and user_id = app.uid()) $$;
create function app.is_order_rider(o uuid) returns boolean language sql stable security definer set search_path = public as
 $$ select exists (select 1 from assignments where order_id = o and rider_id = app.uid() and status in ('accepted','picked_up','delivered')) $$;
create function app.is_live_rider(o uuid) returns boolean language sql stable security definer set search_path = public as
 $$ select exists (select 1 from assignments where order_id = o and rider_id = app.uid() and status in ('accepted','picked_up')) $$;
create function app.is_order_customer(o uuid) returns boolean language sql stable security definer set search_path = public as
 $$ select exists (select 1 from orders where id = o and customer_id = app.uid()) $$;
-- Vendors never see an order that has not been paid for.
create function app.is_order_vendor(o uuid) returns boolean language sql stable security definer set search_path = public as
 $$ select exists (select 1 from orders x join vendor_members m on m.vendor_id = x.vendor_id
                   where x.id = o and m.user_id = app.uid() and x.paid_at is not null) $$;
create function app.can_see_order(o uuid) returns boolean language sql stable as
 $$ select app.is_order_customer(o) or app.is_order_vendor(o) or app.is_order_rider(o) or app.is_admin() $$;
grant execute on all functions in schema app to app_user;

do $$ declare t text; r text; begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t);
    -- Supabase grants these roles table access by default; this app never uses its auto-generated REST API.
    for r in select rolname from pg_roles where rolname in ('anon','authenticated') loop
      execute format('revoke all on public.%I from %I', t, r);
    end loop;
  end loop;
end $$;

grant select on zones, vendors, vendor_hours, categories, menu_items, addresses, orders, order_delivery, order_secrets, order_items, payments,
  refunds, assignments, rider_locations, ledger_entries, settlements, status_events, audit_logs, notifications, support_cases, support_messages,
  reviews, riders, vendor_members, payout_accounts to app_user;
create policy p on zones for select to app_user using (active or app.is_admin());
create policy p on vendors for select to app_user using (status = 'approved' or app.is_member(id) or app.is_admin());
create policy p on vendor_hours for select to app_user using (true);
create policy p on categories for select to app_user using (true);
create policy p on menu_items for select to app_user using (not archived or app.is_member(vendor_id) or app.is_admin());
create policy p on vendor_members for select to app_user using (user_id = app.uid() or app.is_member(vendor_id) or app.is_admin());
create policy p on payout_accounts for select to app_user using (app.is_admin() or (party = 'vendor' and app.is_member(party_id)) or (party = 'rider' and party_id = app.uid()));
create policy p on addresses for select to app_user using (user_id = app.uid());
create policy p on orders for select to app_user using (customer_id = app.uid() or (paid_at is not null and app.is_member(vendor_id)) or app.is_order_rider(id) or app.is_admin());
create policy p on order_items for select to app_user using (app.can_see_order(order_id));
create policy p on status_events for select to app_user using (app.can_see_order(order_id));
create policy p on order_delivery for select to app_user using (app.is_order_customer(order_id) or app.is_live_rider(order_id) or app.is_admin());
create policy p on order_secrets for select to app_user using (app.is_order_customer(order_id));
create policy p on payments for select to app_user using (app.is_order_customer(order_id) or app.is_admin());
create policy p on refunds for select to app_user using (app.is_order_customer(order_id) or app.is_admin());
create policy p on riders for select to app_user using (user_id = app.uid() or app.is_admin());
create policy p on assignments for select to app_user using (rider_id = app.uid() or app.is_order_customer(order_id) or app.is_order_vendor(order_id) or app.is_admin());
create policy p on rider_locations for select to app_user using (exists (select 1 from assignments a where a.id = assignment_id
  and (app.is_admin() or a.rider_id = app.uid() or (a.status = 'picked_up' and app.is_order_customer(a.order_id)))));
create policy p on ledger_entries for select to app_user using (app.is_admin() or (account = 'vendor_payable' and app.is_member(party_id)) or (account = 'rider_payable' and party_id = app.uid()));
create policy p on settlements for select to app_user using (app.is_admin() or (party = 'vendor' and app.is_member(party_id)) or (party = 'rider' and party_id = app.uid()));
create policy p on audit_logs for select to app_user using (app.is_admin());
create policy p on notifications for select to app_user using (user_id = app.uid());
create policy p on support_cases for select to app_user using (user_id = app.uid() or app.is_admin());
create policy p on support_messages for select to app_user using (exists (select 1 from support_cases c where c.id = case_id and (c.user_id = app.uid() or app.is_admin())));
create policy p on reviews for select to app_user using (true);
-- users, user_roles, sessions, otps, settings, push_subscriptions, payment_events: no policy and no grant, so app_user cannot reach them.

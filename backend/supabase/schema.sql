-- Silai Saathi — Supabase PostgreSQL schema
--
-- Run this with `npm run db:setup` from the backend folder.
--
-- To set up through the Supabase SQL Editor, run this file first and then run
-- seed.sql. The seed file creates the first admin user and starter operations.
--
-- The mobile app never talks to this database directly. It talks to the
-- Express API, which connects to Supabase as the database owner. Row Level
-- Security is therefore enabled with no public policies: anon/authenticated
-- keys cannot read or write these tables directly.

-- ---------------------------------------------------------------------------
-- Staff accounts (admin + department managers)
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.staff_users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (char_length(trim(name)) BETWEEN 2 AND 80),
  username text NOT NULL UNIQUE CHECK (username = lower(username)),
  password_hash text NOT NULL CHECK (char_length(password_hash) > 0),
  role text NOT NULL CHECK (role IN ('admin', 'manager')),
  department text CHECK (department IN ('PETTICOAT', 'RMG')),
  is_active boolean NOT NULL DEFAULT true,
  last_login_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT staff_users_role_department_check CHECK (
    (role = 'admin' AND department IS NULL)
    OR (role = 'manager' AND department IN ('PETTICOAT', 'RMG'))
  )
);

CREATE INDEX IF NOT EXISTS staff_users_role_active_idx
  ON public.staff_users (role, is_active);

-- ---------------------------------------------------------------------------
-- Employees
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.employees (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (char_length(trim(name)) BETWEEN 2 AND 80),
  department text NOT NULL CHECK (department IN ('PETTICOAT', 'RMG')),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS employees_department_active_idx
  ON public.employees (department, is_active, name);

-- ---------------------------------------------------------------------------
-- Operations available in each department
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.operations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (char_length(trim(name)) BETWEEN 2 AND 60),
  department text NOT NULL CHECK (department IN ('PETTICOAT', 'RMG')),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS operations_department_name_unique
  ON public.operations (department, lower(name));

CREATE INDEX IF NOT EXISTS operations_department_active_idx
  ON public.operations (department, is_active, name);

-- ---------------------------------------------------------------------------
-- Employee-to-operation assignments used by Petticoat workflow filtering
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.employee_operations (
  employee_id uuid NOT NULL,
  operation_id uuid NOT NULL,
  assigned_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (employee_id, operation_id),
  CONSTRAINT employee_operations_employee_fkey
    FOREIGN KEY (employee_id) REFERENCES public.employees (id) ON DELETE CASCADE,
  CONSTRAINT employee_operations_operation_fkey
    FOREIGN KEY (operation_id) REFERENCES public.operations (id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS employee_operations_operation_idx
  ON public.employee_operations (operation_id, employee_id);

-- ---------------------------------------------------------------------------
-- Guided production lots: one active cycle per Petticoat lot number
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.production_lots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  manager_id uuid NOT NULL,
  department text NOT NULL CHECK (department IN ('PETTICOAT', 'RMG')),
  lot_number text NOT NULL CHECK (char_length(trim(lot_number)) BETWEEN 1 AND 40),
  meter numeric(12, 3) NOT NULL CHECK (meter >= 0),
  width numeric(12, 3) NOT NULL CHECK (width >= 0),
  panel numeric(12, 3) NOT NULL CHECK (panel >= 0),
  remarks text CHECK (remarks IS NULL OR char_length(trim(remarks)) <= 300),
  quantity integer NOT NULL CHECK (quantity >= 0 AND quantity <= 1000000),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'completed')),
  is_dump_lot boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  CONSTRAINT production_lots_manager_fkey
    FOREIGN KEY (manager_id) REFERENCES public.staff_users (id) ON DELETE RESTRICT
);

-- Area measurement is no longer recorded anywhere.
ALTER TABLE public.production_lots
  DROP COLUMN IF EXISTS area;
ALTER TABLE public.production_lots
  ADD COLUMN IF NOT EXISTS is_dump_lot boolean NOT NULL DEFAULT false;
ALTER TABLE public.production_lots
  DROP CONSTRAINT IF EXISTS production_lots_quantity_check;
ALTER TABLE public.production_lots
  ADD CONSTRAINT production_lots_quantity_check
  CHECK (quantity >= 0 AND quantity <= 1000000);

CREATE UNIQUE INDEX IF NOT EXISTS production_lots_active_lot_unique
  ON public.production_lots (department, lower(lot_number))
  WHERE status = 'active';

CREATE INDEX IF NOT EXISTS production_lots_manager_status_idx
  ON public.production_lots (manager_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS production_lots_department_status_idx
  ON public.production_lots (department, status, created_at DESC);
CREATE INDEX IF NOT EXISTS production_lots_dump_idx
  ON public.production_lots (department, is_dump_lot, lot_number);

-- ---------------------------------------------------------------------------
-- Dump lot contributions (how many pieces each normal lot moved to a dump lot)
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.dump_lot_contributions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  dump_lot_id uuid NOT NULL REFERENCES public.production_lots (id) ON DELETE RESTRICT,
  source_lot_id uuid NOT NULL REFERENCES public.production_lots (id) ON DELETE RESTRICT,
  source_lot_no text NOT NULL,
  pieces integer NOT NULL CHECK (pieces >= 0 AND pieces <= 1000000),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT dump_lot_contributions_unique
    UNIQUE (dump_lot_id, source_lot_id)
);

CREATE INDEX IF NOT EXISTS dump_lot_contributions_dump_idx
  ON public.dump_lot_contributions (dump_lot_id);
CREATE INDEX IF NOT EXISTS dump_lot_contributions_source_idx
  ON public.dump_lot_contributions (source_lot_id);

-- Operation used to record completed pieces on a dump lot.
INSERT INTO public.operations (name, department, is_active)
VALUES ('Completed', 'PETTICOAT', true), ('Completed', 'RMG', true)
ON CONFLICT (department, lower(name)) DO NOTHING;

-- ---------------------------------------------------------------------------
-- Submitted production entries
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.work_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id uuid NOT NULL,
  manager_id uuid NOT NULL,
  operation_id uuid NOT NULL,
  department text NOT NULL CHECK (department IN ('PETTICOAT', 'RMG')),
  lot_no text NOT NULL CHECK (char_length(trim(lot_no)) BETWEEN 1 AND 40),
  quantity integer NOT NULL CHECK (quantity > 0 AND quantity <= 1000000),
  created_at timestamptz NOT NULL DEFAULT now(),
  production_lot_id uuid,
  CONSTRAINT work_entries_employee_fkey
    FOREIGN KEY (employee_id) REFERENCES public.employees (id) ON DELETE RESTRICT,
  CONSTRAINT work_entries_manager_fkey
    FOREIGN KEY (manager_id) REFERENCES public.staff_users (id) ON DELETE RESTRICT,
  CONSTRAINT work_entries_operation_fkey
    FOREIGN KEY (operation_id) REFERENCES public.operations (id) ON DELETE RESTRICT,
  CONSTRAINT work_entries_production_lot_fkey
    FOREIGN KEY (production_lot_id) REFERENCES public.production_lots (id) ON DELETE RESTRICT
);

ALTER TABLE public.work_entries
  ADD COLUMN IF NOT EXISTS production_lot_id uuid,
  ADD COLUMN IF NOT EXISTS folding_status text,
  ADD COLUMN IF NOT EXISTS folding_pcs integer;
-- Dump lot entries record completed pieces without an assigned employee.
ALTER TABLE public.work_entries
  ALTER COLUMN employee_id DROP NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'work_entries_production_lot_fkey'
  ) THEN
    ALTER TABLE public.work_entries
      ADD CONSTRAINT work_entries_production_lot_fkey
      FOREIGN KEY (production_lot_id) REFERENCES public.production_lots (id) ON DELETE RESTRICT;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'work_entries_folding_status_check'
  ) THEN
    ALTER TABLE public.work_entries
      ADD CONSTRAINT work_entries_folding_status_check
      CHECK (folding_status IS NULL OR folding_status IN ('finished', 'unfinished'));
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'work_entries_folding_pcs_check'
  ) THEN
    ALTER TABLE public.work_entries
      ADD CONSTRAINT work_entries_folding_pcs_check
      CHECK (folding_pcs IS NULL OR (folding_pcs > 0 AND folding_pcs <= 1000000));
  END IF;
END
$$;

CREATE INDEX IF NOT EXISTS work_entries_manager_created_idx
  ON public.work_entries (manager_id, created_at DESC);

CREATE INDEX IF NOT EXISTS work_entries_department_created_idx
  ON public.work_entries (department, created_at DESC);

CREATE INDEX IF NOT EXISTS work_entries_created_idx
  ON public.work_entries (created_at DESC);

CREATE INDEX IF NOT EXISTS work_entries_employee_idx
  ON public.work_entries (employee_id);

CREATE INDEX IF NOT EXISTS work_entries_production_lot_idx
  ON public.work_entries (production_lot_id);

-- ---------------------------------------------------------------------------
-- Transport names (carriers selectable on a transport sheet)
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.transport_names (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (char_length(trim(name)) BETWEEN 2 AND 80),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS transport_names_name_unique
  ON public.transport_names (lower(trim(name)));

CREATE INDEX IF NOT EXISTS transport_names_active_idx
  ON public.transport_names (is_active, name);

-- ---------------------------------------------------------------------------
-- Transport sheets and their entries
-- ---------------------------------------------------------------------------

CREATE SEQUENCE IF NOT EXISTS public.transport_sheet_serial_seq START WITH 1;

CREATE TABLE IF NOT EXISTS public.transport_sheets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  serial_id integer NOT NULL UNIQUE DEFAULT nextval('public.transport_sheet_serial_seq'),
  sheet_date date NOT NULL,
  department text NOT NULL CHECK (department IN ('PETTICOAT', 'RMG')),
  manager_id uuid NOT NULL,
  transport_name_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT transport_sheets_manager_fkey
    FOREIGN KEY (manager_id) REFERENCES public.staff_users (id) ON DELETE RESTRICT,
  CONSTRAINT transport_sheets_transport_name_fkey
    FOREIGN KEY (transport_name_id) REFERENCES public.transport_names (id) ON DELETE RESTRICT
);

ALTER TABLE public.transport_sheets
  ADD COLUMN IF NOT EXISTS sheet_at timestamptz NOT NULL DEFAULT now();

CREATE INDEX IF NOT EXISTS transport_sheets_date_idx
  ON public.transport_sheets (sheet_date DESC, serial_id DESC);

CREATE INDEX IF NOT EXISTS transport_sheets_manager_idx
  ON public.transport_sheets (manager_id, created_at DESC);

CREATE OR REPLACE FUNCTION public.valid_transport_bales(bale_values text[])
RETURNS boolean
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT NOT EXISTS (
    SELECT 1
    FROM unnest(coalesce(bale_values, ARRAY[]::text[])) AS bale
    WHERE coalesce(bale, '') <> '' AND coalesce(bale, '') !~ '^[0-9]{1,6}$'
  );
$$;

CREATE TABLE IF NOT EXISTS public.transport_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sheet_id uuid NOT NULL,
  sl_no integer NOT NULL CHECK (sl_no > 0),
  lr_no char(15) NOT NULL UNIQUE CHECK (lr_no ~ '^[0-9]{15}$'),
  nag_no integer NOT NULL CHECK (nag_no BETWEEN 1 AND 100),
  bale_nos text[] NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT transport_entries_sheet_fkey
    FOREIGN KEY (sheet_id) REFERENCES public.transport_sheets (id) ON DELETE CASCADE,
  CONSTRAINT transport_entries_sheet_sl_unique UNIQUE (sheet_id, sl_no),
  CONSTRAINT transport_entries_bale_length_check CHECK (cardinality(bale_nos) = nag_no),
  CONSTRAINT transport_entries_bale_format_check CHECK (public.valid_transport_bales(bale_nos))
);

-- Ensure the bale format constraint uses the current validation function.
ALTER TABLE public.transport_entries
  DROP CONSTRAINT IF EXISTS transport_entries_bale_format_check;
ALTER TABLE public.transport_entries
  ADD CONSTRAINT transport_entries_bale_format_check
  CHECK (public.valid_transport_bales(bale_nos));

CREATE INDEX IF NOT EXISTS transport_entries_sheet_idx
  ON public.transport_entries (sheet_id, sl_no);

-- ---------------------------------------------------------------------------
-- Manager work assignments: (work step, optional lot number) pairs
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.manager_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  manager_id uuid NOT NULL,
  department text NOT NULL CHECK (department IN ('PETTICOAT', 'RMG')),
  work_step text NOT NULL CHECK (char_length(trim(work_step)) BETWEEN 2 AND 60),
  lot_no text CHECK (lot_no IS NULL OR char_length(trim(lot_no)) BETWEEN 1 AND 40),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT manager_assignments_manager_fkey
    FOREIGN KEY (manager_id) REFERENCES public.staff_users (id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS manager_assignments_unique_idx
  ON public.manager_assignments (
    manager_id,
    lower(trim(work_step)),
    lower(trim(coalesce(lot_no, '')))
  );

CREATE INDEX IF NOT EXISTS manager_assignments_manager_idx
  ON public.manager_assignments (manager_id);

-- ---------------------------------------------------------------------------
-- Append-only activity history (no public policies, no update/delete)
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.activity_log (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor_id uuid NOT NULL,
  actor_name text NOT NULL,
  actor_role text NOT NULL CHECK (actor_role IN ('admin', 'manager')),
  occurred_at timestamptz NOT NULL DEFAULT now(),
  department text CHECK (department IN ('PETTICOAT', 'RMG')),
  area text NOT NULL,
  action text NOT NULL CHECK (action IN ('create', 'edit', 'delete', 'assign')),
  entity_type text NOT NULL,
  lot_no text,
  lr_no text,
  old_value text,
  new_value text
);

CREATE INDEX IF NOT EXISTS activity_log_occurred_idx
  ON public.activity_log (occurred_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS activity_log_actor_role_idx
  ON public.activity_log (actor_role, occurred_at DESC);

CREATE INDEX IF NOT EXISTS activity_log_department_idx
  ON public.activity_log (department, occurred_at DESC);

CREATE INDEX IF NOT EXISTS activity_log_lot_idx
  ON public.activity_log (lower(trim(coalesce(lot_no, ''))));

CREATE INDEX IF NOT EXISTS activity_log_lr_idx
  ON public.activity_log (lr_no);

CREATE OR REPLACE FUNCTION public.prevent_activity_log_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'Activity history entries cannot be edited or deleted.';
END;
$$;

DROP TRIGGER IF EXISTS activity_log_immutable ON public.activity_log;
CREATE TRIGGER activity_log_immutable
  BEFORE UPDATE OR DELETE ON public.activity_log
  FOR EACH ROW EXECUTE FUNCTION public.prevent_activity_log_mutation();

-- ---------------------------------------------------------------------------
-- GRN (Goods Receipt Note) settings, item master, notes, bales and shades
-- ---------------------------------------------------------------------------

CREATE SEQUENCE IF NOT EXISTS public.grn_serial_seq START WITH 1;

CREATE TABLE IF NOT EXISTS public.grn_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  prefix text NOT NULL DEFAULT 'GRN'
    CHECK (char_length(trim(prefix)) BETWEEN 1 AND 12 AND prefix ~ '^[A-Za-z0-9/-]+$'),
  financial_year text NOT NULL DEFAULT '26/27'
    CHECK (char_length(trim(financial_year)) BETWEEN 2 AND 20),
  valid_until_month text NOT NULL DEFAULT '2027-03'
    CHECK (valid_until_month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  updated_by uuid REFERENCES public.staff_users (id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.grn_settings (id, prefix, financial_year, valid_until_month)
VALUES (true, 'GRN', '26/27', '2027-03')
ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.grn_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (char_length(trim(name)) BETWEEN 2 AND 120),
  item_code text NOT NULL CHECK (item_code ~ '^[A-Za-z0-9]{2,40}$'),
  unit_of_measure text NOT NULL CHECK (char_length(trim(unit_of_measure)) BETWEEN 1 AND 40),
  alternate_unit text
    CHECK (alternate_unit IS NULL OR char_length(trim(alternate_unit)) BETWEEN 1 AND 40),
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid NOT NULL REFERENCES public.staff_users (id) ON DELETE RESTRICT,
  updated_by uuid REFERENCES public.staff_users (id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS grn_items_code_unique
  ON public.grn_items (upper(trim(item_code)));
CREATE INDEX IF NOT EXISTS grn_items_active_idx
  ON public.grn_items (is_active, name);

CREATE TABLE IF NOT EXISTS public.grns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  serial_no integer NOT NULL UNIQUE DEFAULT nextval('public.grn_serial_seq'),
  grn_no text NOT NULL UNIQUE,
  prefix text NOT NULL,
  financial_year text NOT NULL,
  grn_date date NOT NULL,
  department text NOT NULL CHECK (department IN ('PETTICOAT', 'RMG')),
  manager_id uuid NOT NULL REFERENCES public.staff_users (id) ON DELETE RESTRICT,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'cancelled')),
  edit_reason text CHECK (edit_reason IS NULL OR char_length(trim(edit_reason)) BETWEEN 2 AND 300),
  cancel_reason text CHECK (cancel_reason IS NULL OR char_length(trim(cancel_reason)) BETWEEN 2 AND 300),
  cancelled_by uuid REFERENCES public.staff_users (id) ON DELETE RESTRICT,
  cancelled_at timestamptz,
  created_by uuid NOT NULL REFERENCES public.staff_users (id) ON DELETE RESTRICT,
  updated_by uuid REFERENCES public.staff_users (id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS grns_date_idx
  ON public.grns (grn_date DESC, serial_no DESC);
CREATE INDEX IF NOT EXISTS grns_manager_idx
  ON public.grns (manager_id, created_at DESC);
CREATE INDEX IF NOT EXISTS grns_department_status_idx
  ON public.grns (department, status);

CREATE TABLE IF NOT EXISTS public.grn_bales (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  grn_id uuid NOT NULL REFERENCES public.grns (id) ON DELETE CASCADE,
  lr_no char(15) NOT NULL CHECK (lr_no ~ '^[0-9]{15}$'),
  bale_no text NOT NULL CHECK (bale_no ~ '^[0-9]{1,6}$'),
  transport_name text NOT NULL,
  item_id uuid NOT NULL REFERENCES public.grn_items (id) ON DELETE RESTRICT,
  unit text NOT NULL CHECK (char_length(trim(unit)) BETWEEN 1 AND 40),
  cancelled boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS grn_bales_active_unique
  ON public.grn_bales (lr_no, bale_no) WHERE cancelled = false;
CREATE INDEX IF NOT EXISTS grn_bales_grn_idx
  ON public.grn_bales (grn_id);
CREATE INDEX IF NOT EXISTS grn_bales_bale_idx
  ON public.grn_bales (bale_no);

CREATE TABLE IF NOT EXISTS public.grn_shades (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  grn_bale_id uuid NOT NULL REFERENCES public.grn_bales (id) ON DELETE CASCADE,
  shade_no text NOT NULL CHECK (shade_no ~ '^[0-9]{3}$'),
  item_code text NOT NULL,
  quantity numeric(12,4) NOT NULL CHECK (quantity > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS grn_shades_bale_shade_unique
  ON public.grn_shades (grn_bale_id, shade_no);
CREATE INDEX IF NOT EXISTS grn_shades_bale_idx
  ON public.grn_shades (grn_bale_id);

-- ---------------------------------------------------------------------------
-- GSS (Goods Stitching/Stock Summary) settings, lot series, allocations, notes
-- ---------------------------------------------------------------------------

CREATE SEQUENCE IF NOT EXISTS public.gss_serial_seq START WITH 1;

CREATE TABLE IF NOT EXISTS public.gss_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  financial_year text NOT NULL DEFAULT '26/27'
    CHECK (char_length(trim(financial_year)) BETWEEN 2 AND 20),
  valid_until_month text NOT NULL DEFAULT '2027-03'
    CHECK (valid_until_month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  updated_by uuid REFERENCES public.staff_users (id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.gss_settings (id, financial_year, valid_until_month)
VALUES (true, '26/27', '2027-03')
ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.gss_lot_series (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  base_number integer NOT NULL UNIQUE
    CHECK (base_number >= 1000 AND base_number <= 900000 AND base_number % 1000 = 0),
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid NOT NULL REFERENCES public.staff_users (id) ON DELETE RESTRICT,
  updated_by uuid REFERENCES public.staff_users (id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.gss (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  serial_no integer NOT NULL UNIQUE DEFAULT nextval('public.gss_serial_seq'),
  gss_no text NOT NULL UNIQUE,
  financial_year text NOT NULL,
  gss_date date NOT NULL,
  department text NOT NULL CHECK (department IN ('PETTICOAT', 'RMG')),
  manager_id uuid NOT NULL REFERENCES public.staff_users (id) ON DELETE RESTRICT,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'cancelled')),
  edit_reason text CHECK (edit_reason IS NULL OR char_length(trim(edit_reason)) BETWEEN 2 AND 300),
  cancel_reason text CHECK (cancel_reason IS NULL OR char_length(trim(cancel_reason)) BETWEEN 2 AND 300),
  cancelled_by uuid REFERENCES public.staff_users (id) ON DELETE RESTRICT,
  cancelled_at timestamptz,
  created_by uuid NOT NULL REFERENCES public.staff_users (id) ON DELETE RESTRICT,
  updated_by uuid REFERENCES public.staff_users (id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS gss_date_idx
  ON public.gss (gss_date DESC, serial_no DESC);
CREATE INDEX IF NOT EXISTS gss_manager_idx
  ON public.gss (manager_id, created_at DESC);
CREATE INDEX IF NOT EXISTS gss_department_status_idx
  ON public.gss (department, status);

CREATE TABLE IF NOT EXISTS public.gss_lot_allocations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  series_id uuid NOT NULL REFERENCES public.gss_lot_series (id) ON DELETE RESTRICT,
  lot_number text NOT NULL UNIQUE CHECK (char_length(trim(lot_number)) BETWEEN 1 AND 40),
  gss_id uuid NOT NULL REFERENCES public.gss (id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS gss_lot_allocations_series_idx
  ON public.gss_lot_allocations (series_id);
CREATE INDEX IF NOT EXISTS gss_lot_allocations_gss_idx
  ON public.gss_lot_allocations (gss_id);

CREATE TABLE IF NOT EXISTS public.gss_rows (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  gss_id uuid NOT NULL REFERENCES public.gss (id) ON DELETE CASCADE,
  grn_shade_id uuid NOT NULL REFERENCES public.grn_shades (id) ON DELETE RESTRICT,
  grn_no text NOT NULL,
  bale_no text NOT NULL,
  item_code text NOT NULL,
  shade_no text NOT NULL CHECK (shade_no ~ '^[0-9]{3}$'),
  meter numeric(12,4) NOT NULL CHECK (meter > 0),
  lot_number text NOT NULL UNIQUE,
  series_id uuid NOT NULL REFERENCES public.gss_lot_series (id) ON DELETE RESTRICT,
  cancelled boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS gss_rows_active_grn_shade_unique
  ON public.gss_rows (grn_shade_id) WHERE cancelled = false;
CREATE INDEX IF NOT EXISTS gss_rows_gss_idx
  ON public.gss_rows (gss_id);
CREATE INDEX IF NOT EXISTS gss_rows_item_shade_idx
  ON public.gss_rows (item_code, shade_no);

-- ---------------------------------------------------------------------------
-- Updated-at trigger
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS production_lots_set_updated_at ON public.production_lots;
CREATE TRIGGER production_lots_set_updated_at
  BEFORE UPDATE ON public.production_lots
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS dump_lot_contributions_set_updated_at ON public.dump_lot_contributions;
CREATE TRIGGER dump_lot_contributions_set_updated_at
  BEFORE UPDATE ON public.dump_lot_contributions
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS staff_users_set_updated_at ON public.staff_users;
CREATE TRIGGER staff_users_set_updated_at
  BEFORE UPDATE ON public.staff_users
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS employees_set_updated_at ON public.employees;
CREATE TRIGGER employees_set_updated_at
  BEFORE UPDATE ON public.employees
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS operations_set_updated_at ON public.operations;
CREATE TRIGGER operations_set_updated_at
  BEFORE UPDATE ON public.operations
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS transport_names_set_updated_at ON public.transport_names;
CREATE TRIGGER transport_names_set_updated_at
  BEFORE UPDATE ON public.transport_names
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS transport_sheets_set_updated_at ON public.transport_sheets;
CREATE TRIGGER transport_sheets_set_updated_at
  BEFORE UPDATE ON public.transport_sheets
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS transport_entries_set_updated_at ON public.transport_entries;
CREATE TRIGGER transport_entries_set_updated_at
  BEFORE UPDATE ON public.transport_entries
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS manager_assignments_set_updated_at ON public.manager_assignments;
CREATE TRIGGER manager_assignments_set_updated_at
  BEFORE UPDATE ON public.manager_assignments
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS grn_settings_set_updated_at ON public.grn_settings;
CREATE TRIGGER grn_settings_set_updated_at
  BEFORE UPDATE ON public.grn_settings
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS grn_items_set_updated_at ON public.grn_items;
CREATE TRIGGER grn_items_set_updated_at
  BEFORE UPDATE ON public.grn_items
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS grns_set_updated_at ON public.grns;
CREATE TRIGGER grns_set_updated_at
  BEFORE UPDATE ON public.grns
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS grn_bales_set_updated_at ON public.grn_bales;
CREATE TRIGGER grn_bales_set_updated_at
  BEFORE UPDATE ON public.grn_bales
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS grn_shades_set_updated_at ON public.grn_shades;
CREATE TRIGGER grn_shades_set_updated_at
  BEFORE UPDATE ON public.grn_shades
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS gss_settings_set_updated_at ON public.gss_settings;
CREATE TRIGGER gss_settings_set_updated_at
  BEFORE UPDATE ON public.gss_settings
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS gss_lot_series_set_updated_at ON public.gss_lot_series;
CREATE TRIGGER gss_lot_series_set_updated_at
  BEFORE UPDATE ON public.gss_lot_series
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS gss_set_updated_at ON public.gss;
CREATE TRIGGER gss_set_updated_at
  BEFORE UPDATE ON public.gss
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS gss_rows_set_updated_at ON public.gss_rows;
CREATE TRIGGER gss_rows_set_updated_at
  BEFORE UPDATE ON public.gss_rows
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Lock down direct API access. The Express server uses the database owner
-- connection, which bypasses RLS. No policies are intentionally created.
-- ---------------------------------------------------------------------------

ALTER TABLE public.staff_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.employees ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.operations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.work_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.production_lots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dump_lot_contributions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.employee_operations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transport_names ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transport_sheets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transport_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.manager_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.activity_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.grn_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.grn_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.grns ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.grn_bales ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.grn_shades ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gss_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gss_lot_series ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gss ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gss_lot_allocations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gss_rows ENABLE ROW LEVEL SECURITY;

COMMENT ON TABLE public.staff_users IS 'Admin and Petticoat/RMG manager login accounts.';
COMMENT ON TABLE public.employees IS 'Employees shown in the manager work-entry dropdown.';
COMMENT ON TABLE public.employee_operations IS 'Operation categories assigned to each employee.';
COMMENT ON TABLE public.operations IS 'Department-specific operations shown in the manager dropdown.';
COMMENT ON TABLE public.work_entries IS 'Production entries submitted by managers.';
COMMENT ON TABLE public.production_lots IS 'Guided Petticoat production lot cycles from Cutting through Folding; is_dump_lot marks round-thousand dump lots.';
COMMENT ON TABLE public.dump_lot_contributions IS 'Pieces moved from each normal lot to its thousand-series dump lot.';
COMMENT ON TABLE public.transport_names IS 'Transport carrier names selectable on a transport sheet.';
COMMENT ON TABLE public.transport_sheets IS 'Manager transport sheets with an automatic global serial and date.';
COMMENT ON TABLE public.transport_entries IS 'Per-sheet LR/NAG/bale entries; bale count and Claimed/Unclaimed status are derived.';
COMMENT ON TABLE public.manager_assignments IS 'Admin-assigned (work step, optional lot number) permissions for managers.';
COMMENT ON TABLE public.activity_log IS 'Append-only audit of creates, edits, deletes and assignments by admins and managers.';
COMMENT ON TABLE public.grn_settings IS 'Admin-controlled GRN prefix, financial year label and validity month.';
COMMENT ON TABLE public.grn_items IS 'Item master with unique alphanumeric item code and optional alternate unit.';
COMMENT ON TABLE public.grns IS 'Goods Receipt Notes with automatic unique serial; never deleted or renumbered.';
COMMENT ON TABLE public.grn_bales IS 'Bales received on a GRN, linked to a transport LR No.; cancelled bales may be re-received.';
COMMENT ON TABLE public.grn_shades IS 'Per-bale shade rows with automatic 001+ shade numbers and 4-decimal quantities.';
COMMENT ON TABLE public.gss_settings IS 'Admin-controlled GSS financial year label and validity month.';
COMMENT ON TABLE public.gss_lot_series IS 'Admin-created 1000-block lot number series (base+1 through base+999).';
COMMENT ON TABLE public.gss IS 'Goods Stitching/Stock Summary notes with automatic unique serial; never deleted or renumbered.';
COMMENT ON TABLE public.gss_lot_allocations IS 'Permanent record of every lot number issued to a GSS, so numbers are never reused.';
COMMENT ON TABLE public.gss_rows IS 'GSS rows linked to a GRN shade entry, with read-only meter and unique allocated lot number.';

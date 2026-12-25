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
  quantity integer NOT NULL CHECK (quantity > 0 AND quantity <= 1000000),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'completed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  CONSTRAINT production_lots_manager_fkey
    FOREIGN KEY (manager_id) REFERENCES public.staff_users (id) ON DELETE RESTRICT
);

-- Area measurement is no longer recorded anywhere.
ALTER TABLE public.production_lots
  DROP COLUMN IF EXISTS area;

CREATE UNIQUE INDEX IF NOT EXISTS production_lots_active_lot_unique
  ON public.production_lots (department, lower(lot_number))
  WHERE status = 'active';

CREATE INDEX IF NOT EXISTS production_lots_manager_status_idx
  ON public.production_lots (manager_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS production_lots_department_status_idx
  ON public.production_lots (department, status, created_at DESC);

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
  ADD COLUMN IF NOT EXISTS folding_status text;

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

-- ---------------------------------------------------------------------------
-- Lock down direct API access. The Express server uses the database owner
-- connection, which bypasses RLS. No policies are intentionally created.
-- ---------------------------------------------------------------------------

ALTER TABLE public.staff_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.employees ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.operations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.work_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.production_lots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.employee_operations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transport_names ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transport_sheets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transport_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.manager_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.activity_log ENABLE ROW LEVEL SECURITY;

COMMENT ON TABLE public.staff_users IS 'Admin and Petticoat/RMG manager login accounts.';
COMMENT ON TABLE public.employees IS 'Employees shown in the manager work-entry dropdown.';
COMMENT ON TABLE public.employee_operations IS 'Operation categories assigned to each employee.';
COMMENT ON TABLE public.operations IS 'Department-specific operations shown in the manager dropdown.';
COMMENT ON TABLE public.work_entries IS 'Production entries submitted by managers.';
COMMENT ON TABLE public.production_lots IS 'Guided Petticoat production lot cycles from Cutting through Folding.';
COMMENT ON TABLE public.transport_names IS 'Transport carrier names selectable on a transport sheet.';
COMMENT ON TABLE public.transport_sheets IS 'Manager transport sheets with an automatic global serial and date.';
COMMENT ON TABLE public.transport_entries IS 'Per-sheet LR/NAG/bale entries; bale count and Claimed/Unclaimed status are derived.';
COMMENT ON TABLE public.manager_assignments IS 'Admin-assigned (work step, optional lot number) permissions for managers.';
COMMENT ON TABLE public.activity_log IS 'Append-only audit of creates, edits, deletes and assignments by admins and managers.';

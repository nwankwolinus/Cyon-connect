-- Canonicalize the initial Ijegun parish identity without discarding dependent records.
-- This is a forward migration: it rebinds existing foreign-key references before retiring
-- the generated seed UUID. It must only run in an environment whose parish identity was
-- explicitly approved as this UUID.
do $$
declare
  v_expected constant uuid := '3f1937e0-5f82-44d9-b919-7189649763b2';
  v_name constant text := 'SS Joachim and Anne Catholic Church, Ijegun';
  v_old_id uuid;
  v_id_attnum smallint;
  v_fk record;
  v_fk_column text;
begin
  select id into v_old_id
  from public.org_units
  where unit_type = 'parish'
    and parent_id is null
    and lower(btrim(name)) = lower(v_name)
  for update;

  if v_old_id is null then
    insert into public.org_units(id, unit_type, name, parent_id, parent_type)
    values (v_expected, 'parish', v_name, null, null)
    on conflict (id) do nothing;
    if not exists (
      select 1 from public.org_units
      where id = v_expected and unit_type = 'parish' and parent_id is null and name = v_name
    ) then
      raise exception 'Canonical Ijegun parish UUID is occupied by a different organizational unit.';
    end if;
    return;
  end if;

  if v_old_id = v_expected then
    return;
  end if;

  if exists (select 1 from public.org_units where id = v_expected) then
    raise exception 'Canonical Ijegun parish UUID is already occupied.';
  end if;

  select attnum into v_id_attnum
  from pg_attribute
  where attrelid = 'public.org_units'::regclass and attname = 'id' and not attisdropped;

  -- Free the sibling-name constraint, then create the canonical row before moving FKs.
  update public.org_units
  set name = name || ' [identity migration predecessor]'
  where id = v_old_id;
  insert into public.org_units(id, unit_type, name, parent_id, parent_type)
  values (v_expected, 'parish', v_name, null, null);

  -- Update every FK column that references org_units.id, including composite (id,type) FKs.
  -- The new row is already present, so immediate constraints remain valid.
  for v_fk in
    select c.conrelid, k.ordinality
    from pg_constraint c
    cross join lateral unnest(c.conkey, c.confkey) with ordinality as k(child_attnum, parent_attnum, ordinality)
    where c.contype = 'f'
      and c.confrelid = 'public.org_units'::regclass
      and k.parent_attnum = v_id_attnum
    order by c.conrelid::regclass::text, c.oid
  loop
    select child_att.attname into v_fk_column
    from pg_constraint c
    cross join lateral unnest(c.conkey, c.confkey) with ordinality as k(child_attnum, parent_attnum, ordinality)
    join pg_attribute child_att on child_att.attrelid = c.conrelid and child_att.attnum = k.child_attnum
    where c.contype = 'f'
      and c.confrelid = 'public.org_units'::regclass
      and c.conrelid = v_fk.conrelid
      and k.ordinality = v_fk.ordinality
      and k.parent_attnum = v_id_attnum
    limit 1;

    if v_fk_column is null then
      raise exception 'Could not resolve an organizational-unit foreign-key column.';
    end if;

    execute format('update %s set %I = $1 where %I = $2', v_fk.conrelid::regclass, v_fk_column, v_fk_column)
      using v_expected, v_old_id;
  end loop;

  -- All foreign-key references now point at the replacement. Retire only the predecessor
  -- identity row as part of this same transaction; application/member rows are retained.
  alter table public.org_units disable trigger org_units_prevent_delete;
  delete from public.org_units where id = v_old_id;
  alter table public.org_units enable trigger org_units_prevent_delete;

  if exists (
    select 1 from public.org_units
    where unit_type = 'parish'
      and parent_id is null
      and lower(btrim(name)) = lower(v_name)
      and id <> v_expected
  ) then
    raise exception 'A duplicate Ijegun parish identity remains after canonicalization.';
  end if;
end;
$$;

comment on table public.org_units is
  'Typed organizational units. The Ijegun parish has the owner-approved stable UUID 3f1937e0-5f82-44d9-b919-7189649763b2 in this migration stream.';

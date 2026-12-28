-- Require a confirmed email on direct calls to public.withdraw_my_membership_application,
-- matching the existing applicant-facing membership-application RPC policy.
create or replace function public.withdraw_my_membership_application(
  p_application_reference uuid,
  p_operation_id uuid
)
returns table(application_id uuid, application_status text, was_replay boolean)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_app membership_private.applications%rowtype;
  v_prior membership_private.application_withdrawal_operations%rowtype;
  v_digest bytea;
  v_correlation uuid := p_operation_id;
begin
  if coalesce(auth.role(), '') <> 'authenticated' or v_actor is null then
    raise exception using errcode = '42501', message = 'withdrawal_not_authorized';
  end if;
  if not exists (
    select 1 from auth.users u
    where u.id = v_actor and u.email_confirmed_at is not null
  ) then
    raise exception using errcode = '42501', message = 'verified_applicant_required';
  end if;
  if p_application_reference is null or p_operation_id is null then
    raise exception using errcode = '22023', message = 'withdrawal_request_invalid';
  end if;
  v_digest := extensions.digest(
    convert_to(
      pg_catalog.jsonb_build_array(v_actor, p_application_reference, 'withdrawn')::text,
      'UTF8'
    ),
    'sha256'
  );
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_operation_id::text, 0));
  select * into v_prior
  from membership_private.application_withdrawal_operations o
  where o.operation_id = p_operation_id;
  if found then
    if v_prior.applicant_auth_id <> v_actor or v_prior.request_digest <> v_digest then
      raise exception using errcode = '23505', message = 'withdrawal_operation_conflict';
    end if;
    return query select v_prior.application_id, v_prior.resulting_status, true;
    return;
  end if;
  select a.* into v_app
  from membership_private.applications a
  where a.public_reference = p_application_reference
    and a.applicant_auth_id = v_actor
    and a.org_unit_type = 'parish'
    and exists (
      select 1 from public.org_units o
      where o.id = a.org_unit_id
        and o.unit_type = 'parish'
        and o.name = 'SS Joachim and Anne Catholic Church, Ijegun'
    )
  for update;
  if not found then
    raise exception using errcode = 'P0002', message = 'withdrawal_application_unavailable';
  end if;
  if v_app.status not in ('submitted', 'under_review') then
    raise exception using errcode = '23514', message = 'withdrawal_state_conflict';
  end if;
  update membership_private.applications
  set status = 'withdrawn', updated_at = clock_timestamp()
  where id = v_app.id;
  insert into membership_private.application_history(
    application_id, actor_kind, actor_auth_id, action,
    previous_status, resulting_status, correlation_id
  ) values (
    v_app.id, 'authenticated_user', v_actor, 'applicant_withdrew',
    v_app.status, 'withdrawn', v_correlation
  );
  insert into membership_private.security_audit_events(
    actor_kind, actor_auth_id, target_application_id, action, outcome, correlation_id
  ) values (
    'authenticated_user', v_actor, v_app.id,
    'membership_application.withdraw', 'succeeded', v_correlation
  );
  insert into membership_private.application_withdrawal_operations(
    operation_id, application_id, applicant_auth_id, request_digest, resulting_status
  ) values (
    p_operation_id, v_app.id, v_actor, v_digest, 'withdrawn'
  );
  return query select v_app.id, 'withdrawn'::text, false;
end;
$$;

alter function public.withdraw_my_membership_application(uuid, uuid) owner to postgres;
revoke all on function public.withdraw_my_membership_application(uuid, uuid)
  from public, anon, service_role;
grant execute on function public.withdraw_my_membership_application(uuid, uuid)
  to authenticated;

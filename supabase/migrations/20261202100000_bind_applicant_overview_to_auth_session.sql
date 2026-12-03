-- Bind applicant overview reads to the authenticated Supabase session rather than a caller UID.
-- The RPC returns only the caller's own status metadata; private tables remain ungranted.
drop function public.get_my_membership_application_overview(uuid, uuid, uuid);

create function public.get_my_membership_application_overview(
  p_org_unit_id uuid,
  p_correlation_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_application record;
  v_draft record;
  v_expired boolean := false;
begin
  if coalesce(auth.role(), '') <> 'authenticated' or v_actor is null then
    raise exception using errcode = '42501', message = 'application_read_not_authorized';
  end if;
  if not exists (
    select 1 from auth.users u where u.id = v_actor and u.email_confirmed_at is not null
  ) then
    raise exception using errcode = '42501', message = 'verified_applicant_required';
  end if;
  if p_org_unit_id is null or p_correlation_id is null or not exists (
    select 1 from public.org_units o
    where o.id = p_org_unit_id and o.unit_type = 'parish'
      and o.name = 'SS Joachim and Anne Catholic Church, Ijegun'
  ) then
    raise exception using errcode = '23503', message = 'operational_parish_unavailable';
  end if;

  select d.id, d.expires_at into v_draft
  from membership_private.application_drafts d
  where d.applicant_auth_id = v_actor and d.org_unit_id = p_org_unit_id;
  if found and v_draft.expires_at <= clock_timestamp() then
    v_expired := membership_private.delete_expired_application_draft(v_draft.id);
  end if;

  select a.id, a.public_reference, a.status, a.submitted_at, a.created_at
    into v_application
  from membership_private.applications a
  where a.applicant_auth_id = v_actor and a.org_unit_id = p_org_unit_id
    and a.status <> 'draft'
  order by case when a.status in ('submitted', 'under_review', 'on_hold', 'approved') then 0 else 1 end,
           a.created_at desc
  limit 1;

  select d.id, d.last_activity_at, d.expires_at, d.active_step
    into v_draft
  from membership_private.application_drafts d
  where d.applicant_auth_id = v_actor and d.org_unit_id = p_org_unit_id
    and d.expires_at > clock_timestamp();

  insert into membership_private.security_audit_events
    (actor_kind, actor_auth_id, action, outcome, correlation_id)
  values
    ('authenticated_user', v_actor, 'membership_application.status_read', 'succeeded', p_correlation_id);

  return pg_catalog.jsonb_build_object(
    'application', case when v_application.id is null then null else pg_catalog.jsonb_build_object(
      'id', v_application.id,
      'reference', v_application.public_reference,
      'status', v_application.status,
      'submittedAt', v_application.submitted_at,
      'createdAt', v_application.created_at
    ) end,
    'draft', case when v_draft.id is null then null else pg_catalog.jsonb_build_object(
      'id', v_draft.id,
      'lastActivityAt', v_draft.last_activity_at,
      'expiresAt', v_draft.expires_at,
      'activeStep', v_draft.active_step
    ) end,
    'expiredDraftDisposed', v_expired
  );
end;
$$;

alter function public.get_my_membership_application_overview(uuid, uuid) owner to postgres;
revoke all on function public.get_my_membership_application_overview(uuid, uuid)
  from public, anon, service_role;
grant execute on function public.get_my_membership_application_overview(uuid, uuid)
  to authenticated;

comment on function public.get_my_membership_application_overview(uuid, uuid) is
  'Returns status-only overview for auth.uid() in the configured parish; caller identity is never supplied as a parameter.';

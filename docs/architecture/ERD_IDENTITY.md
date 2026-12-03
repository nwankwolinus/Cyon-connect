# ERD: Identity Foundation (Sprint 1B.1)

This diagram describes the public identity schema after `supabase/migrations/20261201100000_owner_authorized_td_activation.sql`.
It is verified against the local migration catalog by `tests/database/erd.test.ts` (columns, types, PK/FK/UK flags and relationship cardinality), so it cannot silently drift from the implementation. `auth_users` is Supabase Auth's `auth.users` table, owned by Supabase; only its `id` is shown.

The application decision and application-to-member relationships added later are shown in the lifecycle ERD in [MEMBERSHIP_APPROVAL_TO_MEMBER_LIFECYCLE.md](MEMBERSHIP_APPROVAL_TO_MEMBER_LIFECYCLE.md); they are not public identity tables and therefore are outside the catalog assertions in this identity-only diagram.

```mermaid
erDiagram
  auth_users ||--o| user_accounts : "authenticates (restrict)"
  members ||--o| user_accounts : "member account only (restrict)"
  org_units ||--o{ members : "home parish (restrict)"
  org_units |o--o{ org_units : "parent (restrict)"

  auth_users {
    uuid id PK
  }

  org_units {
    uuid id PK
    text unit_type
    text name
    uuid parent_id FK
    text parent_type FK
    timestamptz created_at
    timestamptz updated_at
  }

  members {
    uuid id PK
    uuid org_unit_id FK
    text org_unit_type FK
    text membership_status
    timestamptz created_at
    timestamptz updated_at
  }

  user_accounts {
    uuid id PK
    uuid auth_user_id FK, UK
    uuid member_id FK, UK
    text account_type
    text account_status
    timestamptz created_at
    timestamptz updated_at
  }
```

## Reading the diagram

- **Two account branches:** a member account has exactly one member and one Auth identity; a non-member executive account has one Auth identity and a null member link. `account_type` and a CHECK constraint enforce these shapes. Member uniqueness applies only to non-null member links; Auth identity remains unique across both types.
- **Separate lifecycles:** `members.membership_status` (pending, active, inactive, suspended, archived) and `user_accounts.account_status` (pending_activation, active, suspended, deactivated) are independent columns. Executive assignments and permissions are deliberately absent; they arrive in a later sprint as separate tables.
- **Organisation:** `org_units` is a typed adjacency tree (archdiocese, deanery, parish). `parent_type` and `org_unit_type` exist so the database can verify, with plain composite foreign keys, that a parent has the expected type and that a member's home unit is a parish. Unspecified composite uniqueness `(id, unit_type)` on `org_units` supports those keys and is not drawn.
- **Not drawn:** CHECK constraints (including account/member shape), triggers (immutability, no physical delete), indexes and RLS. See `DATABASE_IDENTITY.md` and `DATABASE_SECURITY.md`.

## Owner-controlled Technical Director designation

The owner-only activation configuration is intentionally outside this public identity ERD. The existing private `identity_private.technical_director_bootstrap_subject` row now includes `owner_auth_user_id`, constrained to equal the fixed initial TD Auth subject. The migration-managed row binds owner, target, project and parish and cannot be updated or deleted through the ordinary application path. It is configuration, not a member, account, appointment or permission grant. The workflow still creates no `members` row and preserves `user_accounts.member_id IS NULL`.

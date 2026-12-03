# Organizational Scope Architecture

**Status:** Stage 3.3 design proposal; no schema or authorization implementation is introduced.

## Existing model

Migration `20261008090000_identity_foundation.sql` implements `public.org_units` as a typed adjacency hierarchy with stable UUID IDs and unit types `archdiocese`, `deanery`, and `parish`. Parent references are typed and constrained. The same migration seeds `SS Joachim and Anne Catholic Church, Ijegun Parish` as a parish root with no parent. `public.members` stores a home-parish reference. Membership applications store a parish organization reference, and current submission resolves the configured parish server-side. This is local migration/source evidence; it does not establish a hosted deployment state.

The model has no executive appointment, scoped permission grant, organizational deactivation, transfer history, or cross-parish authorization implementation. ADR-007's descendant inheritance remains proposed.

## Proposed scope semantics

For the first membership-review increment, authorization scope is one exact Parish unit UUID and type. Both the current assignment/grant and persisted resource must identify the same parish. No inherited scope, ancestor access, sibling access, home-parish shortcut, or client-selected parish is accepted. Missing or inconsistent IDs/types deny. The canonical parish name is useful for operator display and configured-target verification, but stable IDs and type define the authorization comparison.

| Record / request                                   | Scope source                                                                          | Rule                                                                       |
| -------------------------------------------------- | ------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| Submitted application                              | Persisted application organization reference set through trusted server configuration | Read scope from database; reject unsupported or missing scope              |
| Executive appointment / role assignment (proposed) | Controlled appointment record and its verified reference                              | Explicit parish association; history retained                              |
| Permission grant (proposed)                        | Grant row's exact `org_unit_id` + type                                                | Must match the assignment and resource exactly                             |
| Client request                                     | Never authoritative                                                                   | Ignore for authorization; mismatch may be rejected without disclosing data |
| Member home parish                                 | Existing member record                                                                | Identity context only; does not confer reviewer authority                  |

Applications should not be re-scoped by a normal update. A transfer requires a future approved, attributable process that preserves original scope and history. No transfer rule is invented here.

## Expansion

The existing hierarchy can represent a future Deanery under an Archdiocese and Parish under a Deanery. Initial implementation should not add ancestor grants or full multi-tenancy. Later broader scope requires explicit approval specifying which descendant units are included, how moved units affect existing grants, and how inherited authority is evaluated. Without that approval, a Deanery or Archdiocese assignment cannot access Parish applications.

## Organizational lifecycle

Do not cascade-delete organizational units or historical assignments. The current schema has no deactivation lifecycle. A future non-destructive active/inactive state is a design dependency: deactivation must deny new access, define effects on descendant units and in-flight operations, preserve evidence, and require reactivation authority. Until implemented and approved, unknown or unsupported unit state fails closed.

## Proposed authorization lookup

`verified Auth identity → active application account → active appointment/role assignment → explicit permission grant → exact parish UUID/type equality → protected action`

Scope comparisons and current grant checks must occur server-side and, for writes, within the transaction that performs the state change. No client claim, member home parish, display name, or title is a substitute for the persisted scope and grant.

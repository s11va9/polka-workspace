import {
  CapabilitySchema,
  MemberDenySchema,
  MemberGrantSchema,
  type Capability,
  type ProjectRole,
} from "@polka/contracts";
// F-007 capability matrix (docs/evidence/S01/roles-decision.md). Pure: no database, no transport.
const ALL = CapabilitySchema.options;
const MEMBER: readonly Capability[] = [
  "read",
  "create",
  "edit_fields",
  "change_status",
  "manage_structure",
  "comment",
  "attach",
];
const GRANTABLE: readonly string[] = MemberGrantSchema.options;
const DENIABLE: readonly string[] = MemberDenySchema.options;
// An archived project can still be read, and restored by whoever may administer it.
const ARCHIVED: readonly Capability[] = ["read", "administer"];
export type ProjectAccess = { role: ProjectRole; capabilities: Capability[] };
export function capabilities(
  role: ProjectRole,
  granted: readonly string[] = [],
  denied: readonly string[] = [],
  archived = false,
): Capability[] {
  let allowed: readonly Capability[];
  if (role === "manager") allowed = ALL;
  else if (role === "member")
    // Explicit denial wins over the role default and over a grant.
    allowed = [...MEMBER, ...granted.filter((c) => GRANTABLE.includes(c))].filter(
      (c) => !(DENIABLE.includes(c) && denied.includes(c)),
    ) as Capability[];
  // A guest sees only objects shared with them explicitly (F-049); the project grants nothing.
  else allowed = [];
  return ALL.filter((c) => allowed.includes(c) && (!archived || ARCHIVED.includes(c)));
}

export class DomainError extends Error {
  constructor(
    public readonly code: string,
    public readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "DomainError";
  }
}
// sessionId is the OIDC session (sid claim); a backchannel logout revokes every token of that session.
// globalRole and accountType are read from the database on every request, never taken from the token.
export type Actor = {
  id: string;
  organizationId: string;
  expiresAt: number;
  sessionId?: string;
  globalRole: "superuser" | "admin" | "user";
  accountType: "internal" | "external";
};
// Author of events that no person caused: retention, expiry, delivery failures.
export const SYSTEM_ACTOR = "system" as const;
export const FIXTURES = {
  organization: "00000000-0000-4000-8000-000000000001",
  alice: "00000000-0000-4000-8000-000000000101",
  bob: "00000000-0000-4000-8000-000000000102",
  eve: "00000000-0000-4000-8000-000000000103",
  project: "00000000-0000-4000-8000-000000000201",
  privateProject: "00000000-0000-4000-8000-000000000202",
  page: "00000000-0000-4000-8000-000000000301",
} as const;

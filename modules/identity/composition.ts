import "server-only";
import { createConsoleLogger } from "@/infrastructure/logging/console-logger";
import { createIdentityAccessGate } from "./application/evaluate-access";
import { createGetApplicationIdentityContext } from "./application/get-application-identity-context";
import { createGetMyIdentity } from "./application/get-my-identity";
import { createSupabaseApplicationIdentityReader } from "./infrastructure/supabase-application-identity-reader";
import { createSupabaseExecutiveAuthorityReader } from "./infrastructure/supabase-executive-authority-reader";
import { createSupabaseIdentityContextReader } from "./infrastructure/supabase-identity-context-reader";
import { createSupabaseTrustedAuthenticatedUser } from "./infrastructure/supabase-trusted-authenticated-user";
import { createGetMyIdentityHandler } from "./presentation/identity-handlers";

/** Server composition root for the signed-in user's read-only identity context route. */
export function createGetMyIdentityRoute() {
  const logger = createConsoleLogger({ module: "identity" });
  const getMyIdentity = createGetMyIdentity({
    authenticatedUser: createSupabaseTrustedAuthenticatedUser(),
    identityContextReader: createSupabaseIdentityContextReader(),
  });
  return createGetMyIdentityHandler(getMyIdentity, logger);
}

/** Server composition root for resolving the authenticated caller's full application identity context. */
export function createApplicationIdentityContextService() {
  return createGetApplicationIdentityContext({
    authenticatedUser: createSupabaseTrustedAuthenticatedUser(),
    applicationIdentityReader: createSupabaseApplicationIdentityReader(),
    executiveAuthorityReader: createSupabaseExecutiveAuthorityReader(),
  });
}

/** Server composition root for membership-status and executive-authority access gating. */
export function createIdentityAccessGateService() {
  return createIdentityAccessGate(createApplicationIdentityContextService());
}

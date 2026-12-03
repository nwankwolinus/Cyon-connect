import {
  prepareTdBootstrapManifest,
  parseTdBootstrapManifest,
  signTdBootstrapManifest,
  TD_BOOTSTRAP_ACCOUNT_TYPE,
  TD_BOOTSTRAP_PERMISSION_CEILING,
  TD_BOOTSTRAP_POSITION,
  verifyTdBootstrapManifest,
  type TdBootstrapManifest,
  type TdBootstrapTarget,
  DEFAULT_TD_BOOTSTRAP_TARGET,
} from "./technical-director-bootstrap-manifest";

export interface TdBootstrapPreflight {
  projectRef: string;
  appEnv: string;
  identity: { uid: string; email: string; confirmed: boolean; blocked: boolean };
  account: { id: string; type: string; status: string; memberId: string | null; parishId: string };
  migrationsReconciled: boolean;
  vaultSecretConfigured: boolean;
  permissionCeiling: string;
  operationIdAvailable: boolean;
  bootstrapUnused: boolean;
  conflictingAppointmentAbsent: boolean;
}
export interface TdBootstrapBackend {
  inspect(manifest: TdBootstrapManifest): Promise<TdBootstrapPreflight>;
  execute(manifest: TdBootstrapManifest, mac: string): Promise<string>;
  verifyResult(appointmentId: string, manifest: TdBootstrapManifest): Promise<boolean>;
}
export interface TdBootstrapKeyProvider {
  withKey<T>(fn: (key: Buffer) => T | Promise<T>): Promise<T>;
}

export type TdBootstrapOperation =
  "validate" | "prepare" | "sign" | "verify" | "inspect" | "execute";

/** Typed operation dispatcher for callers; signing material and MACs stay in process. */
export async function runTdBootstrapOperation(
  operation: TdBootstrapOperation,
  input: unknown,
  dependencies: { backend: TdBootstrapBackend; keyProvider: TdBootstrapKeyProvider },
  options: { now?: Date; confirmation?: string; target?: TdBootstrapTarget } = {},
): Promise<unknown> {
  const now = options.now ?? new Date();
  const target = options.target ?? DEFAULT_TD_BOOTSTRAP_TARGET;
  if (operation === "prepare") {
    return prepareTdBootstrapManifest(
      input as Parameters<typeof prepareTdBootstrapManifest>[0],
      now,
    );
  }
  if (operation === "verify") {
    if (typeof input !== "object" || input === null || !("manifest" in input))
      throw new Error("Verification input is invalid.");
    const wrapped = input as { manifest: unknown; mac?: unknown };
    const manifest = parseTdBootstrapManifest(wrapped.manifest, now, target);
    return dependencies.keyProvider.withKey((key) =>
      verifyTdBootstrapManifest(manifest, wrapped.mac, key, now, target),
    );
  }
  const manifest = parseTdBootstrapManifest(input, now, target);
  if (operation === "validate") return { valid: true };
  if (operation === "inspect") return dependencies.backend.inspect(manifest);
  if (operation === "sign") {
    return dependencies.keyProvider.withKey((key) =>
      signTdBootstrapManifest(manifest, key, now, target),
    );
  }
  return executeTdBootstrap(
    manifest,
    options.confirmation ?? "",
    dependencies.backend,
    dependencies.keyProvider,
    now,
    target,
  );
}

export function assertTdBootstrapPreflight(
  m: TdBootstrapManifest,
  p: TdBootstrapPreflight,
  target: TdBootstrapTarget = DEFAULT_TD_BOOTSTRAP_TARGET,
): void {
  if (
    p.projectRef !== target.projectRef ||
    m.project_ref !== p.projectRef ||
    p.appEnv !== "development"
  )
    throw new Error("Project or environment verification failed.");
  if (
    p.identity.uid !== target.authUid ||
    p.identity.email !== target.email ||
    !p.identity.confirmed ||
    p.identity.blocked
  )
    throw new Error("Target identity verification failed.");
  if (
    p.account.id !== m.target_account_id ||
    p.account.type !== TD_BOOTSTRAP_ACCOUNT_TYPE ||
    p.account.status !== "active" ||
    p.account.memberId !== null ||
    p.account.parishId !== target.parishId
  )
    throw new Error("Target application account verification failed.");
  if (!p.migrationsReconciled || !p.vaultSecretConfigured)
    throw new Error("Migration or Vault precondition is not verified.");
  if (!p.operationIdAvailable || !p.bootstrapUnused || !p.conflictingAppointmentAbsent)
    throw new Error("Replay or conflicting appointment precondition failed.");
  if (p.permissionCeiling !== TD_BOOTSTRAP_PERMISSION_CEILING)
    throw new Error("Permission ceiling verification failed.");
  if (TD_BOOTSTRAP_POSITION !== "technical_director") throw new Error("Position binding failed.");
}

export async function executeTdBootstrap(
  manifestInput: unknown,
  confirmation: string,
  backend: TdBootstrapBackend,
  keyProvider: TdBootstrapKeyProvider,
  now = new Date(),
  target: TdBootstrapTarget = DEFAULT_TD_BOOTSTRAP_TARGET,
): Promise<{ appointmentId: string; verified: true }> {
  const manifest = parseTdBootstrapManifest(manifestInput, now, target);
  const preflight = await backend.inspect(manifest);
  assertTdBootstrapPreflight(manifest, preflight, target);
  if (confirmation !== `EXECUTE TD BOOTSTRAP ${manifest.operation_id}`)
    throw new Error("Explicit operation confirmation is required.");
  const mac = await keyProvider.withKey((key) => {
    const signature = signTdBootstrapManifest(manifest, key, now, target);
    if (!verifyTdBootstrapManifest(manifest, signature, key, now, target))
      throw new Error("Manifest signature verification failed.");
    return signature;
  });
  const appointmentId = await backend.execute(manifest, mac);
  if (!(await backend.verifyResult(appointmentId, manifest)))
    throw new Error("Post-bootstrap verification failed.");
  return { appointmentId, verified: true };
}

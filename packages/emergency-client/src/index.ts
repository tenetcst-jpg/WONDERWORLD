import { createPublicKey, verify } from 'node:crypto';
import type { EmergencyMode, EmergencyOperation } from '@wonder/contracts';
import type { WonderRequestContext } from '@wonder/identity-context';
import { err, ok, wonderError, type Result } from '@wonder/result-types';

export interface EmergencyPayload {
  mode: EmergencyMode;
  version: number;
  activatedAt?: string;
  scope?: { tenantId?: string };
  commandId?: string;
}

export interface SignedEmergencyState extends EmergencyPayload {
  signature: string;
}

export interface EmergencyCommand {
  mode: EmergencyMode;
  commandId: string;
  scope?: { tenantId?: string };
}

export const canonical = (state: EmergencyPayload): string =>
  JSON.stringify({
    mode: state.mode,
    version: state.version,
    activatedAt: state.activatedAt ?? null,
    scope: state.scope ?? null,
    commandId: state.commandId ?? null
  });

export const verifyState = (state: SignedEmergencyState, publicKeyPem: string): boolean => {
  const { signature, ...payload } = state;
  return verify(
    null,
    Buffer.from(canonical(payload)),
    createPublicKey(publicKeyPem),
    Buffer.from(signature, 'base64')
  );
};

export class HttpEmergencyClient {
  private cache: { state: SignedEmergencyState; expiresAt: number } | undefined;

  constructor(
    private readonly endpoint: string,
    private readonly publicKey: string,
    private readonly cacheTtlMs: number,
    private readonly fetcher: typeof fetch = fetch
  ) {}

  invalidate(): void {
    this.cache = undefined;
  }

  async state(): Promise<Result<SignedEmergencyState>> {
    if (this.cache && this.cache.expiresAt > Date.now()) return ok(this.cache.state);
    try {
      const response = await this.fetcher(`${this.endpoint}/v1/state`, {
        signal: AbortSignal.timeout(1500)
      });
      if (!response.ok) {
        return err(wonderError('EMERGENCY_STATE_UNAVAILABLE', 'Emergency state unavailable.', true));
      }
      const state = (await response.json()) as SignedEmergencyState;
      if (!verifyState(state, this.publicKey)) {
        return err(wonderError('EMERGENCY_SIGNATURE_INVALID', 'Invalid emergency signature.'));
      }
      this.cache = { state, expiresAt: Date.now() + this.cacheTtlMs };
      return ok(state);
    } catch {
      return err(wonderError('EMERGENCY_STATE_UNAVAILABLE', 'Emergency state unavailable.', true));
    }
  }

  async assertAllowed(
    operation: EmergencyOperation,
    context: WonderRequestContext
  ): Promise<Result<void>> {
    const result = await this.state();
    if (!result.ok) return operation === 'read_public_content' ? ok(undefined) : result;
    const state = result.value;
    if (state.scope?.tenantId && state.scope.tenantId !== context.tenant.tenantId) {
      return ok(undefined);
    }
    const allowed =
      state.mode === 'normal' ||
      (state.mode === 'external_ai_paused' && !['external_ai_egress', 'run_agent'].includes(operation)) ||
      (state.mode === 'publication_frozen' && operation !== 'publish_generated_content') ||
      (state.mode === 'read_only_safe_mode' && ['read_public_content', 'read_family_content'].includes(operation));
    return allowed
      ? ok(undefined)
      : err(wonderError('EMERGENCY_OPERATION_FROZEN', `Operation ${operation} is frozen.`));
  }
}

export class HttpEmergencyCommandClient {
  constructor(
    private readonly endpoint: string,
    private readonly operatorToken: string,
    private readonly stateClient: HttpEmergencyClient,
    private readonly fetcher: typeof fetch = fetch
  ) {}

  async issue(command: EmergencyCommand): Promise<Result<SignedEmergencyState>> {
    try {
      const response = await this.fetcher(`${this.endpoint}/v1/commands`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${this.operatorToken}`,
          'content-type': 'application/json'
        },
        body: JSON.stringify(command),
        signal: AbortSignal.timeout(3000)
      });
      if (!response.ok) {
        return err(wonderError('POLICY_DENIED', 'Emergency command was not accepted.'));
      }
      const state = (await response.json()) as SignedEmergencyState;
      this.stateClient.invalidate();
      return ok(state);
    } catch {
      return err(wonderError('EMERGENCY_STATE_UNAVAILABLE', 'Emergency command endpoint unavailable.', true));
    }
  }
}

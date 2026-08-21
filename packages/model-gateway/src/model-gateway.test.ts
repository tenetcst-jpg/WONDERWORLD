import { generateKeyPairSync, sign } from 'node:crypto';
import { HttpEmergencyClient, canonical } from '@wonder/emergency-client';
import { asActorId, asCorrelationId, asRequestId, asTenantId } from '@wonder/identifiers';
import { freezeContext } from '@wonder/identity-context';
import { ok } from '@wonder/result-types';
import { describe, expect, it } from 'vitest';
import {
  DeterministicMockAdapter,
  GovernedModelGateway,
  PermissiveModelCapabilityValidator,
  StaticModelRegistry
} from './index.js';

const keys = generateKeyPairSync('ed25519');
const payload = { mode: 'normal' as const, version: 1 };
const signed = {
  ...payload,
  signature: sign(null, Buffer.from(canonical(payload)), keys.privateKey).toString('base64')
};
const emergency = new HttpEmergencyClient(
  'http://emergency',
  keys.publicKey.export({ type: 'spki', format: 'pem' }).toString(),
  1000,
  async () => new Response(JSON.stringify(signed))
);
const context = freezeContext({
  requestId: asRequestId('req_1'),
  correlationId: asCorrelationId('cor_1'),
  actor: { actorId: asActorId('actor_1'), actorType: 'human' },
  tenant: { tenantId: asTenantId('tenant_1'), tenantType: 'family' },
  session: { riskLevel: 'normal' },
  purposeCode: 'story.generate',
  policyDecisionId: 'pol_1',
  policyVersion: '1',
  emergencyMode: 'normal',
  traceId: 'cor_1'
});

const familyRoute = {
  routeId: 'mock-story',
  providerId: 'mock',
  modelId: 'mock-v1',
  roles: ['story_writer'],
  certificationPassportId: 'cert-1',
  enabled: true,
  structuredOutputs: true,
  privacyCeiling: 'family_private' as const,
  languages: ['*'],
  maximumOutputTokens: 1000
};

function requirement(capabilityTokenId: string) {
  return {
    role: 'story_writer',
    promptVersion: '1',
    messages: [{ role: 'user' as const, content: 'write' }],
    responseSchema: { name: 'story', schema: { type: 'object' } },
    validate: (value: unknown) => ok(value as { title: string }),
    privacyClass: 'family_private' as const,
    language: 'en',
    maximumInputTokens: 100,
    maximumOutputTokens: 100,
    maximumCostUsd: 1,
    timeoutMs: 1000,
    capabilityTokenId
  };
}

describe('GovernedModelGateway', () => {
  it('validates and returns structured output', async () => {
    const gateway = new GovernedModelGateway(
      new StaticModelRegistry([familyRoute]),
      new Map([['mock', new DeterministicMockAdapter(() => ({ title: 'A Story' }))]]),
      emergency,
      new PermissiveModelCapabilityValidator()
    );
    const result = await gateway.execute(requirement('cap_test'), context);
    expect(result.ok && result.value.status).toBe('success');
  });

  it('denies execution without a capability token', async () => {
    const gateway = new GovernedModelGateway(
      new StaticModelRegistry([familyRoute]),
      new Map([['mock', new DeterministicMockAdapter(() => ({ title: 'A Story' }))]]),
      emergency,
      new PermissiveModelCapabilityValidator()
    );
    const result = await gateway.execute(requirement(''), context);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('POLICY_DENIED');
  });

  it('rejects an uncertified privacy route', async () => {
    const route = { ...familyRoute, routeId: 'public-only', privacyCeiling: 'public' as const };
    const gateway = new GovernedModelGateway(
      new StaticModelRegistry([route]),
      new Map([['mock', new DeterministicMockAdapter(() => ({ title: 'A Story' }))]]),
      emergency,
      new PermissiveModelCapabilityValidator()
    );
    const result = await gateway.execute(requirement('cap_test'), context);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('MODEL_UNCERTIFIED');
  });
});

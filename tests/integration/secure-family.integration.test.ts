import { describe, expect, it } from 'vitest';
import { FixedClock } from '@wonder/clock';
import { migrate, PostgresUnitOfWork, WonderDatabase } from '@wonder/database';
import { ConsentService } from '@wonder/domain-consent';
import { SecureFamilyService } from '@wonder/domain-family';
import { IdentityService } from '@wonder/domain-identity';
import { PolicyDecisionService } from '@wonder/domain-policy';
import {
  asActorId,
  asCorrelationId,
  asRequestId,
  asTenantId,
  UlidGenerator
} from '@wonder/identifiers';
import { freezeContext } from '@wonder/identity-context';
import { AuditWriter } from '@wonder/security-audit';

const databaseUrl = process.env.TEST_DATABASE_URL;
const suite = databaseUrl ? describe : describe.skip;

suite('secure family foundation', () => {
  it('registers, verifies, creates a family and child, then revokes consent', async () => {
    await migrate(databaseUrl!);
    const database = new WonderDatabase({
      url: databaseUrl!,
      maxConnections: 4,
      statementTimeoutMs: 5000
    });
    const ids = new UlidGenerator();
    const clock = new FixedClock(new Date('2026-07-16T12:00:00.000Z'));
    const audit = new AuditWriter();
    const identity = new IdentityService(database, audit, ids, clock, {
      accessTtlSeconds: 900,
      refreshTtlSeconds: 2_592_000,
      emailVerificationTtlSeconds: 3600,
      passwordResetTtlSeconds: 1800
    });
    const correlationId = asCorrelationId(ids.next('corr'));
    const meta = {
      requestId: ids.next('req'),
      correlationId,
      actorId: asActorId(ids.next('anonymous'))
    };
    const email = `${ids.next('user')}@example.test`;
    const registration = await identity.registerAdult(
      email,
      'a-strong-integration-password',
      meta
    );
    expect(registration.ok).toBe(true);
    if (!registration.ok || !registration.value.verificationToken) throw new Error('registration failed');

    const verification = await identity.verifyEmail(registration.value.verificationToken, meta);
    expect(verification.ok).toBe(true);
    const login = await identity.login(email, 'a-strong-integration-password');
    expect(login.ok).toBe(true);
    if (!login.ok) throw new Error('login failed');
    const principalBeforeFamily = await identity.authenticateAccessToken(login.value.accessToken);
    expect(principalBeforeFamily.ok).toBe(true);
    if (!principalBeforeFamily.ok) throw new Error('principal failed');

    const policy = new PolicyDecisionService(database, ids, clock);
    const familyPolicy = await policy.decide({
      principal: principalBeforeFamily.value,
      action: 'family.create',
      resourceType: 'family',
      purposeCode: 'family.create'
    });
    expect(familyPolicy.ok).toBe(true);
    if (!familyPolicy.ok) throw new Error('policy failed');

    const platformContext = freezeContext({
      requestId: asRequestId(ids.next('req')),
      correlationId,
      actor: {
        actorId: principalBeforeFamily.value.actorId,
        actorType: principalBeforeFamily.value.actorType
      },
      tenant: { tenantId: asTenantId('platform_public'), tenantType: 'platform' },
      session: { riskLevel: 'normal' },
      purposeCode: 'family.create',
      policyDecisionId: familyPolicy.value.id,
      policyVersion: familyPolicy.value.policyVersion,
      emergencyMode: 'normal',
      traceId: correlationId
    });
    const unitOfWork = new PostgresUnitOfWork(database);
    const familyService = new SecureFamilyService(unitOfWork, audit, ids, clock);
    const family = await familyService.createFamily(
      {
        displayName: 'Integration Family',
        ownerUserId: principalBeforeFamily.value.userId!,
        idempotencyKey: ids.next('idem')
      },
      platformContext
    );
    expect(family.ok).toBe(true);
    if (!family.ok) throw new Error('family failed');

    const principalAfterFamily = await identity.authenticateAccessToken(login.value.accessToken);
    expect(principalAfterFamily.ok).toBe(true);
    if (!principalAfterFamily.ok || !principalAfterFamily.value.tenantId) {
      throw new Error('family projection failed');
    }
    const childPolicy = await policy.decide({
      principal: principalAfterFamily.value,
      action: 'child.create',
      resourceType: 'family',
      resourceId: family.value.familyId,
      purposeCode: 'child.create',
      tenantId: principalAfterFamily.value.tenantId
    });
    expect(childPolicy.ok).toBe(true);
    if (!childPolicy.ok) throw new Error('child policy failed');

    const familyContext = freezeContext({
      requestId: asRequestId(ids.next('req')),
      correlationId,
      actor: {
        actorId: principalAfterFamily.value.actorId,
        actorType: principalAfterFamily.value.actorType
      },
      tenant: {
        tenantId: principalAfterFamily.value.tenantId,
        tenantType: 'family'
      },
      session: { riskLevel: 'normal' },
      purposeCode: 'child.create',
      policyDecisionId: childPolicy.value.id,
      policyVersion: childPolicy.value.policyVersion,
      emergencyMode: 'normal',
      traceId: correlationId
    });
    const child = await familyService.createChild(
      {
        familyId: family.value.familyId,
        displayName: 'Kaira',
        ageBand: '6-7',
        preferredLanguage: 'en-CA',
        timezone: 'America/Halifax',
        idempotencyKey: ids.next('idem')
      },
      familyContext
    );
    expect(child.ok).toBe(true);
    if (!child.ok) throw new Error('child failed');

    const consentService = new ConsentService(unitOfWork, audit, ids, clock);
    const consent = await consentService.grant(
      {
        childId: child.value.childId,
        purposeCode: 'story_external_text_ai',
        providerPermissions: { togetherAi: true },
        idempotencyKey: ids.next('idem')
      },
      familyContext
    );
    expect(consent.ok).toBe(true);
    if (!consent.ok) throw new Error('consent failed');

    const revoked = await consentService.revoke(
      {
        childId: child.value.childId,
        purposeCode: 'story_external_text_ai',
        expectedVersion: consent.value.version,
        idempotencyKey: ids.next('idem')
      },
      familyContext
    );
    expect(revoked.ok).toBe(true);
    const evaluation = await consentService.evaluate(
      child.value.childId,
      'story_external_text_ai',
      familyContext
    );
    expect(evaluation.ok && evaluation.value.allowed).toBe(false);

    const resetRequest = await identity.requestPasswordReset(email, meta);
    expect(resetRequest.ok).toBe(true);
    if (!resetRequest.ok || !resetRequest.value.resetToken) throw new Error('reset request failed');
    const reset = await identity.completePasswordReset(
      resetRequest.value.resetToken,
      'a-new-strong-integration-password',
      meta
    );
    expect(reset.ok).toBe(true);
    const oldSession = await identity.authenticateAccessToken(login.value.accessToken);
    expect(oldSession.ok).toBe(false);
    const oldPasswordLogin = await identity.login(email, 'a-strong-integration-password');
    expect(oldPasswordLogin.ok).toBe(false);
    const newPasswordLogin = await identity.login(email, 'a-new-strong-integration-password');
    expect(newPasswordLogin.ok).toBe(true);

    await database.close();
  });
});

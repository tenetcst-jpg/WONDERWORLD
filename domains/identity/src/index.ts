import {
  createHash,
  randomBytes,
  scrypt as scryptCallback,
  timingSafeEqual
} from 'node:crypto';
import type { Clock } from '@wonder/clock';
import type { TenantSession, WonderDatabase } from '@wonder/database';
import {
  asActorId,
  asChildId,
  asEventId,
  asSessionId,
  asTenantId,
  asUserId,
  type ActorId,
  type ChildId,
  type CorrelationId,
  type IdGenerator,
  type SessionId,
  type TenantId,
  type UserId
} from '@wonder/identifiers';
import { err, ok, wonderError, type Result } from '@wonder/result-types';
import type { AuditRecord, AuditWriter } from '@wonder/security-audit';

function scryptAsync(
  password: string,
  salt: Buffer,
  keyLength: number,
  options: { N: number; r: number; p: number }
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scryptCallback(password, salt, keyLength, options, (error: Error | null, derivedKey: Buffer) => {
      if (error) reject(error);
      else resolve(derivedKey);
    });
  });
}

export interface AuthConfig {
  accessTtlSeconds: number;
  refreshTtlSeconds: number;
  emailVerificationTtlSeconds: number;
  passwordResetTtlSeconds: number;
}

export interface AuthRequestMeta {
  requestId: string;
  correlationId: CorrelationId;
  actorId: ActorId;
  ipAddress?: string;
}

export interface SessionTokens {
  accessToken: string;
  refreshToken?: string;
  accessExpiresAt: string;
  refreshExpiresAt?: string;
  sessionId: SessionId;
}

export interface AuthPrincipal {
  actorType: 'human' | 'child';
  actorId: ActorId;
  userId?: UserId;
  childId?: ChildId;
  sessionId: SessionId;
  tenantId?: TenantId;
  role?: string;
  riskLevel: 'normal' | 'elevated' | 'high' | 'critical';
  emailVerified: boolean;
}

export interface VerificationRequestResult {
  accepted: true;
  verificationToken?: string;
}

export interface PasswordResetRequestResult {
  accepted: true;
  resetToken?: string;
}

export interface RegistrationResult {
  userId: UserId;
  accepted: true;
  verificationToken?: string;
  duplicate: boolean;
}

interface UserRow {
  id: string;
  email_normalized: string;
  password_hash: string | null;
  status: string;
  email_verified_at: Date | null;
}

interface SessionRow {
  id: string;
  actor_type: 'human' | 'child';
  user_id: string | null;
  child_id: string | null;
  tenant_id: string | null;
  access_expires_at: Date;
  refresh_expires_at: Date | null;
  revoked_at: Date | null;
  risk_level: 'normal' | 'elevated' | 'high' | 'critical';
  status?: string;
  email_verified_at?: Date | null;
}

export class PasswordHasher {
  async hash(password: string): Promise<string> {
    validatePassword(password);
    const salt = randomBytes(16);
    const key = await scryptAsync(password, salt, 64, { N: 16_384, r: 8, p: 1 });
    return `scrypt$16384$8$1$${salt.toString('base64url')}$${key.toString('base64url')}`;
  }

  async verify(password: string, encoded: string): Promise<boolean> {
    const [algorithm, nText, rText, pText, saltText, keyText] = encoded.split('$');
    if (!algorithm || algorithm !== 'scrypt' || !nText || !rText || !pText || !saltText || !keyText) {
      return false;
    }
    const expected = Buffer.from(keyText, 'base64url');
    const actual = await scryptAsync(password, Buffer.from(saltText, 'base64url'), expected.length, {
      N: Number(nText),
      r: Number(rText),
      p: Number(pText)
    });
    return expected.length === actual.length && timingSafeEqual(expected, actual);
  }
}

export class OpaqueTokenService {
  create(): string {
    return randomBytes(32).toString('base64url');
  }

  hash(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }
}

export class IdentityService {
  constructor(
    private readonly db: WonderDatabase,
    private readonly audit: AuditWriter,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
    private readonly config: AuthConfig,
    private readonly passwords = new PasswordHasher(),
    private readonly tokens = new OpaqueTokenService()
  ) {}

  async registerAdult(
    emailInput: string,
    password: string,
    meta: AuthRequestMeta
  ): Promise<Result<RegistrationResult>> {
    const email = normalizeEmail(emailInput);
    const rate = await this.assertRateLimit('register', email, 5, 3600);
    if (!rate.ok) return rate;
    const client = await this.db.pool.connect();
    try {
      await client.query('BEGIN');
      const session = tenantlessSession(client);
      const existing = await session.query<UserRow>(
        'SELECT id,email_normalized,password_hash,status,email_verified_at FROM identity.users WHERE email_normalized=$1 FOR UPDATE',
        [email]
      );
      if (existing.rowCount) {
        await client.query('COMMIT');
        return ok({
          userId: asUserId(existing.rows[0]!.id),
          accepted: true,
          duplicate: true
        });
      }

      const userId = asUserId(this.ids.next('usr'));
      const verificationToken = this.tokens.create();
      const now = this.clock.now();
      const passwordHash = await this.passwords.hash(password);
      await session.query(
        `INSERT INTO identity.users(id,email_normalized,password_hash,status,created_at,updated_at)
         VALUES($1,$2,$3,'pending_verification',$4,$4)`,
        [userId, email, passwordHash, now]
      );
      await session.query(
        `INSERT INTO identity.email_verification_tokens(id,user_id,token_hash,expires_at,created_at)
         VALUES($1,$2,$3,$4,$5)`,
        [
          this.ids.next('evtok'),
          userId,
          this.tokens.hash(verificationToken),
          new Date(now.getTime() + this.config.emailVerificationTtlSeconds * 1000),
          now
        ]
      );
      await this.writeAudit(
        session,
        meta,
        'UserRegistered',
        'identity.register',
        'user',
        userId,
        'completed'
      );
      await insertOutbox(session, {
        id: this.ids.next('evt'),
        name: 'UserRegistered',
        aggregateId: userId,
        actorId: meta.actorId,
        correlationId: meta.correlationId,
        payload: { userId }
      });
      await client.query('COMMIT');
      return ok({ userId, accepted: true, verificationToken, duplicate: false });
    } catch {
      await client.query('ROLLBACK').catch(() => undefined);
      return err(wonderError('DATABASE_UNAVAILABLE', 'Registration could not be completed safely.', true));
    } finally {
      client.release();
    }
  }

  async requestEmailVerification(
    emailInput: string,
    meta: AuthRequestMeta
  ): Promise<Result<VerificationRequestResult>> {
    const email = normalizeEmail(emailInput);
    const rate = await this.assertRateLimit('verification_resend', email, 5, 3600);
    if (!rate.ok) return rate;
    const user = await this.db.pool.query<{ id: string; email_verified_at: Date | null }>(
      'SELECT id,email_verified_at FROM identity.users WHERE email_normalized=$1',
      [email]
    );
    const row = user.rows[0];
    if (!row || row.email_verified_at) return ok({ accepted: true });

    const verificationToken = this.tokens.create();
    const now = this.clock.now();
    const client = await this.db.pool.connect();
    try {
      await client.query('BEGIN');
      const session = tenantlessSession(client);
      await session.query(
        `UPDATE identity.email_verification_tokens SET consumed_at=$2
         WHERE user_id=$1 AND consumed_at IS NULL`,
        [row.id, now]
      );
      await session.query(
        `INSERT INTO identity.email_verification_tokens(id,user_id,token_hash,expires_at,created_at)
         VALUES($1,$2,$3,$4,$5)`,
        [
          this.ids.next('evtok'),
          row.id,
          this.tokens.hash(verificationToken),
          new Date(now.getTime() + this.config.emailVerificationTtlSeconds * 1000),
          now
        ]
      );
      await this.writeAudit(
        session,
        meta,
        'EmailVerificationRequested',
        'identity.email.verification.request',
        'user',
        row.id,
        'completed'
      );
      await client.query('COMMIT');
      return ok({ accepted: true, verificationToken });
    } catch {
      await client.query('ROLLBACK').catch(() => undefined);
      return err(wonderError('DATABASE_UNAVAILABLE', 'Verification request failed safely.', true));
    } finally {
      client.release();
    }
  }

  async verifyEmail(token: string, meta: AuthRequestMeta): Promise<Result<{ userId: UserId }>> {
    const tokenHash = this.tokens.hash(token);
    const client = await this.db.pool.connect();
    try {
      await client.query('BEGIN');
      const session = tenantlessSession(client);
      const found = await session.query<{
        id: string;
        user_id: string;
        expires_at: Date;
        consumed_at: Date | null;
      }>(
        `SELECT id,user_id,expires_at,consumed_at
         FROM identity.email_verification_tokens WHERE token_hash=$1 FOR UPDATE`,
        [tokenHash]
      );
      const row = found.rows[0];
      if (!row || row.consumed_at) {
        await client.query('ROLLBACK');
        return err(wonderError('EMAIL_VERIFICATION_INVALID', 'Verification token is invalid.'));
      }
      const now = this.clock.now();
      if (row.expires_at.getTime() <= now.getTime()) {
        await client.query('ROLLBACK');
        return err(wonderError('EMAIL_VERIFICATION_EXPIRED', 'Verification token has expired.'));
      }
      await session.query(
        `UPDATE identity.email_verification_tokens SET consumed_at=$2 WHERE id=$1`,
        [row.id, now]
      );
      await session.query(
        `UPDATE identity.users SET status='active',email_verified_at=$2,updated_at=$2 WHERE id=$1`,
        [row.user_id, now]
      );
      const userId = asUserId(row.user_id);
      await this.writeAudit(
        session,
        meta,
        'EmailVerified',
        'identity.email.verify',
        'user',
        userId,
        'completed'
      );
      await insertOutbox(session, {
        id: this.ids.next('evt'),
        name: 'EmailVerified',
        aggregateId: userId,
        actorId: meta.actorId,
        correlationId: meta.correlationId,
        payload: { userId }
      });
      await client.query('COMMIT');
      return ok({ userId });
    } catch {
      await client.query('ROLLBACK').catch(() => undefined);
      return err(wonderError('DATABASE_UNAVAILABLE', 'Verification failed safely.', true));
    } finally {
      client.release();
    }
  }

  async requestPasswordReset(
    emailInput: string,
    meta: AuthRequestMeta
  ): Promise<Result<PasswordResetRequestResult>> {
    const email = normalizeEmail(emailInput);
    const rate = await this.assertRateLimit('password_reset', email, 5, 3600);
    if (!rate.ok) return rate;
    const user = await this.db.pool.query<{ id: string }>(
      'SELECT id FROM identity.users WHERE email_normalized=$1 AND status=\'active\'',
      [email]
    );
    const row = user.rows[0];
    if (!row) return ok({ accepted: true });

    const resetToken = this.tokens.create();
    const now = this.clock.now();
    const client = await this.db.pool.connect();
    try {
      await client.query('BEGIN');
      const session = tenantlessSession(client);
      await session.query(
        `INSERT INTO identity.password_reset_tokens(id,user_id,token_hash,expires_at,created_at)
         VALUES($1,$2,$3,$4,$5)`,
        [
          this.ids.next('prtok'),
          row.id,
          this.tokens.hash(resetToken),
          new Date(now.getTime() + this.config.passwordResetTtlSeconds * 1000),
          now
        ]
      );
      await this.writeAudit(
        session,
        meta,
        'PasswordResetRequested',
        'identity.password.reset.request',
        'user',
        row.id,
        'completed'
      );
      await insertOutbox(session, {
        id: this.ids.next('evt'),
        name: 'PasswordResetRequested',
        aggregateId: row.id,
        actorId: meta.actorId,
        correlationId: meta.correlationId,
        payload: { userId: row.id }
      });
      await client.query('COMMIT');
      return ok({ accepted: true, resetToken });
    } catch {
      await client.query('ROLLBACK').catch(() => undefined);
      return err(wonderError('DATABASE_UNAVAILABLE', 'Password recovery could not be started safely.', true));
    } finally {
      client.release();
    }
  }

  async completePasswordReset(
    token: string,
    newPassword: string,
    meta: AuthRequestMeta
  ): Promise<Result<{ userId: UserId }>> {
    const tokenHash = this.tokens.hash(token);
    const client = await this.db.pool.connect();
    try {
      await client.query('BEGIN');
      const session = tenantlessSession(client);
      const result = await session.query<{
        id: string;
        user_id: string;
        expires_at: Date;
        consumed_at: Date | null;
      }>(
        `SELECT id,user_id,expires_at,consumed_at FROM identity.password_reset_tokens
         WHERE token_hash=$1 FOR UPDATE`,
        [tokenHash]
      );
      const row = result.rows[0];
      if (!row || row.consumed_at) {
        await client.query('ROLLBACK');
        return err(wonderError('PASSWORD_RESET_INVALID', 'Password reset token is invalid.'));
      }
      const now = this.clock.now();
      if (row.expires_at.getTime() <= now.getTime()) {
        await client.query('ROLLBACK');
        return err(wonderError('PASSWORD_RESET_EXPIRED', 'Password reset token has expired.'));
      }
      const passwordHash = await this.passwords.hash(newPassword);
      await session.query(
        'UPDATE identity.users SET password_hash=$2,updated_at=$3 WHERE id=$1',
        [row.user_id, passwordHash, now]
      );
      await session.query(
        'UPDATE identity.password_reset_tokens SET consumed_at=$2 WHERE id=$1',
        [row.id, now]
      );
      await session.query(
        'UPDATE identity.sessions SET revoked_at=$2 WHERE user_id=$1 AND revoked_at IS NULL',
        [row.user_id, now]
      );
      await this.writeAudit(
        session,
        meta,
        'PasswordResetCompleted',
        'identity.password.reset.complete',
        'user',
        row.user_id,
        'completed'
      );
      await insertOutbox(session, {
        id: this.ids.next('evt'),
        name: 'PasswordResetCompleted',
        aggregateId: row.user_id,
        actorId: meta.actorId,
        correlationId: meta.correlationId,
        payload: { userId: row.user_id, sessionsRevoked: true }
      });
      await client.query('COMMIT');
      return ok({ userId: asUserId(row.user_id) });
    } catch {
      await client.query('ROLLBACK').catch(() => undefined);
      return err(wonderError('DATABASE_UNAVAILABLE', 'Password reset failed safely.', true));
    } finally {
      client.release();
    }
  }

  async login(emailInput: string, password: string): Promise<Result<SessionTokens>> {
    const email = normalizeEmail(emailInput);
    const rate = await this.assertRateLimit('login', email, 10, 900);
    if (!rate.ok) return rate;
    const result = await this.db.pool.query<UserRow & { tenant_id: string | null; role: string | null }>(
      `SELECT id,email_normalized,password_hash,status,email_verified_at,
              active_tenant_id tenant_id,active_family_role role
       FROM identity.users WHERE email_normalized=$1`,
      [email]
    );
    const user = result.rows[0];
    if (!user?.password_hash || !(await this.passwords.verify(password, user.password_hash))) {
      return err(wonderError('AUTH_INVALID_CREDENTIALS', 'Email or password is incorrect.'));
    }
    if (!user.email_verified_at || user.status !== 'active') {
      return err(wonderError('AUTH_EMAIL_UNVERIFIED', 'Email verification is required.'));
    }
    return this.createHumanSession(asUserId(user.id), user.tenant_id ? asTenantId(user.tenant_id) : undefined);
  }

  async authenticateAccessToken(accessToken: string): Promise<Result<AuthPrincipal>> {
    const hash = this.tokens.hash(accessToken);
    const result = await this.db.pool.query<SessionRow & { role: string | null }>(
      `SELECT s.id,s.actor_type,s.user_id,s.child_id,
              COALESCE(s.tenant_id,u.active_tenant_id) tenant_id,
              s.access_expires_at,s.refresh_expires_at,s.revoked_at,s.risk_level,
              u.status,u.email_verified_at,u.active_family_role role
       FROM identity.sessions s
       LEFT JOIN identity.users u ON u.id=s.user_id
       WHERE s.access_token_hash=$1`,
      [hash]
    );
    const row = result.rows[0];
    if (!row) return err(wonderError('AUTH_TOKEN_INVALID', 'Session token is invalid.'));
    if (row.revoked_at) return err(wonderError('AUTH_SESSION_REVOKED', 'Session has been revoked.'));
    if (row.access_expires_at.getTime() <= this.clock.now().getTime()) {
      return err(wonderError('AUTH_TOKEN_EXPIRED', 'Session token has expired.'));
    }
    if (row.actor_type === 'human' && (!row.email_verified_at || row.status !== 'active')) {
      return err(wonderError('AUTH_EMAIL_UNVERIFIED', 'Email verification is required.'));
    }
    await this.db.pool.query('UPDATE identity.sessions SET last_used_at=$2 WHERE id=$1', [
      row.id,
      this.clock.now()
    ]);
    return ok({
      actorType: row.actor_type,
      actorId: row.actor_type === 'human' ? asActorId(row.user_id!) : asActorId(row.child_id!),
      ...(row.user_id ? { userId: asUserId(row.user_id) } : {}),
      ...(row.child_id ? { childId: asChildId(row.child_id) } : {}),
      sessionId: asSessionId(row.id),
      ...(row.tenant_id ? { tenantId: asTenantId(row.tenant_id) } : {}),
      ...(row.role ? { role: row.role } : {}),
      riskLevel: row.risk_level,
      emailVerified: row.actor_type === 'child' || Boolean(row.email_verified_at)
    });
  }

  async refresh(refreshToken: string): Promise<Result<SessionTokens>> {
    const hash = this.tokens.hash(refreshToken);
    const client = await this.db.pool.connect();
    try {
      await client.query('BEGIN');
      const current = await client.query<SessionRow>(
        `SELECT id,actor_type,user_id,child_id,tenant_id,access_expires_at,refresh_expires_at,revoked_at,risk_level
         FROM identity.sessions WHERE refresh_token_hash=$1 FOR UPDATE`,
        [hash]
      );
      const row = current.rows[0];
      if (!row) {
        const reused = await client.query<{ session_id: string }>(
          'SELECT session_id FROM identity.session_refresh_history WHERE token_hash=$1',
          [hash]
        );
        if (reused.rows[0]) {
          await client.query('UPDATE identity.sessions SET revoked_at=$2 WHERE id=$1', [
            reused.rows[0].session_id,
            this.clock.now()
          ]);
          await client.query('COMMIT');
          return err(
            wonderError(
              'AUTH_REFRESH_REUSE_DETECTED',
              'Refresh-token reuse was detected and the session was revoked.'
            )
          );
        }
        await client.query('ROLLBACK');
        return err(wonderError('AUTH_TOKEN_INVALID', 'Refresh token is invalid.'));
      }
      if (row.revoked_at) {
        await client.query('ROLLBACK');
        return err(wonderError('AUTH_SESSION_REVOKED', 'Session has been revoked.'));
      }
      if (!row.refresh_expires_at || row.refresh_expires_at.getTime() <= this.clock.now().getTime()) {
        await client.query('ROLLBACK');
        return err(wonderError('AUTH_TOKEN_EXPIRED', 'Refresh token has expired.'));
      }

      const nextAccess = this.tokens.create();
      const nextRefresh = this.tokens.create();
      const now = this.clock.now();
      const accessExpiresAt = new Date(now.getTime() + this.config.accessTtlSeconds * 1000);
      const refreshExpiresAt = new Date(now.getTime() + this.config.refreshTtlSeconds * 1000);
      await client.query(
        'INSERT INTO identity.session_refresh_history(token_hash,session_id,used_at) VALUES($1,$2,$3)',
        [hash, row.id, now]
      );
      await client.query(
        `UPDATE identity.sessions
         SET access_token_hash=$2,refresh_token_hash=$3,refresh_generation=refresh_generation+1,
             access_expires_at=$4,refresh_expires_at=$5,last_used_at=$6
         WHERE id=$1`,
        [
          row.id,
          this.tokens.hash(nextAccess),
          this.tokens.hash(nextRefresh),
          accessExpiresAt,
          refreshExpiresAt,
          now
        ]
      );
      await client.query('COMMIT');
      return ok({
        sessionId: asSessionId(row.id),
        accessToken: nextAccess,
        refreshToken: nextRefresh,
        accessExpiresAt: accessExpiresAt.toISOString(),
        refreshExpiresAt: refreshExpiresAt.toISOString()
      });
    } catch {
      await client.query('ROLLBACK').catch(() => undefined);
      return err(wonderError('DATABASE_UNAVAILABLE', 'Session refresh failed safely.', true));
    } finally {
      client.release();
    }
  }

  async logout(accessToken: string): Promise<Result<void>> {
    const result = await this.db.pool.query(
      'UPDATE identity.sessions SET revoked_at=$2 WHERE access_token_hash=$1 AND revoked_at IS NULL',
      [this.tokens.hash(accessToken), this.clock.now()]
    );
    return result.rowCount ? ok(undefined) : err(wonderError('AUTH_TOKEN_INVALID', 'Session token is invalid.'));
  }

  async createChildSession(
    childId: ChildId,
    tenantId: TenantId,
    ttlSeconds = 14_400
  ): Promise<Result<{ accessToken: string; accessExpiresAt: string; sessionId: SessionId }>> {
    const client = await this.db.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query("SELECT set_config('app.tenant_id',$1,true)", [tenantId]);
      const child = await client.query<{ id: string }>(
        'SELECT id FROM family.children WHERE id=$1 AND tenant_id=$2 AND deleted_at IS NULL',
        [childId, tenantId]
      );
      if (!child.rowCount) {
        await client.query('ROLLBACK');
        return err(wonderError('CHILD_NOT_FOUND', 'Child profile was not found.'));
      }
      const accessToken = this.tokens.create();
      const now = this.clock.now();
      const accessExpiresAt = new Date(now.getTime() + ttlSeconds * 1000);
      const sessionId = asSessionId(this.ids.next('ses'));
      await client.query(
        `INSERT INTO identity.sessions(
           id,actor_type,child_id,tenant_id,access_token_hash,token_family_id,
           access_expires_at,risk_level,created_at)
         VALUES($1,'child',$2,$3,$4,$5,$6,'normal',$7)`,
        [sessionId, childId, tenantId, this.tokens.hash(accessToken), this.ids.next('fam'), accessExpiresAt, now]
      );
      await client.query('COMMIT');
      return ok({ sessionId, accessToken, accessExpiresAt: accessExpiresAt.toISOString() });
    } catch {
      await client.query('ROLLBACK').catch(() => undefined);
      return err(wonderError('DATABASE_UNAVAILABLE', 'Child session could not be created safely.', true));
    } finally {
      client.release();
    }
  }

  async createPasskeyRegistrationChallenge(userId: UserId): Promise<Result<{ challenge: string; expiresAt: string }>> {
    const challenge = this.tokens.create();
    const now = this.clock.now();
    const expiresAt = new Date(now.getTime() + 5 * 60 * 1000);
    await this.db.pool.query(
      `INSERT INTO identity.passkey_challenges(id,user_id,challenge_hash,ceremony,expires_at,created_at)
       VALUES($1,$2,$3,'registration',$4,$5)`,
      [this.ids.next('pkch'), userId, this.tokens.hash(challenge), expiresAt, now]
    );
    return ok({ challenge, expiresAt: expiresAt.toISOString() });
  }

  private async assertRateLimit(
    bucket: string,
    key: string,
    maximumAttempts: number,
    windowSeconds: number
  ): Promise<Result<void>> {
    const keyHash = createHash('sha256').update(key).digest('hex');
    const client = await this.db.pool.connect();
    try {
      await client.query('BEGIN');
      const current = await client.query<{
        window_started_at: Date;
        attempts: number;
        blocked_until: Date | null;
      }>(
        'SELECT window_started_at,attempts,blocked_until FROM security.auth_rate_limits WHERE bucket=$1 AND key_hash=$2 FOR UPDATE',
        [bucket, keyHash]
      );
      const now = this.clock.now();
      const row = current.rows[0];
      if (row?.blocked_until && row.blocked_until.getTime() > now.getTime()) {
        await client.query('COMMIT');
        return err(wonderError('AUTH_RATE_LIMITED', 'Too many attempts. Try again later.', true));
      }
      const windowMs = windowSeconds * 1000;
      const expired = !row || row.window_started_at.getTime() + windowMs <= now.getTime();
      const attempts = expired ? 1 : row.attempts + 1;
      const windowStartedAt = expired ? now : row.window_started_at;
      const blockedUntil =
        attempts > maximumAttempts ? new Date(windowStartedAt.getTime() + windowMs) : null;
      await client.query(
        `INSERT INTO security.auth_rate_limits(
           bucket,key_hash,window_started_at,attempts,blocked_until,updated_at)
         VALUES($1,$2,$3,$4,$5,$6)
         ON CONFLICT(bucket,key_hash) DO UPDATE SET
           window_started_at=$3,attempts=$4,blocked_until=$5,updated_at=$6`,
        [bucket, keyHash, windowStartedAt, attempts, blockedUntil, now]
      );
      await client.query('COMMIT');
      return blockedUntil
        ? err(wonderError('AUTH_RATE_LIMITED', 'Too many attempts. Try again later.', true))
        : ok(undefined);
    } catch {
      await client.query('ROLLBACK').catch(() => undefined);
      return err(wonderError('DATABASE_UNAVAILABLE', 'Authentication protection is unavailable.', true));
    } finally {
      client.release();
    }
  }

  private async createHumanSession(userId: UserId, tenantId?: TenantId): Promise<Result<SessionTokens>> {
    const accessToken = this.tokens.create();
    const refreshToken = this.tokens.create();
    const now = this.clock.now();
    const accessExpiresAt = new Date(now.getTime() + this.config.accessTtlSeconds * 1000);
    const refreshExpiresAt = new Date(now.getTime() + this.config.refreshTtlSeconds * 1000);
    const sessionId = asSessionId(this.ids.next('ses'));
    await this.db.pool.query(
      `INSERT INTO identity.sessions(
         id,actor_type,user_id,tenant_id,access_token_hash,refresh_token_hash,token_family_id,
         access_expires_at,refresh_expires_at,risk_level,created_at)
       VALUES($1,'human',$2,$3,$4,$5,$6,$7,$8,'normal',$9)`,
      [
        sessionId,
        userId,
        tenantId ?? null,
        this.tokens.hash(accessToken),
        this.tokens.hash(refreshToken),
        this.ids.next('tfam'),
        accessExpiresAt,
        refreshExpiresAt,
        now
      ]
    );
    return ok({
      sessionId,
      accessToken,
      refreshToken,
      accessExpiresAt: accessExpiresAt.toISOString(),
      refreshExpiresAt: refreshExpiresAt.toISOString()
    });
  }

  private async writeAudit(
    session: TenantSession,
    meta: AuthRequestMeta,
    eventType: string,
    action: string,
    resourceType: string,
    resourceId: string,
    result: AuditRecord['result']
  ): Promise<void> {
    await this.audit.write(
      {
        id: this.ids.next('audit'),
        eventType,
        actorId: meta.actorId,
        actorType: 'human',
        action,
        resourceType,
        resourceId,
        purposeCode: action,
        result,
        reasonCodes: [],
        occurredAt: this.clock.now().toISOString(),
        correlationId: meta.correlationId
      },
      session
    );
  }
}

function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

function validatePassword(password: string): void {
  if (password.length < 12 || password.length > 128) {
    throw new Error('Password must be between 12 and 128 characters.');
  }
}

function tenantlessSession(client: TenantSession['client']): TenantSession {
  return {
    client,
    db: undefined as never,
    query: (sql, values = []) => client.query(sql, values)
  };
}

async function insertOutbox(
  session: TenantSession,
  event: {
    id: string;
    name: string;
    aggregateId: string;
    actorId: ActorId;
    correlationId: CorrelationId;
    payload: Record<string, unknown>;
  }
): Promise<void> {
  await session.query(
    `INSERT INTO platform.outbox_events(
       id,event_name,event_version,aggregate_type,aggregate_id,aggregate_version,
       tenant_id,privacy_class,payload,headers)
     VALUES($1,$2,1,'User',$3,1,'platform_public','internal',$4,$5)`,
    [
      asEventId(event.id),
      event.name,
      event.aggregateId,
      event.payload,
      {
        actorId: event.actorId,
        actorType: 'human',
        correlationId: event.correlationId,
        purposeCode: event.name,
        ownerType: 'platform',
        ownerId: event.aggregateId,
        occurredAt: new Date().toISOString(),
        recordedAt: new Date().toISOString()
      }
    ]
  );
}

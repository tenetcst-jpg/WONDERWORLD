import { createHash, createPrivateKey, sign } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import express from 'express';
import { z } from 'zod';

const config = z.object({
  PORT: z.coerce.number().default(4100),
  HOST: z.string().default('0.0.0.0'),
  EMERGENCY_PRIVATE_KEY_PATH: z.string(),
  EMERGENCY_OPERATOR_TOKEN_PATH: z.string(),
  EMERGENCY_STATE_PATH: z.string().default('/data/state.json'),
  EMERGENCY_AUDIT_PATH: z.string().default('/data/audit.jsonl')
}).parse(process.env);

const privateKey = createPrivateKey(readFileSync(config.EMERGENCY_PRIVATE_KEY_PATH, 'utf8'));
const operatorToken = readFileSync(config.EMERGENCY_OPERATOR_TOKEN_PATH, 'utf8').trim();

type Mode = 'normal' | 'external_ai_paused' | 'publication_frozen' | 'read_only_safe_mode' | 'tenant_isolated' | 'global_lockdown';
interface EmergencyPayload {
  mode: Mode;
  version: number;
  activatedAt?: string;
  scope?: { tenantId?: string };
  commandId?: string;
}
interface AuditLine {
  sequence: number;
  previousHash: string;
  commandId: string;
  mode: Mode;
  scope: { tenantId?: string } | null;
  activatedAt: string;
  stateVersion: number;
  hash: string;
  signature: string;
}

const canonical = (payload: EmergencyPayload): string => JSON.stringify({
  mode: payload.mode,
  version: payload.version,
  activatedAt: payload.activatedAt ?? null,
  scope: payload.scope ?? null,
  commandId: payload.commandId ?? null
});
const readState = (): EmergencyPayload => {
  try { return JSON.parse(readFileSync(config.EMERGENCY_STATE_PATH, 'utf8')) as EmergencyPayload; }
  catch { return { mode: 'normal', version: 1 }; }
};
const writeState = (payload: EmergencyPayload): void => {
  mkdirSync(dirname(config.EMERGENCY_STATE_PATH), { recursive: true });
  const temporary = `${config.EMERGENCY_STATE_PATH}.tmp`;
  writeFileSync(temporary, JSON.stringify(payload, null, 2), { mode: 0o600 });
  writeFileSync(config.EMERGENCY_STATE_PATH, readFileSync(temporary), { mode: 0o600 });
};
const signedState = (): EmergencyPayload & { signature: string } => {
  const payload = readState();
  return { ...payload, signature: sign(null, Buffer.from(canonical(payload)), privateKey).toString('base64') };
};
const readAudit = (): AuditLine[] => {
  if (!existsSync(config.EMERGENCY_AUDIT_PATH)) return [];
  return readFileSync(config.EMERGENCY_AUDIT_PATH, 'utf8').split('\n').filter(Boolean).map((line: string) => JSON.parse(line) as AuditLine);
};
const auditHealthy = (): boolean => {
  const lines = readAudit(); let previousHash = 'GENESIS';
  for (const line of lines) {
    const unsigned = JSON.stringify({ sequence: line.sequence, previousHash: line.previousHash, commandId: line.commandId, mode: line.mode, scope: line.scope, activatedAt: line.activatedAt, stateVersion: line.stateVersion });
    const hash = createHash('sha256').update(`${previousHash}:${unsigned}`).digest('hex');
    if (line.previousHash !== previousHash || line.hash !== hash) return false;
    previousHash = hash;
  }
  return true;
};
const appendAudit = (payload: EmergencyPayload): void => {
  const lines = readAudit();
  const previousHash = lines.at(-1)?.hash ?? 'GENESIS';
  const sequence = lines.length + 1;
  const activatedAt = payload.activatedAt ?? new Date().toISOString();
  const unsigned = JSON.stringify({ sequence, previousHash, commandId: payload.commandId, mode: payload.mode, scope: payload.scope ?? null, activatedAt, stateVersion: payload.version });
  const hash = createHash('sha256').update(`${previousHash}:${unsigned}`).digest('hex');
  const signature = sign(null, Buffer.from(hash), privateKey).toString('base64');
  const line: AuditLine = { sequence, previousHash, commandId: payload.commandId ?? 'unknown', mode: payload.mode, scope: payload.scope ?? null, activatedAt, stateVersion: payload.version, hash, signature };
  mkdirSync(dirname(config.EMERGENCY_AUDIT_PATH), { recursive: true });
  appendFileSync(config.EMERGENCY_AUDIT_PATH, `${JSON.stringify(line)}\n`, { mode: 0o600 });
};

const commandSchema = z.object({
  mode: z.enum(['normal', 'external_ai_paused', 'publication_frozen', 'read_only_safe_mode', 'tenant_isolated', 'global_lockdown']),
  commandId: z.string().min(8).max(200),
  scope: z.object({ tenantId: z.string().min(1).max(200).optional() }).strict().optional()
}).strict();

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '16kb' }));
app.get('/v1/state', (_request, response) => response.json(signedState()));
app.get('/health/live', (_request, response) => response.json({ status: 'alive' }));
app.get('/health/ready', (_request, response) => response.status(auditHealthy() ? 200 : 503).json({ status: auditHealthy() ? 'ready' : 'audit_chain_invalid' }));
app.get('/v1/audit/health', (request, response) => {
  if (request.header('authorization') !== `Bearer ${operatorToken}`) return response.status(401).json({ error: 'unauthorized' });
  return response.json({ healthy: auditHealthy(), records: readAudit().length });
});
app.post('/v1/commands', (request, response) => {
  if (request.header('authorization') !== `Bearer ${operatorToken}`) return response.status(401).json({ error: 'unauthorized' });
  if (!auditHealthy()) return response.status(503).json({ error: 'audit_chain_invalid' });
  const parsed = commandSchema.safeParse(request.body);
  if (!parsed.success) return response.status(400).json({ error: 'invalid' });
  if (parsed.data.mode === 'tenant_isolated' && !parsed.data.scope?.tenantId) return response.status(400).json({ error: 'tenant_scope_required' });
  if (readAudit().some(item => item.commandId === parsed.data.commandId)) return response.status(409).json({ error: 'command_replay' });
  const previous = readState();
  const payload: EmergencyPayload = {
    mode: parsed.data.mode,
    version: previous.version + 1,
    activatedAt: new Date().toISOString(),
    commandId: parsed.data.commandId,
    ...(parsed.data.scope?.tenantId ? { scope: { tenantId: parsed.data.scope.tenantId } } : {})
  };
  writeState(payload);
  appendAudit(payload);
  return response.json(signedState());
});

app.listen(config.PORT, config.HOST, () => process.stdout.write(`Emergency control on ${config.PORT}\n`));

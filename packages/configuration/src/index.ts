import { readFileSync } from 'node:fs';
import { z } from 'zod';

const bool = z.preprocess(
  (value: unknown) => (typeof value === 'string' ? value.toLowerCase() === 'true' : value),
  z.boolean()
);

const schema = z.object({
  WONDER_ENVIRONMENT: z.enum(['development', 'test', 'certification', 'production']),
  WONDER_API_HOST: z.string().default('0.0.0.0'),
  WONDER_API_PORT: z.coerce.number().default(4000),
  WONDER_PUBLIC_BASE_URL: z.string().url(),
  WONDER_DATABASE_URL: z.string(),
  WONDER_DATABASE_MAX_CONNECTIONS: z.coerce.number().default(10),
  WONDER_DATABASE_STATEMENT_TIMEOUT_MS: z.coerce.number().default(5000),
  WONDER_REDIS_URL: z.string(),
  WONDER_REDIS_PREFIX: z.string().default('wonder'),
  WONDER_EMERGENCY_ENDPOINT: z.string().url(),
  WONDER_EMERGENCY_PUBLIC_KEY_PATH: z.string(),
  WONDER_EMERGENCY_OPERATOR_TOKEN_PATH: z.string().optional(),
  WONDER_EMERGENCY_CACHE_TTL_MS: z.coerce.number().max(10_000).default(3000),
  WONDER_LOG_LEVEL: z.enum(['trace', 'debug', 'info', 'warn', 'error', 'fatal']).default('info'),
  WONDER_ENABLE_SYNTHETIC_ROUTES: bool.default(false),
  WONDER_AUTH_ACCESS_TTL_SECONDS: z.coerce.number().min(300).max(86_400).default(900),
  WONDER_AUTH_REFRESH_TTL_SECONDS: z.coerce.number().min(3600).max(60 * 60 * 24 * 90).default(2_592_000),
  WONDER_EMAIL_VERIFICATION_TTL_SECONDS: z.coerce.number().min(300).max(86_400).default(3600),
  WONDER_PASSWORD_RESET_TTL_SECONDS: z.coerce.number().min(300).max(86_400).default(1800),
  WONDER_COOKIE_SECURE: bool.default(false),
  WONDER_MODEL_PROVIDER: z.enum(['mock', 'together', 'disabled']).default('mock'),
  WONDER_TOGETHER_BASE_URL: z.string().url().default('https://api.together.ai/v1'),
  WONDER_TOGETHER_API_KEY: z.string().optional(),
  WONDER_STORY_MODEL_ID: z.string().min(1).default('mock/story-writer-v1'),
  WONDER_STORY_MODEL_CERTIFICATION: z.string().min(1).default('WE-STORY-MODEL-DEV-1'),
  WONDER_STORY_MODEL_INPUT_COST_PER_MILLION_USD: z.coerce.number().min(0).default(0),
  WONDER_STORY_MODEL_OUTPUT_COST_PER_MILLION_USD: z.coerce.number().min(0).default(0),
  WONDER_STORY_MAX_TEXT_COST_USD: z.coerce.number().min(0).default(0.25),
  WONDER_STORY_MAX_REPAIR_COST_USD: z.coerce.number().min(0).default(0.08),
  WONDER_STORY_WORKER_POLL_MS: z.coerce.number().min(100).max(10000).default(500),
  WONDER_MEDIA_STORAGE_PATH: z.string().min(1).default('/data/media'),
  WONDER_MEDIA_WORKER_POLL_MS: z.coerce.number().min(100).max(10000).default(750),
  WONDER_MEDIA_MAX_COVER_COST_USD: z.coerce.number().min(0).default(0.08),
  WONDER_MEDIA_MAX_PAGE_IMAGE_COST_USD: z.coerce.number().min(0).default(0.05),
  WONDER_MEDIA_MAX_NARRATION_COST_USD: z.coerce.number().min(0).default(0.05)
});

export interface RuntimeConfig {
  environment: 'development' | 'test' | 'certification' | 'production';
  http: { host: string; port: number; publicBaseUrl: string };
  database: { url: string; maxConnections: number; statementTimeoutMs: number };
  redis: { url: string; prefix: string };
  emergency: { endpoint: string; publicKey: string; operatorToken?: string; cacheTtlMs: number };
  auth: {
    accessTtlSeconds: number;
    refreshTtlSeconds: number;
    emailVerificationTtlSeconds: number;
    passwordResetTtlSeconds: number;
    cookieSecure: boolean;
  };
  model: {
    provider: 'mock' | 'together' | 'disabled';
    togetherBaseUrl: string;
    togetherApiKey?: string;
    storyModelId: string;
    storyCertificationPassportId: string;
    inputCostPerMillionTokensUsd: number;
    outputCostPerMillionTokensUsd: number;
  };
  story: { maximumTextCostUsd: number; maximumRepairCostUsd: number; workerPollMs: number };
  media: { storagePath: string; workerPollMs: number; maximumCoverCostUsd: number; maximumPageImageCostUsd: number; maximumNarrationCostUsd: number };
  logLevel: string;
  syntheticRoutes: boolean;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): RuntimeConfig {
  const parsed = schema.parse(env);
  if (
    parsed.WONDER_ENVIRONMENT === 'production' &&
    (parsed.WONDER_DATABASE_URL.includes('development-only') ||
      parsed.WONDER_PUBLIC_BASE_URL.startsWith('http://') ||
      parsed.WONDER_ENABLE_SYNTHETIC_ROUTES ||
      !parsed.WONDER_COOKIE_SECURE ||
      parsed.WONDER_MODEL_PROVIDER === 'mock' ||
      (parsed.WONDER_MODEL_PROVIDER === 'together' && !parsed.WONDER_TOGETHER_API_KEY))
  ) {
    throw new Error('Unsafe production defaults.');
  }

  return Object.freeze({
    environment: parsed.WONDER_ENVIRONMENT,
    http: {
      host: parsed.WONDER_API_HOST,
      port: parsed.WONDER_API_PORT,
      publicBaseUrl: parsed.WONDER_PUBLIC_BASE_URL
    },
    database: {
      url: parsed.WONDER_DATABASE_URL,
      maxConnections: parsed.WONDER_DATABASE_MAX_CONNECTIONS,
      statementTimeoutMs: parsed.WONDER_DATABASE_STATEMENT_TIMEOUT_MS
    },
    redis: { url: parsed.WONDER_REDIS_URL, prefix: parsed.WONDER_REDIS_PREFIX },
    emergency: {
      endpoint: parsed.WONDER_EMERGENCY_ENDPOINT,
      publicKey: readFileSync(parsed.WONDER_EMERGENCY_PUBLIC_KEY_PATH, 'utf8'),
      ...(parsed.WONDER_EMERGENCY_OPERATOR_TOKEN_PATH ? { operatorToken: readFileSync(parsed.WONDER_EMERGENCY_OPERATOR_TOKEN_PATH, 'utf8').trim() } : {}),
      cacheTtlMs: parsed.WONDER_EMERGENCY_CACHE_TTL_MS
    },
    auth: {
      accessTtlSeconds: parsed.WONDER_AUTH_ACCESS_TTL_SECONDS,
      refreshTtlSeconds: parsed.WONDER_AUTH_REFRESH_TTL_SECONDS,
      emailVerificationTtlSeconds: parsed.WONDER_EMAIL_VERIFICATION_TTL_SECONDS,
      passwordResetTtlSeconds: parsed.WONDER_PASSWORD_RESET_TTL_SECONDS,
      cookieSecure: parsed.WONDER_COOKIE_SECURE
    },
    model: {
      provider: parsed.WONDER_MODEL_PROVIDER,
      togetherBaseUrl: parsed.WONDER_TOGETHER_BASE_URL,
      ...(parsed.WONDER_TOGETHER_API_KEY ? { togetherApiKey: parsed.WONDER_TOGETHER_API_KEY } : {}),
      storyModelId: parsed.WONDER_STORY_MODEL_ID,
      storyCertificationPassportId: parsed.WONDER_STORY_MODEL_CERTIFICATION,
      inputCostPerMillionTokensUsd: parsed.WONDER_STORY_MODEL_INPUT_COST_PER_MILLION_USD,
      outputCostPerMillionTokensUsd: parsed.WONDER_STORY_MODEL_OUTPUT_COST_PER_MILLION_USD
    },
    story: {
      maximumTextCostUsd: parsed.WONDER_STORY_MAX_TEXT_COST_USD,
      maximumRepairCostUsd: parsed.WONDER_STORY_MAX_REPAIR_COST_USD,
      workerPollMs: parsed.WONDER_STORY_WORKER_POLL_MS
    },
    media: {
      storagePath: parsed.WONDER_MEDIA_STORAGE_PATH,
      workerPollMs: parsed.WONDER_MEDIA_WORKER_POLL_MS,
      maximumCoverCostUsd: parsed.WONDER_MEDIA_MAX_COVER_COST_USD,
      maximumPageImageCostUsd: parsed.WONDER_MEDIA_MAX_PAGE_IMAGE_COST_USD,
      maximumNarrationCostUsd: parsed.WONDER_MEDIA_MAX_NARRATION_COST_USD
    },
    logLevel: parsed.WONDER_LOG_LEVEL,
    syntheticRoutes: parsed.WONDER_ENABLE_SYNTHETIC_ROUTES
  });
}

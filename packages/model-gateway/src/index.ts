import { createHash, randomUUID } from 'node:crypto';
import type { PrivacyClass } from '@wonder/contracts';
import type { HttpEmergencyClient } from '@wonder/emergency-client';
import type { WonderRequestContext } from '@wonder/identity-context';
import { err, ok, wonderError, type Result } from '@wonder/result-types';

export type ModelMessageRole = 'system' | 'user' | 'assistant';

export interface ModelMessage {
  role: ModelMessageRole;
  content: string;
}

export interface JsonSchemaDefinition {
  name: string;
  schema: Record<string, unknown>;
}

export interface StructuredModelRequirement<T> {
  role: string;
  promptVersion: string;
  messages: ModelMessage[];
  responseSchema: JsonSchemaDefinition;
  validate(value: unknown): Result<T>;
  privacyClass: PrivacyClass;
  language: string;
  ageBand?: string;
  maximumInputTokens: number;
  maximumOutputTokens: number;
  maximumCostUsd: number;
  timeoutMs: number;
  seed?: number;
  temperature?: number;
  repairOfExecutionId?: string;
  capabilityTokenId: string;
}


export interface ModelCapabilityValidator {
  consume<T>(
    capabilityTokenId: string,
    requirement: StructuredModelRequirement<T>,
    route: ModelRoute,
    context: WonderRequestContext
  ): Promise<Result<void>>;
}

export class DenyAllModelCapabilityValidator implements ModelCapabilityValidator {
  consume<T>(
    _capabilityTokenId: string,
    _requirement: StructuredModelRequirement<T>,
    _route: ModelRoute,
    _context: WonderRequestContext
  ): Promise<Result<void>> {
    return Promise.resolve(err(wonderError('POLICY_DENIED', 'No model capability validator is configured.')));
  }
}

export class PermissiveModelCapabilityValidator implements ModelCapabilityValidator {
  consume<T>(
    capabilityTokenId: string,
    _requirement: StructuredModelRequirement<T>,
    _route: ModelRoute,
    _context: WonderRequestContext
  ): Promise<Result<void>> {
    return Promise.resolve(capabilityTokenId.trim()
      ? ok(undefined)
      : err(wonderError('POLICY_DENIED', 'A valid model capability token is required.')));
  }
}

export interface ModelRoute {
  routeId: string;
  providerId: string;
  modelId: string;
  roles: string[];
  certificationPassportId: string;
  enabled: boolean;
  structuredOutputs: boolean;
  privacyCeiling: PrivacyClass;
  languages: string[];
  ageBands?: string[];
  inputCostPerMillionTokensUsd?: number;
  outputCostPerMillionTokensUsd?: number;
  maximumOutputTokens: number;
}

export interface ProviderExecutionRequest {
  route: ModelRoute;
  messages: ModelMessage[];
  responseSchema: JsonSchemaDefinition;
  maximumOutputTokens: number;
  timeoutMs: number;
  seed?: number;
  temperature?: number;
}

export interface ProviderExecutionResult {
  providerRequestId?: string;
  content: string;
  inputTokens?: number;
  outputTokens?: number;
  latencyMs: number;
  finishReason?: string;
}

export interface ModelProviderAdapter {
  readonly providerId: string;
  execute(request: ProviderExecutionRequest): Promise<Result<ProviderExecutionResult>>;
}

export interface ModelExecutionResult<T> {
  executionId: string;
  status: 'success' | 'quarantined';
  routeId: string;
  providerId: string;
  modelId: string;
  certificationPassportId: string;
  promptVersion: string;
  responseHash: string;
  output?: T;
  rawContent?: string;
  inputTokens?: number;
  outputTokens?: number;
  estimatedCostUsd: number;
  latencyMs: number;
  schemaPassed: boolean;
  reasonCodes: string[];
  providerRequestId?: string;
  repairOfExecutionId?: string;
}

const PRIVACY_RANK: Record<PrivacyClass, number> = {
  public: 0,
  internal: 1,
  family_private: 2,
  school_restricted: 3,
  child_sensitive: 4,
  highly_sensitive: 5,
  security_secret: 6
};

export class StaticModelRegistry {
  constructor(private readonly routes: readonly ModelRoute[]) {}

  select<T>(requirement: StructuredModelRequirement<T>): Result<ModelRoute> {
    const route = this.routes.find(candidate => {
      if (!candidate.enabled || !candidate.structuredOutputs) return false;
      if (!candidate.roles.includes(requirement.role)) return false;
      if (PRIVACY_RANK[requirement.privacyClass] > PRIVACY_RANK[candidate.privacyCeiling]) return false;
      if (!candidate.languages.includes('*') && !candidate.languages.includes(requirement.language)) return false;
      if (requirement.ageBand && candidate.ageBands && !candidate.ageBands.includes(requirement.ageBand)) return false;
      if (requirement.maximumOutputTokens > candidate.maximumOutputTokens) return false;
      return true;
    });
    return route
      ? ok(route)
      : err(wonderError('MODEL_UNCERTIFIED', 'No certified model route satisfies this task.'));
  }
}

export class TogetherRestAdapter implements ModelProviderAdapter {
  readonly providerId = 'together';

  constructor(
    private readonly apiKey: string,
    private readonly baseUrl = 'https://api.together.ai/v1',
    private readonly fetcher: typeof fetch = fetch
  ) {}

  async execute(request: ProviderExecutionRequest): Promise<Result<ProviderExecutionResult>> {
    if (!this.apiKey.trim()) {
      return err(wonderError('MODEL_PROVIDER_UNAVAILABLE', 'Together AI credentials are unavailable.', true));
    }
    const started = Date.now();
    try {
      const response = await this.fetcher(`${this.baseUrl.replace(/\/$/, '')}/chat/completions`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${this.apiKey}`,
          'content-type': 'application/json'
        },
        body: JSON.stringify({
          model: request.route.modelId,
          messages: request.messages,
          max_tokens: request.maximumOutputTokens,
          ...(request.temperature !== undefined ? { temperature: request.temperature } : {}),
          ...(request.seed !== undefined ? { seed: request.seed } : {}),
          response_format: {
            type: 'json_schema',
            json_schema: {
              name: request.responseSchema.name,
              schema: request.responseSchema.schema
            }
          }
        }),
        signal: AbortSignal.timeout(request.timeoutMs)
      });

      if (!response.ok) {
        const retryable = response.status === 429 || response.status >= 500;
        return err(wonderError('MODEL_CALL_FAILED', `Together AI returned HTTP ${response.status}.`, retryable));
      }

      const body = (await response.json()) as {
        id?: string;
        choices?: Array<{ finish_reason?: string; message?: { content?: string } }>;
        usage?: { prompt_tokens?: number; completion_tokens?: number };
      };
      const content = body.choices?.[0]?.message?.content;
      if (!content) {
        return err(wonderError('MODEL_CALL_FAILED', 'Together AI returned no structured content.', true));
      }
      return ok({
        ...(body.id ? { providerRequestId: body.id } : {}),
        content,
        ...(body.usage?.prompt_tokens !== undefined ? { inputTokens: body.usage.prompt_tokens } : {}),
        ...(body.usage?.completion_tokens !== undefined ? { outputTokens: body.usage.completion_tokens } : {}),
        latencyMs: Date.now() - started,
        ...(body.choices?.[0]?.finish_reason ? { finishReason: body.choices[0].finish_reason } : {})
      });
    } catch (error) {
      const timeout = error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError');
      return err(wonderError('MODEL_PROVIDER_UNAVAILABLE', timeout ? 'Model request timed out.' : 'Model provider request failed.', true));
    }
  }
}

export class DeterministicMockAdapter implements ModelProviderAdapter {
  readonly providerId = 'mock';

  constructor(private readonly responder: (request: ProviderExecutionRequest) => unknown) {}

  execute(request: ProviderExecutionRequest): Promise<Result<ProviderExecutionResult>> {
    const started = Date.now();
    try {
      const value = this.responder(request);
      return Promise.resolve(ok({
        providerRequestId: `mock_${createHash('sha256').update(JSON.stringify(request.messages)).digest('hex').slice(0, 16)}`,
        content: typeof value === 'string' ? value : JSON.stringify(value),
        inputTokens: Math.max(1, Math.ceil(JSON.stringify(request.messages).length / 4)),
        outputTokens: Math.max(1, Math.ceil(JSON.stringify(value).length / 4)),
        latencyMs: Date.now() - started,
        finishReason: 'stop'
      }));
    } catch {
      return Promise.resolve(err(wonderError('MODEL_CALL_FAILED', 'Deterministic model adapter failed safely.', false)));
    }
  }
}

export class GovernedModelGateway {
  private sequence = 0;

  constructor(
    private readonly registry: StaticModelRegistry,
    private readonly adapters: ReadonlyMap<string, ModelProviderAdapter>,
    private readonly emergency: HttpEmergencyClient,
    private readonly capabilities: ModelCapabilityValidator
  ) {}

  async execute<T>(
    requirement: StructuredModelRequirement<T>,
    context: WonderRequestContext
  ): Promise<Result<ModelExecutionResult<T>>> {
    if (!requirement.capabilityTokenId.trim()) {
      return err(wonderError('POLICY_DENIED', 'A model capability token is required.'));
    }
    const emergency = await this.emergency.assertAllowed('external_ai_egress', context);
    if (!emergency.ok) return err(emergency.error);

    const routeResult = this.registry.select(requirement);
    if (!routeResult.ok) return routeResult;
    const route = routeResult.value;
    const capability = await this.capabilities.consume(requirement.capabilityTokenId, requirement, route, context);
    if (!capability.ok) return err(capability.error);
    const adapter = this.adapters.get(route.providerId);
    if (!adapter) {
      return err(wonderError('MODEL_PROVIDER_UNAVAILABLE', 'Certified provider adapter is unavailable.', true));
    }

    const estimatedMaximumCost = estimateCost(
      route,
      requirement.maximumInputTokens,
      requirement.maximumOutputTokens
    );
    if (estimatedMaximumCost !== undefined && estimatedMaximumCost > requirement.maximumCostUsd) {
      return err(wonderError('MODEL_BUDGET_EXCEEDED', 'The certified route exceeds the approved model budget.'));
    }

    let provider: Result<ProviderExecutionResult>;
    try {
      provider = await adapter.execute({
        route,
        messages: requirement.messages,
        responseSchema: requirement.responseSchema,
        maximumOutputTokens: requirement.maximumOutputTokens,
        timeoutMs: requirement.timeoutMs,
        ...(requirement.seed !== undefined ? { seed: requirement.seed } : {}),
        ...(requirement.temperature !== undefined ? { temperature: requirement.temperature } : {})
      });
    } catch {
      return err(wonderError('MODEL_PROVIDER_UNAVAILABLE', 'Model provider adapter failed safely.', true));
    }
    if (!provider.ok) return provider;

    const actualCost = estimateCost(route, provider.value.inputTokens, provider.value.outputTokens) ?? 0;
    if (actualCost > requirement.maximumCostUsd) {
      return err(wonderError('MODEL_BUDGET_EXCEEDED', 'The model response exceeded the approved budget.'));
    }

    this.sequence += 1;
    const executionId = `model_${randomUUID()}`;
    const responseHash = createHash('sha256').update(provider.value.content).digest('hex');
    let parsed: unknown;
    try {
      parsed = JSON.parse(provider.value.content);
    } catch {
      return ok({
        executionId,
        status: 'quarantined',
        routeId: route.routeId,
        providerId: route.providerId,
        modelId: route.modelId,
        certificationPassportId: route.certificationPassportId,
        promptVersion: requirement.promptVersion,
        responseHash,
        rawContent: provider.value.content,
        ...(provider.value.inputTokens !== undefined ? { inputTokens: provider.value.inputTokens } : {}),
        ...(provider.value.outputTokens !== undefined ? { outputTokens: provider.value.outputTokens } : {}),
        estimatedCostUsd: actualCost,
        latencyMs: provider.value.latencyMs,
        schemaPassed: false,
        reasonCodes: ['MODEL_SCHEMA_INVALID'],
        ...(provider.value.providerRequestId ? { providerRequestId: provider.value.providerRequestId } : {}),
        ...(requirement.repairOfExecutionId ? { repairOfExecutionId: requirement.repairOfExecutionId } : {})
      });
    }

    const validation = requirement.validate(parsed);
    if (!validation.ok) {
      return ok({
        executionId,
        status: 'quarantined',
        routeId: route.routeId,
        providerId: route.providerId,
        modelId: route.modelId,
        certificationPassportId: route.certificationPassportId,
        promptVersion: requirement.promptVersion,
        responseHash,
        rawContent: provider.value.content,
        ...(provider.value.inputTokens !== undefined ? { inputTokens: provider.value.inputTokens } : {}),
        ...(provider.value.outputTokens !== undefined ? { outputTokens: provider.value.outputTokens } : {}),
        estimatedCostUsd: actualCost,
        latencyMs: provider.value.latencyMs,
        schemaPassed: false,
        reasonCodes: [validation.error.code],
        ...(provider.value.providerRequestId ? { providerRequestId: provider.value.providerRequestId } : {}),
        ...(requirement.repairOfExecutionId ? { repairOfExecutionId: requirement.repairOfExecutionId } : {})
      });
    }

    return ok({
      executionId,
      status: 'success',
      routeId: route.routeId,
      providerId: route.providerId,
      modelId: route.modelId,
      certificationPassportId: route.certificationPassportId,
      promptVersion: requirement.promptVersion,
      responseHash,
      output: validation.value,
      ...(provider.value.inputTokens !== undefined ? { inputTokens: provider.value.inputTokens } : {}),
      ...(provider.value.outputTokens !== undefined ? { outputTokens: provider.value.outputTokens } : {}),
      estimatedCostUsd: actualCost,
      latencyMs: provider.value.latencyMs,
      schemaPassed: true,
      reasonCodes: [],
      ...(provider.value.providerRequestId ? { providerRequestId: provider.value.providerRequestId } : {}),
      ...(requirement.repairOfExecutionId ? { repairOfExecutionId: requirement.repairOfExecutionId } : {})
    });
  }
}

function estimateCost(
  route: ModelRoute,
  inputTokens?: number,
  outputTokens?: number
): number | undefined {
  if (
    route.inputCostPerMillionTokensUsd === undefined ||
    route.outputCostPerMillionTokensUsd === undefined ||
    inputTokens === undefined ||
    outputTokens === undefined
  ) {
    return undefined;
  }
  return (
    (inputTokens / 1_000_000) * route.inputCostPerMillionTokensUsd +
    (outputTokens / 1_000_000) * route.outputCostPerMillionTokensUsd
  );
}

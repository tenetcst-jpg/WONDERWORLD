import { describe, expect, it } from 'vitest';
import type { CreateBoundedPlanCommand } from './index.js';

describe('Hermes bounded plan contract', () => {
  it('represents a finite DAG with explicit fallback and budgets', () => {
    const plan: CreateBoundedPlanCommand = {
      executionId: 'hexec_test', goal: 'Create an approved story', planTemplateId: 'story-v1', maximumSteps: 3,
      costBudgetUsd: 0.2, timeoutMs: 60_000, permittedEngines: ['story-os'], successCondition: 'published', failureCondition: 'fallback', fallbackStrategyId: 'golden-story-v1',
      steps: [
        { stepKey: 'plan', title: 'Plan', engineId: 'story-os', dependsOn: [], maximumAttempts: 1, timeoutMs: 5000, costBudgetUsd: 0 },
        { stepKey: 'write', title: 'Write', engineId: 'model-gateway', dependsOn: ['plan'], maximumAttempts: 1, timeoutMs: 45000, costBudgetUsd: 0.2 }
      ]
    };
    expect(plan.steps).toHaveLength(2);
    expect(plan.steps[1]?.dependsOn).toEqual(['plan']);
    expect(plan.fallbackStrategyId).toBe('golden-story-v1');
  });
});

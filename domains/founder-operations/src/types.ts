export interface FounderExecutionTrace {
  executionId: string;
  tenantId: string;
  status: string;
  requestType: string;
  subjectScope: string;
  costBudgetUsd: number;
  costUsedUsd: number;
  fallbackActive: boolean;
  timeline: Array<{
    at: string;
    stage: string;
    status: string;
    reasonCodes: string[];
    versionReferences: Record<string, string>;
  }>;
  providerCalls: Array<{
    providerId: string;
    modelId: string;
    role: string;
    status: string;
    costUsd: number;
    latencyMs: number;
    schemaPassed: boolean;
    reasonCodes: string[];
  }>;
  publication?: { decision: string; reasonCodes: string[]; repairCount: number };
  media: Array<{ role: string; status: string; providerId?: string; costUsd: number }>;
  feedbackSummary: { total: number; safetyReports: number; corrections: number };
}

export interface StoryCostSummary {
  storyId: string;
  executionId: string;
  textGenerationUsd: number;
  repairUsd: number;
  mediaUsd: number;
  failedCallUsd: number;
  acceptedResultUsd: number;
}

export interface DataWorkflowView {
  workflowId: string;
  type: 'family_export' | 'child_deletion';
  status: 'requested' | 'processing' | 'completed' | 'failed' | 'cancelled';
  tenantId: string;
  subjectId: string;
  currentStep: string;
  completedSteps: string[];
  failureReasonCodes: string[];
  artifactUrl?: string;
  createdAt: string;
  completedAt?: string;
}

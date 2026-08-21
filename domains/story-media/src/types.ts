import type { CharacterVisualGenome } from '@wonder/media-gateway';
export type StoryMediaRole = 'cover' | 'page_scene' | 'narration_manifest';
export type StoryMediaStatus = 'not_requested' | 'queued' | 'processing' | 'ready' | 'partial' | 'failed' | 'cancelled';

export interface ScheduleStoryMediaInput {
  storyId: string;
  childId: string;
  cover: boolean;
  pageImages: boolean;
  narration: boolean;
  idempotencyKey: string;
}

export interface StoryMediaJobView {
  jobId: string;
  storyId: string;
  role: StoryMediaRole;
  pageNumber?: number;
  status: StoryMediaStatus;
  providerId?: string;
  assetId?: string;
  failureReasonCodes: string[];
  costUsd: number;
}

export interface StoryMediaStatusView {
  storyId: string;
  overallStatus: StoryMediaStatus;
  jobs: StoryMediaJobView[];
}

export interface CharacterContinuityProfile extends CharacterVisualGenome {
  storyId: string;
  sourceCharacterVersion: string;
  approvedAt: string;
}

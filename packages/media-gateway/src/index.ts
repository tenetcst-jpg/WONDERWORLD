import { createHash } from 'node:crypto';
import { err, ok, wonderError, type Result } from '@wonder/result-types';

export interface CharacterVisualGenome {
  characterId: string;
  name: string;
  silhouette: string;
  face: string;
  hairOrHead: string;
  clothing: string;
  signatureItem: string;
  scale: string;
  continuityPrompt: string;
  version: string;
}

export interface ImageGenerationRequest {
  jobId: string;
  role: 'cover' | 'page_scene';
  title: string;
  sceneDescription: string;
  characters: CharacterVisualGenome[];
  width: number;
  height: number;
  maximumCostUsd: number;
}

export interface NarrationGenerationRequest {
  jobId: string;
  storyId: string;
  title: string;
  pages: Array<{ pageNumber: number; text: string }>;
  voiceProfile: string;
  maximumCostUsd: number;
}

export interface MediaProviderResult {
  providerId: string;
  certificationPassportId: string;
  content: Uint8Array;
  contentType: string;
  extension: string;
  costUsd: number;
  metadata: Record<string, unknown>;
}

export interface ImageProviderPort { generate(request: ImageGenerationRequest, signal?: AbortSignal): Promise<Result<MediaProviderResult>>; }
export interface NarrationProviderPort { generate(request: NarrationGenerationRequest, signal?: AbortSignal): Promise<Result<MediaProviderResult>>; }

export class DeterministicSvgImageProvider implements ImageProviderPort {
  readonly providerId = 'golden-stable-svg';
  async generate(request: ImageGenerationRequest): Promise<Result<MediaProviderResult>> {
    if (request.maximumCostUsd < 0) return err(wonderError('MODEL_BUDGET_EXCEEDED', 'Media budget is invalid.'));
    const seed = createHash('sha256').update(`${request.jobId}:${request.sceneDescription}`).digest('hex');
    const hueA = parseInt(seed.slice(0, 4), 16) % 360;
    const hueB = (hueA + 48 + parseInt(seed.slice(4, 6), 16) % 80) % 360;
    const names = request.characters.map(character => escapeXml(character.name)).slice(0, 4).join(' • ');
    const scene = escapeXml(request.sceneDescription.slice(0, 220));
    const title = escapeXml(request.title.slice(0, 100));
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${request.width}" height="${request.height}" viewBox="0 0 ${request.width} ${request.height}" role="img" aria-labelledby="title desc"><title id="title">${title}</title><desc id="desc">${scene}</desc><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop stop-color="hsl(${hueA} 72% 88%)"/><stop offset="1" stop-color="hsl(${hueB} 74% 74%)"/></linearGradient><filter id="glow"><feGaussianBlur stdDeviation="14" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter></defs><rect width="100%" height="100%" rx="38" fill="url(#g)"/><circle cx="${request.width*0.78}" cy="${request.height*0.22}" r="${Math.min(request.width,request.height)*0.13}" fill="white" opacity=".65" filter="url(#glow)"/><path d="M0 ${request.height*0.72} Q ${request.width*0.28} ${request.height*0.53}, ${request.width*0.55} ${request.height*0.73} T ${request.width} ${request.height*0.66} V ${request.height} H0Z" fill="white" opacity=".5"/><text x="${request.width*0.08}" y="${request.height*0.18}" font-family="system-ui,sans-serif" font-size="${Math.max(32,request.width/18)}" font-weight="800" fill="#15203a">${title}</text><text x="${request.width*0.08}" y="${request.height*0.78}" font-family="system-ui,sans-serif" font-size="${Math.max(18,request.width/36)}" fill="#26344f">${names}</text><text x="${request.width*0.08}" y="${request.height*0.86}" font-family="system-ui,sans-serif" font-size="${Math.max(15,request.width/48)}" fill="#26344f">Golden Stable illustration</text></svg>`;
    return ok({ providerId: this.providerId, certificationPassportId: 'WE-MEDIA-GOLDEN-SVG-1', content: new TextEncoder().encode(svg), contentType: 'image/svg+xml', extension: 'svg', costUsd: 0, metadata: { deterministic: true, role: request.role, sceneHash: seed.slice(0, 16) } });
  }
}

export class BrowserSpeechNarrationProvider implements NarrationProviderPort {
  readonly providerId = 'browser-speech-manifest';
  async generate(request: NarrationGenerationRequest): Promise<Result<MediaProviderResult>> {
    const manifest = { version: 1, storyId: request.storyId, title: request.title, voiceProfile: request.voiceProfile, engine: 'browser-speech-synthesis', pages: request.pages.map(page => ({ ...page, captionId: `caption-${page.pageNumber}` })) };
    return ok({ providerId: this.providerId, certificationPassportId: 'WE-NARRATION-BROWSER-1', content: new TextEncoder().encode(JSON.stringify(manifest)), contentType: 'application/json', extension: 'json', costUsd: 0, metadata: { localPlayback: true, pageCount: request.pages.length } });
  }
}

function escapeXml(value: string): string { return value.replace(/[<>&'"]/g, character => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' }[character] ?? character)); }

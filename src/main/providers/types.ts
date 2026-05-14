import type { ProviderId } from '../../shared/types';

export interface VisionRequest {
  images: Array<{
    mimeType: string;
    data: Buffer;
  }>;
  systemPrompt: string;
  userPrompt: string;
  jsonSchema?: object;
  maxTokens?: number;
  temperature?: number;
}

export interface VisionResponse {
  text: string;
  json: unknown | null;
  model: string;
  provider: ProviderId;
  durationMs: number;
  costUsd: number | null;
  promptTokens: number | null;
  completionTokens: number | null;
}

export interface VisionProvider {
  readonly id: ProviderId;
  readonly defaultModel: string;
  listModels(): Promise<string[]>;
  testConnection(): Promise<{ ok: boolean; error?: string }>;
  enrichImage(model: string, req: VisionRequest): Promise<VisionResponse>;
}

export class ProviderError extends Error {
  constructor(
    public providerId: ProviderId,
    message: string,
    public cause?: unknown,
  ) {
    super(`[${providerId}] ${message}`);
    this.name = 'ProviderError';
  }
}

import type { ProviderId } from '../../shared/types';
import { buildResponse, httpJson, toDataUrl } from './base';
import { ProviderError, type VisionProvider, type VisionRequest, type VisionResponse } from './types';

interface OpenAIChatResponse {
  choices: Array<{ message: { content: string } }>;
  model?: string;
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
  };
}

interface OpenAIModel {
  id: string;
  architecture?: {
    input_modalities?: string[];
    output_modalities?: string[];
  };
}

export interface OpenAICompatibleOptions {
  id: ProviderId;
  baseUrl: string;
  defaultModel: string;
  getApiKey: () => string | null;
  requiresApiKey?: boolean;
  modelsEndpoint?: string;
  authHeader?: (key: string) => Record<string, string>;
  extraHeaders?: Record<string, string>;
  filterModels?: (models: OpenAIModel[]) => string[];
  supportsJsonResponseFormat?: boolean;
}

export class OpenAICompatibleProvider implements VisionProvider {
  readonly id: ProviderId;
  readonly defaultModel: string;

  constructor(private opts: OpenAICompatibleOptions) {
    this.id = opts.id;
    this.defaultModel = opts.defaultModel;
  }

  private headers(): Record<string, string> {
    const key = this.opts.getApiKey();
    if (!key && this.opts.requiresApiKey !== false) {
      throw new ProviderError(this.id, 'API key not configured');
    }
    const auth = key
      ? this.opts.authHeader
        ? this.opts.authHeader(key)
        : { Authorization: `Bearer ${key}` }
      : {};
    return {
      'Content-Type': 'application/json',
      ...auth,
      ...(this.opts.extraHeaders ?? {}),
    };
  }

  async listModels(): Promise<string[]> {
    const url = this.opts.modelsEndpoint ?? `${this.opts.baseUrl}/models`;
    try {
      const res = await httpJson<{ data?: OpenAIModel[] }>(
        url,
        { method: 'GET', headers: this.headers() },
        this.id,
      );
      const models = res.data ?? [];
      return this.opts.filterModels ? this.opts.filterModels(models) : models.map((m) => m.id);
    } catch (e) {
      return [];
    }
  }

  async testConnection(): Promise<{ ok: boolean; error?: string }> {
    try {
      const url = this.opts.modelsEndpoint ?? `${this.opts.baseUrl}/models`;
      await httpJson<{ data?: OpenAIModel[] }>(
        url,
        { method: 'GET', headers: this.headers() },
        this.id,
        15_000,
      );
      return { ok: true };
    } catch (e) {
      return { ok: false, error: (e as Error).message };
    }
  }

  async enrichImage(model: string, req: VisionRequest): Promise<VisionResponse> {
    const startedAt = Date.now();
    const contentParts: Array<
      { type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } }
    > = [{ type: 'text', text: req.userPrompt }];
    for (const img of req.images) {
      contentParts.push({
        type: 'image_url',
        image_url: { url: toDataUrl(img.mimeType, img.data) },
      });
    }

    const body: Record<string, unknown> = {
      model,
      max_tokens: req.maxTokens ?? 1024,
      temperature: req.temperature ?? 0.3,
      messages: [
        { role: 'system', content: req.systemPrompt },
        { role: 'user', content: contentParts },
      ],
    };
    if (req.jsonSchema && this.opts.supportsJsonResponseFormat !== false) {
      body.response_format = { type: 'json_object' };
    }

    const res = await httpJson<OpenAIChatResponse>(
      `${this.opts.baseUrl}/chat/completions`,
      { method: 'POST', headers: this.headers(), body: JSON.stringify(body) },
      this.id,
    );

    const text = res.choices?.[0]?.message?.content ?? '';
    return buildResponse({
      providerId: this.id,
      model,
      startedAt,
      text,
      promptTokens: res.usage?.prompt_tokens ?? null,
      completionTokens: res.usage?.completion_tokens ?? null,
    });
  }
}

import { buildResponse, httpJson, toBase64 } from './base';
import { ProviderError, type VisionProvider, type VisionRequest, type VisionResponse } from './types';

interface OllamaTagsResponse {
  models?: Array<{ name: string }>;
}

interface OllamaChatResponse {
  message?: { content?: string };
  prompt_eval_count?: number;
  eval_count?: number;
}

export class OllamaProvider implements VisionProvider {
  readonly id = 'ollama' as const;
  readonly defaultModel = 'qwen2.5vl:7b';

  constructor(private getBaseUrl: () => string) {}

  async listModels(): Promise<string[]> {
    try {
      const res = await httpJson<OllamaTagsResponse>(
        `${this.getBaseUrl()}/api/tags`,
        { method: 'GET' },
        this.id,
        10_000,
      );
      return (res.models ?? []).map((m) => m.name);
    } catch (e) {
      throw new ProviderError(
        this.id,
        `Cannot reach Ollama at ${this.getBaseUrl()}. Is it running? (${(e as Error).message})`,
      );
    }
  }

  async testConnection(): Promise<{ ok: boolean; error?: string }> {
    try {
      await this.listModels();
      return { ok: true };
    } catch (e) {
      return { ok: false, error: (e as Error).message };
    }
  }

  async enrichImage(model: string, req: VisionRequest): Promise<VisionResponse> {
    const startedAt = Date.now();
    const images = req.images.map((img) => toBase64(img.data));

    const body = {
      model,
      stream: false,
      options: {
        temperature: req.temperature ?? 0.3,
        num_predict: req.maxTokens ?? 1024,
      },
      messages: [
        { role: 'system', content: req.systemPrompt },
        { role: 'user', content: req.userPrompt, images },
      ],
      ...(req.jsonSchema ? { format: 'json' } : {}),
    };

    const res = await httpJson<OllamaChatResponse>(
      `${this.getBaseUrl()}/api/chat`,
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) },
      this.id,
      300_000,
    );

    return buildResponse({
      providerId: this.id,
      model,
      startedAt,
      text: res.message?.content ?? '',
      promptTokens: res.prompt_eval_count ?? null,
      completionTokens: res.eval_count ?? null,
      costUsd: 0,
    });
  }
}

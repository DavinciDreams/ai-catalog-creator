import { buildResponse, httpJson, toBase64 } from './base';
import { ProviderError, type VisionProvider, type VisionRequest, type VisionResponse } from './types';

interface AnthropicMessageResponse {
  content: Array<{ type: 'text'; text: string }>;
  model: string;
  usage?: { input_tokens?: number; output_tokens?: number };
}

const KNOWN_MODELS = [
  'claude-opus-4-7',
  'claude-sonnet-4-6',
  'claude-haiku-4-5-20251001',
];

export class AnthropicProvider implements VisionProvider {
  readonly id = 'anthropic' as const;
  readonly defaultModel = 'claude-sonnet-4-6';

  constructor(private getApiKey: () => string | null) {}

  private headers(): Record<string, string> {
    const key = this.getApiKey();
    if (!key) throw new ProviderError(this.id, 'API key not configured');
    return {
      'Content-Type': 'application/json',
      'x-api-key': key,
      'anthropic-version': '2023-06-01',
    };
  }

  async listModels(): Promise<string[]> {
    return KNOWN_MODELS;
  }

  async testConnection(): Promise<{ ok: boolean; error?: string }> {
    try {
      this.headers();
      return { ok: true };
    } catch (e) {
      return { ok: false, error: (e as Error).message };
    }
  }

  async enrichImage(model: string, req: VisionRequest): Promise<VisionResponse> {
    const startedAt = Date.now();
    const content: Array<
      | { type: 'text'; text: string }
      | { type: 'image'; source: { type: 'base64'; media_type: string; data: string } }
    > = [];
    for (const img of req.images) {
      content.push({
        type: 'image',
        source: { type: 'base64', media_type: img.mimeType, data: toBase64(img.data) },
      });
    }
    content.push({ type: 'text', text: req.userPrompt });

    const body = {
      model,
      max_tokens: req.maxTokens ?? 1024,
      temperature: req.temperature ?? 0.3,
      system: req.systemPrompt,
      messages: [{ role: 'user', content }],
    };

    const res = await httpJson<AnthropicMessageResponse>(
      'https://api.anthropic.com/v1/messages',
      { method: 'POST', headers: this.headers(), body: JSON.stringify(body) },
      this.id,
    );

    const text = (res.content ?? [])
      .filter((c) => c.type === 'text')
      .map((c) => c.text)
      .join('\n');

    return buildResponse({
      providerId: this.id,
      model,
      startedAt,
      text,
      promptTokens: res.usage?.input_tokens ?? null,
      completionTokens: res.usage?.output_tokens ?? null,
    });
  }
}

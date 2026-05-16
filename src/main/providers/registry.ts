import type { ProviderId } from '../../shared/types';
import { AnthropicProvider } from './anthropic';
import { OllamaProvider } from './ollama';
import { OpenAICompatibleProvider } from './openaiCompatible';
import type { VisionProvider } from './types';

export interface ProviderRegistryDeps {
  getApiKey: (providerId: ProviderId) => string | null;
  getOllamaBaseUrl: () => string;
}

export interface ProviderMeta {
  id: ProviderId;
  label: string;
  requiresApiKey: boolean;
  defaultModels: string[];
  defaultModel: string;
  notes: string;
}

export const PROVIDER_META: ProviderMeta[] = [
  {
    id: 'ollama',
    label: 'Ollama (local)',
    requiresApiKey: false,
    defaultModels: ['qwen2.5vl:7b', 'llava:13b', 'gemma3:12b', 'minicpm-v:8b'],
    defaultModel: 'qwen2.5vl:7b',
    notes: 'Run `ollama pull qwen2.5vl:7b` first. Free, local, private.',
  },
  {
    id: 'openai',
    label: 'OpenAI',
    requiresApiKey: true,
    defaultModels: ['gpt-4o', 'gpt-4o-mini', 'gpt-4.1', 'gpt-4.1-mini'],
    defaultModel: 'gpt-4o-mini',
    notes: 'BYO OpenAI API key. Vision-capable models only.',
  },
  {
    id: 'anthropic',
    label: 'Anthropic Claude',
    requiresApiKey: true,
    defaultModels: ['claude-sonnet-4-6', 'claude-opus-4-7', 'claude-haiku-4-5-20251001'],
    defaultModel: 'claude-sonnet-4-6',
    notes: 'BYO Anthropic API key. All listed models support vision.',
  },
  {
    id: 'openrouter',
    label: 'OpenRouter',
    requiresApiKey: true,
    defaultModels: [
      'qwen/qwen3-vl-32b-instruct',
      'qwen/qwen3-vl-30b-a3b-instruct',
      'qwen/qwen3-vl-8b-instruct',
      'qwen/qwen2.5-vl-72b-instruct',
      'google/gemini-2.5-flash',
      'google/gemma-3-27b-it',
      'anthropic/claude-sonnet-4.5',
      'openai/gpt-4o-mini',
    ],
    defaultModel: 'qwen/qwen3-vl-32b-instruct',
    notes: 'One key, many models. Pay-per-use.',
  },
  {
    id: 'nemotron',
    label: 'Nemotron (Mac Studio)',
    requiresApiKey: false,
    defaultModels: [
      'mlx-community/Nemotron-3-Nano-Omni-30B-A3B-Reasoning-mxfp4',
      'dealignai/Qwen3.6-27B-MXFP4-CRACK-LITE',
      'Qwen/Qwen2.5-7B-Instruct',
    ],
    defaultModel: 'mlx-community/Nemotron-3-Nano-Omni-30B-A3B-Reasoning-mxfp4',
    notes: 'OpenAI-compatible local endpoint on monumentals-mac-studio.local.',
  },
  {
    id: 'nvidia',
    label: 'NVIDIA NIM',
    requiresApiKey: true,
    defaultModels: [
      'nvidia/llama-3.2-nv-embedqa-1b-v2',
      'nvidia/neva-22b',
      'qwen/qwen2-vl-72b-instruct',
      'meta/llama-3.2-90b-vision-instruct',
    ],
    defaultModel: 'meta/llama-3.2-90b-vision-instruct',
    notes: 'NVIDIA hosted inference. Get a key at build.nvidia.com.',
  },
];

export function createProvider(id: ProviderId, deps: ProviderRegistryDeps): VisionProvider {
  switch (id) {
    case 'ollama':
      return new OllamaProvider(deps.getOllamaBaseUrl);
    case 'openai':
      return new OpenAICompatibleProvider({
        id: 'openai',
        baseUrl: 'https://api.openai.com/v1',
        defaultModel: 'gpt-4o-mini',
        getApiKey: () => deps.getApiKey('openai'),
      });
    case 'anthropic':
      return new AnthropicProvider(() => deps.getApiKey('anthropic'));
    case 'openrouter':
      return new OpenAICompatibleProvider({
        id: 'openrouter',
        baseUrl: 'https://openrouter.ai/api/v1',
        defaultModel: 'qwen/qwen3-vl-32b-instruct',
        getApiKey: () => deps.getApiKey('openrouter'),
        filterModels: (models) => {
          const visionModels = models
            .filter((model) => model.architecture?.input_modalities?.includes('image'))
            .map((model) => model.id);
          const preferred = getProviderMeta('openrouter').defaultModels.filter((model) =>
            visionModels.includes(model),
          );
          return [...preferred, ...visionModels.filter((model) => !preferred.includes(model))];
        },
        extraHeaders: {
          'HTTP-Referer': 'https://github.com/local/ai-catalog-creator',
          'X-Title': 'AI Catalog Creator',
        },
      });
    case 'nemotron':
      return new OpenAICompatibleProvider({
        id: 'nemotron',
        baseUrl: process.env.NEMOTRON_BASE_URL ?? 'http://monumentals-mac-studio.local:12345/v1',
        defaultModel: 'mlx-community/Nemotron-3-Nano-Omni-30B-A3B-Reasoning-mxfp4',
        getApiKey: () => deps.getApiKey('nemotron'),
        requiresApiKey: false,
        supportsJsonResponseFormat: false,
      });
    case 'nvidia':
      return new OpenAICompatibleProvider({
        id: 'nvidia',
        baseUrl: 'https://integrate.api.nvidia.com/v1',
        defaultModel: 'meta/llama-3.2-90b-vision-instruct',
        getApiKey: () => deps.getApiKey('nvidia'),
      });
  }
}

export function getProviderMeta(id: ProviderId): ProviderMeta {
  const m = PROVIDER_META.find((p) => p.id === id);
  if (!m) throw new Error(`Unknown provider: ${id}`);
  return m;
}

import { ProviderError, type VisionResponse } from './types';
import type { ProviderId } from '../../shared/types';

export function parseJsonLoose(text: string): unknown | null {
  if (!text) return null;
  const trimmed = text.trim();
  try {
    return JSON.parse(trimmed);
  } catch {}
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced) {
    try {
      return JSON.parse(fenced[1].trim());
    } catch {}
  }
  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    const slice = trimmed.slice(firstBrace, lastBrace + 1);
    try {
      return JSON.parse(slice);
    } catch {}
  }
  return null;
}

export function buildResponse(opts: {
  providerId: ProviderId;
  model: string;
  startedAt: number;
  text: string;
  promptTokens?: number | null;
  completionTokens?: number | null;
  costUsd?: number | null;
}): VisionResponse {
  return {
    text: opts.text,
    json: parseJsonLoose(opts.text),
    model: opts.model,
    provider: opts.providerId,
    durationMs: Date.now() - opts.startedAt,
    costUsd: opts.costUsd ?? null,
    promptTokens: opts.promptTokens ?? null,
    completionTokens: opts.completionTokens ?? null,
  };
}

export async function httpJson<T = unknown>(
  url: string,
  init: RequestInit,
  providerId: ProviderId,
  timeoutMs = 120_000,
): Promise<T> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...init, signal: ctrl.signal });
    const bodyText = await res.text();
    if (!res.ok) {
      throw new ProviderError(
        providerId,
        `HTTP ${res.status} ${res.statusText}: ${bodyText.slice(0, 500)}`,
      );
    }
    try {
      return JSON.parse(bodyText) as T;
    } catch (e) {
      throw new ProviderError(providerId, `Non-JSON response: ${bodyText.slice(0, 200)}`, e);
    }
  } catch (e) {
    if (e instanceof ProviderError) throw e;
    throw new ProviderError(providerId, (e as Error).message, e);
  } finally {
    clearTimeout(timer);
  }
}

export function toBase64(buf: Buffer): string {
  return buf.toString('base64');
}

export function toDataUrl(mimeType: string, buf: Buffer): string {
  return `data:${mimeType};base64,${buf.toString('base64')}`;
}

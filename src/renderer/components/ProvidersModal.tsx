import React, { useEffect, useState } from 'react';
import type { ProviderConfig, ProviderId } from '../../shared/types';

interface Props {
  onClose: () => void;
}

const PROVIDER_INFO: Record<
  ProviderId,
  { label: string; notes: string; requiresKey: boolean }
> = {
  ollama: {
    label: 'Ollama (local)',
    notes: 'Install from ollama.com, then run `ollama pull qwen2.5vl:7b`. Free, local, private.',
    requiresKey: false,
  },
  openai: {
    label: 'OpenAI',
    notes: 'BYO API key from platform.openai.com. Vision-capable models supported.',
    requiresKey: true,
  },
  anthropic: {
    label: 'Anthropic Claude',
    notes: 'BYO API key from console.anthropic.com. All Claude 4 models support vision.',
    requiresKey: true,
  },
  openrouter: {
    label: 'OpenRouter',
    notes: 'One key, hundreds of models including Qwen2.5-VL, Gemma, Claude, GPT-4o.',
    requiresKey: true,
  },
  nemotron: {
    label: 'Nemotron (Mac Studio)',
    notes: 'Local OpenAI-compatible server at monumentals-mac-studio.local:12345. No API key needed.',
    requiresKey: false,
  },
  nvidia: {
    label: 'NVIDIA NIM',
    notes: 'Hosted Llama 3.2 Vision, Qwen2-VL, Nemotron VL. Get a key at build.nvidia.com.',
    requiresKey: true,
  },
};

type Status = 'unknown' | 'testing' | 'ok' | 'error';

export function ProvidersModal({ onClose }: Props): JSX.Element {
  const [providers, setProviders] = useState<ProviderConfig[]>([]);
  const [editing, setEditing] = useState<ProviderId | null>(null);
  const [draftKey, setDraftKey] = useState('');
  const [statuses, setStatuses] = useState<Record<string, Status>>({});

  const refresh = async () => {
    const list = await window.api.providers.list();
    setProviders(list);
  };

  useEffect(() => {
    void refresh();
  }, []);

  const handleSaveKey = async (id: ProviderId) => {
    if (!draftKey.trim()) return;
    await window.api.providers.setApiKey(id, draftKey.trim());
    setEditing(null);
    setDraftKey('');
    await refresh();
  };

  const handleTest = async (id: ProviderId) => {
    setStatuses((s) => ({ ...s, [id]: 'testing' }));
    try {
      const res = await window.api.providers.testConnection(id);
      setStatuses((s) => ({ ...s, [id]: res.ok ? 'ok' : 'error' }));
      if (!res.ok && res.error) {
        alert(`${PROVIDER_INFO[id].label}: ${res.error}`);
      }
    } catch (e) {
      setStatuses((s) => ({ ...s, [id]: 'error' }));
      alert(`${PROVIDER_INFO[id].label}: ${(e as Error).message}`);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h2>AI Providers</h2>
        <p style={{ color: 'var(--text-dim)', fontSize: 13, marginTop: 0 }}>
          API keys are encrypted at rest using the OS keychain (Electron safeStorage).
        </p>
        {providers.map((p) => {
          const info = PROVIDER_INFO[p.id];
          const status = statuses[p.id] ?? 'unknown';
          return (
            <div key={p.id} className="provider-row">
              <div
                className={`dot ${p.enabled ? (status === 'error' ? 'error' : 'ok') : 'missing'}`}
              />
              <div className="label">
                <div className="name">{info.label}</div>
                <div className="notes">{info.notes}</div>
                {p.apiKeyRef && (
                  <div className="notes" style={{ color: 'var(--ok)' }}>
                    Key stored
                  </div>
                )}
              </div>
              {status !== 'unknown' && (
                <div className="notes" style={{ minWidth: 82 }}>
                  {status === 'testing' ? 'Testing...' : status === 'ok' ? 'Connected' : 'Failed'}
                </div>
              )}
              <button onClick={() => handleTest(p.id)} disabled={status === 'testing'}>
                {status === 'testing' ? 'Testing...' : 'Test'}
              </button>
              {info.requiresKey && (
                <button
                  onClick={() => {
                    setEditing(p.id);
                    setDraftKey('');
                  }}
                >
                  {p.apiKeyRef ? 'Replace key' : 'Set key'}
                </button>
              )}
            </div>
          );
        })}

        {editing && (
          <div style={{ marginTop: 16, padding: 12, border: '1px solid var(--border)', borderRadius: 6 }}>
            <div className="form-row">
              <label>{PROVIDER_INFO[editing].label} API key</label>
              <input
                type="password"
                value={draftKey}
                onChange={(e) => setDraftKey(e.target.value)}
                placeholder="sk-..."
                autoFocus
              />
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button className="primary" onClick={() => handleSaveKey(editing)}>
                Save
              </button>
              <button onClick={() => setEditing(null)}>Cancel</button>
            </div>
          </div>
        )}

        <div style={{ marginTop: 16, textAlign: 'right' }}>
          <button onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  );
}

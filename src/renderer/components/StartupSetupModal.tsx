import React, { useEffect, useState } from 'react';

interface Props {
  onDone: () => void;
}

type BlenderStatus = { found: boolean; path: string | null; checked: string };

export function StartupSetupModal({ onDone }: Props): JSX.Element {
  const [assetMode, setAssetMode] = useState<'images' | 'images-3d'>('images-3d');
  const [blender, setBlender] = useState<BlenderStatus | null>(null);
  const [installMessage, setInstallMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const refreshBlender = async () => {
    setBlender(await window.api.blender.status());
  };

  useEffect(() => {
    void refreshBlender();
  }, []);

  const finish = () => {
    window.localStorage.setItem('aiCatalogCreator.startupSetupComplete', 'true');
    window.localStorage.setItem('aiCatalogCreator.assetMode', assetMode);
    onDone();
  };

  const installBlender = async () => {
    setBusy(true);
    try {
      const result = await window.api.blender.install();
      setInstallMessage(result.message);
    } finally {
      setBusy(false);
    }
  };

  const chooseBlender = async () => {
    setBusy(true);
    try {
      setBlender(await window.api.blender.choose());
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal-backdrop">
      <div className="modal setup-modal">
        <h2>Set Up Catalog Assets</h2>
        <p className="modal-subtitle">
          Choose the asset types you plan to catalog. 3D assets need Blender for preview renders.
        </p>

        <div className="setup-choice-grid">
          <button
            className={assetMode === 'images' ? 'setup-choice active' : 'setup-choice'}
            onClick={() => setAssetMode('images')}
          >
            <strong>Images only</strong>
            <span>Photos, renders, and flat artwork.</span>
          </button>
          <button
            className={assetMode === 'images-3d' ? 'setup-choice active' : 'setup-choice'}
            onClick={() => setAssetMode('images-3d')}
          >
            <strong>Images + 3D</strong>
            <span>Includes GLB, OBJ, FBX, STL, and other model files.</span>
          </button>
        </div>

        {assetMode === 'images-3d' && (
          <div className="setup-panel">
            <div className="setup-row">
              <div>
                <strong>Blender</strong>
                <div className="notes">
                  {blender?.found
                    ? `Found: ${blender.path}`
                    : 'Blender was not found yet. Install it or choose blender.exe.'}
                </div>
              </div>
              <span className={`status-badge ${blender?.found ? 'status-ready' : 'status-error'}`}>
                {blender?.found ? 'ready' : 'needed'}
              </span>
            </div>
            {installMessage && <div className="notes">{installMessage}</div>}
            {!blender?.found && (
              <details>
                <summary>Checked paths</summary>
                <pre className="path-list">{blender?.checked}</pre>
              </details>
            )}
            <div className="setup-actions">
              <button onClick={installBlender} disabled={busy}>
                Install Blender
              </button>
              <button onClick={chooseBlender} disabled={busy}>
                Choose blender.exe
              </button>
              <button onClick={refreshBlender} disabled={busy}>
                Recheck
              </button>
            </div>
          </div>
        )}

        <div className="modal-actions">
          <button onClick={finish}>Continue</button>
          <button
            className="primary"
            onClick={finish}
            disabled={assetMode === 'images-3d' && !blender?.found}
          >
            {assetMode === 'images-3d' && !blender?.found ? 'Set Up Blender First' : 'Start Cataloging'}
          </button>
        </div>
      </div>
    </div>
  );
}

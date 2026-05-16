import React from 'react';
import type { Project } from '../../shared/types';

interface Props {
  projects: Project[];
  activeId: string | null;
  onOpen: (id: string) => void;
  onNew: () => void;
  isCreating?: boolean;
}

export function ProjectSidebar({
  projects,
  activeId,
  onOpen,
  onNew,
  isCreating = false,
}: Props): JSX.Element {
  return (
    <div className="project-list">
      <button onClick={onNew} disabled={isCreating} style={{ marginBottom: 8 }}>
        {isCreating ? 'Creating...' : '+ New Catalog'}
      </button>
      {projects.length === 0 && (
        <div style={{ color: 'var(--text-dim)', fontSize: 12, padding: '8px 0' }}>
          No catalogs yet.
        </div>
      )}
      {projects.map((p) => (
        <div
          key={p.id}
          className={`project-card ${p.id === activeId ? 'active' : ''}`}
          onClick={() => onOpen(p.id)}
        >
          <div className="name">{p.name}</div>
          <div className="path" title={p.assetsFolder}>
            {p.assetsFolder}
          </div>
        </div>
      ))}
    </div>
  );
}

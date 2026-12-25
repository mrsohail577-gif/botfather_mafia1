import React, { useState } from 'react';
import { Play, Plus, Save, Sparkles, Trash2 } from 'lucide-react';
import { apiFetch } from '../lib/api';
import type { Skill } from '../types';
import { TiltCard3D } from './TiltCard3D';

interface Props {
  token: string;
  skills: Skill[];
  models: string[];
  onSkillsChange: (skills: Skill[]) => void;
  onActivateSkill: (skillId: string) => void;
}

export const SkillsView: React.FC<Props> = ({
  token,
  skills,
  models,
  onSkillsChange,
  onActivateSkill,
}) => {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [defaultModel, setDefaultModel] = useState('Auto-Route');
  const [prompt, setPrompt] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState({ name: '', description: '', defaultModel: 'Auto-Route', prompt: '' });
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const handleSeed = async () => {
    setBusy(true);
    setError('');
    try {
      const res = await apiFetch<{ added: number; skills: Skill[] }>('/api/skills/seed', token, { method: 'POST' });
      onSkillsChange(res.skills);
      setNotice(res.added ? `Loaded ${res.added} starter playbook(s).` : 'Starter playbooks already loaded.');
    } catch (err: unknown) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !prompt.trim() || busy) return;
    setBusy(true);
    setError('');
    try {
      const created = await apiFetch<Skill>('/api/skills', token, {
        method: 'POST',
        body: JSON.stringify({ name, description, defaultModel, prompt }),
      });
      onSkillsChange([...skills.filter((s) => s.id !== created.id), created].sort((a, b) => a.name.localeCompare(b.name)));
      setName('');
      setDescription('');
      setPrompt('');
      setNotice(`Saved playbook "${created.name}".`);
    } catch (err: unknown) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleUpdate = async (id: string) => {
    if (!editForm.name.trim() || !editForm.prompt.trim() || busy) return;
    setBusy(true);
    setError('');
    try {
      const updated = await apiFetch<Skill>(`/api/skills/${id}`, token, {
        method: 'PUT',
        body: JSON.stringify(editForm),
      });
      onSkillsChange(skills.map((s) => (s.id === id ? updated : s)));
      setEditingId(null);
      setNotice(`Updated "${updated.name}".`);
    } catch (err: unknown) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (id: string) => {
    setError('');
    try {
      await apiFetch(`/api/skills/${id}`, token, { method: 'DELETE' });
      onSkillsChange(skills.filter((s) => s.id !== id));
    } catch (err: unknown) {
      setError((err as Error).message);
    }
  };

  return (
    <>
      <header className="studio-hero-head">
        <div>
          <h1>Playbooks &amp; Skills</h1>
          <p>Save reusable specialist roles and activate them in one tap inside Chat.</p>
        </div>
        <button type="button" className="btn-3d btn-3d-pine btn-3d-sm" disabled={busy} onClick={handleSeed}>
          <Sparkles size={15} /> Load Starter Playbooks
        </button>
      </header>

      {notice && <div className="studio-notice pine"><span>{notice}</span></div>}
      {error && <div className="studio-notice warm" role="alert"><span>{error}</span></div>}

      <form className="card-3d" onSubmit={handleCreate} style={{ display: 'grid', gap: 14 }}>
        <strong style={{ fontFamily: 'var(--font-display)', fontSize: '1.08rem' }}>New Specialist Playbook</strong>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 14 }}>
          <div className="field-stack">
            <label className="field-label" htmlFor="sk-name">Role Name</label>
            <input id="sk-name" className="well-input" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Product Designer" />
          </div>
          <div className="field-stack">
            <label className="field-label" htmlFor="sk-model">Preferred Model</label>
            <select id="sk-model" className="well-select" value={defaultModel} onChange={(e) => setDefaultModel(e.target.value)}>
              {models.map((m) => <option key={m} value={m}>{m}</option>)}
            </select>
          </div>
        </div>
        <div className="field-stack">
          <label className="field-label" htmlFor="sk-desc">Short Summary</label>
          <input id="sk-desc" className="well-input" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="What is this specialist best at?" />
        </div>
        <div className="field-stack">
          <label className="field-label" htmlFor="sk-prompt">Instructions &amp; Standards</label>
          <textarea id="sk-prompt" className="well-textarea" value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder="Write clear instructions, tone, and quality rules..." />
        </div>
        <div>
          <button type="submit" className="btn-3d btn-3d-orange" disabled={busy || !name.trim() || !prompt.trim()}>
            <Plus size={16} /> Save Playbook
          </button>
        </div>
      </form>

      <div className="sculpt-list">
        {skills.length === 0 ? (
          <div className="card-3d" style={{ color: 'var(--ink-muted)' }}>
            No playbooks saved yet. Create one above or click Load Starter Playbooks.
          </div>
        ) : (
          skills.map((skill) => (
            <TiltCard3D key={skill.id} style={{ display: 'grid', gap: 12 }}>
              {editingId === skill.id ? (
                <>
                  <input className="well-input" value={editForm.name} onChange={(e) => setEditForm({ ...editForm, name: e.target.value })} />
                  <input className="well-input" value={editForm.description} onChange={(e) => setEditForm({ ...editForm, description: e.target.value })} />
                  <select className="well-select" value={editForm.defaultModel} onChange={(e) => setEditForm({ ...editForm, defaultModel: e.target.value })}>
                    {models.map((m) => <option key={m} value={m}>{m}</option>)}
                  </select>
                  <textarea className="well-textarea" value={editForm.prompt} onChange={(e) => setEditForm({ ...editForm, prompt: e.target.value })} />
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button type="button" className="btn-3d btn-3d-orange btn-3d-sm" onClick={() => handleUpdate(skill.id)}>
                      <Save size={14} /> Save
                    </button>
                    <button type="button" className="btn-3d btn-3d-ghost btn-3d-sm" onClick={() => setEditingId(null)}>
                      Cancel
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
                    <div>
                      <strong style={{ fontFamily: 'var(--font-display)', fontSize: '1.1rem' }}>{skill.name}</strong>
                      <span className="status-badge pine" style={{ marginLeft: 10 }}>
                        {skill.defaultModel || 'Auto-Route'}
                      </span>
                    </div>
                    <div style={{ display: 'flex', gap: 8 }}>
                      <button type="button" className="btn-3d btn-3d-orange btn-3d-sm" onClick={() => onActivateSkill(skill.id)}>
                        <Play size={14} /> Use in Studio
                      </button>
                      <button
                        type="button"
                        className="btn-3d btn-3d-sm"
                        onClick={() => {
                          setEditingId(skill.id);
                          setEditForm({
                            name: skill.name,
                            description: skill.description || '',
                            defaultModel: models.includes(skill.defaultModel) ? skill.defaultModel : 'Auto-Route',
                            prompt: skill.prompt,
                          });
                        }}
                      >
                        Edit
                      </button>
                      <button type="button" className="btn-3d btn-3d-ghost btn-3d-sm" onClick={() => handleDelete(skill.id)}>
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                  {skill.description && <div style={{ color: 'var(--ink-muted)', fontSize: '0.9rem' }}>{skill.description}</div>}
                  <pre className="studio-pre">{skill.prompt}</pre>
                </>
              )}
            </TiltCard3D>
          ))
        )}
      </div>
    </>
  );
};

import React, { useState } from 'react';
import { Lock, Plus, Save, Search, Trash2 } from 'lucide-react';
import { apiFetch } from '../lib/api';
import type { SecretLog } from '../types';

interface Props {
  token: string;
  secrets: SecretLog[];
  onSecretsChange: (secrets: SecretLog[]) => void;
}

export const SecretRoomView: React.FC<Props> = ({ token, secrets, onSecretsChange }) => {
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [search, setSearch] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editBody, setEditBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const filtered = search.trim()
    ? secrets.filter(
        (s) =>
          s.title.toLowerCase().includes(search.toLowerCase()) ||
          s.body.toLowerCase().includes(search.toLowerCase())
      )
    : secrets;

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !body.trim() || busy) return;
    setBusy(true);
    setError('');
    try {
      const created = await apiFetch<SecretLog>('/api/secrets', token, {
        method: 'POST',
        body: JSON.stringify({ title: title.trim(), body: body.trim() }),
      });
      onSecretsChange([created, ...secrets]);
      setTitle('');
      setBody('');
    } catch (err: unknown) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleUpdate = async (id: string) => {
    if (!editTitle.trim() || !editBody.trim() || busy) return;
    setBusy(true);
    setError('');
    try {
      const updated = await apiFetch<SecretLog>(`/api/secrets/${id}`, token, {
        method: 'PUT',
        body: JSON.stringify({ title: editTitle.trim(), body: editBody.trim() }),
      });
      onSecretsChange(secrets.map((s) => (s.id === id ? updated : s)));
      setEditingId(null);
    } catch (err: unknown) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (id: string) => {
    setError('');
    try {
      await apiFetch(`/api/secrets/${id}`, token, { method: 'DELETE' });
      onSecretsChange(secrets.filter((s) => s.id !== id));
    } catch (err: unknown) {
      setError((err as Error).message);
    }
  };

  return (
    <>
      <header className="studio-hero-head">
        <div>
          <h1>Secret Room</h1>
          <p>Encrypted personal notes kept completely separate from your AI chat threads.</p>
        </div>
        <span className="status-badge pine">{secrets.length} sealed</span>
      </header>

      {error && <div className="studio-notice warm" role="alert"><span>{error}</span></div>}

      <form className="card-3d" onSubmit={handleCreate} style={{ display: 'grid', gap: 14 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontFamily: 'var(--font-display)', fontWeight: 700, fontSize: '1.05rem' }}>
          <Lock size={17} color="var(--amber)" /> Seal Private Note
        </div>
        <div className="field-stack">
          <label className="field-label" htmlFor="sec-title">Title</label>
          <input id="sec-title" className="well-input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Give this entry a name..." />
        </div>
        <div className="field-stack">
          <label className="field-label" htmlFor="sec-body">Private Content</label>
          <textarea id="sec-body" className="well-textarea" value={body} onChange={(e) => setBody(e.target.value)} placeholder="Encrypted automatically before saving..." />
        </div>
        <div>
          <button type="submit" className="btn-3d btn-3d-orange" disabled={busy || !title.trim() || !body.trim()}>
            <Plus size={16} /> Seal Entry
          </button>
        </div>
      </form>

      <div style={{ position: 'relative' }}>
        <Search size={16} style={{ position: 'absolute', left: 16, top: '50%', transform: 'translateY(-50%)', color: 'var(--ink-muted)' }} />
        <input
          className="well-input"
          style={{ paddingLeft: 42 }}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search sealed notes..."
        />
      </div>

      <div className="sculpt-list">
        {filtered.length === 0 ? (
          <div className="card-3d" style={{ color: 'var(--ink-muted)' }}>No sealed notes found.</div>
        ) : (
          filtered.map((entry) => (
            <div key={entry.id} className="card-3d" style={{ display: 'grid', gap: 10 }}>
              {editingId === entry.id ? (
                <>
                  <input className="well-input" value={editTitle} onChange={(e) => setEditTitle(e.target.value)} />
                  <textarea className="well-textarea" value={editBody} onChange={(e) => setEditBody(e.target.value)} />
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button type="button" className="btn-3d btn-3d-orange btn-3d-sm" onClick={() => handleUpdate(entry.id)}>
                      <Save size={14} /> Save
                    </button>
                    <button type="button" className="btn-3d btn-3d-ghost btn-3d-sm" onClick={() => setEditingId(null)}>
                      Cancel
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
                    <strong style={{ fontFamily: 'var(--font-display)', fontSize: '1.05rem' }}>{entry.title}</strong>
                    <span style={{ fontSize: '0.78rem', color: 'var(--ink-muted)' }}>
                      {(entry.updatedAt || entry.createdAt).slice(0, 10)}
                    </span>
                  </div>
                  <div className="bubble-text" style={{ color: 'var(--ink-muted)' }}>{entry.body}</div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button
                      type="button"
                      className="btn-3d btn-3d-sm"
                      onClick={() => {
                        setEditingId(entry.id);
                        setEditTitle(entry.title);
                        setEditBody(entry.body);
                      }}
                    >
                      Edit
                    </button>
                    <button type="button" className="btn-3d btn-3d-ghost btn-3d-sm" onClick={() => handleDelete(entry.id)}>
                      <Trash2 size={14} /> Delete
                    </button>
                  </div>
                </>
              )}
            </div>
          ))
        )}
      </div>
    </>
  );
};

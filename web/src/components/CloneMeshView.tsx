import React, { useState } from 'react';
import { Cpu, Download, FileCode2, Laptop, Network, ShieldCheck, Smartphone } from 'lucide-react';
import { apiDownloadText } from '../lib/api';
import type { CloneStats } from '../types';
import { TiltCard3D } from './TiltCard3D';

interface Props {
  token: string;
  stats: CloneStats;
}

export const CloneMeshView: React.FC<Props> = ({ token, stats }) => {
  const [exporting, setExporting] = useState(false);
  const [minScore, setMinScore] = useState('8.0');
  const [modelKey, setModelKey] = useState('qwen3b');
  const [notice, setNotice] = useState('');

  const pct = Math.min(100, Math.round((stats.verifiedTrainingPairs / Math.max(1, stats.targetPairs)) * 100));

  const triggerDownload = (content: string, filename: string, mime: string) => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExport = async () => {
    setExporting(true);
    setNotice('');
    try {
      const jsonl = await apiDownloadText(`/api/clone/export?min_score=${encodeURIComponent(minScore)}`, token);
      if (!jsonl.trim()) {
        setNotice('No Jev-approved examples match this threshold yet. Chat with Jev Auto-Grade active to collect pairs.');
        return;
      }
      triggerDownload(jsonl, 'botfather_clone_training.jsonl', 'application/x-ndjson;charset=utf-8');
      setNotice('Exported filtered Jev-verified JSONL dataset ready for local 2B–4B Unsloth QLoRA fine-tuning.');
    } catch (err: unknown) {
      setNotice((err as Error).message);
    } finally {
      setExporting(false);
    }
  };

  const handleDownloadTrainScript = async () => {
    setExporting(true);
    setNotice('');
    try {
      const py = await apiDownloadText(`/api/clone/train-script?model_key=${encodeURIComponent(modelKey)}`, token);
      triggerDownload(py, 'train_personal_clone.py', 'text/x-python;charset=utf-8');
      setNotice('Downloaded train_personal_clone.py (Unsloth QLoRA -> Q4_K_M GGUF & MLX LoRA).');
    } catch (err: unknown) {
      setNotice((err as Error).message);
    } finally {
      setExporting(false);
    }
  };

  const handleDownloadMeshScript = async () => {
    setExporting(true);
    setNotice('');
    try {
      const py = await apiDownloadText('/api/clone/mesh-script', token);
      triggerDownload(py, 'local_mesh_agent.py', 'text/x-python;charset=utf-8');
      setNotice('Downloaded local_mesh_agent.py (strictly local-only device node for Tailscale/WireGuard).');
    } catch (err: unknown) {
      setNotice((err as Error).message);
    } finally {
      setExporting(false);
    }
  };

  return (
    <>
      <header className="studio-hero-head">
        <div>
          <h1>Personal Clone &amp; Device Mesh</h1>
          <p>
            Phase 2 studio for your private 2B–4B local clone and encrypted cross-device ecosystem across Apple,
            Windows, and Android.
          </p>
        </div>
        <button type="button" className="btn-3d btn-3d-orange btn-3d-sm" disabled={exporting} onClick={handleExport}>
          <Download size={15} /> {exporting ? 'Preparing...' : 'Export Training JSONL'}
        </button>
      </header>

      {notice && <div className="studio-notice pine"><span>{notice}</span></div>}

      <div className="pedestal-grid">
        <div className="pedestal-card">
          <div className="pedestal-label">Verified Examples</div>
          <div className="pedestal-val">{stats.verifiedTrainingPairs} / {stats.targetPairs}</div>
          <div className="pedestal-sub">Jev-approved pairs</div>
        </div>
        <div className="pedestal-card">
          <div className="pedestal-label">Captured Turns</div>
          <div className="pedestal-val">{stats.totalTurns}</div>
          <div className="pedestal-sub">Across {stats.totalSessions} sessions</div>
        </div>
        <div className="pedestal-card">
          <div className="pedestal-label">Clone Footprint</div>
          <div className="pedestal-val" style={{ fontSize: '1.35rem' }}>2B – 4B</div>
          <div className="pedestal-sub">Local GGUF (~2 GB)</div>
        </div>
        <div className="pedestal-card">
          <div className="pedestal-label">Family Data</div>
          <div className="pedestal-val" style={{ fontSize: '1.3rem', color: 'var(--amber)' }}>Device Only</div>
          <div className="pedestal-sub">Zero cloud upload</div>
        </div>
      </div>

      {/* Phase 2 Starter Kit Downloads */}
      <div className="card-3d" style={{ display: 'grid', gap: 14 }}>
        <strong style={{ fontFamily: 'var(--font-display)', fontSize: '1.04rem' }}>
          Phase 2 Starter Kit — Dataset Filter &amp; Local Scripts
        </strong>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
          <div className="field-stack">
            <label className="field-label" htmlFor="cm-score">Jev Minimum Score Filter</label>
            <select id="cm-score" className="well-select" value={minScore} onChange={(e) => setMinScore(e.target.value)}>
              <option value="0">All Jev PASS turns</option>
              <option value="8.0">Score ≥ 8.0 / 10 (Recommended)</option>
              <option value="9.0">Score ≥ 9.0 / 10 (Strict Gold)</option>
            </select>
          </div>
          <div className="field-stack">
            <label className="field-label" htmlFor="cm-model">Target Local 2B–4B Base Model</label>
            <select id="cm-model" className="well-select" value={modelKey} onChange={(e) => setModelKey(e.target.value)}>
              <option value="qwen3b">Qwen2.5-3B-Instruct (~2.0 GB GGUF)</option>
              <option value="gemma4b">Gemma-3-4B-IT (~2.6 GB GGUF)</option>
              <option value="llama3b">Llama-3.2-3B-Instruct (~2.0 GB GGUF)</option>
            </select>
          </div>
        </div>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <button type="button" className="btn-3d btn-3d-orange btn-3d-sm" disabled={exporting} onClick={handleExport}>
            <Download size={14} /> Export Filtered JSONL
          </button>
          <button type="button" className="btn-3d btn-3d-pine btn-3d-sm" disabled={exporting} onClick={handleDownloadTrainScript}>
            <FileCode2 size={14} /> Download Unsloth Trainer (.py)
          </button>
          <button type="button" className="btn-3d btn-3d-sm" disabled={exporting} onClick={handleDownloadMeshScript}>
            <Network size={14} /> Download Private Mesh Node (.py)
          </button>
        </div>
      </div>

      <TiltCard3D variant="pine" style={{ display: 'grid', gap: 14 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, fontFamily: 'var(--font-display)', fontWeight: 700, fontSize: '1.08rem', color: '#FFFFFF' }}>
            <Cpu size={19} color="#ECA03D" /> Distillation Readiness (Frontier APIs → Your Local Clone)
          </div>
          <span className="status-badge on-pine">{pct}% collected</span>
        </div>
        <div className="tube-track" style={{ height: 13 }}>
          <div className="tube-fill" style={{ width: `${Math.max(pct, 4)}%` }} />
        </div>
        <p style={{ margin: 0, fontSize: '0.9rem', color: 'rgba(255,255,255,0.82)' }}>
          As you work in Botfather Mafia with Gemini, DeepSeek, OpenAI, and Claude, every Jev-approved output builds
          your private dataset. Export the JSONL and run the downloaded Unsloth script on your PC/Mac to compile your
          personal 2B–4B GGUF &amp; MLX clone.
        </p>
      </TiltCard3D>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 16 }}>
        <TiltCard3D style={{ display: 'grid', gap: 8 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <Laptop size={22} color="var(--sage)" />
            <span className="status-badge pine">Phase 2</span>
          </div>
          <strong style={{ fontFamily: 'var(--font-display)', fontSize: '1.08rem' }}>Apple Devices</strong>
          <p style={{ margin: 0, fontSize: '0.86rem', color: 'var(--ink-muted)' }}>
            Mac &amp; iPhone running local MLX / llama.cpp (4B Vision) with private read-only photo &amp; document indexing.
          </p>
        </TiltCard3D>

        <TiltCard3D style={{ display: 'grid', gap: 8 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <Laptop size={22} color="var(--amber)" />
            <span className="status-badge pine">Phase 2</span>
          </div>
          <strong style={{ fontFamily: 'var(--font-display)', fontSize: '1.08rem' }}>Windows PC</strong>
          <p style={{ margin: 0, fontSize: '0.86rem', color: 'var(--ink-muted)' }}>
            Local Ollama node + drive indexer reachable directly from your phone over private encrypted WireGuard mesh.
          </p>
        </TiltCard3D>

        <TiltCard3D style={{ display: 'grid', gap: 8 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <Smartphone size={22} color="var(--sage)" />
            <span className="status-badge pine">Phase 2</span>
          </div>
          <strong style={{ fontFamily: 'var(--font-display)', fontSize: '1.08rem' }}>Android Phone</strong>
          <p style={{ margin: 0, fontSize: '0.86rem', color: 'var(--ink-muted)' }}>
            Biometric-locked personal controller with on-device GGUF clone and direct peer retrieval from your PC &amp; Mac.
          </p>
        </TiltCard3D>
      </div>

      <div className="card-3d" style={{ display: 'flex', alignItems: 'flex-start', gap: 14 }}>
        <ShieldCheck size={22} color="var(--amber)" style={{ flexShrink: 0, marginTop: 2 }} />
        <div>
          <strong style={{ fontFamily: 'var(--font-display)', fontSize: '1rem' }}>Strict Local Privacy Firewall</strong>
          <p style={{ margin: '4px 0 0 0', fontSize: '0.88rem', color: 'var(--ink-muted)' }}>
            Family photos, personal documents, and cross-device searches stay strictly inside your encrypted private
            device mesh and are never sent to external cloud AI providers.
          </p>
        </div>
      </div>
    </>
  );
};

import React, { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import type { ChatSession, ModelSocket, Skill } from '../../types';
import { formatSessionTitle, translateSocketOptionLabel } from '../../lib/plainEnglish';

export const COMMAND_TOOL_CATALOG = [
  { key: 'workspace_list', label: 'Files' },
  { key: 'workspace_read', label: 'Read' },
  { key: 'workspace_write', label: 'Write' },
  { key: 'web_search', label: 'Web search' },
  { key: 'http_fetch', label: 'Web request' },
  { key: 'python_exec', label: 'Python' },
] as const;

export interface CommandOptionsSheetProps {
  open: boolean;
  onClose: () => void;
  busy: boolean;
  hasPendingApproval: boolean;
  sessions: ChatSession[];
  activeSessionId: string;
  onSelectSession: (id: string) => void;
  onNewSession: () => Promise<void>;
  onExportSession: () => void;
  onDeleteSession: () => Promise<void>;
  sockets: ModelSocket[];
  socketId: string;
  onSelectSocket: (id: string) => void;
  models: string[];
  workerChoice: string;
  onSelectModel: (model: string) => void;
  skills: Skill[];
  skillId: string;
  onSelectSkill: (id: string) => void;
  agentMode: boolean;
  onToggleAgentMode: () => void;
  requireApproval: boolean;
  onToggleRequireApproval: () => void;
  autoJev: boolean;
  onToggleAutoJev: () => void;
  autoRevise: boolean;
  onToggleAutoRevise: () => void;
  allowedTools: string[];
  onToggleTool: (key: string) => void;
  maxSteps: number;
  onChangeMaxSteps: (steps: number) => void;
  maxRevisions: number;
  onChangeMaxRevisions: (revisions: number) => void;
  onCheckTeamStatus: () => void;
}

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  return Array.from(
    container.querySelectorAll<HTMLElement>(
      'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
    )
  ).filter((el) => el.offsetParent !== null);
}

export const CommandOptionsSheet: React.FC<CommandOptionsSheetProps> = ({
  open,
  onClose,
  busy,
  hasPendingApproval,
  sessions,
  activeSessionId,
  onSelectSession,
  onNewSession,
  onExportSession,
  onDeleteSession,
  sockets,
  socketId,
  onSelectSocket,
  models,
  workerChoice,
  onSelectModel,
  skills,
  skillId,
  onSelectSkill,
  agentMode,
  onToggleAgentMode,
  requireApproval,
  onToggleRequireApproval,
  autoJev,
  onToggleAutoJev,
  autoRevise,
  onToggleAutoRevise,
  allowedTools,
  onToggleTool,
  maxSteps,
  onChangeMaxSteps,
  maxRevisions,
  onChangeMaxRevisions,
  onCheckTeamStatus,
}) => {
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!open || !sheetRef.current) return;
    const prevActive = document.activeElement as HTMLElement | null;
    closeBtnRef.current?.focus();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Tab' || !sheetRef.current) return;
      const focusable = getFocusableElements(sheetRef.current);
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      prevActive?.focus();
    };
  }, [open]);

  if (!open) return null;

  const availableSockets = sockets.filter((s) => s.enabled && !s.protectedModel);

  return (
    <>
      <div className="cmd-scrim" onClick={onClose} aria-hidden="true" />
      <div
        ref={sheetRef}
        className="cmd-sheet"
        role="dialog"
        aria-modal="true"
        aria-label="Conversation and run options"
      >
        <div className="cmd-sheet-header">
          <h2 className="cmd-sheet-title">Options</h2>
          <button
            ref={closeBtnRef}
            type="button"
            className="cmd-icon-btn"
            onClick={onClose}
            aria-label="Close options"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <div className="cmd-sheet-body">
          <section className="cmd-sheet-section" aria-labelledby="cmd-opt-conv">
            <h3 id="cmd-opt-conv" className="cmd-side-heading">
              Conversations
            </h3>

            <label className="cmd-field">
              <span className="cmd-field-label">Active conversation</span>
              <select
                className="cmd-select"
                value={activeSessionId}
                disabled={busy}
                onChange={(e) => {
                  onSelectSession(e.target.value);
                  onClose();
                }}
              >
                {sessions.map((s) => (
                  <option key={s.id} value={s.id}>
                    {formatSessionTitle(s.title)} ({s.messages?.length || 0})
                  </option>
                ))}
              </select>
            </label>

            <div className="cmd-sheet-action-row">
              <button
                type="button"
                className="cmd-btn-outline"
                disabled={busy}
                onClick={() => {
                  void onNewSession().then(() => onClose());
                }}
              >
                New conversation
              </button>
              <button
                type="button"
                className="cmd-btn-outline"
                onClick={() => {
                  onExportSession();
                  onClose();
                }}
              >
                Export conversation
              </button>
              <button
                type="button"
                className="cmd-btn-outline"
                disabled={busy}
                onClick={() => {
                  void onDeleteSession().then(() => onClose());
                }}
              >
                Delete conversation
              </button>
            </div>
          </section>

          <section className="cmd-sheet-section" aria-labelledby="cmd-opt-assign">
            <h3 id="cmd-opt-assign" className="cmd-side-heading">
              Assignment
            </h3>

            <label className="cmd-field">
              <span className="cmd-field-label">Assigned worker</span>
              <select
                className="cmd-select"
                value={socketId}
                onChange={(e) => onSelectSocket(e.target.value)}
              >
                <option value="">Auto-assign</option>
                {availableSockets.map((sock) => (
                  <option key={sock.id} value={sock.id}>
                    {translateSocketOptionLabel(sock)}
                  </option>
                ))}
              </select>
            </label>

            <label className="cmd-field">
              <span className="cmd-field-label">Model</span>
              <select
                className="cmd-select"
                value={workerChoice}
                onChange={(e) => onSelectModel(e.target.value)}
              >
                {models.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </label>

            <label className="cmd-field">
              <span className="cmd-field-label">Saved instructions</span>
              <select
                className="cmd-select"
                value={skillId}
                onChange={(e) => onSelectSkill(e.target.value)}
              >
                <option value="">None</option>
                {skills.map((sk) => (
                  <option key={sk.id} value={sk.id}>
                    {sk.name}
                  </option>
                ))}
              </select>
            </label>
          </section>

          <section className="cmd-sheet-section" aria-labelledby="cmd-opt-run">
            <h3 id="cmd-opt-run" className="cmd-side-heading">
              Run settings
            </h3>

            <div className="cmd-toggle-list">
              <label className="cmd-toggle-row">
                <input
                  type="checkbox"
                  checked={agentMode}
                  onChange={onToggleAgentMode}
                />
                <span>Allow tools</span>
              </label>

              <label className={`cmd-toggle-row${!agentMode ? ' is-disabled' : ''}`}>
                <input
                  type="checkbox"
                  checked={requireApproval && agentMode}
                  disabled={!agentMode}
                  onChange={onToggleRequireApproval}
                />
                <span>Ask before sensitive actions</span>
              </label>

              <label className="cmd-toggle-row">
                <input
                  type="checkbox"
                  checked={autoJev}
                  onChange={onToggleAutoJev}
                />
                <span>Quality check</span>
              </label>

              <label className={`cmd-toggle-row${!autoJev ? ' is-disabled' : ''}`}>
                <input
                  type="checkbox"
                  checked={autoRevise && autoJev}
                  disabled={!autoJev}
                  onChange={onToggleAutoRevise}
                />
                <span>Fix issues automatically</span>
              </label>
            </div>

            {agentMode && (
              <>
                <div className="cmd-field">
                  <span className="cmd-field-label">Available tools</span>
                  <div className="cmd-tool-grid">
                    {COMMAND_TOOL_CATALOG.map((tool) => {
                      const active = allowedTools.includes(tool.key);
                      return (
                        <button
                          key={tool.key}
                          type="button"
                          className={`cmd-tool-chip${active ? ' is-selected' : ''}`}
                          aria-pressed={active}
                          onClick={() => onToggleTool(tool.key)}
                        >
                          {tool.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="cmd-number-row">
                  <label className="cmd-field">
                    <span className="cmd-field-label">Max steps</span>
                    <input
                      type="number"
                      className="cmd-input"
                      min={2}
                      max={10}
                      value={maxSteps}
                      onChange={(e) => {
                        const parsed = Number(e.target.value);
                        if (!Number.isNaN(parsed)) {
                          onChangeMaxSteps(Math.min(10, Math.max(2, parsed)));
                        }
                      }}
                    />
                  </label>

                  <label className="cmd-field">
                    <span className="cmd-field-label">Max revisions</span>
                    <input
                      type="number"
                      className="cmd-input"
                      min={1}
                      max={3}
                      value={maxRevisions}
                      onChange={(e) => {
                        const parsed = Number(e.target.value);
                        if (!Number.isNaN(parsed)) {
                          onChangeMaxRevisions(Math.min(3, Math.max(1, parsed)));
                        }
                      }}
                    />
                  </label>
                </div>
              </>
            )}

            <div className="cmd-sheet-footer-action">
              <button
                type="button"
                className="cmd-btn-outline"
                disabled={busy || hasPendingApproval}
                onClick={() => {
                  onClose();
                  onCheckTeamStatus();
                }}
              >
                Check team status
              </button>
            </div>
          </section>
        </div>
      </div>
    </>
  );
};

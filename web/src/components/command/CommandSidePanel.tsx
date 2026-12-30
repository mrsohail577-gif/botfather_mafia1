import React, { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import type { BudgetSummary, LiveAgentSnapshot, ModelSocket } from '../../types';
import {
  formatTodaySpend,
  getActiveWorkers,
  getPausedWorkers,
} from '../../lib/plainEnglish';

export interface CommandSidePanelProps {
  mobileOpen: boolean;
  onCloseMobile: () => void;
  liveAgents: LiveAgentSnapshot;
  sockets: ModelSocket[];
  budget: BudgetSummary | null;
  hasWorkerProviderOnline: boolean;
  onControlAgent: (agentId: string, action: 'pause' | 'resume' | 'steer', note?: string) => Promise<void>;
  onOpenVaultKeys: () => void;
  onOpenVaultBudget: () => void;
  onOpenCompanyMap: (focusEmployeeId?: string) => void;
  onRefreshBudget: () => Promise<void>;
}

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  return Array.from(
    container.querySelectorAll<HTMLElement>(
      'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
    )
  ).filter((el) => el.offsetParent !== null);
}

export const CommandSidePanel: React.FC<CommandSidePanelProps> = ({
  mobileOpen,
  onCloseMobile,
  liveAgents,
  sockets,
  budget,
  hasWorkerProviderOnline,
  onControlAgent,
  onOpenVaultKeys,
  onOpenVaultBudget,
  onOpenCompanyMap,
  onRefreshBudget,
}) => {
  const [isMobileViewport, setIsMobileViewport] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 960 : false
  );
  const [guidingId, setGuidingId] = useState<string>('');
  const [guideNote, setGuideNote] = useState<string>('');
  const [controlBusyId, setControlBusyId] = useState<string>('');
  const [retryingBudget, setRetryingBudget] = useState(false);

  const panelRef = useRef<HTMLElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(max-width: 959px)');
    setIsMobileViewport(mq.matches);
    const onChange = (ev: MediaQueryListEvent) => setIsMobileViewport(ev.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const isDialogMode = isMobileViewport && mobileOpen;

  useEffect(() => {
    if (!isDialogMode || !panelRef.current) return;
    const prevActive = document.activeElement as HTMLElement | null;
    closeBtnRef.current?.focus();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Tab' || !panelRef.current) return;
      const focusable = getFocusableElements(panelRef.current);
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
  }, [isDialogMode]);

  const activeWorkers = getActiveWorkers(liveAgents);
  const pausedWorkers = getPausedWorkers(liveAgents, sockets);
  const spend = formatTodaySpend(budget);

  const runControl = async (
    agentId: string,
    action: 'pause' | 'resume' | 'steer',
    note?: string
  ) => {
    setControlBusyId(agentId);
    try {
      await onControlAgent(agentId, action, note);
      if (action === 'steer') {
        setGuidingId('');
        setGuideNote('');
      }
    } finally {
      setControlBusyId('');
    }
  };

  const handleRetryBudget = async () => {
    setRetryingBudget(true);
    try {
      await onRefreshBudget();
    } finally {
      setRetryingBudget(false);
    }
  };

  return (
    <>
      {isDialogMode && (
        <div
          className="cmd-scrim"
          onClick={onCloseMobile}
          aria-hidden="true"
        />
      )}

      <aside
        ref={panelRef}
        className={`cmd-side-panel${isDialogMode ? ' is-open' : ''}`}
        role={isDialogMode ? 'dialog' : undefined}
        aria-modal={isDialogMode ? true : undefined}
        aria-label="Active workers and today's spend"
      >
        {isDialogMode && (
          <div className="cmd-sheet-header">
            <h2 className="cmd-sheet-title">Team and spend</h2>
            <button
              ref={closeBtnRef}
              type="button"
              className="cmd-icon-btn"
              onClick={onCloseMobile}
              aria-label="Close panel"
            >
              <X size={18} aria-hidden="true" />
            </button>
          </div>
        )}

        <div className="cmd-side-content">
          <section className="cmd-side-section" aria-labelledby="cmd-workers-heading">
            <h2 id="cmd-workers-heading" className="cmd-side-heading">
              Active workers
            </h2>

            {!hasWorkerProviderOnline ? (
              <div className="cmd-side-empty">
                <p className="cmd-side-copy">
                  No one is working yet. Add an API key to start giving orders.
                </p>
                <button
                  type="button"
                  className="cmd-btn-outline"
                  onClick={() => {
                    onCloseMobile();
                    onOpenVaultKeys();
                  }}
                >
                  Add key
                </button>
              </div>
            ) : activeWorkers.length > 0 ? (
              <div className="cmd-worker-list">
                {activeWorkers.map((worker) => {
                  const isBusy = controlBusyId === worker.id;
                  const isGuiding = guidingId === worker.id;
                  return (
                    <div key={worker.id} className="cmd-worker-item">
                      <button
                        type="button"
                        className="cmd-link-btn cmd-worker-name"
                        onClick={() => {
                          onCloseMobile();
                          onOpenCompanyMap(worker.id);
                        }}
                      >
                        {worker.name}
                      </button>
                      <div className="cmd-worker-activity">{worker.activity}</div>
                      <div className="cmd-worker-actions">
                        <button
                          type="button"
                          className="cmd-link-btn"
                          disabled={isBusy}
                          onClick={() => void runControl(worker.id, 'pause')}
                        >
                          Pause
                        </button>
                        <button
                          type="button"
                          className="cmd-link-btn"
                          disabled={isBusy}
                          onClick={() => {
                            setGuidingId(isGuiding ? '' : worker.id);
                            setGuideNote('');
                          }}
                        >
                          {isGuiding ? 'Cancel' : 'Guide'}
                        </button>
                      </div>

                      {isGuiding && (
                        <form
                          className="cmd-guide-form"
                          onSubmit={(e) => {
                            e.preventDefault();
                            if (!guideNote.trim()) return;
                            void runControl(worker.id, 'steer', guideNote.trim());
                          }}
                        >
                          <input
                            type="text"
                            className="cmd-input"
                            value={guideNote}
                            onChange={(e) => setGuideNote(e.target.value)}
                            placeholder="Add guidance..."
                            aria-label={`Guide ${worker.name}`}
                          />
                          <button
                            type="submit"
                            className="cmd-btn-outline"
                            disabled={isBusy || !guideNote.trim()}
                          >
                            Send
                          </button>
                        </form>
                      )}
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="cmd-side-copy">
                No one is working right now. Send an order in chat to get started.
              </p>
            )}

            {pausedWorkers.length > 0 && (
              <div className="cmd-paused-block">
                <div className="cmd-side-note">
                  {pausedWorkers.length === 1
                    ? '1 worker paused'
                    : `${pausedWorkers.length} workers paused`}
                </div>
                {pausedWorkers.map((worker) => (
                  <div key={worker.id} className="cmd-paused-row">
                    <span className="cmd-paused-name">{worker.name}</span>
                    <button
                      type="button"
                      className="cmd-link-btn"
                      disabled={controlBusyId === worker.id}
                      onClick={() => void runControl(worker.id, 'resume')}
                    >
                      Resume
                    </button>
                  </div>
                ))}
              </div>
            )}

            <button
              type="button"
              className="cmd-link-btn cmd-side-subtle-link"
              onClick={() => {
                onCloseMobile();
                onOpenCompanyMap('ceo');
              }}
            >
              Office map
            </button>
          </section>

          <section className="cmd-side-section" aria-labelledby="cmd-spend-heading">
            <h2 id="cmd-spend-heading" className="cmd-side-heading">
              Today&apos;s spend
            </h2>

            {spend.status === 'unavailable' ? (
              <div className="cmd-side-empty">
                <p className="cmd-side-copy">Spend couldn&apos;t be loaded.</p>
                <button
                  type="button"
                  className="cmd-btn-outline"
                  disabled={retryingBudget}
                  onClick={() => void handleRetryBudget()}
                >
                  {retryingBudget ? 'Checking...' : 'Retry'}
                </button>
              </div>
            ) : (
              <div className="cmd-spend-block">
                <div className="cmd-spend-amount">{spend.amountText}</div>
                <div className="cmd-spend-limit">{spend.limitText}</div>

                <div className="cmd-spend-track" aria-hidden="true">
                  <div
                    className="cmd-spend-fill"
                    style={{ transform: `scaleX(${spend.ratio.toFixed(4)})` }}
                  />
                </div>

                {spend.callsText && <div className="cmd-side-note">{spend.callsText}</div>}
                {spend.emptyHint && <p className="cmd-side-copy">{spend.emptyHint}</p>}
                {spend.offPeakNote && <div className="cmd-side-note">{spend.offPeakNote}</div>}

                <button
                  type="button"
                  className="cmd-link-btn cmd-side-subtle-link"
                  onClick={() => {
                    onCloseMobile();
                    onOpenVaultBudget();
                  }}
                >
                  Edit limit
                </button>
              </div>
            )}
          </section>
        </div>
      </aside>
    </>
  );
};

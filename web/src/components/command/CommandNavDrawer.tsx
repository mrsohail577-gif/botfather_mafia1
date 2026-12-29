import React, { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import type { NavTab, ThemeMode } from '../../types';

export interface CommandNavDrawerProps {
  open: boolean;
  onClose: () => void;
  tab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  theme: ThemeMode;
  onToggleTheme: () => void;
  userEmail: string;
  onSignOut: () => void | Promise<void>;
  onOpenCompanyMap: (focusEmployeeId?: string) => void;
  onOpenMeetingRoom: (employeeId?: string) => void;
  onOpenInspector: () => void;
  voiceTargetId: string;
}

const PRIMARY_AREAS: Array<{ id: NavTab; label: string }> = [
  { id: 'command', label: 'Command' },
  { id: 'missions', label: 'Missions' },
  { id: 'brain', label: 'Brain' },
  { id: 'vault', label: 'Vault' },
];

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  return Array.from(
    container.querySelectorAll<HTMLElement>(
      'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
    )
  ).filter((el) => el.offsetParent !== null);
}

export const CommandNavDrawer: React.FC<CommandNavDrawerProps> = ({
  open,
  onClose,
  tab,
  onSelectTab,
  theme,
  onToggleTheme,
  userEmail,
  onSignOut,
  onOpenCompanyMap,
  onOpenMeetingRoom,
  onOpenInspector,
  voiceTargetId,
}) => {
  const drawerRef = useRef<HTMLDivElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!open || !drawerRef.current) return;
    const prevActive = document.activeElement as HTMLElement | null;
    closeBtnRef.current?.focus();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Tab' || !drawerRef.current) return;
      const focusable = getFocusableElements(drawerRef.current);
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

  return (
    <>
      <div className="cmd-scrim" onClick={onClose} aria-hidden="true" />
      <div
        ref={drawerRef}
        className="cmd-drawer"
        role="dialog"
        aria-modal="true"
        aria-label="Workspace navigation"
      >
        <div className="cmd-sheet-header">
          <span className="cmd-sheet-title">Botfather Mafia</span>
          <button
            ref={closeBtnRef}
            type="button"
            className="cmd-icon-btn"
            onClick={onClose}
            aria-label="Close navigation"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <div className="cmd-drawer-body">
          <nav className="cmd-drawer-group" aria-label="Workspace areas">
            {PRIMARY_AREAS.map((item) => (
              <button
                key={item.id}
                type="button"
                className={`cmd-drawer-item${tab === item.id ? ' is-current' : ''}`}
                aria-current={tab === item.id ? 'page' : undefined}
                onClick={() => {
                  onClose();
                  onSelectTab(item.id);
                }}
              >
                {item.label}
              </button>
            ))}
          </nav>

          <div className="cmd-drawer-group" aria-label="Office tools">
            <button
              type="button"
              className="cmd-drawer-item"
              onClick={() => {
                onClose();
                onOpenCompanyMap('ceo');
              }}
            >
              Office map
            </button>
            <button
              type="button"
              className="cmd-drawer-item"
              onClick={() => {
                onClose();
                onOpenMeetingRoom(voiceTargetId || 'ceo');
              }}
            >
              Voice call
            </button>
            <button
              type="button"
              className="cmd-drawer-item"
              onClick={() => {
                onClose();
                onOpenInspector();
              }}
            >
              Activity log
            </button>
          </div>
        </div>

        <div className="cmd-drawer-footer">
          <button
            type="button"
            className="cmd-drawer-item"
            onClick={onToggleTheme}
          >
            {theme === 'dark' ? 'Light mode' : 'Dark mode'}
          </button>
          {userEmail && <div className="cmd-drawer-email">{userEmail}</div>}
          <button
            type="button"
            className="cmd-drawer-item"
            onClick={() => {
              onClose();
              void onSignOut();
            }}
          >
            Sign out
          </button>
        </div>
      </div>
    </>
  );
};

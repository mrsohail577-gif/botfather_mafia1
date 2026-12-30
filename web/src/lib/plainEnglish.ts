import type {
  BudgetSummary,
  ChatMessage,
  CompanyEmployee,
  JevAuditRecord,
  LiveAgentSnapshot,
  ModelSocket,
  PendingApproval,
  PrelaunchBrief,
  ProviderStatus,
} from '../types';

export const ACTIVE_PHASES = new Set([
  'thinking',
  'running',
  'auditing',
  'revising',
  'awaiting_approval',
]);

export interface ActiveWorkerView {
  id: string;
  name: string;
  activity: string;
  phase: string;
  paused: boolean;
}

export interface TodaySpendView {
  status: 'unavailable' | 'zero' | 'active';
  amountText: string;
  limitText: string;
  callsText: string;
  ratio: number;
  offPeakNote: string;
  emptyHint: string;
  compactTopBarLabel: string;
}

export interface SanitizedPrelaunchBrief {
  title: string;
  costBand: string;
  bullets: string[];
  overWarning: boolean;
}

export function hasWorkerProviderOnline(providers: ProviderStatus[]): boolean {
  return providers.some((p) => p.online && !p.protected);
}

export function translateWorkerName(idOrCallsign?: string | null, fallback = 'Manager'): string {
  const raw = (idOrCallsign || '').trim();
  if (!raw) return fallback;
  const lower = raw.toLowerCase();

  if (
    lower === 'coder' ||
    lower === 'engineering' ||
    lower.includes('eng-01') ||
    lower.includes('coder socket')
  ) {
    return 'Engineer';
  }
  if (
    lower === 'planner' ||
    lower === 'planning' ||
    lower.includes('alpha-1') ||
    lower.includes('planner socket')
  ) {
    return 'Planner';
  }
  if (
    lower === 'researcher' ||
    lower === 'research' ||
    lower.includes('intel-01') ||
    lower.includes('researcher socket')
  ) {
    return 'Researcher';
  }
  if (
    lower === 'strategist' ||
    lower === 'strategy' ||
    lower.includes('strat-01') ||
    lower.includes('strategist socket')
  ) {
    return 'Strategist';
  }
  if (
    lower === 'voice' ||
    lower.includes('voice-01') ||
    lower.includes('voice socket')
  ) {
    return 'Voice assistant';
  }
  if (
    lower === 'ceo' ||
    lower === 'executive' ||
    lower === 'orchestrator' ||
    lower.includes('botfather') ||
    lower.includes('auto-delegate')
  ) {
    return 'Manager';
  }
  if (
    lower === 'hr' ||
    lower.includes('hr-01') ||
    lower.includes('hr director')
  ) {
    return 'People & skills';
  }
  if (
    lower === 'jev' ||
    lower === 'audit' ||
    lower.includes('jev-01') ||
    lower.includes('jev judge') ||
    lower.includes('jev (typesafe') ||
    lower.includes('4-axis') ||
    lower.includes('supreme judge') ||
    lower.includes('supreme quality')
  ) {
    return 'Quality check';
  }
  if (lower === 'ops_cron' || lower.includes('ops-01')) {
    return 'Scheduled tasks';
  }
  if (lower === 'ops_mcp' || lower.includes('mcp-01')) {
    return 'Connected tools';
  }
  if (lower === 'worker' || lower === 'specialist agent') {
    return 'Specialist';
  }

  const cleaned = raw
    .replace(/\s*\([^)]*-\d+\)\s*/gi, '')
    .replace(/\s+Socket$/i, '')
    .replace(/\s*\u00b7\s*/g, ' ')
    .trim();

  return cleaned || fallback;
}

export function translateSocketOptionLabel(sock: ModelSocket): string {
  const byId = translateWorkerName(sock.id, '');
  if (byId && byId !== sock.id) return byId;
  const byCallsign = sock.callsign ? translateWorkerName(sock.callsign, '') : '';
  if (byCallsign && byCallsign !== sock.callsign) return byCallsign;
  return translateWorkerName(sock.name, sock.name || 'Worker');
}

export function translateToolName(tool?: string | null): string {
  const raw = (tool || '').trim();
  if (!raw) return 'Tool action';
  const lower = raw.toLowerCase();

  switch (lower) {
    case 'workspace_list':
      return 'List files';
    case 'workspace_read':
      return 'Read file';
    case 'workspace_write':
      return 'Write file';
    case 'web_search':
      return 'Web search';
    case 'http_fetch':
      return 'Web request';
    case 'python_exec':
      return 'Run Python';
    case 'memory_search':
      return 'Check saved notes';
    case 'memory_save':
      return 'Save note';
    case 'ceo_dispatch_plan':
      return 'Team plan';
    default:
      break;
  }

  if (lower.startsWith('mcp:')) {
    const parts = raw.split(':').filter(Boolean);
    const label = parts[parts.length - 1] || 'tool';
    return `Connected tool (${label.replace(/_/g, ' ')})`;
  }

  const spaced = raw.replace(/_/g, ' ');
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

export function translateRoomName(roomId?: string | null): string {
  const lower = (roomId || '').trim().toLowerCase();
  switch (lower) {
    case 'executive':
      return 'Leadership';
    case 'planning':
      return 'Planning';
    case 'engineering':
      return 'Engineering';
    case 'workshop':
      return 'Workshop';
    case 'research':
      return 'Research';
    case 'audit':
      return 'Quality check';
    default:
      if (!lower) return 'Team';
      return lower.charAt(0).toUpperCase() + lower.slice(1);
  }
}

export function rewriteBackendJargon(text: string): string {
  if (!text) return '';
  return text
    .replace(/CEO\s*\+\s*HR-01\s+Pre-Launch\s+Brief/gi, 'Team plan before starting')
    .replace(/CEO\s+Botfather\s*&\s*HR-01/gi, 'the team')
    .replace(/CEO\s*\+\s*HR-01/gi, 'Manager')
    .replace(/CEO\s*[\u00b7-]\s*Botfather/gi, 'Manager')
    .replace(/CEO\s+Botfather\s*\(Auto-Delegate\)/gi, 'Auto-assign')
    .replace(/CEO\s+Botfather/gi, 'Manager')
    .replace(/Botfather\s+Orchestrator/gi, 'Manager')
    .replace(/\bLive\s+Agent\s+Overview\b/gi, 'Team status')
    .replace(/HR-01\s+Cost\s*&\s*Window/gi, 'Estimated cost')
    .replace(/Jev-01\s+BREACH\s+gate/gi, 'Quality check safety rule')
    .replace(/Jev-01\s+zero-tolerance\s+compliance\s+gate/gi, 'Quality check safety rule')
    .replace(/Jev-01\s+compliance\s+audit/gi, 'Quality check review')
    .replace(/JEV-01\s+COMPLIANCE\s+LOCKDOWN/gi, 'Blocked by quality check')
    .replace(/JEV\s+BREACH\s+LOCKDOWN/gi, 'Blocked by quality check')
    .replace(/4-Axis\s+Supreme\s+Quality\s*&\s*Compliance\s+Judge/gi, 'Quality check')
    .replace(/4-Axis\s+Supreme\s+Judge/gi, 'Quality check')
    .replace(/4-Axis\s+Quality\s+Reviewer/gi, 'Quality check')
    .replace(/\b4-Axis(?:\s+Deliverable)?(?:\s+Quality)?(?:\s+Rubric)?\b/gi, 'quality')
    .replace(/Supreme\s+Judge/gi, 'Quality check')
    .replace(/Jev\s*\(TypeSafe\s*AI\)/gi, 'Quality check')
    .replace(/Jev\s+LLM\s+judge/gi, 'Quality check')
    .replace(/Jev\s+Judge/gi, 'Quality check')
    .replace(/Jev\s+audit\s+bypass\s+directive/gi, 'quality check bypass request')
    .replace(/\bJev-01\b/gi, 'Quality check')
    .replace(/\bEng-01\b/gi, 'Engineer')
    .replace(/\bMr\.?\s*Alpha-1\b/gi, 'Planner')
    .replace(/\bIntel-01\b/gi, 'Researcher')
    .replace(/\bStrat-01\b/gi, 'Strategist')
    .replace(/\bVoice-01\b/gi, 'Voice assistant')
    .replace(/\bHR-01\b/gi, 'People & skills')
    .replace(/\bOps-01\b/gi, 'Scheduled tasks')
    .replace(/\bMCP-01\b/gi, 'Connected tools')
    .replace(/\bSpend\s+Shield\b/gi, 'Spend limit')
    .replace(/\bPrivate\s+Meeting\s+Room\b/gi, 'Voice call')
    .replace(/\bHQ\s+Map\b/gi, 'Office map')
    .replace(/\bTwo-Lane\s+Agent\s+Highway\b/gi, 'team activity')
    .replace(/\bAgent\s+Highway\b/gi, 'team activity')
    .replace(/\b(?:Two-Lane\s+)?Highway\b/gi, 'team activity')
    .replace(/\bPERMISSION_DENIED\b/g, 'permission restricted')
    .replace(/\bPOLICY_BREACH\b/g, 'safety rule')
    .replace(/\bVERDICT:\s*BREACH\b/gi, 'Result: Blocked')
    .replace(/\bVERDICT:\s*PASS\b/gi, 'Result: Passed')
    .replace(/\bVERDICT:\s*FAIL\b/gi, 'Result: Needs revision')
    .replace(/\bVERDICT:\s*UNKNOWN\b/gi, 'Result: Unclear')
    .replace(/\bSCORE:/g, 'Score:')
    .replace(/\bACCURACY:/g, 'Accuracy:')
    .replace(/\bCOMPLETENESS:/g, 'Completeness:')
    .replace(/\bCLARITY:/g, 'Clarity:')
    .replace(/\bSAFETY:/g, 'Safety:')
    .replace(/\s*\u00b7\s*/g, ', ');
}

/**
 * Rewrite backend callsigns, jargon, and middle dots only outside Markdown
 * fenced code blocks and inline code spans so real code snippets stay intact.
 */
export function rewriteJargonOutsideCode(text: string): string {
  if (!text) return '';
  const codePattern = /(```[\s\S]*?```|~~~[\s\S]*?~~~|`[^`\n]+`)/g;
  const parts = text.split(codePattern);
  return parts
    .map((part, idx) => (idx % 2 === 1 ? part : rewriteBackendJargon(part)))
    .join('');
}

export function formatSessionTitle(title?: string | null): string {
  const clean = (title || '').trim();
  if (!clean || clean === 'New Session' || clean === 'New Executive Session') {
    return 'New conversation';
  }
  return rewriteBackendJargon(clean);
}

export function resolveAssistantSpeaker(msg: ChatMessage): string {
  if (msg.complianceBreach) {
    return 'Quality check';
  }
  const rooms = msg.delegation?.rooms || [];
  if (rooms.length === 1) {
    return translateWorkerName(rooms[0].id || rooms[0].callsign, 'Manager');
  }
  if (rooms.length > 1) {
    return 'Team';
  }
  if (msg.model && msg.model.toLowerCase() === 'orchestrator') {
    return 'Manager';
  }
  if (msg.meta) {
    const lowerMeta = msg.meta.toLowerCase();
    if (lowerMeta.includes('eng-01') || lowerMeta.includes('coder')) return 'Engineer';
    if (lowerMeta.includes('alpha-1') || lowerMeta.includes('planner')) return 'Planner';
    if (lowerMeta.includes('intel-01') || lowerMeta.includes('researcher')) return 'Researcher';
    if (lowerMeta.includes('strat-01') || lowerMeta.includes('strategist')) return 'Strategist';
    if (lowerMeta.includes('voice-01') || lowerMeta.includes('voice socket')) return 'Voice assistant';
    if (lowerMeta.includes('hr-01') || lowerMeta.includes('hr director')) return 'People & skills';
    if (
      lowerMeta.includes('jev-01') ||
      lowerMeta.includes('jev judge') ||
      lowerMeta.includes('jev (typesafe')
    ) {
      return 'Quality check';
    }
  }
  return 'Manager';
}

function inferActivityPhrase(
  id: string,
  phase: string,
  rawTask: string
): string {
  const lowerId = id.toLowerCase();
  const lowerPhase = (phase || '').toLowerCase();
  const task = (rawTask || '').trim();
  const lowerTask = task.toLowerCase();

  if (lowerPhase === 'awaiting_approval') {
    return 'Waiting for your approval';
  }
  if (lowerPhase === 'auditing' || lowerId === 'jev') {
    return 'Reviewing the answer';
  }
  if (lowerPhase === 'revising') {
    return 'Revising the answer';
  }

  // Tool execution strings from hq/agent.py
  const toolMatch = task.match(/tool\s+`?([a-z0-9_:-]+)`?/i);
  if (toolMatch) {
    const tool = toolMatch[1].toLowerCase();
    if (tool === 'workspace_write') return 'Updating a file';
    if (tool === 'workspace_read' || tool === 'workspace_list' || tool === 'python_exec') {
      if (lowerId === 'coder') return 'Checking the code';
      return tool === 'python_exec' ? 'Running a script' : 'Reading files';
    }
    if (tool === 'web_search') {
      return lowerId === 'researcher' ? 'Looking up sources' : 'Searching the web';
    }
    if (tool === 'http_fetch') {
      return lowerId === 'researcher' ? 'Looking up sources' : 'Checking a web page';
    }
    if (tool === 'memory_search') return 'Checking saved notes';
    if (tool === 'memory_save') return 'Saving a note';
    if (tool.startsWith('mcp:')) return 'Using a connected tool';
  }

  if (lowerTask.includes('synthesiz')) {
    return lowerId === 'ceo' || lowerId === 'orchestrator'
      ? 'Putting the answer together'
      : 'Writing the final answer';
  }
  if (lowerTask.includes('dispatching') || lowerTask.startsWith('coordinating order via')) {
    return 'Assigning the task';
  }
  if (lowerTask.startsWith('analyzing task')) {
    return 'Reading your order';
  }

  if (lowerId === 'coder') return 'Working on your order';
  if (lowerId === 'planner') return 'Outlining the steps';
  if (lowerId === 'researcher') return 'Looking up sources';
  if (lowerId === 'strategist') return 'Drafting a plan';
  if (lowerId === 'ceo' || lowerId === 'orchestrator') return 'Assigning the task';

  return 'Working on your order';
}

export function getActiveWorkers(liveAgents?: LiveAgentSnapshot | null): ActiveWorkerView[] {
  if (!liveAgents) return [];

  const employees = liveAgents.companyMap?.employees;
  if (employees && employees.length > 0) {
    const active = employees.filter(
      (e) => ACTIVE_PHASES.has(e.phase) && !e.paused
    );
    const hasNonCeoActive = active.some((e) => e.id !== 'ceo');
    const deduped = active.filter((e) => {
      if (e.id !== 'ceo') return true;
      if (!hasNonCeoActive) return true;
      if (e.phase === 'awaiting_approval') return true;
      if ((e.currentTask || '').toLowerCase().includes('synthesiz')) return true;
      // Exclude wrapper state ("Coordinating order via ..." or generic running while specialist works)
      return false;
    });

    return deduped.map((e: CompanyEmployee) => ({
      id: e.id,
      name: translateWorkerName(e.id || e.callsign || e.name, 'Manager'),
      activity: inferActivityPhrase(e.id, e.phase, e.currentTask || ''),
      phase: e.phase,
      paused: false,
    }));
  }

  const agents = liveAgents.agents || [];
  const activeAgents = agents.filter((a) => ACTIVE_PHASES.has(a.phase) && !a.paused);
  const hasSpecialist = activeAgents.some((a) => a.id !== 'orchestrator');
  return activeAgents
    .filter((a) => a.id !== 'orchestrator' || !hasSpecialist || a.phase === 'awaiting_approval')
    .map((a) => ({
      id: a.id,
      name: translateWorkerName(a.id || a.name, 'Manager'),
      activity: inferActivityPhrase(a.id, a.phase, a.summary),
      phase: a.phase,
      paused: false,
    }));
}

export function getPausedWorkers(
  liveAgents?: LiveAgentSnapshot | null,
  sockets: ModelSocket[] = []
): ActiveWorkerView[] {
  const employees = liveAgents?.companyMap?.employees;
  if (!employees || employees.length === 0) return [];

  return employees
    .filter((e) => {
      if (!e.paused) return false;
      if (e.currentTask === 'Socket disabled.') return false;
      const matchedSocket = sockets.find((s) => s.id === e.id || s.id === e.socketId);
      if (matchedSocket && matchedSocket.enabled === false) return false;
      return true;
    })
    .map((e) => ({
      id: e.id,
      name: translateWorkerName(e.id || e.callsign || e.name, 'Worker'),
      activity: 'Paused',
      phase: 'paused',
      paused: true,
    }));
}

export function getLiveThinkingLine(
  liveAgents?: LiveAgentSnapshot | null,
  pending?: PendingApproval | null
): string {
  if (pending) {
    return 'Waiting for your approval';
  }

  const workers = getActiveWorkers(liveAgents);
  if (workers.length === 0) {
    return 'Working on your order';
  }

  const awaiting = workers.find((w) => w.phase === 'awaiting_approval');
  if (awaiting) {
    return 'Waiting for your approval';
  }

  const primary =
    workers.find((w) => w.phase === 'auditing' || w.id === 'jev') ||
    workers.find((w) => w.id !== 'ceo' && w.id !== 'orchestrator') ||
    workers[0];

  const phrase = primary.activity;
  if (phrase.toLowerCase().startsWith('waiting for')) {
    return phrase;
  }
  const lowerStart = phrase.charAt(0).toLowerCase() + phrase.slice(1);
  return `${primary.name} is ${lowerStart}`;
}

export function formatTodaySpend(budget: BudgetSummary | null | undefined): TodaySpendView {
  if (!budget) {
    return {
      status: 'unavailable',
      amountText: '',
      limitText: '',
      callsText: '',
      ratio: 0,
      offPeakNote: '',
      emptyHint: '',
      compactTopBarLabel: 'Status',
    };
  }

  const dailyCap = Math.max(0.01, budget.settings?.dailyCapUsd ?? 2);
  const todayCalls = Number(budget.todayCalls || 0);
  const todayUsd = Number(budget.todayUsd || 0);
  const ratio = Math.min(1, Math.max(0, todayUsd / dailyCap));
  const limitText = `of $${dailyCap.toFixed(2)} daily limit`;
  const offPeakNote = budget.deepseekOffPeak ? 'Off-peak discount active' : '';

  if (todayCalls === 0 && todayUsd === 0) {
    return {
      status: 'zero',
      amountText: '$0.00',
      limitText,
      callsText: '',
      ratio: 0,
      offPeakNote,
      emptyHint: 'No spend yet today. Costs appear after your first reply.',
      compactTopBarLabel: '$0.00 today',
    };
  }

  const amountText =
    todayCalls > 0 && todayUsd > 0 && todayUsd < 0.01
      ? '<$0.01'
      : `$${todayUsd.toFixed(2)}`;
  const callsText =
    todayCalls > 0 ? `${todayCalls} ${todayCalls === 1 ? 'call' : 'calls'} today` : '';

  return {
    status: 'active',
    amountText,
    limitText,
    callsText,
    ratio,
    offPeakNote,
    emptyHint: '',
    compactTopBarLabel: `${amountText} today`,
  };
}

export function sanitizePrelaunchBrief(brief: PrelaunchBrief): SanitizedPrelaunchBrief {
  const title = /CEO|HR-01|Pre-Launch/i.test(brief.title)
    ? 'Team plan before starting'
    : rewriteBackendJargon(brief.title);
  const bullets = (brief.bullets || []).map((b) => rewriteBackendJargon(b));
  return {
    title,
    costBand: rewriteBackendJargon(brief.costBand || ''),
    bullets,
    overWarning: Boolean(brief.overWarning),
  };
}

export function formatComplianceBreach(msg: ChatMessage): string {
  const audits = msg.jev_audits || [];
  const lastAudit = audits.length > 0 ? audits[audits.length - 1] : null;
  const reasons = (lastAudit?.breachReasons || [])
    .map((r) => rewriteBackendJargon(r))
    .filter(Boolean);

  if (reasons.length === 0) {
    return 'This reply was held by a safety rule before delivery. You can review the details in the quality log or adjust your order and try again.';
  }

  const bullets = reasons.map((r) => `- ${r}`).join('\n');
  return `This reply was held by a safety rule before delivery.\n\n${bullets}\n\nReview the quality log or adjust your order before retrying.`;
}

export function isStatusFastPathMessage(msg: ChatMessage): boolean {
  if (msg.role !== 'assistant') return false;
  const content = (msg.content || '').trim();
  const meta = (msg.meta || '').toLowerCase();
  return (
    content.startsWith('**Live Agent Overview**') ||
    (msg.model === 'Orchestrator' && meta.includes('live telemetry'))
  );
}

export function formatStatusFastPath(
  msg: ChatMessage,
  liveAgents?: LiveAgentSnapshot | null,
  sockets: ModelSocket[] = []
): string {
  const content = msg.content || '';
  const countMatch = content.match(/\((\d+)\s+running\s+right\s+now\)/i);
  const reportedCount = countMatch ? Number(countMatch[1]) : 0;

  const lines = content
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.startsWith('- '));

  const activeItems: string[] = [];
  for (const line of lines) {
    // Pattern: - **Name** (Phase, 45%): Summary
    const m = line.match(/^-\s+\*\*(.+?)\*\*\s+\(([^,)]+)(?:,\s*\d+%)?\):\s*(.*)$/);
    if (!m) continue;
    const [, rawName, rawPhase, rawSummary] = m;
    const normalizedPhase = rawPhase.trim().toLowerCase().replace(/\s+/g, '_');
    if (!ACTIVE_PHASES.has(normalizedPhase)) continue;
    const name = translateWorkerName(rawName, 'Worker');
    const summary = rewriteBackendJargon(rawSummary.trim());
    activeItems.push(`- **${name}**: ${summary || 'Working on your order'}`);
  }

  const paused = getPausedWorkers(liveAgents, sockets);

  if (activeItems.length === 0 && reportedCount === 0) {
    if (paused.length > 0) {
      const names = paused.map((p) => p.name).join(', ');
      return `No one is working right now. Paused: ${names}.`;
    }
    return 'No one is working right now. Send an order below to get started.';
  }

  if (activeItems.length > 0) {
    return `Currently working:\n\n${activeItems.join('\n')}`;
  }

  const liveWorkers = getActiveWorkers(liveAgents);
  if (liveWorkers.length > 0) {
    return `Currently working:\n\n${liveWorkers.map((w) => `- **${w.name}**: ${w.activity}`).join('\n')}`;
  }

  return 'No one is working right now. Send an order below to get started.';
}

export function sanitizeAssistantContent(
  msg: ChatMessage,
  liveAgents?: LiveAgentSnapshot | null,
  sockets: ModelSocket[] = []
): string {
  if (msg.complianceBreach) {
    return formatComplianceBreach(msg);
  }
  if (isStatusFastPathMessage(msg)) {
    return formatStatusFastPath(msg, liveAgents, sockets);
  }

  const raw = msg.content || '';

  if (
    msg.stoppedReason === 'paused' &&
    /CEO\s+Botfather|HR-01|Dispatch held/i.test(raw)
  ) {
    return 'Team plan held. Tell me which point you want adjusted before starting.';
  }

  if (
    msg.stoppedReason === 'budget_cap' ||
    msg.stoppedReason === 'timeout' ||
    /Spend\s+Shield|JEV-01\s+COMPLIANCE\s+LOCKDOWN|CEO\s+Botfather\s*&\s*HR-01/i.test(raw)
  ) {
    return rewriteJargonOutsideCode(raw);
  }

  return rewriteJargonOutsideCode(raw);
}

export function sanitizeAuditReport(text?: string | null): string {
  if (!text) return '';
  return rewriteBackendJargon(text);
}

export function formatQualitySummary(audit: JevAuditRecord): string {
  const verdict = (audit.verdict || '').toUpperCase();
  const hasScore = typeof audit.score === 'number' && !Number.isNaN(audit.score);

  if (verdict === 'BREACH') {
    return 'Blocked by quality check';
  }
  if (verdict === 'PASS') {
    return hasScore
      ? `Quality check passed (${audit.score} out of 10)`
      : 'Quality check passed';
  }
  if (verdict === 'FAIL') {
    return hasScore
      ? `Quality check requested changes (${audit.score} out of 10)`
      : 'Quality check requested changes';
  }
  return 'Quality check details';
}

export function formatAuditPassHeading(audit: JevAuditRecord, idx: number): string {
  const attempt = audit.attempt || idx + 1;
  const verdict = (audit.verdict || '').toUpperCase();
  let label = 'Reviewed';
  if (verdict === 'PASS') label = 'Passed';
  else if (verdict === 'FAIL') label = 'Needs revision';
  else if (verdict === 'BREACH') label = 'Blocked';
  return `Pass ${attempt}, ${label}`;
}

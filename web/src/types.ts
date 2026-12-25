export type NavTab = 'chat' | 'jev' | 'secrets' | 'skills' | 'vault' | 'clone';
export type ThemeMode = 'light' | 'dark';

export interface UserProfile {
  uid: string;
  email: string;
  name: string;
  picture?: string;
}

export interface ProviderStatus {
  name: string;
  kind: 'standard' | 'custom';
  envKey: string;
  model: string;
  baseUrl: string;
  maskedKey: string;
  online: boolean;
  protected?: boolean;
}

export interface AgentStep {
  step: number;
  tool: string;
  args: Record<string, unknown>;
  ok: boolean;
  output: string;
}

export interface JevAuditRecord {
  id?: string;
  attempt?: number;
  verdict: 'PASS' | 'FAIL' | 'UNKNOWN' | string;
  score?: number | null;
  grade?: string;
  rubric?: Record<string, number>;
  report?: string;
  notes?: string;
  task?: string;
  output?: string;
  workerModel?: string;
  createdAt?: string;
  ok?: boolean;
}

export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
  meta?: string;
  model?: string;
  reasoning?: string;
  trace?: AgentStep[];
  jev_audits?: JevAuditRecord[];
}

export interface ChatSession {
  id: string;
  title: string;
  workerModel: string;
  skillId: string;
  messages: ChatMessage[];
  createdAt: string;
  updatedAt: string;
}

export interface Skill {
  id: string;
  slug: string;
  name: string;
  description: string;
  prompt: string;
  defaultModel: string;
  createdAt: string;
  updatedAt: string;
}

export interface SecretLog {
  id: string;
  title: string;
  body: string;
  createdAt: string;
  updatedAt: string;
}

export interface PendingApproval {
  approvalId: string;
  tool: string;
  args: Record<string, unknown>;
  step: number;
  model: string;
}

export interface CloneStats {
  verifiedTrainingPairs: number;
  targetPairs: number;
  totalSessions: number;
  totalTurns: number;
  totalSkills: number;
}

export interface LiveAgent {
  id: string;
  name: string;
  role: string;
  phase: 'ready' | 'idle' | 'thinking' | 'running' | 'auditing' | 'revising' | 'awaiting_approval' | 'paused' | 'completed' | string;
  progress: number;
  summary: string;
  model: string;
  paused: boolean;
  updatedAt: string;
}

export interface LiveAgentSnapshot {
  activeCount: number;
  agents: LiveAgent[];
  summaryMarkdown: string;
}

export interface BootstrapData {
  user: UserProfile;
  models: string[];
  providers: ProviderStatus[];
  jevOnline: boolean;
  jevProviderName: string;
  sessions: ChatSession[];
  skills: Skill[];
  audits: JevAuditRecord[];
  secrets: SecretLog[];
  cloneStats: CloneStats;
  liveAgents?: LiveAgentSnapshot;
}

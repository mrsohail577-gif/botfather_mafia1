export type NavTab = 'command' | 'missions' | 'brain' | 'vault';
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
  verdict: 'PASS' | 'FAIL' | 'BREACH' | 'UNKNOWN' | string;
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
  breachReasons?: string[];
}

export interface DelegationRoomSummary {
  id: string;
  callsign: string;
  roomId: string;
  model: string;
  ok: boolean;
  subtask: string;
}

export interface DelegationSummary {
  mode: 'single' | 'multi' | string;
  planSummary: string;
  waveCount: number;
  rooms: DelegationRoomSummary[];
}

export interface PrelaunchBrief {
  title: string;
  bullets: string[];
  costBand: string;
  model: string;
  rooms: string[];
  waveCount: number;
  overWarning?: boolean;
}

export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
  meta?: string;
  model?: string;
  reasoning?: string;
  trace?: AgentStep[];
  jev_audits?: JevAuditRecord[];
  delegation?: DelegationSummary;
  stoppedReason?: string;
  complianceBreach?: boolean;
  budgetNotes?: string[];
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
  socketId?: string;
  callsign?: string;
  prelaunchBrief?: PrelaunchBrief | null;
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

export interface CompanyRoom {
  id: 'executive' | 'planning' | 'engineering' | 'workshop' | 'research' | 'audit' | string;
  name: string;
  teamName: string;
  subtitle: string;
  order: number;
  headcount: number;
  workingCount: number;
}

export interface CompanyEmployee {
  id: string;
  socketId: string;
  callsign: string;
  name: string;
  role: string;
  roomId: string;
  reportsTo: string;
  model: string;
  phase: string;
  progress: number;
  currentTask: string;
  responsibility: string;
  targetGoal: string;
  tools: string[];
  collaborators: string[];
  paused: boolean;
  builtin: boolean;
  editableSocket: boolean;
  protectedModel?: boolean;
  updatedAt: string;
}

export interface HighwayEdge {
  id: string;
  fromRoom: string;
  toRoom: string;
  bidirectional: boolean;
}

export interface ActiveHighwayEdge {
  edgeId: string;
  direction: 'forward' | 'reverse';
  lane: 'green' | 'red';
  kind: string;
  label: string;
  fromNode: string;
  toNode: string;
  count: number;
}

export interface HighwayPacket {
  id: string;
  seq: number;
  fromNode: string;
  toNode: string;
  lane: 'green' | 'red';
  kind: string;
  label: string;
  detail: string;
  timestamp: string;
}

export interface MeetingTurn {
  speaker: string;
  callsign: string;
  text: string;
  hrNote?: string;
  timestamp: string;
}

export interface MeetingRoomState {
  active: boolean;
  id: string;
  targetAgentId: string;
  targetCallsign: string;
  targetName: string;
  targetRole?: string;
  includeHr: boolean;
  includeCeo: boolean;
  reason?: string;
  startedAt: string;
  transcript: MeetingTurn[];
}

export interface CompanyMapSnapshot {
  rooms: CompanyRoom[];
  employees: CompanyEmployee[];
  edges: HighwayEdge[];
  activeEdges: ActiveHighwayEdge[];
  packets: HighwayPacket[];
  greenCount: number;
  redCount: number;
  meetingRoom?: MeetingRoomState | null;
}

export interface LiveAgentSnapshot {
  activeCount: number;
  agents: LiveAgent[];
  summaryMarkdown: string;
  companyMap?: CompanyMapSnapshot;
}

export interface ModelSocket {
  id: string;
  name: string;
  callsign?: string;
  roomId?: string;
  reportsTo?: string;
  targetGoal?: string;
  category: 'planning' | 'coding' | 'research' | 'strategy' | 'voice' | 'hr' | 'judge' | 'custom' | string;
  role: string;
  model: string;
  mindset: string;
  tools: string[];
  requireApproval: boolean;
  maxSteps: number;
  enabled: boolean;
  builtin: boolean;
  protectedModel: boolean;
}

export interface MissionTaskRecord {
  socketId: string;
  socketName: string;
  model: string;
  subtask: string;
  ok: boolean;
  output: string;
}

export interface MissionRecord {
  mission: string;
  planSummary: string;
  plannerModel: string;
  completedAt: string;
  tasks: MissionTaskRecord[];
  jevAudits: JevAuditRecord[];
}

export interface PersonalMemory {
  id: string;
  kind: 'standing_order' | 'preference' | 'fact' | 'project' | 'episodic' | 'lesson' | string;
  title: string;
  content: string;
  tags: string[];
  importance: number;
  active: boolean;
  source?: string;
  scope?: string;
  reviewStatus?: 'approved' | 'pending' | string;
  expiresAt?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface UpgradeProposal {
  id: string;
  targetId: string;
  targetName: string;
  kind: string;
  title: string;
  bullets: string[];
  requiresFounderApproval: boolean;
  status: 'pending' | 'approved' | 'dismissed' | string;
  skillDraft?: Record<string, unknown> | null;
  createdAt?: string;
}

export interface EmployeeHealthScorecard {
  employeeId: string;
  status: 'healthy' | 'coaching_needed' | 'breach' | 'paused' | string;
  jevPassRate: number;
  auditsCount: number;
  breachCount: number;
  redPackets: number;
  greenPackets: number;
  avgCallUsd: number;
}

export interface AgentOsSkillDoc {
  id: string;
  name: string;
  role: string;
  version: string;
  purpose: string;
  triggers: string[];
  body: string;
  path: string;
}

export interface AgentOsPayload {
  summary: { counts: Record<string, number>; roles: Record<string, unknown[]> };
  skills: AgentOsSkillDoc[];
  healthScorecards: Record<string, EmployeeHealthScorecard>;
  upgradeProposals: UpgradeProposal[];
  meetingRoom?: MeetingRoomState | null;
}

export interface AutomationRule {
  id: string;
  name: string;
  description: string;
  prompt: string;
  triggerType: 'schedule' | 'webhook' | 'manual' | string;
  cron: string;
  socketId: string;
  model: string;
  tools: string[];
  activeHoursStart?: number | null;
  activeHoursEnd?: number | null;
  allowNoReply: boolean;
  notifyWebhookUrl: string;
  webhookSecret: string;
  enabled: boolean;
  lastRunAt?: string;
  lastStatus?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface AutomationRun {
  id: string;
  automationId: string;
  automationName: string;
  triggerSource: string;
  status: string;
  model: string;
  output: string;
  delivered?: boolean;
  deliveryNote?: string;
  createdAt: string;
}

export interface McpToolDef {
  name: string;
  description: string;
  inputSchema?: Record<string, unknown>;
}

export interface McpServer {
  id: string;
  name: string;
  slug: string;
  url: string;
  authHeader: string;
  hasAuth: boolean;
  enabled: boolean;
  requireApproval: boolean;
  tools: McpToolDef[];
  lastStatus: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface GoalStep {
  index: number;
  title: string;
  socketId: string;
  instruction: string;
  status: 'pending' | 'running' | 'done' | 'failed' | string;
  output?: string;
  error?: string;
  model?: string;
  attempts?: number;
  replanned?: boolean;
  replanNote?: string;
  updatedAt?: string;
}

export interface AgentGoal {
  id: string;
  title: string;
  projectSlug?: string;
  objective: string;
  mode?: 'auto_api' | 'claude_app_handoff' | 'import_blueprint' | 'goal' | string;
  draftBlueprint?: string;
  enhancedBlueprint?: string;
  claudeHandoffPrompt?: string;
  blueprintPath?: string;
  plannerModel?: string;
  enhancerModel?: string;
  coderModel?: string;
  estimatedCostUsd?: number;
  status: 'planned' | 'awaiting_blueprint' | 'running' | 'paused_error' | 'paused_budget' | 'completed' | string;
  steps: GoalStep[];
  finalOutput?: string;
  jevAudits?: JevAuditRecord[];
  createdAt?: string;
  updatedAt?: string;
}

export interface SkillDraft {
  id: string;
  name: string;
  description: string;
  prompt: string;
  rationale: string;
  defaultModel: string;
  status: string;
  createdAt?: string;
}

export interface LiveCatalogModel {
  label: string;
  name?: string;
  provider: string;
  apiId: string;
  context: number;
  inputPerM: number | null;
  outputPerM: number | null;
  tier: string;
  bestFor?: string;
}

export interface BudgetSettings {
  dailyCapUsd: number;
  perRunCapUsd: number;
  monthlyCapUsd: number;
  autoDowngrade: boolean;
  blockOverDailyCap: boolean;
}

export interface UsageLedgerRow {
  id: string;
  model: string;
  kind: string;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  costUsd: number;
  createdAt: string;
}

export interface BudgetSummary {
  settings: BudgetSettings;
  todayUsd: number;
  monthUsd: number;
  todayCalls: number;
  monthCalls: number;
  cacheReadTokensMonth: number;
  deepseekOffPeak: boolean;
  recent: UsageLedgerRow[];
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
  sockets?: ModelSocket[];
  memories?: PersonalMemory[];
  automations?: AutomationRule[];
  automationRuns?: AutomationRun[];
  mcpServers?: McpServer[];
  goals?: AgentGoal[];
  skillDrafts?: SkillDraft[];
  upgradeProposals?: UpgradeProposal[];
  meetingRoom?: MeetingRoomState | null;
  agentOs?: Record<string, unknown>;
  budget?: BudgetSummary;
  liveAgents?: LiveAgentSnapshot;
  latestMission?: MissionRecord | null;
}

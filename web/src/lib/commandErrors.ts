import { ApiError } from './api';
import type { ChatMessage } from '../types';

export type CommandFixAction =
  | 'open_vault_keys'
  | 'open_vault_budget'
  | 'open_vault_jev'
  | 'open_meeting_hr'
  | 'switch_to_auto'
  | 'try_again'
  | 'reauthenticate'
  | 'sign_out'
  | 'new_session'
  | 'dismiss_approval'
  | 'edit_message'
  | 'disable_quality_check'
  | 'type_instead'
  | 'reload'
  | 'dismiss';

export interface ClassifiedError {
  message: string;
  fixLabel: string;
  fixAction: CommandFixAction;
  secondaryLabel?: string;
  secondaryAction?: CommandFixAction;
}

function detectProviderName(raw: string): string {
  const customMissing = raw.match(/Missing API key for (.+?) in Master Vault/i);
  if (customMissing?.[1]) return customMissing[1].trim();

  const customIncomplete = raw.match(/Incomplete Base URL or Model ID for (.+?)\./i);
  if (customIncomplete?.[1]) return customIncomplete[1].trim();

  if (/gemini|google/i.test(raw)) return 'Gemini';
  if (/openai|gpt-/i.test(raw)) return 'OpenAI';
  if (/claude|anthropic/i.test(raw)) return 'Claude';
  if (/deepseek/i.test(raw)) return 'DeepSeek';
  if (/openrouter/i.test(raw)) return 'OpenRouter';
  return '';
}

export function classifyCommandError(
  err: unknown,
  context?: { isApproval?: boolean }
): ClassifiedError {
  const status = err instanceof ApiError ? err.status : undefined;
  const raw = err instanceof Error ? err.message : String(err || '');

  // 15. Session expired / missing token (401)
  if (
    status === 401 ||
    /Missing bearer authentication token|Token verification failed|Invalid Google identity payload/i.test(raw)
  ) {
    return {
      message: 'Your session expired.',
      fixLabel: 'Sign in again',
      fixAction: 'reauthenticate',
    };
  }

  // 16. Wrong Google account (403)
  if (status === 403 || /Access denied for/i.test(raw)) {
    return {
      message: "This account doesn't have access.",
      fixLabel: 'Switch account',
      fixAction: 'sign_out',
    };
  }

  // 23. Prompt validation error (422)
  if (status === 422) {
    return {
      message: 'Message is empty or too long (max 24,000 characters).',
      fixLabel: 'Edit message',
      fixAction: 'edit_message',
    };
  }

  // 21. Chat session missing (404) — check before approval fallback so /api/chat/approve 404 session missing maps properly
  if (/Chat session not found/i.test(raw)) {
    return {
      message: 'This chat is no longer available.',
      fixLabel: 'Start new chat',
      fixAction: 'new_session',
    };
  }

  // 22. Pending approval expired (404)
  if (
    (status === 404 && (context?.isApproval || /pending approval/i.test(raw))) ||
    /Pending approval not found or already processed/i.test(raw)
  ) {
    return {
      message: 'That approval request already expired.',
      fixLabel: 'Dismiss',
      fixAction: 'dismiss_approval',
    };
  }

  // 21b. Generic 404 fallback
  if (status === 404) {
    return {
      message: 'This chat is no longer available.',
      fixLabel: 'Start new chat',
      fixAction: 'new_session',
    };
  }

  // 12-14. Daily / Monthly / Per-task spend limit (402)
  if (
    status === 402 ||
    /daily cap|monthly cap|per-task cap|spend shield/i.test(raw)
  ) {
    if (/monthly cap/i.test(raw)) {
      return {
        message: 'Monthly spend limit is reached.',
        fixLabel: 'Edit limit',
        fixAction: 'open_vault_budget',
      };
    }
    if (/per-task cap/i.test(raw)) {
      return {
        message: 'This task reached its spend limit.',
        fixLabel: 'Edit limit',
        fixAction: 'open_vault_budget',
      };
    }
    return {
      message: "Today's spend limit is reached.",
      fixLabel: 'Edit limit',
      fixAction: 'open_vault_budget',
    };
  }

  // 8. Missing Quality check key (matches both direct & custom-key backend formats)
  if (
    /Missing\s+Jev\s*\(TypeSafe\s*AI\)\s+API\s+key/i.test(raw) ||
    /Missing\s+API\s+key\s+for\s+Jev\b/i.test(raw)
  ) {
    return {
      message: 'Quality check key missing.',
      fixLabel: 'Add key',
      fixAction: 'open_vault_keys',
      secondaryLabel: 'Turn off',
      secondaryAction: 'disable_quality_check',
    };
  }

  // 1-6. Missing provider API keys
  const missingStd = raw.match(/Missing\s+(Gemini|OpenAI|Claude|DeepSeek|OpenRouter)\s+API\s+key/i);
  if (missingStd?.[1]) {
    const provider = detectProviderName(missingStd[1]) || missingStd[1];
    return {
      message: `${provider} key missing.`,
      fixLabel: 'Add key',
      fixAction: 'open_vault_keys',
    };
  }
  const missingCustom = raw.match(/Missing API key for (.+?) in Master Vault/i);
  if (missingCustom?.[1]) {
    const customName = missingCustom[1].trim();
    if (/^jev\b/i.test(customName)) {
      return {
        message: 'Quality check key missing.',
        fixLabel: 'Add key',
        fixAction: 'open_vault_keys',
        secondaryLabel: 'Turn off',
        secondaryAction: 'disable_quality_check',
      };
    }
    return {
      message: `${customName} key missing.`,
      fixLabel: 'Add key',
      fixAction: 'open_vault_keys',
    };
  }

  // 7. Incomplete custom API URL / model
  if (/Incomplete Base URL or Model ID|Base URL/i.test(raw)) {
    const name = detectProviderName(raw) || 'Custom provider';
    return {
      message: `${name} setup is incomplete.`,
      fixLabel: 'Check setup',
      fixAction: 'open_vault_keys',
    };
  }

  // 9. Invalid / rejected provider key
  if (
    /\b401\b|invalid_api_key|API_KEY_INVALID|Incorrect API key|authentication_error|invalid x-api-key|PERMISSION_DENIED/i.test(
      raw
    )
  ) {
    const provider = detectProviderName(raw);
    return {
      message: provider ? `${provider} key was rejected.` : 'Provider key was rejected.',
      fixLabel: 'Update key',
      fixAction: 'open_vault_keys',
    };
  }

  // 10. Provider credits exhausted
  if (
    /insufficient_quota|Insufficient Balance|credit balance is too low|HTTP 402|Error code:\s*402|more credits|payment required/i.test(
      raw
    )
  ) {
    const provider = detectProviderName(raw);
    return {
      message: provider
        ? `${provider} has no remaining credit.`
        : 'This provider has no remaining credit.',
      fixLabel: 'Switch to Auto',
      fixAction: 'switch_to_auto',
      secondaryLabel: 'Open Vault',
      secondaryAction: 'open_vault_keys',
    };
  }

  // 11. Provider rate limit / overloaded
  if (/\b429\b|rate[_ ]limit|RESOURCE_EXHAUSTED|too many requests|\b529\b|overloaded/i.test(raw)) {
    const provider = detectProviderName(raw);
    return {
      message: provider ? `${provider} is busy right now.` : 'This provider is busy right now.',
      fixLabel: 'Try again',
      fixAction: 'try_again',
    };
  }

  // 24. Empty / safety-filtered / unsupported model
  if (
    /empty response|safety-filtered|no completion choices|no text blocks|Unsupported model selection/i.test(
      raw
    )
  ) {
    return {
      message: 'No reply came back from this model.',
      fixLabel: 'Switch to Auto',
      fixAction: 'switch_to_auto',
      secondaryLabel: 'Try again',
      secondaryAction: 'try_again',
    };
  }

  // 20. Request timed out
  if (
    status === 504 ||
    /timed out|ReadTimeout|APITimeoutError|safety time limit/i.test(raw)
  ) {
    return {
      message: 'Request timed out.',
      fixLabel: 'Try again',
      fixAction: 'try_again',
    };
  }

  // 17. Firebase config missing (503 with explicit Firebase detail)
  if (/Firebase client configuration missing/i.test(raw) || (status === 503 && /Firebase/i.test(raw))) {
    return {
      message: 'Sign-in service is unavailable.',
      fixLabel: 'Reload',
      fixAction: 'reload',
    };
  }

  // 18. Storage / Vault crypto / server 500+
  if (/Storage initialization failed|VAULT_MASTER_KEY|Unable to decrypt/i.test(raw)) {
    return {
      message: 'Workspace storage is temporarily unavailable.',
      fixLabel: 'Try again',
      fixAction: 'try_again',
    };
  }
  if (status !== undefined && status >= 500) {
    return {
      message: 'Service is temporarily unavailable.',
      fixLabel: 'Try again',
      fixAction: 'try_again',
    };
  }

  // 19. Network offline / fetch failure
  if (
    err instanceof TypeError ||
    /Failed to fetch|NetworkError|Load failed/i.test(raw) ||
    (typeof navigator !== 'undefined' && navigator.onLine === false)
  ) {
    return {
      message: 'Connection lost.',
      fixLabel: 'Try again',
      fixAction: 'try_again',
    };
  }

  // Fallback for any unhandled error
  return {
    message: "Couldn't complete that request.",
    fixLabel: context?.isApproval ? 'Dismiss' : 'Try again',
    fixAction: context?.isApproval ? 'dismiss' : 'try_again',
  };
}

export function classifyMessageIssue(msg: ChatMessage): ClassifiedError | null {
  if (msg.role !== 'assistant') return null;

  // 25. Quality check compliance block
  if (msg.complianceBreach) {
    return {
      message: 'Answer was held by a safety rule.',
      fixLabel: 'View quality log',
      fixAction: 'open_vault_jev',
      secondaryLabel: 'Voice call',
      secondaryAction: 'open_meeting_hr',
    };
  }

  // 12-14. Mid-loop budget cap (HTTP 200 with stoppedReason)
  if (msg.stoppedReason === 'budget_cap') {
    const content = msg.content || '';
    if (/monthly cap/i.test(content)) {
      return {
        message: 'Monthly spend limit is reached.',
        fixLabel: 'Edit limit',
        fixAction: 'open_vault_budget',
      };
    }
    if (/per-task cap/i.test(content)) {
      return {
        message: 'This task reached its spend limit.',
        fixLabel: 'Edit limit',
        fixAction: 'open_vault_budget',
      };
    }
    return {
      message: "Today's spend limit is reached.",
      fixLabel: 'Edit limit',
      fixAction: 'open_vault_budget',
    };
  }

  // 20. Mid-loop safety timeout (HTTP 200 with stoppedReason)
  if (msg.stoppedReason === 'timeout') {
    return {
      message: 'Request timed out.',
      fixLabel: 'Try again',
      fixAction: 'try_again',
    };
  }

  // 8. In-band missing Quality check key
  const missingQualityKey = (msg.jev_audits || []).some(
    (a) =>
      a.ok === false &&
      /Missing.*Jev.*API key/i.test(`${a.notes || ''} ${a.report || ''}`)
  );
  if (missingQualityKey) {
    return {
      message: 'Quality check key missing.',
      fixLabel: 'Add key',
      fixAction: 'open_vault_keys',
      secondaryLabel: 'Turn off',
      secondaryAction: 'disable_quality_check',
    };
  }

  return null;
}

export function classifyVoiceError(code: string): ClassifiedError {
  const lower = (code || '').toLowerCase();
  if (
    lower === 'not-allowed' ||
    lower === 'service-not-allowed' ||
    lower === 'notallowederror'
  ) {
    return {
      message: 'Microphone access is blocked.',
      fixLabel: 'Type instead',
      fixAction: 'type_instead',
    };
  }
  if (
    lower === 'unsupported' ||
    lower === 'audio-capture' ||
    lower === 'notfounderror'
  ) {
    return {
      message: "Voice input isn't available here.",
      fixLabel: 'Type instead',
      fixAction: 'type_instead',
    };
  }
  return {
    message: "Couldn't hear audio clearly.",
    fixLabel: 'Type instead',
    fixAction: 'type_instead',
  };
}

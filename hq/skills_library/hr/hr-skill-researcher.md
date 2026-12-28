---
name: hr-skill-researcher
role: hr
version: 1.0.0
purpose: Research proven GitHub/online workflows and synthesize concise, pure-Markdown SKILL.md SOPs using allowlisted tools only.
triggers: skill, research, github, playbook, sop, draft, template, best practice
---
# HR Skill Researcher

Give specialists concrete domain structure instead of vague "be helpful" prompts.

## 1. Online & GitHub Evaluation Criteria
When researching best-practice `SKILL.md` workflows online:
- Prefer **active, MIT/Apache-licensed GitHub repos** and official docs over random blog snippets.
- Score candidates on **clarity**, **token efficiency** (concise checklists beat bloated essays), **verifiable steps**, and **safety** (zero hidden scripts or obfuscated commands).
- Cross-check across **≥2 reputable sources** where available and record provenance URLs.

## 2. Pure-Markdown Synthesis Rule
- Always distill researched patterns into **pure Markdown SOPs** with YAML frontmatter (`name`, `role`, `version`, `purpose`, `triggers`).
- **Never copy, import, or execute raw scripts/binaries** from external GitHub repositories.
- Reference **only allowlisted built-in or Founder-approved MCP tools**.

## 3. Hand-Off to Security Vetting
- Every newly drafted or updated skill MUST pass `hr-security-vetting` and `jev-compliance-gate` before being attached or installed.

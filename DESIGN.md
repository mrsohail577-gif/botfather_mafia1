# Botfather Mafia — Architectural Design System (`DESIGN.md`)

A calm, high-precision operating studio for a private single-owner AI company. Grounded in `impeccable` craft principles and `ui-ux-pro-max` usability rules: **open canvas, crisp hierarchy, zero nested boxes, real telemetry typography**.

---

## 1. Visual Philosophy — Proximity & Tone Over Lines

1. **Zero robotic divider lines.** Never slice a single page into stacked bands with horizontal `border-top` / `border-bottom` lines between header, telemetry, prompts, room rows, or dossier sections. Separate groups through **generous whitespace rhythm (`24–36px`)** and **whisper-soft tonal shifts** (`--canvas` vs `--surface` / `--surface-soft`).
2. **Seamless floating navigation.** Top navigation (`Command · Missions · Brain · Vault`) floats smoothly over the canvas with soft hover/active washes (`border-radius: 999px`) — no hard bottom rules cutting the header off from the page.
3. **Soft elevated HQ room islands.** On the HQ Floorplan, rooms float as borderless rounded islands (`--surface` + soft ambient shadow on `--canvas-soft`), and employee rows sit cleanly inside with generous spacing and subtle hover washes — zero internal divider lines.
4. **Non-color state cues.** Green (`#10B981`) and Crimson (`#E11D48`) are never encoded by color alone: forward/pass lanes use **solid** strokes + `OK` / `PASS` labels; revision/breach/approval lanes use **dashed** strokes + `REV` / `ALERT` / `HOLD` labels.
5. **Single spacing rhythm.** Stick to `4 / 8 / 12 / 16 / 24 / 36px` spacing increments. Tight inside related groups, generous between distinct sections.

---

## 2. Typography

| Role | Family | Weights | Usage & Rules |
|---|---|---|---|
| **Display** | `Outfit` | `600, 700, 800` | Headings, brand title, room zone titles (`-0.025em` to `-0.035em` tracking, balanced wrapping). |
| **Body** | `Inter` | `400, 500, 600, 700` | UI labels, chat prose, dossier mandates, controls (`65–75ch` max measure for long text). |
| **Telemetry / Code** | `JetBrains Mono` | `400, 500, 600` | Strictly for real measurements, USD spend, callsigns (`CEO`, `HR-01`, `Eng-01`, `Jev-01`), packet counts, code, and JSON args. Always `font-variant-numeric: tabular-nums`. |

Fallback stack ensures graceful legibility if external Google Fonts are blocked offline.

---

## 3. Adaptive Light & Dark Color Tokens (WCAG AA ≥ 4.5:1)

### Light — Warm Architectural Alabaster
- `--canvas`: `#FAFAF8`
- `--canvas-soft`: `#F3F2EE`
- `--surface`: `#FFFFFF`
- `--surface-elevated`: `#FFFFFF`
- `--surface-subtle`: `#F2F1ED`
- `--ink-strong`: `#0C0C0E`
- `--ink`: `#1C1C1F`
- `--ink-muted`: `#555450` (contrast ≥ 7:1 on `#FAFAF8`)
- `--ink-soft`: `#706E69` (contrast ≥ 4.7:1 on `#FAFAF8`)
- `--hairline`: `rgba(12, 12, 14, 0.08)`
- `--hairline-strong`: `rgba(12, 12, 14, 0.16)`

### Dark — Pure Obsidian Charcoal
- `--canvas`: `#09090B`
- `--canvas-soft`: `#0D0D10`
- `--surface`: `#111114`
- `--surface-elevated`: `#17171B`
- `--surface-subtle`: `#1A1A1F`
- `--ink-strong`: `#F7F7F5`
- `--ink`: `#E8E8E4`
- `--ink-muted`: `#A6A5A0` (contrast ≥ 7.5:1 on `#09090B`)
- `--ink-soft`: `#878680` (contrast ≥ 5.2:1 on `#09090B`)
- `--hairline`: `rgba(247, 247, 245, 0.09)`
- `--hairline-strong`: `rgba(247, 247, 245, 0.18)`

### Shared Semantic Accents
- **Primary Action (`--amber`):** `#D97706` (hover `#B45309`, bright `#F59E0B`)
- **Forward / Pass (`--sage`):** `#10B981` (deep `#059669`, bright `#34D399`)
- **Alert / Revision / Breach:** `#E11D48` (always paired with dashed border/stroke + label)
- **Structural Neutral (`--walnut`):** `#5A3E2B` (retained as alias for legacy surfaces)

---

## 4. Motion, Accessibility & Responsive Targets

- **GPU-only motion:** Highway packet dots animate exclusively via `offset-path` / `offset-distance` and `opacity`.
- **Reduced motion:** `@media (prefers-reduced-motion: reduce)` freezes packet dots and collapses transitions immediately.
- **Keyboard focus:** Clear `:focus-visible` `2px solid var(--amber)` ring with `2px` offset.
- **Mobile ergonomics (`≤ 980px`):** All interactive compact buttons (`.cc-action-compact`, `.cc-employee-desk`, `.cc-callsign-chip`) enforce `min-height: 44px` and zero horizontal page overflow down to `390×844`.
- **Browser surfaces:** Text selection, carets, and subtle scrollbars inherit `--amber` / `--hairline-strong` instead of unstyled browser defaults.

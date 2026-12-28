# Botfather Mafia — Architectural Design System (`DESIGN.md`)

A calm, high-precision operating studio for a private single-owner AI company. Grounded in `impeccable` craft principles and `ui-ux-pro-max` usability rules: **open canvas, crisp hierarchy, zero nested boxes, real telemetry typography**.

---

## 1. Visual Philosophy & Anti-Boxy Rules

1. **No nested cards inside cards.** Every view sits directly on `--canvas` or a single subtle surface (`--surface`). Group related elements through **proximity** and **`1px solid var(--hairline)` dividers**, never by wrapping items inside extra bordered rectangles.
2. **Underline navigation over pill-in-pill chrome.** Top-level navigation (`Command · Missions · Brain · Vault`) and dossier tabs (`Overview | SKILL.md | Lessons`) use borderless typographic items with a crisp `2px` `--amber` underline on the active item.
3. **Open architectural floor zones.** On the HQ Floorplan, rooms are drafting-table zones demarcated by a `2px` top structural rule and soft translucent surface wash — employee stations inside them are hairline-divided rows, not nested mini-boxes.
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

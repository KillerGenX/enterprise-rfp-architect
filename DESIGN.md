# DESIGN.md — RFP Architect (Warm Boutique Executive 2026)

## Direction
- **Product:** Enterprise RFP/KAK/TOR solutioning, commercial deal desk, compliance audit, and executive pitch workspace for enterprise solution architects.
- **Character:** Editorial, calm, exact, architectural. Zero AI-template noise.
- **World:** Warm archival ivory paper (`#FAF9F6`), recessed stone chrome (`#F5F3EE`), crisp pure white cards (`#FFFFFF`), refined charcoal primary actions (`#18181B`), and restrained deep emerald (`#059669`) strictly for live states, healthy margins, and active selection. Dark mode shifts smoothly to warm obsidian espresso (`#0F0F0E`).
- **Moments:**
  1. Living 5-node multi-agent execution schematic with animated light pulse and curved SVG autonomous revision loop arc (`Readiness < 78`).
  2. Live 60fps Deal Desk instruments: Contract Value Waterfall chart and calibrated Margin Guardrail ruler with spring-driven needle.
  3. Portfolio Readiness × Deal Value Quadrant Scatter Matrix (`Readiness = 78` crosshair).
  4. Compliance Micro-Heatmap strip (`Mandatory Gugur × Category`) paired with a frosted right-hand Evidence Inspector Drawer.
  5. Boardroom 16:9 Pitch Studio Theater with `Client Pitch` privacy curtain and `Ctrl+K` Command Palette.
- **Signature:** Crisp hairline geometry (`1px` ink at `8%` opacity), `tabular-nums` alignment on all financial figures, and shared-layout spring pill indicators.

## Color Tokens

### Light Mode (Default)
| Token | Value | Role |
|---|---|---|
| `--bg-app` | `#FAF9F6` | Main canvas (warm archival ivory) |
| `--bg-sidebar` | `#F5F3EE` | Navigation rail & recessed chrome |
| `--bg-surface` | `#FFFFFF` | Elevated paper surfaces & tables |
| `--bg-subtle` | `#F2EFE9` | Tracks, pills, inactive segments |
| `--border-hairline` | `rgba(24, 24, 27, 0.08)` | Quiet structural borders |
| `--border-strong` | `rgba(24, 24, 27, 0.16)` | Interactive & focused borders |
| `--text-primary` | `#18181B` | Primary headings & figures |
| `--text-secondary` | `#52525B` | Body copy & secondary controls |
| `--text-muted` | `#71717A` | Captions, hints, meta labels |
| `--cta-bg` / `--cta-fg` | `#18181B` / `#FAF9F6` | Primary charcoal CTA button |
| `--accent` | `#059669` | Selection, live dot, healthy signal |
| `--accent-strong` | `#047857` | High-contrast accent ink on light |
| `--accent-soft` | `rgba(5, 150, 105, 0.09)` | Subtle selected tint |
| `--accent-border` | `rgba(5, 150, 105, 0.24)` | Active subtle ring |

### Dark Mode (`.dark`)
| Token | Value | Role |
|---|---|---|
| `--bg-app` | `#0F0F0E` | Warm obsidian espresso canvas |
| `--bg-sidebar` | `#141312` | Recessed sidebar |
| `--bg-surface` | `#191816` | Primary elevated card |
| `--bg-subtle` | `#23211E` | Recessed pill & track |
| `--border-hairline` | `rgba(250, 250, 249, 0.09)` | Subtle hairline dividers |
| `--border-strong` | `rgba(250, 250, 249, 0.18)` | Hover/focus hairlines |
| `--text-primary` | `#FAFAF9` | Primary headings & figures |
| `--text-secondary` | `#A8A29E` | Secondary body copy |
| `--text-muted` | `#78716C` | Captions & metadata |
| `--cta-bg` / `--cta-fg` | `#FAFAF9` / `#0F0F0E` | High-contrast inverted primary CTA |
| `--accent` | `#34D399` | Live state & healthy margin signal |
| `--accent-strong` | `#10B981` | Strong accent stroke/fill |

### Semantic Status
- Healthy / Comply / Strong Bid: `--status-ok` (`#047857` light / `#34D399` dark)
- Tight / Partial / Conditional: `--status-warn` (`#B45309` light / `#FBBF24` dark)
- Blocker / Gap / High Risk: `--status-danger` (`#BE123C` light / `#FB7185` dark)
- Info / Neutral / Handoff: `--status-info` (`#1D4ED8` light / `#60A5FA` dark)

## Typography & Hierarchy
- Primary UI: clean humanist system sans (`-apple-system, BlinkMacSystemFont, "Segoe UI", "Inter", Roboto, sans-serif`). Zero `next/font/google` dependency for safe static export.
- Numeric & ID/code values: monospace (`ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`) with `font-variant-numeric: tabular-nums`.
- Sentence case everywhere — zero uppercase tracked eyebrows/kickers.
- Weights `400`, `500`, `600` (avoid `800–900` shouting headers).

## Motion Choreography (Framer Motion)
- Spring physics: `{ type: "spring", stiffness: 400, damping: 34 }` for sliding pills (`layoutId`), drawers, and ruler needles.
- Optical focus-pull: `opacity 0→1`, `y 6→0`, `blur 4px→0` in `220ms` (`[0.22, 1, 0.36, 1]`).
- Animated numeric rollers for live TCO, margin, and readiness metrics.
- Respects `prefers-reduced-motion: reduce`.

## Hard Guardrails
- No purple/blue/neon gradients or colored glow halos.
- No emojis in UI chrome — use `lucide-react` single-stroke icons (`1.5px–1.75px`).
- No side-colored thick bars on rounded cards.
- No nested bordered cards inside bordered cards; use hairline dividers, soft tints, and slide-over drawers.
- Zero backend changes required.

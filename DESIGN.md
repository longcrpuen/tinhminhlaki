---
name: TinhMinhLaKey Design System
description: 100% Offline-First PWA Study App (Wave 2q) — 4-Theme Frosted Liquid Glass & ASCII 3D Terminal Matrix Design System
colors:
  violet-base: "#0d0a18"
  violet-surface-card: "rgba(22, 17, 38, 0.62)"
  violet-surface-elevated: "rgba(32, 25, 54, 0.78)"
  violet-surface-dropdown: "#18132c"
  violet-flashcard-solid: "#1a142c"
  violet-text-primary: "#f5f3ff"
  violet-text-secondary: "#cdc4e6"
  violet-text-muted: "#9a8fb8"
  violet-accent: "#c084fc"
  violet-accent-light: "#d8b4fe"
  violet-accent-secondary: "#f472b6"
  violet-on-accent: "#0d0b14"
  violet-glass-border: "rgba(216, 180, 254, 0.20)"
  mono-base: "#050505"
  mono-surface-card: "rgba(16, 16, 16, 0.56)"
  mono-surface-elevated: "rgba(24, 24, 24, 0.78)"
  mono-flashcard-solid: "#141418"
  mono-text-primary: "#ffffff"
  mono-text-secondary: "#b3b3b3"
  mono-text-muted: "#737373"
  mono-accent: "#ffffff"
  mono-accent-secondary: "#d4d4d4"
  mono-on-accent: "#09090b"
  mono-glass-border: "rgba(255, 255, 255, 0.16)"
  orange-base: "#f8f4ef"
  orange-surface-card: "rgba(255, 255, 255, 0.62)"
  orange-surface-elevated: "rgba(255, 250, 245, 0.82)"
  orange-flashcard-solid: "#fffcf8"
  orange-text-primary: "#1c1410"
  orange-text-secondary: "#524339"
  orange-text-muted: "#7c6a5e"
  orange-accent: "#c2410c"
  orange-accent-strong: "#9a3412"
  orange-accent-neon: "#ff6b2b"
  orange-on-accent: "#ffffff"
  orange-glass-border: "rgba(255, 255, 255, 0.82)"
  ascii-base: "#000000"
  ascii-surface-card: "rgba(22, 24, 30, 0.44)"
  ascii-surface-elevated: "rgba(26, 29, 36, 0.66)"
  ascii-flashcard-solid: "#111318"
  ascii-text-primary: "#f8fafc"
  ascii-text-secondary: "#cbd5e1"
  ascii-text-muted: "#94a3b8"
  ascii-accent: "#34d399"
  ascii-accent-primary: "#10b981"
  ascii-accent-secondary: "#fbbf24"
  ascii-on-accent: "#04130d"
  ascii-glass-border: "rgba(255, 255, 255, 0.16)"
  status-success: "#10b981"
  status-success-dark: "#059669"
  status-danger: "#f43f5e"
  status-danger-light: "#dc2626"
  status-warning: "#f59e0b"
  status-info: "#38bdf8"
typography:
  display:
    fontFamily: "'Montserrat', 'Be Vietnam Pro', 'Arial Black', sans-serif"
    fontSize: "clamp(1.85rem, 3.5vw + 1rem, 2.75rem)"
    fontWeight: 900
    lineHeight: 1.15
    letterSpacing: "-0.035em"
  quote-serif:
    fontFamily: "'Newsreader', 'PT Serif', Georgia, serif"
    fontSize: "clamp(1.85rem, 3.5vw + 1rem, 2.75rem)"
    fontWeight: 600
    lineHeight: 1.15
    letterSpacing: "-0.025em"
  quote-accent:
    fontFamily: "'Playfair Display', 'Newsreader', 'Instrument Serif', Georgia, serif"
    fontSize: "clamp(1.85rem, 3.5vw + 1rem, 2.75rem)"
    fontWeight: 400
    lineHeight: 1.15
    letterSpacing: "-0.01em"
  headline:
    fontFamily: "'Plus Jakarta Sans', 'Be Vietnam Pro', 'Inter', system-ui, sans-serif"
    fontSize: "clamp(1.4rem, 2.2vw + 0.8rem, 2rem)"
    fontWeight: 800
    lineHeight: 1.2
    letterSpacing: "-0.025em"
  title:
    fontFamily: "'Plus Jakarta Sans', 'Be Vietnam Pro', 'Inter', system-ui, sans-serif"
    fontSize: "clamp(1.15rem, 1.5vw + 0.7rem, 1.5rem)"
    fontWeight: 700
    lineHeight: 1.35
    letterSpacing: "-0.02em"
  body:
    fontFamily: "'Plus Jakarta Sans', 'Be Vietnam Pro', 'Inter', system-ui, sans-serif"
    fontSize: "clamp(0.92rem, 0.4vw + 0.8rem, 1rem)"
    fontWeight: 500
    lineHeight: 1.55
    letterSpacing: "-0.025em"
  label:
    fontFamily: "'Plus Jakarta Sans', 'Be Vietnam Pro', 'Inter', system-ui, sans-serif"
    fontSize: "clamp(0.72rem, 0.15vw + 0.68rem, 0.78rem)"
    fontWeight: 600
    lineHeight: 1.25
    letterSpacing: "0.04em"
  mono:
    fontFamily: "'JetBrains Mono', 'Fira Code', 'Courier New', monospace"
    fontSize: "0.85rem"
    fontWeight: 500
    lineHeight: 1.5
    letterSpacing: "0em"
rounded:
  xs: "6px"
  sm: "10px"
  md: "14px"
  lg: "20px"
  card-sm: "18px"
  card: "24px"
  card-lg: "28px"
  modal: "32px"
  full: "9999px"
spacing:
  1: "4px"
  2: "8px"
  3: "12px"
  4: "16px"
  5: "20px"
  6: "24px"
  8: "32px"
  10: "40px"
  12: "48px"
components:
  button-primary:
    backgroundColor: "{colors.violet-accent}"
    textColor: "{colors.violet-on-accent}"
    typography: "{typography.body}"
    rounded: "{rounded.full}"
    padding: "10px 22px"
    height: "44px"
  button-primary-hover:
    backgroundColor: "{colors.violet-accent-secondary}"
    textColor: "{colors.violet-on-accent}"
    rounded: "{rounded.full}"
  button-secondary:
    backgroundColor: "rgba(255, 255, 255, 0.08)"
    textColor: "{colors.violet-text-primary}"
    typography: "{typography.body}"
    rounded: "{rounded.full}"
    padding: "10px 22px"
    height: "44px"
  button-danger:
    backgroundColor: "rgba(244, 63, 94, 0.18)"
    textColor: "{colors.status-danger}"
    rounded: "{rounded.full}"
    padding: "10px 22px"
    height: "44px"
  button-icon:
    backgroundColor: "{colors.violet-surface-card}"
    textColor: "{colors.violet-text-secondary}"
    rounded: "{rounded.full}"
    width: "44px"
    height: "44px"
  card-frosted:
    backgroundColor: "{colors.violet-surface-card}"
    textColor: "{colors.violet-text-primary}"
    rounded: "{rounded.card}"
    padding: "24px"
  card-stat:
    backgroundColor: "rgba(255, 255, 255, 0.05)"
    textColor: "{colors.violet-text-primary}"
    rounded: "4px"
    padding: "16px"
  input-field:
    backgroundColor: "rgba(18, 14, 34, 0.88)"
    textColor: "{colors.violet-text-primary}"
    typography: "{typography.body}"
    rounded: "16px"
    padding: "12px 16px"
  dropdown-trigger:
    backgroundColor: "rgba(24, 19, 40, 0.95)"
    textColor: "{colors.violet-text-primary}"
    rounded: "{rounded.md}"
    padding: "10px 14px"
    height: "44px"
  dropdown-menu:
    backgroundColor: "rgba(20, 16, 34, 0.96)"
    textColor: "{colors.violet-text-primary}"
    rounded: "{rounded.md}"
    padding: "6px"
  modal-box:
    backgroundColor: "rgba(44, 30, 74, 0.56)"
    textColor: "{colors.violet-text-primary}"
    rounded: "{rounded.modal}"
    padding: "24px"
  sidebar-nav:
    backgroundColor: "rgba(18, 14, 32, 0.48)"
    textColor: "{colors.violet-text-secondary}"
    width: "280px"
    padding: "24px 16px"
  topbar-hud:
    backgroundColor: "rgba(24, 19, 40, 0.65)"
    textColor: "{colors.violet-text-primary}"
    rounded: "{rounded.full}"
    height: "40px"
    padding: "4px"
  mobile-bottom-nav:
    backgroundColor: "rgba(22, 18, 38, 0.78)"
    textColor: "{colors.violet-text-secondary}"
    rounded: "{rounded.full}"
    height: "68px"
  subject-pill:
    backgroundColor: "rgba(192, 132, 252, 0.16)"
    textColor: "#e9d5ff"
    typography: "{typography.label}"
    rounded: "{rounded.full}"
    padding: "6px 14px"
  subject-pill-active:
    backgroundColor: "{colors.violet-accent}"
    textColor: "{colors.violet-on-accent}"
    rounded: "{rounded.full}"
  quiz-option:
    backgroundColor: "rgba(28, 22, 48, 0.72)"
    textColor: "{colors.violet-text-primary}"
    rounded: "{rounded.md}"
    padding: "14px 18px"
  flashcard-face:
    backgroundColor: "{colors.violet-flashcard-solid}"
    textColor: "{colors.violet-text-primary}"
    rounded: "{rounded.card}"
    padding: "24px 32px"
  toast-pill:
    backgroundColor: "rgba(26, 20, 44, 0.82)"
    textColor: "{colors.violet-text-primary}"
    rounded: "{rounded.full}"
    padding: "10px 18px"
---

# Design System: TinhMinhLaKey (Wave 2q)

<!-- impeccable:design-map -->
Name: TinhMinhLaKey Design System
Colors: primary: violet-accent #c084fc; secondary: violet-accent-secondary #f472b6; neutral: mono-accent #ffffff; primary: orange-accent #c2410c; primary: ascii-accent #34d399 (+1 more in the sidecar)
Fonts: Montserrat (display); Newsreader (quote-serif); Playfair Display (quote-accent); Plus Jakarta Sans (headline, title, body, label); JetBrains Mono (mono)
Spacing: 1 4px, 2 8px, 3 12px, 4 16px, 5 20px, 6 24px, 8 32px, 10 40px, 12 48px
Radius: xs 6px, sm 10px, md 14px, lg 20px, card-sm 18px, card 24px, card-lg 28px, modal 32px, full 9999px
North Star: "The Refracted Study Sanctuary"
Rules:
- The Zero-Purple Leakage Rule. `monochrome`, `white-orange`, and `ascii` themes must never inherit purple glows, purple borders, or purple tints from default `:root` rules; every component token must be overridden per theme.
- The Solid Flashcard Rule. Interactive 3D flashcard faces always use opaque `--flashcard-solid-bg` with `backdrop-filter: none` so text legibility and 3D flip frame rates remain locked regardless of background image or ASCII canvas movement.
- The Mobile Anti-Zoom Rule. On mobile viewports (`<= 840px` or landscape `<= 960x600`), all text/number inputs and textareas lock to `font-size: 16px` to prevent iOS Safari automatic viewport zoom.
- The Compositor-First Motion Rule. Interactive micro-transitions target `transform` and `opacity`; `backdrop-filter` is strictly forbidden on 3D-flipped `.flashcard-face` elements and paused during background tab hide (`body.tab-hidden`).
Elevation:
- Card Rest (--lg-card-rest-shadow): Subtle top-left specular inset + ambient drop shadow (0 14px 34px -8px rgba(0,0,0,0.55..0.75)).
- (+3 more)
Don't:
- Don't leak purple accents or shadows into `monochrome`, `white-orange`, or `ascii` themes.
- Don't apply `font-family: var(--font-mono)` to general form inputs or quiz textareas.
- Don't use `justify-content: center` on horizontally scrollable filter strips (causes left-edge item clipping on mobile).
- Don't modify `quotes.js` or break IndexedDB `TinhMinhLaKeyDB` schema compatibility (preserves data compatibility via one-time auto-migration from legacy `MindSparksQuizDB`).
- Don't animate `box-shadow`, `filter`, or `backdrop-filter` continuously on scroll-heavy card grids.
Map: css/theme.css
Map: css/style.css
Map: lib/katex/katex.min.css
Map: quotes.js
Full: .impeccable/design-full.md (read a section when you need its detail)

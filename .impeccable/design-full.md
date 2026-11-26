---
name: TinhMinhLaKey Design System
description: 100% Offline-First PWA Study App (Wave 2q) — 4-Theme Frosted Liquid Glass & ASCII 3D Terminal Matrix Design System
colors:
  # Default Theme 1: Violet-Rose (Cosmic Amethyst)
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
  # Theme 2: Monochrome (Pure Noir B&W)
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
  # Theme 3: White-Orange (Warm Milky Liquid Glass)
  orange-base: "#f8f4ef"
  orange-surface-card: "rgba(255, 255, 255, 0.62)"
  orange-surface-elevated: "rgba(255, 250, 245, 0.82)"
  orange-flashcard-solid: "#fffcf8"
  orange-text-primary: "#1c1410"
  orange-text-secondary: "#524339"
  orange-text-muted: "#7c6a5e"
  orange-accent: "#ea580c"
  orange-accent-strong: "#c2410c"
  orange-accent-neon: "#ff6b2b"
  orange-on-accent: "#ffffff"
  orange-glass-border: "rgba(255, 255, 255, 0.82)"
  # Theme 4: ASCII 3D Terminal Matrix (Smoked Dark Glass + Emerald/Starlight)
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
  # Semantic Status Tokens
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

## Overview

**Creative North Star: "The Refracted Study Sanctuary"**

**TinhMinhLaKey** is a 100% offline-first PWA for personal spaced-repetition (SM-2) study, LaTeX math drills, and timed exam simulation. By Wave 2q, its interface has evolved into a four-theme **Frosted Milky Liquid Glass & 3D ASCII Matrix** architecture driven by centralized CSS custom properties in `css/theme.css` and component layouts in `css/style.css`. Surfaces combine deep translucent diffusion, 135-degree directional specular bevels, and crisp high-density study typography so learners can move effortlessly between an atmospheric Dashboard, structured Decks/Question Bank tables, AI/LMS importers, and distraction-free 144Hz Study/Exam/Flashcard sessions.

Each of the four themes transforms the visual atmosphere while preserving identical spatial geometry and interaction ergonomics across Desktop (`>= 841px`), Mobile Portrait (`320px–840px`), and Mobile Landscape (`<= 960x600`).

**Key Characteristics:**
- Four selectable visual worlds: **Violet-Rose** (Cosmic Amethyst), **Monochrome** (Pure Noir B&W), **White-Orange** (Warm Milky Liquid Glass), and **ASCII 3D Terminal Matrix** (Smoked Dark Glass over a 30 FPS 3D procedural ASCII canvas with Christmas Tree, Gargantua Black Hole, and Cat Knight scenes).
- 135-degree directional specular bevels (`border-top`/`border-left` illuminated, `border-right`/`border-bottom` recessed) replacing flat 2D outlines.
- Strictly zero `backdrop-filter` on `.flashcard-face` to guarantee smooth 3D card flips on 120–144Hz displays and low-end mobile GPUs.
- Universal monochrome SVG iconography (2px stroke, `currentColor`) across navigation, toolbars, subject pills, and study actions.
- Full Mobile Portrait & Landscape ergonomics (Wave 2q): `safe center` landscape left dock, iOS 16px anti-zoom inputs, `touch-action: manipulation`, and collision-free `align-right` dropdown positioning.

## Colors

All four themes share one semantic token contract defined in `css/theme.css` (`--bg-base`, `--surface-card`, `--text-primary/secondary/muted`, `--accent`, `--btn-primary-*`, `--lg-card-*`, `--popup-glass-*`, `--sidebar-glass-*`, `--energy-*`, `--ascii-*`).

### Four-Theme Matrix

| Theme ID | Display Label | Base Canvas | Primary Accent | Secondary Accent | Glass Surface Character | Default Backdrop |
|---|---|---|---|---|---|---|
| `violet-rose` (default; legacy `purple-pink`/`dark`) | Tím Hồng (Cosmic Amethyst) | Deep Cosmic Plum (`#0d0a18`) | Luminous Lavender (`#c084fc` / `#d8b4fe`) | Rose Pink (`#f472b6`) | Smoked violet frosted glass (`rgba(22,17,38,0.62)`) | `./backgrounds/bg-2.webp` |
| `monochrome` | Trắng Đen (Pure Noir B&W) | Obsidian Black (`#050505`) | Pure White (`#ffffff`) | Silver Ash (`#d4d4d4`) | Neutral graphite glass (`rgba(16,16,16,0.56)`), 0% purple | `./backgrounds/bg-noir-mono.webp` |
| `white-orange` | Trắng Cam (Warm Liquid Glass) | Warm Parchment (`#f8f4ef`) | Terracotta Orange (`#ea580c` / `#ff6b2b`) | Deep Burnt Orange (`#c2410c`) | Milky warm cream glass (`rgba(255,255,255,0.62)`), espresso ink (`#1c1410`) | `./backgrounds/bg-white-orange.webp` |
| `ascii` | ASCII 3D Terminal Matrix | Pure Void Black (`#000000`) | Emerald Matrix (`#34d399` / `#10b981`) | Starlight Gold (`#fbbf24`) | Neutral smoked slate glass (`rgba(22,24,30,0.44)`), 0% purple | Procedural 3D `<canvas id="ascii-bg-canvas">` (Tree / Gargantua / Cat Knight) |

### Primary
- **Luminous Lavender / Terracotta / Pure White / Emerald Matrix**: Drives primary CTA buttons (`--btn-primary-bg`), active sidebar/bottom-nav pills, active subject filter chips, progress fills, and focus rings.

### Secondary
- **Rose Pink / Silver Ash / Burnt Orange / Starlight Gold**: Used for hero quote emphasis (`.hero-title-accent`), streak highlights (`--streak-color`), quiz option letter prefixes (`--option-letter`), and secondary resonance wave harmonics.

### Neutral
- **Surface & Text Hierarchy**: Each theme defines 3 text tiers (`--text-primary`, `--text-secondary`, `--text-muted`) and layered translucent surfaces (`--surface-card`, `--surface-elevated`, `--surface-hud`, `--surface-dropdown-menu`) plus opaque solid backs for 3D flashcards (`--flashcard-solid-bg`).

### Semantic Status
- **Success**: Emerald (`#10b981` dark themes, `#059669` light theme) for correct quiz options, mastered SM-2 cards, and flashcard answers.
- **Danger**: Rose Red (`#f43f5e` dark themes, `#dc2626` light theme) for incorrect options, exam countdown warning chip, and destructive actions.
- **Warning / Info**: Amber (`#f59e0b` / `#d97706`) for bookmarks, flags, and learning stage; Sky Blue (`#38bdf8` / `#0284c7`) for informational states.

### Named Rules
**The Zero-Purple Leakage Rule.** `monochrome`, `white-orange`, and `ascii` themes must never inherit purple glows, purple borders, or purple tints from default `:root` rules; every component token must be overridden per theme.
**The Solid Flashcard Rule.** Interactive 3D flashcard faces always use opaque `--flashcard-solid-bg` with `backdrop-filter: none` so text legibility and 3D flip frame rates remain locked regardless of background image or ASCII canvas movement.

## Typography

**Display Font:** `Montserrat` (fallback: `'Be Vietnam Pro'`, `'Arial Black'`, sans-serif) for dark/ASCII monumental hero quotes.
**Editorial Light Quote Font:** `Plus Jakarta Sans` (weight 800, upright) paired with `Playfair Display` / `Newsreader` italic (`#ea580c`) for accented quote words in `white-orange`.
**Body & UI Font:** `Plus Jakarta Sans` (fallback: `'Be Vietnam Pro'`, `'Inter'`, system-ui, sans-serif) unified across all views, forms, textareas, and labels.
**Technical / Mono Font:** `JetBrains Mono` (fallback: `'Fira Code'`, `'Courier New'`, monospace) reserved for code snippets and LMS format previews; never applied to general quiz inputs or textareas.
**Math Rendering:** Local offline `KaTeX` (`lib/katex/katex.min.css`), scaled to `1.26em` inside quiz and flashcard explanation boxes.

**Character:** Crisp Vietnamese-friendly geometric sans-serif for rapid scanning in study tables and quiz options, contrasted with expressive display/serif hero quotes on the Dashboard.

### Hierarchy
- **Display** (900, `clamp(1.85rem, 3.5vw + 1rem, 2.75rem)`, line-height 1.15, tracking -0.035em): Dashboard hero quote headline (`#hero-title`).
- **Headline** (800, `clamp(1.4rem, 2.2vw + 0.8rem, 2rem)`, line-height 1.2): View titles (`.section-title`).
- **Title** (700, `clamp(1.15rem, 1.5vw + 0.7rem, 1.5rem)`, line-height 1.35): Card headers, modal titles, quiz questions.
- **Body** (500, `clamp(0.92rem, 0.4vw + 0.8rem, 1rem)`, line-height 1.55): Quiz options, explanations (`1.06rem–1.08rem`, line-height `1.7–1.72`), descriptions.
- **Label** (600, `clamp(0.72rem, 0.15vw + 0.68rem, 0.78rem)`, tracking +0.04em to +0.08em): Badges, uppercase metric labels, table headers.

### Named Rules
**The Mobile Anti-Zoom Rule.** On mobile viewports (`<= 840px` or landscape `<= 960x600`), all text/number inputs and textareas lock to `font-size: 16px` to prevent iOS Safari automatic viewport zoom.

## Layout

- **App Shell**: Fixed left sidebar (`--sidebar-width: 280px`, collapsible to `68px`) on Desktop (`>= 841px`), transitioning to a floating bottom capsule navigation bar (`#mobile-bottom-nav`, 5 primary tabs) in Mobile Portrait (`<= 840px`) and a vertical left dock (`100dvh`, `safe center` alignment with brand avatar) in Mobile Landscape (`max-height: 550px` or `max-width: 960px` & `max-height: 600px`).
- **Content Containers**: Centered max-width columns (`1380px` global shell; `920px` Question Bank; `860px` LMS Import; `800px` Stats; `780px` AI Import & Settings; `820px–860px` Study/Flashcard).
- **Spacing Rhythm**: 4px base grid (`--space-1: 4px` through `--space-12: 48px`); deck grid uses `--deck-card-min-width: 340px`, `--deck-card-padding: 24px`, `--deck-card-gap: 20px`.
- **Responsive Breakpoints**: `1024px` (tablet), `840px` (sidebar → mobile nav), `768px` (energy chamber compaction), `640px` (1-column modal grids, wrapped deck headers, 2-row quiz header bar), `480px` (2x2 theme/ASCII grids), `360px` (Mobile S centered HUD capsule).
- **Z-Index Layers**: Background/ASCII canvas (`0`), app shell (`1`), topbar (`90`), sidebar (`100`), dropdown card (`500`), open dropdown menu (`9999–10000`), modal overlay (`11000`), toast container (`12000`).

## Elevation & Depth

Depth is expressed through **4-Layer Frosted Liquid Glass** paired with **135-degree directional light refraction** rather than flat elevation shadows alone:
1. **Deep Diffusion Blur**: `backdrop-filter: blur(16px..42px) saturate(160%..210%)` on structural glass containers (`.modal-box`, `.app-sidebar`, `.topbar-hud-capsule`, `.bottom-nav`, `.deck-card`, `.study-mode-card`).
2. **Translucent Body Volume**: Linear directional gradients (`145deg`–`160deg`) giving subtle top-left highlights and deeper bottom-right shading.
3. **Directional Specular Bevel**: Asymmetric borders (`border-top`/`border-left` bright white specular; `border-right`/`border-bottom` softer tinted edge) + layered `inset` highlights (`--lg-directional-bevel`).
4. **Backdrop Root Isolation**: `.modal-overlay` keeps `backdrop-filter: none`, zero `transform`, and zero `will-change: opacity` so `.modal-box` blurs the actual underlying page content cleanly.

### Shadow Vocabulary
- **Card Rest (`--lg-card-rest-shadow`)**: Subtle top-left specular inset + ambient drop shadow (`0 14px 34px -8px rgba(0,0,0,0.55..0.75)`).
- **Card Hover (`--lg-card-hover-shadow`)**: Card body clarifies (`alpha 0.03..0.20`, `blur(5px)`) while bevel specular intensifies and card lifts `translateY(-3px)`.
- **Modal Convex Volume (`--popup-glass-volume-shadow`)**: Deep ambient shadow (`0 32px 72px -12px`) with inner upper-edge Fresnel glow.
- **Focus Ring (`--focus-ring`)**: Double-ring offset (`0 0 0 2px var(--bg-base), 0 0 0 4px var(--accent)`).

### Named Rules
**The Compositor-First Motion Rule.** Interactive micro-transitions target `transform` and `opacity`; `backdrop-filter` is strictly forbidden on 3D-flipped `.flashcard-face` elements and paused during background tab hide (`body.tab-hidden`).

## Shapes

- **Pill Controls (`9999px`)**: All buttons (`.btn`), subject filter pills, badges, Topbar HUD capsule, Lofi player bar, toast notifications, and Mobile Portrait bottom navigation.
- **Architectural Cards (`22px–24px`)**: `.deck-card`, `.study-mode-card`, `.quiz-card`, `.hero-card` (`--radius-card: 24px`), nested inside `.subject-group` (`26px`).
- **Convex Modals (`28px–32px`)**: `.modal-box` uses generous outer curvature with `overflow: hidden` (relaxed to `overflow: visible` when a `.cyber-dropdown` opens inside).
- **Compact Inputs & Menus (`14px–16px`)**: Form inputs, textareas (`16px`), cyber dropdown triggers/menus (`14px`), and explanation boxes (`16px`).
- **Hero Metric Tiles (`4px`)**: The 4 Dashboard stat tiles inside the Hero stage intentionally adopt crisp architectural `4px` corners to contrast with the surrounding pill CTAs and curved cards.

## Components

### Buttons
- **Shape:** Full pill (`9999px`), minimum `44px` height on desktop/touch, `padding: 10px 22px`, font-weight `600–700`, press feedback `scale(0.96)`.
- **Primary (`.btn-primary`)**: Solid theme accent (`--btn-primary-bg`) with high-contrast foreground (`--btn-primary-text`) and soft accent shadow; hover shifts to `--btn-primary-hover` with `translateY(-1px)`.
- **Secondary (`.btn-secondary`)**: Translucent glass fill (`--btn-secondary-bg`) with 1px subtle border; hover brightens fill and border.
- **Danger (`.btn-danger`)**: Tinted crimson fill (`--danger-bg`) with crimson text/border; hover fills solid `--danger` with white text.
- **Icon / Utility (`.icon-btn`, `.btn-card-action`)**: Circular/rounded square controls (`32px–44px` desktop, `>= 40x40px` mobile Wave 2q); Bookmark (`#f59e0b`) and Flag (`#ef4444`) fill solid when active.

### Chips & Subject Pills
- **Style:** Pill (`999px`), tinted `--subject-pill-bg`, 1px `--subject-pill-border`, monochrome SVG subject icon + label.
- **States:** Active filter pills invert to solid `--subject-pill-active-bg` with `--subject-pill-active-text`. Horizontal filter bars always use `justify-content: flex-start` + `overflow-x: auto` to prevent left-edge clipping.

### Cards / Containers
- **Deck & Study Mode Cards (`.deck-card`, `.study-mode-card`)**: `24px` radius, `blur(20px) saturate(180%)` at rest, 135° directional borders; hover shifts to transparent crystal glass (`blur(5px)`) with lifted shadow.
- **Subject Groups (`.subject-group`)**: Subtle translucent outer wrapper (`26px` radius) with a frosted collapsible `.subject-group-header` (`18px` radius).
- **Quiz & Bank Cards (`.quiz-card`, `.bank-card-item`)**: Structured high-readability glass cards housing KaTeX questions, adaptive 2x2 / 1-column option grids, image upload/preview zones, and expanded explanation panels.

### Inputs & Cyber Dropdowns
- **Text Inputs & Textareas**: Unified Sans-serif (`Plus Jakarta Sans`), `16px` radius, high-contrast `--input-box-bg` + `1.5px` `--input-box-border`; focus adds `--accent` border and `3px` `--accent-soft` glow.
- **Cyber Dropdown (`.cyber-dropdown`)**: Custom button trigger + floating `.cyber-dropdown-menu` (`z-index: 10000`) syncing a hidden native `<select>` for compatibility, with keyboard arrow navigation (`ArrowUp`/`ArrowDown`/`Home`/`End`/`Escape`) and automatic `align-right` edge detection on narrow viewports.

### Navigation & Topbar HUD
- **Desktop Sidebar (`.app-sidebar`)**: Frosted vertical rail (`280px` expanded / `68px` collapsed) with brand mascot, 7 navigation views, and PWA install trigger.
- **Topbar HUD Capsule (`.topbar-hud-capsule`)**: Floating pill housing the 4-theme icon switcher (`violet-rose`, `monochrome`, `white-orange`, `ascii`), conditional ASCII scene selector popover (`#ascii-scene-popover`), and daily streak counter chip.
- **Mobile Navigation (`#mobile-bottom-nav`)**: Floating 5-tab capsule at bottom in Portrait; vertical `safe center` dock on left edge in Landscape with brand home button.

### Signature Components
- **3D Flashcard Stage (`.flashcard-stage`)**: Perspective 3D flip card with opaque `--flashcard-solid-bg` faces, two-phase card switch transition (`.switching-out` → `.switching-in-start`), auto-expanding back face for long KaTeX explanations, and 4-button SM-2 rating bar (`Chưa thuộc 1`, `Khó nhớ 2`, `Nhớ tốt 3`, `Rất dễ 4`).
- **Dual Exam Mode (`#view-exam`)**: Supports focused single-question pagination or full vertical LMS scroll mode with a sticky frosted `#exam-palette-bar` (1..N quick-jump buttons) and optional countdown timer.
- **Energy Resonance Wave Tuner & ASCII 3D Engine**: Interactive Settings wave chamber (`#theme-energy-chamber`) with 3 crystal phase gates (25% / 50% / 75%) mapping continuously across all 4 themes, paired with an inline ASCII scene bar (`Slideshow`, `Cây thông Noel`, `Hố đen Gargantua`, `Hiệp sĩ Mèo`) controlling the `DPR = 1`, `30 FPS` `#ascii-bg-canvas`.

## Do's and Don'ts

### Do:
- **Do** route all colors, glass fills, borders, and shadows through semantic CSS custom properties in `css/theme.css` across all 4 themes (`violet-rose`, `monochrome`, `white-orange`, `ascii`).
- **Do** keep `.flashcard-face` opaque (`backdrop-filter: none`) and reserve animations for `transform` and `opacity`.
- **Do** preserve `>= 40x40px` touch targets and `16px` input font sizes on mobile viewports (`<= 840px` and landscape `<= 960x600`).
- **Do** use monochrome inline SVGs (`stroke: currentColor`, `fill: none`) for navigation and toolbar controls.
- **Do** keep `.modal-overlay` free of `transform`, `will-change: opacity`, and `backdrop-filter` so `.modal-box` refracts the underlying UI cleanly.

### Don't:
- **Don't** leak purple accents or shadows into `monochrome`, `white-orange`, or `ascii` themes.
- **Don't** apply `font-family: var(--font-mono)` to general form inputs or quiz textareas.
- **Don't** use `justify-content: center` on horizontally scrollable filter strips (causes left-edge item clipping on mobile).
- **Don't** modify `quotes.js` or break IndexedDB `MindSparksQuizDB` schema compatibility.
- **Don't** animate `box-shadow`, `filter`, or `backdrop-filter` continuously on scroll-heavy card grids.

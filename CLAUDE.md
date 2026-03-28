# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

Inkstrude is a web-based vector-to-G-code converter for pen plotters. It converts SVG files and text input into G-code output, with a live visual preview of the toolpaths on a virtual bed. Entirely frontend — no server-side API routes.

## Commands

- `pnpm dev` — start dev server
- `pnpm build` — production build (TypeScript errors are ignored via `ignoreBuildErrors: true` in next.config.mjs)
- `pnpm lint` — run ESLint

## Tech Stack

- **Framework:** Next.js 16 (App Router) with React 19
- **Styling:** Tailwind CSS v4 via `@tailwindcss/postcss`
- **UI Components:** shadcn/ui (new-york style) with Radix UI primitives and Lucide icons
- **Font Handling:** opentype.js v1.3.4 (supports TTF/OTF/WOFF, **not** woff2)
- **Package Manager:** pnpm

## Architecture

The app is a single-page client-side tool (`app/page.tsx`) with two main components:

- **`GcodeSidebar`** — settings panel for input mode (SVG upload or text), G-code parameters, text settings, font loading, and hatch fill controls
- **`GcodeVisualizer`** — canvas-based preview showing toolpaths on the virtual printer bed with drag/zoom transform

### Core Pipeline (`lib/`)

1. **Input → VectorPaths:**
   - SVG files: `svg-parser.ts` handles all SVG path commands (M/L/H/V/C/S/Q/T/A/Z, relative variants), shape elements (rect/circle/ellipse/line/polyline/polygon), nested transforms, and arc-to-cubic-bezier conversion
   - Text: `google-font-loader.ts` loads fonts via opentype.js and converts text to vector outlines. Built-in fonts use hardcoded TTF URLs from fonts.gstatic.com. Custom fonts supported via URL or file upload.
2. **Hatch Fill:** `hatch-fill.ts` generates scan-line hatch fill for closed SVG paths (configurable spacing, angle, crosshatch). Uses even-odd fill rule.
3. **VectorPaths → G-code:** `gcode-generator.ts` converts paths to G-code with nearest-neighbor path optimization, bezier flattening, and Y-axis flip
4. **Types:** All shared types (`VectorPath`, `GcodeSettings`, `HatchSettings`, `FontState`, etc.) and defaults in `gcode-types.ts`

### Key Constraints

- opentype.js cannot parse woff2 — built-in fonts use direct TTF URLs, not Google Fonts CSS API
- Font loading is entirely client-side; no server proxy
- `suppressHydrationWarning` on `<html>` and `<body>` in layout.tsx to handle Radix UI SSR mismatches

### Path Aliases

`@/*` maps to the project root (configured in tsconfig.json).

### shadcn/ui

Components are in `components/ui/`. Add new ones with `npx shadcn@latest add <component>`. The `cn()` utility in `lib/utils.ts` merges Tailwind classes.

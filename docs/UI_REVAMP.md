# UI revamp

## Approved scope

Refresh the landing page, header, shared tool workspace, and privacy page presentation. Preserve tool behavior, backend contracts, analytics, and independent SQL and Hosted Mode release flags. This is a presentation milestone, not approval to begin infrastructure or authentication work.

## Design direction

Chromastone is an everyday backend workbench. Show the flagship inspection workflow before asking someone to open it. The hero contains selectable synthetic request samples, clearly marked as examples; it never creates endpoints or sends requests. Native buttons support keyboard operation and expose their selected state. Search filters the existing tool registry by name and description, including unreleased tools with their existing Coming Soon state.

The palette uses slate `#101116` for the page, raised slate `#181920` for panels, `#30313d` for boundaries, `#f1eef6` for text, `#a9aab9` for supporting text, and lavender `#c4b1ff` for primary actions. The contributor's second review asked for a more distinctive header, different typography, and a prominent animated crystal. The original faceted mark now appears both in the inset navigation header and at hero scale, with gradients that bring out its existing facets.

Space Grotesk carries headings and the wordmark; DM Sans carries interface and reading text. Both are bundled as Latin-subset variable WOFF2 assets with their SIL Open Font License notices in `frontend/public/assets/fonts/`. The existing monospace stack remains reserved for code. The fonts are preloaded on both public documents and served from the app's origin, keeping the existing CSP and Go asset-serving contract. No remote font requests, image assets, animation packages, or runtime dependencies are introduced.

The desktop landing page pairs left-aligned copy with the crystal showcase. The sample inspector follows in its own section. The tool directory uses four columns on wide screens, two on medium screens, and one on phones. A sticky, inset header keeps the workspace action accessible. Its two section links stay visible in the same navigation tree on phones, where they wrap onto a second row; section scroll margins account for the taller header. The workspace uses a quiet persistent navigation rail, visible active-tool marker, more generous panel boundaries, and shared headings. On phones the workspace navigation remains a two-column list so every tool stays directly accessible. Privacy uses the same typography and surface system with comfortable reading widths.

Motion consists of a finite entrance lasting less than one second, a short opacity change when selecting an example, a brief header-logo nod on hover or keyboard focus, and a slow seven-second crystal float. A visible keyboard-operable pause/play control stops and resumes the persistent float without resetting its position. All spatial motion is enabled only under `prefers-reduced-motion: no-preference`. Reduced-motion mode keeps the crystal visible and static and replaces the unnecessary pause control with a static label. No scroll-triggered motion is added.

## Research and trade-offs

- [HTTPie](https://httpie.io/) presents the actual API client prominently and describes concrete developer tasks. The Chromastone hero similarly demonstrates its own flagship workflow with original markup and sample data.
- [Hoppscotch](https://hoppscotch.io/) makes request composition and response inspection directly available. Keep workspace controls stable and prioritize content over decorative motion.
- [Hookdeck's webhook inspection comparison](https://hookdeck.com/webhooks/platforms/best-webhook-testing-tools-inspecting-debugging) identifies structured payload inspection and quick endpoint access as core inspection tasks. The landing preview makes those tasks understandable without touching live backend state.
- The Modern Web Guidance `motion` guide shaped the static-first, finite compositor animation strategy.

A small synthetic preview avoids mounting the real inspector on the landing page, which would add network activity and endpoint lifecycle concerns. Shared CSS improves every tool without rewriting their stateful editors. Bundling approximately 91 KiB of variable fonts gives the site consistent typography across platforms while keeping font traffic on the same origin; system fallbacks remain available during loading and for glyphs outside the Latin subset. Tool search stays in page memory and does not introduce a backend or persistence layer.

The font sources are the Google Fonts [Space Grotesk directory](https://github.com/google/fonts/tree/main/ofl/spacegrotesk) and [DM Sans directory](https://github.com/google/fonts/tree/main/ofl/dmsans). The bundled assets were subset with FontTools to U+0000–00FF, U+2000–206F, and U+2190–21FF and encoded as WOFF2. The source license files are included unchanged.

## Review and verification

Run the documented frontend checks and Playwright suite in both Vite and Go-served production mode. Review landing, privacy, and all available tool pages at desktop and mobile widths. New browser coverage checks sample selection by keyboard, absence of webhook sends, case-insensitive search, description search, empty recovery, tool navigation, reduced motion, and narrow-screen overflow. See PROGRESS.md for actual run results and pending review.

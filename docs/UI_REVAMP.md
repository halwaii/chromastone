# UI revamp

## Approved scope

Refresh the landing page, header, shared tool workspace, and privacy page presentation. Preserve tool behavior, backend contracts, analytics, and independent SQL and Hosted Mode release flags. This is a presentation milestone, not approval to begin infrastructure or authentication work.

## Design direction

Chromastone is an everyday backend workbench. Show the flagship inspection workflow before asking someone to open it. The hero contains selectable synthetic request samples, clearly marked as examples; it never creates endpoints or sends requests. Native buttons support keyboard operation and expose their selected state. Search filters the existing tool registry by name and description, including unreleased tools with their existing Coming Soon state.

The palette uses slate `#101116` for the page, raised slate `#181920` for panels, `#30313d` for boundaries, `#f1eef6` for text, `#a9aab9` for supporting text, and lavender `#c4b1ff` for primary actions. The crystal remains the brand mark, rather than occupying the hero as unrelated artwork. Avenir Next with native system fallbacks carries headings and interface text; the existing monospace stack is reserved for code. No remote fonts, image assets, animation packages, or runtime dependencies are introduced.

The desktop landing page pairs left-aligned copy with the sample inspector. The tool directory uses four columns on wide screens, two on medium screens, and one on phones. A sticky header keeps the workspace action accessible; section scroll margins account for it. The workspace uses a quiet persistent navigation rail, visible active-tool marker, more generous panel boundaries, and shared headings. On phones the navigation remains a two-column list so every tool stays directly accessible. Privacy uses the same typography and surface system with comfortable reading widths.

Motion consists of a finite entrance lasting less than one second and a short opacity change when selecting an example. Spatial motion is enabled only under `prefers-reduced-motion: no-preference`; essential content and interaction work in the static state. No persistent or scroll-triggered motion is added.

## Research and trade-offs

- [HTTPie](https://httpie.io/) presents the actual API client prominently and describes concrete developer tasks. The Chromastone hero similarly demonstrates its own flagship workflow with original markup and sample data.
- [Hoppscotch](https://hoppscotch.io/) makes request composition and response inspection directly available. Keep workspace controls stable and prioritize content over decorative motion.
- [Hookdeck's webhook inspection comparison](https://hookdeck.com/webhooks/platforms/best-webhook-testing-tools-inspecting-debugging) identifies structured payload inspection and quick endpoint access as core inspection tasks. The landing preview makes those tasks understandable without touching live backend state.
- The Modern Web Guidance `motion` guide shaped the static-first, finite compositor animation strategy.

A small synthetic preview avoids mounting the real inspector on the landing page, which would add network activity and endpoint lifecycle concerns. Shared CSS improves every tool without rewriting their stateful editors. System fonts avoid a new font download and CSP change, with some platform-specific typography variation. Tool search stays in page memory and does not introduce a backend or persistence layer.

## Review and verification

Run the documented frontend checks and Playwright suite in both Vite and Go-served production mode. Review landing, privacy, and all available tool pages at desktop and mobile widths. New browser coverage checks sample selection by keyboard, absence of webhook sends, case-insensitive search, description search, empty recovery, tool navigation, reduced motion, and narrow-screen overflow. See PROGRESS.md for actual run results and pending review.

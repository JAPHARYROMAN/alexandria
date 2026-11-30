# ALEXANDRIA — Document VI: Product Design and Experience Constitution

Edition I | Proposed engineering baseline | Repository not audited

**Authority:** Documents I–III; source requirement groups: AX-027–029, AX-057–081. Founder approval and field validation required for material decisions.

## Design doctrine
A premium editorial library, not an administrative dashboard or addictive social feed. Favor generous whitespace, readable hierarchy, meaningful imagery and immediate search. Proposed identity: warm ivory, ink navy and restrained gold accents; verify contrast rather than assuming palette accessibility. Use a serif editorial display face and a legible sans-serif interface face with multilingual fallbacks. Define tokens for spacing (4px base), type scale, borders, focus, motion and surfaces; exact values require design review.

## Screen and journey contracts
| Screen | Essential behavior | Failure / empty state |
|---|---|---|
| Home / Infinity | Search, curated discoveries, optional interests | Honest empty feed; no fabricated activity |
| Search | Internal and external results, filters, source/access labels | Partial-source warning, retry, no results |
| Work | Editions, provenance, rights, related works | Metadata-only and unavailable distinctions |
| Reader | Authorized content, navigation, bookmarks, citations | Unsupported format, access denied, resume |
| Media / Prism | Read, watch, listen and explore where available | Missing transcript or blocked embed |
| Contribute | Upload/import, rights, review, status | Validation, quarantine, retry |
| Personal library | Collections, notes, export and privacy | Empty collection, sync conflict |
| Discovery console | Source health, jobs, counts from telemetry | Blocked, quota paused, failed job |
| Atlas / Genome | Typed relationships with provenance | No edges, uncertain links |
| Evidence / Intelligence | Claims, sources, uncertainty and citations | Insufficient evidence, provider unavailable |
| Babel / Lite / Pocket | Language, low-data and offline controls | Missing translation, stale package |
| Agora / Scriptorium | Source-linked discussion and publishing | Moderation, conflict, draft recovery |

## Responsive and accessible behavior
Desktop uses search-first navigation with contextual panels; mobile prioritizes search, discovery, library and account without forcing horizontal scrolling. Target WCAG 2.2 AA as proposed baseline; test keyboard focus, screen readers, zoom, contrast, reduced motion, captions, RTL and language expansion. No interaction may require hover alone. Provide explicit labels, error recovery and progress for long tasks. Do not autoplay media or silently enable personalization.

## Design acceptance
For each screen maintain reference, component inventory, responsive layouts, data contract and states. Capture actual browser screenshots at representative viewport widths; verify full journeys against real data and keyboard operation. Visual review is separate from backend acceptance. Concept mockups are not operational evidence. Obtain founder approval of identity before freezing brand tokens.

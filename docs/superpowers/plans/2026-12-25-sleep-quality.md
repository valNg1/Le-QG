# Sleep quality implementation plan
> Use test-first and isolated branches. Verify through mobile entry point.
**Goal:** common quality view, reduced connection controls, Apple support.
**Architecture:** pure presentation module for phase and interval validation and display; existing Firestore listeners plus isolated Apple records; existing scoring function unchanged. Native Android, COROS backend, iOS companion in independent branches.
**Spec:** docs/superpowers/specs/2026-12-25-sleep-quality-design.md
- [ ] Test Google missing phases, partial totals and gaps, overlap rejection, COROS ratios, Apple and Android records, source selection, manual unchanged.
- [ ] Implement sleep-dashboard.js, CSS and UI integration, only derived display, history with missing nights explicit.
- [ ] Test mobile actual view, collapsed controls, source switch, history, source deletion, existing navigation and scoring.
- [ ] Integrate Android chronological import and COROS optional intervals, preserve prior richer data; Apple independent native source and account consent, unsigned build separately.
- [ ] Verify all tests and source tree; no main changes before PO approval, distinguish real device validation.

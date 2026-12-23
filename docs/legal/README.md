# Legal pages: publishing notes (Ebda Chat)

These texts were reviewed and approved by counsel (confirmed by Ahmad, 2026-11-19). Another team publishes them.

## Files and target URLs
| Source (ar / en) | Publish at |
|---|---|
| `ar/whatsapp-terms.md`, `en/whatsapp-terms.md` | https://ebda.app/legal/whatsapp-terms/ |
| `ar/whatsapp-privacy.md`, `en/whatsapp-privacy.md` | https://ebda.app/legal/whatsapp-privacy/ |
| `ar/whatsapp-dpa.md`, `en/whatsapp-dpa.md` | https://ebda.app/legal/whatsapp-dpa/ |

The six texts are also vendored from ebda-foundation (`foundation/legal/whatsapp/`, Ruling FDN-LEGAL-1) and pinned by `foundation.lock.json`: `test/guards.test.ts` fails when a file here differs from its pin, so a text changes only through a foundation release (and counsel), never by a local edit. One exception to the counsel step: the two clauses of version 1.4 below (LEGAL-CHAT-NOW-1222).

The data-deletion page is shared with other products and lives at https://ebda.app/legal/data-deletion/. The pages link to it; it is not written here.

Each page carries frontmatter (title, slug, lang, updated, version; terms and privacy are 1.4, the DPA is 1.5 in Arabic and 1.4 in English) and the line "Arabic version prevails". Strip the frontmatter and the HTML comments when rendering; the comments are not visible text.

## Clauses marked pending legal review
None. Counsel approved the whole text (2026-11-19); the two clauses of version 1.4 were published on the owner's decision as corrections of facts. No clause carries a `PENDING LEGAL REVIEW` marker. If a future clause needs one, the Store's publish script shows it as visibly provisional.

## Also check before publishing
- Liability cap (fees paid in the 3 months before the event) and governing law/venue (Egyptian law, Cairo courts, 30-day negotiation, consumer-law carve-out) mirror the Ebda Store terms; keep them in sync.
- Wallet expiry (resolved 2026-10-25): the product does not expire wallet balances (no expiry exists in the billing code); only package AI credits end with their package period, and a cancelled account's balance is refundable for 12 months (WA-REFUND-1). Terms 6.4 says exactly that. A brief asked for "credits expire 12 months after top-up"; adding that would need code (a ledger `expire` entry per top-up) and a decision first.
- The Terms say the margin is currently 0% with notice before any change (from `docs/billing.md` and help 10).
- Facts not found in the sources and left generic: retention of operational logs, a full registered address (the texts name the city), any PDPL licence or approval for cross-border transfer, a data-protection contact separate from privacy@ebda.app, and the exact refund process in the app.
- The 72-hour breach notice and 30-day sub-processor notice are commitments from the brief; confirm operations can meet them.

## Version history
- `updated: 2026-11-03` (material): Terms section 9 bans alcohol, pork, paid-entry prize draws, mystery boxes sold for chance, fake reviews and fake scarcity (SHARIA-AUP-1, mirrors the Store acceptable-use policy v1.2); Arabic files name the product ابدأ شات and the studio ابدأ ستوديو; DPA and privacy only change the dates and names. The Store's vendored copy must be re-synced after this merges.
- `updated: 2026-11-09`, `version: 1.1` (counsel approved, 2026-11-19): the Arabic terms, privacy policy and DPA are rewritten clause by clause into formal legal Arabic (فصحى قانونية) with the same meaning, naming the product ابدأ شات and the studio ابدأ ستوديو للذكاء الاصطناعي in running text; the English files change only their front matter. The Store's vendored copy (`apps/marketing/legal-source`) carries the same files. `test/guards.test.ts` fails on colloquial markers (اللي، بتاع، بيتم، ده، دي، مش، عشان…) in any Arabic legal file, so a re-import cannot bring the colloquial text back.
- `updated: 2026-11-10`, `version: 1.2`: the six files are the Store's published v1.2 text copied back verbatim (LEGAL-FINAL-1 follow-up): the refunds marker on terms 6.5 is gone and the English terms link the English data-deletion page (`/en/legal/data-deletion/`). Re-import from the Store, never the other way, until both repos are in sync again.
- `updated: 2026-12-07`, `version: 1.3`: the opening line of all six files names the company's legal name, legal form and seat (LEGAL-MATCH-CONTRACT-1, foundation v0.4.22).
- `updated: 2026-12-23`, `version: 1.5` (Arabic DPA) and `1.4` (English DPA): section 9 says backups expire after about 30 days, not within 30 days (CHAT-DPA-30-1223, foundation v0.4.29). Arabic 1.4 was released but never published here.
- `updated: 2026-12-23`, `version: 1.4` (terms and privacy only; the DPA stays 1.3): privacy section 5 says messages are kept two years by default and that the owner can choose 30 days to ten years, as `src/core/retention.ts` does; terms 6.1 says the wallet is topped up by InstaPay, and by card once available. Corrections of facts: no new counsel round and no 30 days' notice, for these two clauses only (LEGAL-FACTS-1222, LEGAL-CHAT-NOW-1222; foundation v0.4.27).

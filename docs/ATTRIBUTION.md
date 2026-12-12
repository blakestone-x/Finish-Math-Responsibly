# Attribution and priority

Credit follows the documented contribution. A submitter may be reporting someone else's work. An uploader, repository owner or issue opener gains no mathematical credit from that action alone. GitHub order, merge dates, votes, institutional prestige, funding and model branding have no role in assigning credit.

## Prepare a credit record

Identify the problem, exact statement, artifact version and sources. Keep the author order used by each cited work. For each contribution give a public name or chosen alias, role, specific contribution and citation or version. Use “unknown” where necessary. Respect anonymity and avoid linking aliases without consent.

| Contribution | What to preserve |
| --- | --- |
| Question and prior work | Original proposer, source, reformulations, relevant lemmas, earlier solutions and dates |
| Discovery | Proof or counterexample, key idea, reduction, partial result, computation or independently found argument |
| Presentation and checking | Exposition, translation, formalization, target preparation, statement review, proof review and replication |
| Repair and stewardship | Gap report, correction, data curation, software and archival work |
| Tools | Model or software, version if known, tasks performed, origin of key steps, human checks and remaining uncertainty |

Credit a tool's actual contribution even when it generated the central argument. Identify the responsible human separately. A model cannot attest to independence. Judge every argument by the same evidence. Preserve original licenses and distinguish citation from permission to reuse.

In a [submission](REVIEWS.md), summarize roles in the one-line `credits` string. Include relevant accounts in `participants` and `conflicts`, and disclose model use in `ai`. People without accounts can receive full credit. For a longer record, link a fixed version in `credits`. An optional [JSON schema](../schemas/credit.json) describes that separate file. The ledger does not ingest it.

## Evaluate priority separately from correctness

1. Compare the precise results, hypotheses and proof dependencies. Distinguish an announcement from a complete argument, and a proof from a later formalization or extension.
2. Build a dated timeline from original publications, archive versions, preprints and other recoverable sources. Cite pages, version identifiers and what each item actually establishes. Record search date, scope and gaps. A digest identifies bytes. It cannot establish who discovered an idea or when.
3. Preserve independent or simultaneous work side by side. Distinguish earliest documented public evidence from a claimed date of private discovery. If chronology or dependence is unclear, describe the uncertainty and use `uncertain` for unresolved novelty. Avoid exclusive priority claims.
4. For private evidence, seek permission before sharing even a summary. The project has no confidential intake. A rights holder may publish a redacted, dated attestation from an independent custodian describing the material examined and its limits. Cite only that public record. If evidence cannot be shared safely, leave the disputed point unresolved. A private assertion alone cannot displace public credit or establish verification.

## Repair the record

[Request a correction](https://github.com/blakestone-x/Finish-Math-Responsibly/issues/new?template=correction.yml) with the affected ID, version, missing role or disputed claim, source and proposed wording. Invite responses and apply the [conflict and appeal rules](../GOVERNANCE.md). Link the dated finding from the original issue. Retain the earlier version, evidence and reason for the change.

Correct metadata in its source. For fixed receipt text, append a linked public correction on the claim issue. The original ledger text will still appear in exports. If the error affects independence, novelty or validity, record a challenge. A replacement submission with corrected participants, statement or artifact needs a new claim and fresh reviews. Cross-link both versions.

#!/usr/bin/env python3
"""Exercise the review CLI with simulated GitHub comments in a temporary directory."""
import argparse
from contextlib import redirect_stdout
from hashlib import sha256
from io import StringIO
import json
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
from unittest.mock import patch

if __package__:
    from . import review
else:
    import review

ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "dist/walkthrough.json"
PROBLEM = "fixture:review-only"
ISSUE = "900000001"
SOURCE = "https://fixture.invalid/"
LABEL = "Synthetic example · no real claim or reviews"
AUTHOR, READER, CHECKER, OBJECTOR = ("FixtureAuthor", "FixtureReader", "FixtureChecker", "FixtureObjector")
ACTORS = [AUTHOR, READER, CHECKER, OBJECTOR]
STEPS = [
    ("Submit a claim", "The author identifies one statement and one proof by their file hashes. No one has approved either yet."),
    ("Check the statement", "A reviewer compares the target with the source and reports no earlier solution in this example. The proof still needs review."),
    ("Check the proof", "A second reviewer approves the argument. Both approvals apply to the same files, so this example qualifies as verified."),
    ("Raise an objection", "A reader questions a boundary case. Verification is suspended immediately when the challenge enters the ledger."),
    ("Reopen for review", "The author responds without changing the files. Round two starts with no approvals. The earlier decisions remain in the history."),
]


def payloads():
    common = dict(id="FMR-" + ISSUE, round=1, ai="Synthetic fixture only. No human attestations.",
                  statement_sha256=sha256(b"Fixture statement\n").hexdigest(),
                  artifact_sha256=sha256(b"Fixture proof\n").hexdigest())
    first = dict(common, type="submit", actor=AUTHOR, problem=PROBLEM, kind="proof",
                 title="Synthetic claim about a boundary case", credits="Fictional roles only",
                 participants=[AUTHOR], conflicts=[], statement=SOURCE + "statement",
                 artifact=SOURCE + "proof")
    common["submission"] = review.digest(first)
    return [
        first,
        dict(common, type="statement", actor=READER, independent=True, human=True,
             novelty="new", prior_work="Simulated search only. No claim of priority.",
             evidence=SOURCE + "target-review", notes="The example uses the original domain."),
        dict(common, type="proof", actor=CHECKER, independent=True, human=True,
             method="manuscript", evidence=SOURCE + "argument-review",
             notes="The simulated review accepts each step, including the endpoint."),
        dict(common, type="challenge", actor=OBJECTOR, evidence=SOURCE + "objection",
             notes="Does the final inequality hold at the endpoint?"),
        dict(common, type="reopen", actor=AUTHOR, evidence=SOURCE + "response",
             notes="The first case covers equality. Please check that case again."),
    ]


def cli(*args):
    output = StringIO()
    with patch.object(sys, "argv", ["review.py", *map(str, args)]), redirect_stdout(output):
        review.main()
    return output.getvalue()


def walkthrough():
    comments, steps = {}, []
    with TemporaryDirectory() as tmp, patch.object(review, "fetch_comment", side_effect=comments.__getitem__):
        folder = Path(tmp)
        event_file, ids, base, ledger, summary = (folder / name for name in
            ("event.json", "ids.txt", "base.jsonl", "candidate.jsonl", "result.json"))
        ids.write_text(PROBLEM + "\n", encoding="utf-8")
        ledger.touch()
        for i, (event, (title, explanation)) in enumerate(zip(payloads(), STEPS, strict=True), 1):
            event_file.write_text(review.encode(event), encoding="utf-8")
            body = cli("--receipt", event_file).strip()
            comment_id = str(9000000000 + i)
            url = f"https://github.com/{review.REPO}/issues/{ISSUE}#issuecomment-{comment_id}"
            stamp = f"2020-01-01T00:00:0{i}Z"
            actor = event["actor"]
            comments[comment_id] = dict(html_url=url, body=body, created_at=stamp, updated_at=stamp,
                user=dict(type="User", login=actor, id=ACTORS.index(actor) + 1))
            base.write_bytes(ledger.read_bytes())
            with ledger.open("a", encoding="utf-8") as stream:
                stream.write(cli("--record", url))
            cli("--ledger", ledger, "--base", base, "--ids", ids, "--online", "--output", summary)
            result = json.loads(summary.read_bytes())
            claim, = result["claims"]
            if len(claim["events"]) != i or review.payload(claim["events"][-1]) != event:
                raise ValueError("Fixture receipt did not round trip")
            steps.append(dict(title=title, explanation=explanation, event=event,
                              verified=PROBLEM in result["verified"],
                              **{k: claim[k] for k in ("status", "round", "approvals", "novelty")}))
    return dict(fixture=True, label=LABEL, steps=steps)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--write", action="store_true", help="regenerate only dist/walkthrough.json")
    args = parser.parse_args()
    result = walkthrough()
    encoded = (json.dumps(result, ensure_ascii=False, indent=2) + "\n").encode()
    if args.write:
        if OUTPUT.parent.is_symlink() or OUTPUT.is_symlink():
            raise SystemExit("Refusing to write via a symbolic link")
        with TemporaryDirectory(dir=OUTPUT.parent) as tmp:
            staged = Path(tmp) / "walkthrough.json"
            staged.write_bytes(encoded)
            staged.replace(OUTPUT)
    elif OUTPUT.read_bytes() != encoded:
        raise SystemExit("Walkthrough differs from replay. Review changes before regenerating.")
    print(LABEL)
    for step in result["steps"]:
        print(step["event"]["type"], step["status"], "round", step["round"])


if __name__ == "__main__":
    main()

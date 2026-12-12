"""Extract a short, plain-text source excerpt, never an assessment of a proof."""
import html
import re


_NON_PAPERS = {
    "agents.md", "changelog.md", "code_of_conduct.md", "contributing.md",
    "governance.md", "license.md", "notice.md", "security.md", "system.md",
}
_LINK = re.compile(r"(!?)\[([^\[\]]{1,500})\]\((?:[^()\n]|\([^()\n]*\)){1,2048}\)")
_HEADING = re.compile(r"^(#{1,6})\s+(.+?)(?:\s+#+)?$")
_BYLINE = re.compile(
    r"^(?:authors?:|date:|blake stone\b|research (?:notes?|manuscript) for\b|"
    r"\d{1,2} [a-z]+ 20\d\d · (?:blake stone|(?:ai|computer)-|proof candidate)|"
    r"[a-z]+ \d{1,2}, 20\d\d · proposed proof)", re.I)
_SIGNALS = {
    "Correction mentioned": (
        r"\b(?:erratum|errata|corrigendum|corrigenda|corrects|retracted|withdrawn)\b"
        r"|(?:^|\n)corrections?(?:[.:]|\s*$)"
        r"|\b(?:attribution|indexing|source|recurrence|citation|descriptive|valid) correction\b"
        r"|\b(?:requires? correction|(?:a|full) correction (?:to|of)|corrected "
        r"(?:(?:same-index )?floor formula|formula|labels|cutoff|indexing|statement|"
        r"recurrence|conjecture))\b"),
    "Partial result": r"(?<!no )(?<!not a )\bpartial (?:results?|progress|solution|answer|resolution)\b",
    "Open question mentioned": (
        r"(?<!review )\bremains? (?:open|unresolved|unsolved|unproved)\b"),
    "Conditional": (
        r"(?<!not )\bconditional (?:[\w-]+ ){0,2}(?:proof|reduction|theorem|result|bound|claim|assertion)\b"
        r"|\bconditional on (?:[\w-]+ ){0,4}(?:hypothesis|assumption|conjecture|argument|"
        r"proof|lemma|rh|grh)\b|\b(?:result|theorem|proof) is conditional\b"
        r"|(?<!not )\btakes? [^.\n]{1,90} as a hypothesis\b"),
    "Review requested": r"\b(?:awaiting|for) (?:external |independent |peer )?review\b",
    "AI disclosed": (
        r"(?<!no )(?<!not )(?<!without )\b(?:with (?:openai (?:codex|astra)|chatgpt|ai assistance)|"
        r"ai[- ](?:assisted|generated|authored))\b"),
}
_SYMBOLS = {
    "ge": "≥", "geq": "≥", "le": "≤", "leq": "≤", "ne": "≠", "neq": "≠",
    "in": "∈", "notin": "∉", "mid": "∣", "nmid": "∤", "equiv": "≡",
    "lfloor": "⌊", "rfloor": "⌋", "lceil": "⌈", "rceil": "⌉",
    "to": "→", "infty": "∞", "times": "×", "cdot": "·", "ldots": "…",
    "cdots": "⋯", "sigma": "σ", "tau": "τ", "phi": "φ", "pi": "π",
    "lambda": "λ", "delta": "δ", "sum": "∑", "prod": "∏", "oplus": "⊕",
}


def _rank(path):
    """Favor a landing page or the main text over audits and side appendices."""
    parent, _, name = path.casefold().rpartition("/")
    priority = {"readme.md": 0, "index.md": 1, "theorem.md": 2,
                "proof.md": 2, "paper.md": 2, "manuscript.md": 2}
    # A numbered argument (e.g. proof4 in a period4 folder) can accompany a
    # copy of an earlier general proof. Prefer the matching one in that case.
    numbered = re.fullmatch(r"(?:theorem|proof)(\d+)\.md", name)
    if numbered and re.search(r"(?<!\d)" + numbered[1] + r"(?!\d)", parent):
        priority[name] = 1
    date = re.search(r"-(20\d\d)-(\d\d)-(\d\d)-(\d{2,4})\.md$", name)
    stamp = tuple(-int(i) for i in date.groups()) if date else (0,)
    return path.count("/"), priority.get(name, 3), stamp, path.casefold(), path


def _eligible(folder, path):
    parts = path.split("/")
    return (path.isprintable() and "\\" not in path
            and (parts[0] if len(parts) > 1 else "") == folder
            and parts[-1].lower().endswith(".md") and parts[-1].lower() not in _NON_PAPERS
            and all(part and not part.startswith(".") and part.lower() not in
                    {"node_modules", "vendor", "tools", "scripts", "verify"} for part in parts))


def _plain(line):
    """Keep link labels, inline code and mathematical subscripts. Never render markup."""
    line = _LINK.sub(lambda m: "" if m[1] else m[2], line)
    line = re.sub(r"(?<!\S)(\*{1,2}|_{1,2})(\S.{0,500}?)\1(?!\w)", r"\2", line)
    line = re.sub(r"[\x60$]|\\[()[\]]", "", line)
    line = re.sub(r"\\(?:q?quad\b|[,;!])", " ", line)
    line = re.sub(r"\\([a-zA-Z]+)", lambda m: _SYMBOLS.get(m[1], m[0]), line)
    line = re.sub(r"\\(?:mathrm|operatorname|text|boxed|mathbin)\{([^{}]+)\}", r"\1", line)
    line = re.sub(r"<?https?://oeis\.org/(A\d{6})(?:/internal)?>?", r"\1", line)
    return " ".join("".join(c for c in line if c.isprintable() or c.isspace()).split())


def _extract(source):
    source = html.unescape(source.lstrip("\ufeff"))
    source = re.sub(r"<!--.*?(?:-->|\Z)|<(script|style)\b[^<>]*>.*?(?:</\1\s*>|\Z)",
                    "", source, flags=re.I | re.S)
    source = re.sub(r"(?<!\w)<[a-zA-Z]+(?:\s+[^<>]{0,512})?/?>|</[a-zA-Z]+>", "", source)
    source = _LINK.sub(lambda m: m[0].replace("\n", " "), source)
    source = re.sub(r"(?<=\))\r?\n(?=[a-z])", " ", source)
    heading, body, signals, fence, math = "", [], [], "", False
    for raw in source.splitlines():
        # Collapse runs before matching the optional closing hashes in a heading.
        line = " ".join(raw.split())
        if line.startswith(("\x60\x60\x60", "~~~")):
            if not fence or fence == line[:3]:
                fence = "" if fence else line[:3]
                math = line[3:].strip() in ("", "math", "latex")
            continue
        if not line:
            continue
        if fence:
            # Some sources put displayed equations in unlabelled fences.
            if math and re.search(r"[=≥≤≡∑]", line):
                body.append(_plain(line))
            continue
        if line.startswith("|") and line.endswith("|") and line.count("|") >= 3:
            continue
        if match := _HEADING.match(line):
            title = _plain(match[2])
            if not heading and (match[1] == "#" or not body):
                heading = title
            if body:
                body.append("\n")
            signals.append(title)
            continue
        line = re.sub(r"^(?:> )?(?:[-*] |\d{1,2}\. )?", "", line)
        if _LINK.sub("", line).strip(" ·.,|*_–-") in ("", "and"):
            continue
        # Drop trailing references, but retain links that are part of the prose.
        parts = re.split(r"(?:(?<=[.!?])|(?<=[.!?]\*\*))\s+(?=[A-Z\[])", line)
        line = " ".join(p for p in parts if _LINK.sub("", p).strip(" ·.,|*_–-"))
        line = _plain(line)
        signals.append(line)
        if _BYLINE.match(line) or re.match(r"^(?:Run |To build |https?://|Inspected proof blob|[-=]+$)", line):
            continue
        if line:
            body.append(line)
    return heading, " ".join(body), "\n".join(signals)


def _shorten(text, limit):
    if len(text) <= limit:
        return text
    prefix = text[:limit]
    ends = list(re.finditer(r"(?<!\b[A-Z])[.?](?:[”'}])?(?=\s)", prefix))
    if ends and ends[-1].end() >= 100:
        return re.sub(r" (?:Theorem|Proof|Results?|Scope|Status)\.$", "", prefix[:ends[-1].end()])
    return (prefix[:-1].rsplit(" ", 1)[0].rstrip(" ,·") or prefix[:-1]) + "…"


def _excerpt(body):
    intro = body.partition("\n")[0].strip()
    summary = _shorten(" ".join(body.split()), 450)
    # Keep an explicit nearby limitation even when a long opening would hide it.
    caveat = re.search(r"\bThe (?:unrestricted|general|full|exact|original|complete) "
                       r"[^.!?]{1,100} remains? (?:open|unresolved)(?: here)?\.", intro[:3000])
    if caveat and caveat[0] not in summary:
        summary = _shorten(intro[:caveat.start()].strip(), 447 - len(caveat[0]))
        summary = summary.rstrip("… ") + " … " + caveat[0]
    return summary


def card(folder, readmes):
    """Return a representative Markdown entry and signals scoped to that entry only.

    Input paths are repo-relative. The root group uses an empty folder name.
    Output is untrusted text. Consumers must escape it for their display context.
    """
    fallback = _plain(folder.replace("-", " ").replace("_", " ")) or "Repository overview"
    fallback = _shorten(fallback, 160)
    best = dict(title=fallback, summary="", entry=None, signals=[])
    for path in sorted((p for p in readmes if _eligible(folder, p)), key=_rank):
        heading, body, source = _extract(readmes[path][:32768])
        if not body and (not heading or best["entry"]):
            continue
        signals = [label for label, pattern in _SIGNALS.items()
                   if re.search(pattern, source, re.I | re.M)]
        best = dict(title=_shorten(heading or fallback, 160),
                    summary=_excerpt(body), entry=path, signals=signals)
        if body:
            break
    return best

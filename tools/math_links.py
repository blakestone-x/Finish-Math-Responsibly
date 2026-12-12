"""Conservative, offline suggestions of related catalog records for research folders."""

import re


# Underscores separate words in filenames. Some sequence folders use a
# descriptive suffix with no separator, e.g. A377824Formal.
_START = r"(?<![^\W_])"
_END = r"(?![^\W_])"
_SEQUENCE = re.compile(_START + r"[Aa]([0-9]{6})(?:Even|Formal|Weighted)?" + _END)
_PROBLEM = re.compile(
    _START + r"(erd[oöő]s|mathoverflow|mo|mse)(?:[ _-]+(?:problems?|question))?"
    r"[ _:#–-]*([1-9][0-9]{0,9})" + _END, re.I
)
_TITLE = re.compile(r"\A\ufeff?\s*#[ \t]+([^\r\n]+)")
_CITATION = re.compile(r"(?:^|/)(?:prior|background|references?|bibliography|citations?)(?:[./_-]|$)", re.I)
_REFERENCES = re.compile(r"^#{1,6} (?:references|bibliography|related work|prior work|background)\b", re.I)
_SCOPE = re.compile(r"^## (?:scope|results?|statement|theorem)\b", re.I)
_URL = re.compile(
    r"(?<![\w./@=])https?://(?:www\.)?"
    r"(lefttosolve\.com/p|oeis\.org|erdosproblems\.com|"
    r"(?:mathoverflow\.net|math\.stackexchange\.com)/(?:q|questions))"
    r"/([A-Za-z0-9_.-]+)(/[^?#\s)\],;>]*)?(?=[?#\s)\],;>]|$)", re.I
)
_QUESTION = {"mathoverflow.net": "mo", "math.stackexchange.com": "mse",
             "erdosproblems.com": "erdos"}
_LABEL = re.compile(r"\[([^\[\]]+)\]\($")


def _named(text):
    for n in _SEQUENCE.findall(text):
        yield "oeis", n
    for source, n in _PROBLEM.findall(text):
        name = source.lower()
        if name.startswith("erd"):
            name = "erdos"
        elif name == "mathoverflow":
            name = "mo"
        yield name, n


def _resolve(source, n, catalog_ids):
    """Prefer the base record. Do not infer which variant a manuscript addresses."""
    simple = f"oeis-a{n}" if source == "oeis" else f"{source}-{n}"
    if simple in catalog_ids:
        return [simple]
    if source == "oeis":
        return [f"OeisA{int(n)}.conjecture"]
    if source == "erdos":
        base = f"Erdos{n}.erdos_{n}"
        if base in catalog_ids:
            return [base]
        # Some problems, including #711, exist only as separately indexed parts.
        return [key for key in catalog_ids if key.startswith(base + ".parts.") and ".variants." not in key]
    if source == "mo":
        prefix = (f"MathOverflow{n}.", f"Mathoverflow{n}.")
        matches = [key for key in catalog_ids if key.startswith(prefix) and ".variants." not in key]
        if len(matches) == 1:
            return matches
    return []


def _urls(text):
    """Read source links outside fenced code and stop at bibliography sections."""
    intro = True
    fence = ""
    for line in text.splitlines():
        if line.lstrip().startswith(("```", "~~~")):
            marker = line.lstrip()[:3]
            if not fence or fence == marker:
                fence = "" if fence else marker
            continue
        if fence:
            continue
        if _REFERENCES.match(line):
            break
        if line.startswith("## "):
            intro = bool(_SCOPE.match(line))
        if "://" in line:
            for match in _URL.finditer(line):
                yield line, intro, match


def _source_id(host, key, tail):
    # Downloads hosted beneath an OEIS entry may just be cited papers.
    if host == "oeis.org" and tail in (None, "/", "/internal") and re.fullmatch(r"[Aa][0-9]{6}", key):
        return "oeis", key[1:]
    if host in _QUESTION and re.fullmatch(r"[1-9][0-9]{0,9}", key):
        return _QUESTION[host], key


def links(folder, paths, readmes, catalog_ids):
    """Return sorted possible links, never a proof or status equivalence.

    Use only names, document titles, direct catalog URLs and primary source
    links. Narrative mentions, rank/checkpoint numbers and arbitrary arXiv
    citations are deliberately excluded.
    """
    subjects = set(_named(folder))
    named = subjects.copy()
    found = set()
    for path in paths:
        if not _CITATION.search(path) and not path.lower().endswith((".seq", ".bib", ".commit.json")):
            named.update(_named(path))
    main = f"{folder}/README.md".casefold()
    has_main = any(path.casefold() == main for path in readmes)
    for path, text in readmes.items():
        if _CITATION.search(path):
            continue
        if title := _TITLE.match(text):
            named.update(_named(re.sub(r"https?://\S+", "", title[1], flags=re.I)))
        # The repository index and checkpoint collection discuss many separate projects.
        if folder in ("", "notes"):
            continue
        primary = path.casefold() == main or (not has_main and not subjects)
        for line, intro, match in _urls(text):
            host = match[1].lower().split("/")[0]
            key, tail = match[2].rstrip("."), match[3]
            if host == "lefttosolve.com" and tail in (None, "/"):
                found.add(key)
                continue
            item = _source_id(host, key, tail)
            if not primary or not item:
                continue
            if line.startswith("|"):
                named.add(item)
            elif subjects:
                # For a numbered folder, require the introduction to group
                # additional targets with the named subject.
                paired = item[0] == "erdos" and item[1] in folder.split("-")
                if intro and (paired or subjects.intersection(_named(line))):
                    named.add(item)
            elif intro:
                named.add(item)
            elif label := _LABEL.search(line[:match.start()]):
                # Some project overviews identify the original question late.
                if item in _named(label[1]) or (item[0] in ("mo", "mse") and "question" in label[1].lower()):
                    named.add(item)
    for source, number in named:
        found.update(_resolve(source, number, catalog_ids))
    return sorted(found.intersection(catalog_ids))

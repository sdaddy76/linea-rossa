#!/usr/bin/env python3
"""Read-only importer for the exact supplied v14 PDFs (JSON stdout).
--check compares existing JSON. Requires installed PyMuPDF; no new deps.
Appendix B pp36-40: vector fill colors in left-to-right priority order and
printed counts; never infer colors from weakest track. Join line-split IDs.
Appendix C pp41-43: printed contest and +0/+5/+10. Both exact PDFs and
catalog IDs must agree. Markdown extraction gaps are reported, not guessed.
P12 operation colors validated:
Develop=track; Pressure=Consenso; Influence/Destabilize=Diplomazia;
Deploy base+alignment=Militare, War Crisis=Economia; Maintain=Economia;
Attack=Militare. P4 common supply=30/color; p6 board cap=6/color.
No explicit income shortage/timing policy is given. This script writes no files.
"""
import argparse
from collections import Counter
import hashlib
import json
from pathlib import Path
import re
import sys
import pymupdf

ROOT = Path(__file__).resolve().parents[1]
SOURCES = (
    ("it", "regolamento_v14_it-bc3de8f55b103edc.pdf",
     "regolamento-v14-it-bc3de8f55b103edc-8b59ad0c66ba.md"),
    ("en", "rulebook_v14_en-b3e5fcdf0426757e.pdf",
     "rulebook-v14-en-b3e5fcdf0426757e-8d8b2d6233cd.md"),
)
# Exact legend RGBs in both PDFs, rounded to four decimals.
PALETTE = {(0.9137,0.7137,0.1804): "Economia",
           (0.8784,0.2784,0.2431): "Militare",
           (0.2314,0.5255,0.9412): "Diplomazia",
           (0.1843,0.7490,0.4157): "Consenso"}
MODES = {"a turno":"turn", "in turn":"turn", "segreta":"secret", "secret":"secret"}
MARKDOWN_GAPS = {}

def squares(page):
    found = []
    for drawing in page.get_drawings():
        fill, r = drawing["fill"], drawing["rect"]
        c = PALETTE.get(tuple(round(n,4) for n in fill)) if fill else None
        if c and 6 <= r.width <= 9 and 6 <= r.height <= 9:
            found.append((r,c))
    return found

def rows(page, bot=False):
    words, found = page.get_text("words"), []
    for w in words:
        pattern = r"(IR|CO|RU|CN|EU)-[EMDC][1-6]" if bot else r"E\d{2}"
        if w[0] >= 80 or not re.fullmatch(pattern,w[4]):
            continue
        top, card = w[1], w[4]
        if bot:
            prefix = [p for p in words if p[5] == w[5] and p[4] == "BOT-"]
            assert len(prefix) == 1, ("split BOT prefix",card,prefix)
            top, card = prefix[0][1], "BOT-"+card
        found.append((top,card))
    found.sort()
    return words, [(y,found[i+1][0] if i+1 < len(found) else 815,card)
                   for i,(y,card) in enumerate(found)]

def pdf(path, language):
    events, bots = {}, {}
    with pymupdf.open(path) as doc:
        assert len(doc) == 46, ("wrong source",path)
        for page in doc[35:40]:
            words, records = rows(page,True)
            graphics = squares(page)
            for top,end,card in records:
                colors = sorted((r.x0,c) for r,c in graphics if 150 <= r.x0 < 190
                                and top-.1 <= r.y0 < end)
                counts = [w[4] for w in words if 150 <= w[0] < 190
                          and top-.1 <= w[1] < end and re.fullmatch("[234]",w[4])]
                assert len(colors) == 2 and len(counts) == 1, (
                    path.name,page.number+1,card,colors,counts)
                assert colors[0][1] != colors[1][1] and card not in bots
                bots[card] = {"colors":[c for _,c in colors],"count":int(counts[0])}
        for page in doc[40:43]:
            words, records = rows(page)
            for top,end,card in records:
                cell = sorted((w for w in words if w[0] >= 468
                               and top-.1 <= w[1] < end),key=lambda w:(w[1],w[0]))
                mode = " ".join(w[4] for w in cell if w[0] < 505)
                advances = [w[4] for w in cell if w[0] >= 505]
                assert mode in MODES and len(advances) == 1, (card,cell)
                assert re.fullmatch(r"\+(0|5|10)",advances[0]) and card not in events
                events[card] = {"contest":MODES[mode],"advance":int(advances[0])}
        assert len(events) == 75 and len(bots) == 120, (path.name,len(events),len(bots))
        costs = sorted((r.y0,r.x0,c) for r,c in squares(doc[11])
                       if 120 <= r.x0 < 280 and 160 <= r.y0 < 350)
        assert [c for _,_,c in costs] == [
            "Economia","Militare","Diplomazia","Consenso","Consenso","Diplomazia",
            "Diplomazia","Militare","Economia","Economia","Militare"
        ], (path.name,"operation payment graphics",costs)
        text = " ".join(doc[3].get_text().split())
        assert ("30 per colore" if language == "it" else "30 per colour") in text
    return {"events":events,"bots":bots}

def markdown(path,metadata):
    events, counts = {}, {}
    text = path.read_text()
    for line in text.splitlines():
        if not line.startswith("|"):
            continue
        c = [v.strip() for v in line.strip().strip("|").split("|")]
        if re.fullmatch(r"E\d{2}",c[0]):
            assert len(c) == 6 and c[4] in MODES, (path.name,c)
            assert re.fullmatch(r"\+(0|5|10)",c[5]) and c[0] not in events
            events[c[0]] = {"contest":MODES[c[4]],"advance":int(c[5])}
        elif re.fullmatch(r"BOT-(IR|CO|RU|CN|EU)-[EMDC][1-6]",c[0]):
            # Parsed tables sometimes split each lost symbol into its own cell.
            count = next((m for value in c[2:]
                          if (m := re.fullmatch(r"[^\w\d]*([234])\s*",value))),None)
            assert c[0] not in counts, (path.name,c)
            counts[c[0]] = int(count[1]) if count else None
    # The Italian p40 continuation is extracted as comments, not a table row.
    for suffix in re.findall(r"BOT-\s*((?:IR|CO|RU|CN|EU)-[EMDC][1-6])",text):
        counts.setdefault("BOT-"+suffix,None)
    assert events == metadata["events"], (path.name,"event mismatch")
    assert set(counts) == set(metadata["bots"]), (path.name,"BOT ID mismatch")
    # A cropped continuation row can lose its count as well as symbol colors.
    # Missing Markdown values are never guessed: both PDFs must agree instead.
    MARKDOWN_GAPS[path.name] = {
        "missing_counts":[k for k,n in counts.items() if n is None],
        "count_mismatches":{k:{"markdown":n,"pdf":metadata["bots"][k]["count"]}
                            for k,n in counts.items()
                            if n is not None and n != metadata["bots"][k]["count"]},
    }

def extract():
    results = []
    for language,filename,parsed in SOURCES:
        result = pdf(ROOT.parent/"uploaded_files"/filename,language)
        markdown(ROOT.parent/"parsed_files"/parsed,result)
        results.append(result)
    assert results[0] == results[1], "IT/EN metadata mismatch"
    catalog = json.loads((ROOT/"src/game-v3/catalog-data.json").read_text())
    for kind in ("events","bots"):
        ids = [card["id"] for card in catalog[kind]]
        assert len(ids) == len(set(ids)) and set(ids) == set(results[0][kind]), (
            "catalog ID mismatch",kind)
    return results[0]

def format_metadata(metadata):
    sections = []
    for kind,records in metadata.items():
        entries = ['    '+json.dumps(k)+': '+json.dumps(v,ensure_ascii=False)
                   for k,v in records.items()]
        sections.append('  "'+kind+'": {\n'+',\n'.join(entries)+'\n  }')
    return '{\n'+',\n'.join(sections)+'\n}\n'

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check",action="store_true")
    args, metadata = parser.parse_args(), extract()
    if not args.check:
        sys.stdout.write(format_metadata(metadata))
        return
    assert json.loads((ROOT/"src/game-v3/v14-data.json").read_text()) == metadata
    hashes = {k:hashlib.sha256(json.dumps(v,ensure_ascii=False,
              separators=(",",":")).encode()).hexdigest() for k,v in metadata.items()}
    print(json.dumps({
        "matched":"IT PDF = EN PDF = catalog IDs = v14-data.json; Markdown matches where preserved",
        "markdown_missing_counts":MARKDOWN_GAPS,
        "events":len(metadata["events"]),"bots":len(metadata["bots"]),
        "event_modes":dict(Counter(v["contest"] for v in metadata["events"].values())),
        "event_advances":dict(Counter(v["advance"] for v in metadata["events"].values())),
        "bot_counts":dict(Counter(v["count"] for v in metadata["bots"].values())),
        "bot_color_pairs":dict(Counter(" > ".join(v["colors"]) for v in metadata["bots"].values())),
        "sha256":hashes,
    },ensure_ascii=False,indent=2))

if __name__ == "__main__":
    main()

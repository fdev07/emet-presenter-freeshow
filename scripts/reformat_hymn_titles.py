#!/usr/bin/env python3
"""
Reformats hymn titles to: "001 - TITULO DEL HIMNO"
Extracts the title text from slide[0] (which still has original OCR text)
so we don't depend on the already-mangled 'title' field.
"""

import json, re

DB_PATH = "hymns_db.json"

# Bible book names (Spanish)
BIBLE_BOOKS = (
    r"(?:[12]\s*)?"
    r"(?:Génesis|Exodo|Éxodo|Levítico|Números|Deuteronomio|Josué|Jueces|Rut|Samuel|Reyes|"
    r"Crónicas|Esdras|Nehemías|Ester|Job|Salmo|Proverbios|Eclesiastés|Cantares|Isaías|"
    r"Jeremías|Lamentaciones|Ezequiel|Daniel|Oseas|Joel|Amós|Abdías|Jonás|Miqueas|Nahúm|"
    r"Habacuc|Sofonías|Hageo|Zacarías|Malaquías|Mateo|Marcos|Lucas|Juan|Hechos|Romanos|"
    r"Corintios|Gálatas|Efesios|Filipenses|Colosenses|Tesalonicenses|Timoteo|Tito|Filemón|"
    r"Hebreos|Santiago|Pedro|Juan|Judas|Apocalipsis)"
)
# Remove bible reference anywhere (including mid-title) — captures "BookName ch:v"
VERSE_REF = re.compile(
    r'[\s|+*¿i#•†₴]*(?:\b[a-záéíóúñ]{1,8}\b\s+)?'
    + BIBLE_BOOKS
    + r'(?:\s+\d+\s*[:\-]\s*[\d\s,\-]+)?',
    re.IGNORECASE
)
# Stray junk (does NOT include ¡ or ¿ — valid Spanish punctuation)
JUNK = re.compile(r'^[\s|+*.#•†₴\-]+|[\s|+*.#•†₴\-]+$')


def build_title_from_slide0(number: str, slide0: str) -> str:
    """
    Slide 0 is the title slide, e.g.:
      "6 ¡Hosanna!\nMarcos 11:9,10"
      "13 Al Dios invisible\n1 Timoteo 1:17"
    We join all non-reference lines to get the pure title.
    """
    num_int = str(int(number))   # "006" → "6"
    lines = slide0.split('\n')
    title_lines = []

    for line in lines:
        stripped = line.strip()
        if not stripped:
            continue
        # Skip lines that are purely a bible verse reference
        if re.match(r'^' + BIBLE_BOOKS + r'\s+\d', stripped, re.IGNORECASE):
            continue
        # Skip lines that are only a number (the hymn number)
        if stripped == num_int or stripped == number:
            continue
        # Strip the leading hymn number from the first content line
        stripped = re.sub(r'^' + re.escape(num_int) + r'\s*', '', stripped)
        stripped = re.sub(r'^' + re.escape(number) + r'\s*', '', stripped)
        # Skip if now empty
        if not stripped:
            continue
        title_lines.append(stripped)

    title = ' '.join(title_lines)

    # Remove any stray verse reference that crept in
    title = VERSE_REF.sub(' ', title)

    # Strip leading/trailing junk (but preserve ¡)
    title = JUNK.sub('', title)

    # Normalize spaces
    title = re.sub(r'\s+', ' ', title).strip()

    # Uppercase
    title = title.upper()

    # Fix "0H" → "OH" (zero vs letter O OCR error)
    title = re.sub(r'\b0([A-Z])', r'O\1', title)

    # Remove trailing stray OCR words (short lowercase words not part of real title)
    # that appear just before a removed verse reference
    title = re.sub(r'\s+[A-ZÁÉÍÓÚÑ]{1,6}$', lambda m: m.group(0) if m.group(0).strip() not in
        {'CASE','AHR','ALTE','ALIS','ALLE','ALLS','AHS','CORO','ALC','ICO','IN','IA','AL'} else '', title)

    return title


def main():
    with open(DB_PATH, encoding='utf-8') as f:
        data = json.load(f)

    for hymn in data:
        num    = hymn['number']
        slides = hymn.get('slides', [])

        if slides:
            clean = build_title_from_slide0(num, slides[0])
        else:
            # No slides — keep whatever we have, just uppercase
            clean = re.sub(r'^\d+\s*[-–]\s*', '', hymn['title']).strip().upper()

        hymn['title'] = f"{num} - {clean}" if clean else f"{num} - HIMNO {int(num)}"

    with open(DB_PATH, 'w', encoding='utf-8') as f:
        json.dump(data, f, ensure_ascii=False, indent=2)

    print(f"Reformatted {len(data)} titles.\n")
    print("Sample (first 15):")
    for h in data[:15]:
        print(f"  {h['title']}")
    print("  ...")
    print("Sample (55–70):")
    for h in data[55:71]:
        print(f"  {h['title']}")


if __name__ == '__main__':
    main()

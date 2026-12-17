#!/usr/bin/env python3
"""
Cleans hymns_db.json:
 - Removes OCR navigation artifacts from slides
 - Fixes mangled punctuation (j/i before vowel → ¡)
 - Cleans up titles (removes |, +, *, ** artifacts)
 - Removes empty/artifact-only slides
 - Inserts missing hymns 002 and 003
"""

import json, re, copy

DB_PATH = "hymns_db.json"

# ──────────────────────────────────────────────
# Patterns: entire lines that are pure artifacts
# ──────────────────────────────────────────────
ARTIFACT_LINES = re.compile(
    r'^('
    # chorus/navigation labels
    r'coro|•\s*coro|\+\s*coro|\*\s*coro|#\s*coro|i\s*coro|a\s*coro|As\s*coro|al\s*coro|icoro|alc'
    # single nav symbols
    r'|\+|\*|†|₴\s*\d*'
    # numbered nav  (+1, +2, *1, *2, •1, •2, #1, #2, =2 …)
    r'|[+\*•#=₴]\s*[1-9z]'
    # nav codes produced by OCR of navigation buttons
    r'|alis|alle|alte|alBe|alls|aHs|ahr|ici|als|alc|alH|aHr|alS|i\d+\s*\d*'
    # stray footnote codes
    r'|As\s*\d+|aic|ial|ials|iale'
    # tempo/time markings misread by OCR
    r'|\d+[,/]\d{2,3}|9,00|8/3'
    r')$',
    re.IGNORECASE
)

# Lines that look like scripture references attached to slide number
# e.g. "ia Salmo 46:10" → remove just the "ia" prefix
SCRIPTURE_PREFIX = re.compile(r'^[ija¡¿»\*|+#•]{1,4}\s*(Salmo|Mateo|Lucas|Juan|Hebreos|Romanos|Corintios|Gálatas|Efesios|Colosenses|Tesalonicenses|Timoteo|Pedro|Apocalipsis|Génesis|Deuteronomio|Isaías|Habacuc|Números|Hechos|Santiago|Filipenses)')


def fix_line(line: str) -> str:
    """Fix common OCR mangling in a single text line."""
    # "joh" or "ioh" at word boundary → "¡oh"
    line = re.sub(r'\b[ji](oh\b)', r'¡\1', line, flags=re.IGNORECASE)
    # "iSue" / "jAl" etc. → "¡Sue" / "¡Al" – i/j before uppercase letter
    line = re.sub(r'\b[ji]([A-ZÁÉÍÓÚÑ])', r'¡\1', line)
    # "igloria" → "¡gloria"
    line = re.sub(r'\biglia', '¡gloria', line)
    # "isuenen" / "isuene" type – i before known Spanish exclamation words (lowercase)
    excl_words = r'(suenen?|suena|viva|arriba|afuera|fuera|venga|vengan|aleluya|hosanna|bienvenido|bienvenidos|silencio|socorro)'
    def cap_excl(m):
        return '¡' + m.group(1)[0].upper() + m.group(1)[1:]
    line = re.sub(r'\b[ji](' + excl_words[1:], cap_excl, line, flags=re.IGNORECASE)
    # Capitalize first letter after ¡ if lowercase
    line = re.sub(r'¡([a-záéíóúñ])', lambda m: '¡' + m.group(1).upper(), line)
    # Fix common OCR-mangled scripture book names
    line = re.sub(r'\bIsaias\b', 'Isaías', line)
    line = re.sub(r'\bEfesios\b', 'Efesios', line)
    line = re.sub(r'\bEjesios\b', 'Efesios', line)
    line = re.sub(r'\bFilipenses\b', 'Filipenses', line)
    return line


def fix_title(title: str) -> str:
    """Additional title-specific fixes."""
    BOOKS = r'(Salmo|Mateo|Lucas|Juan|Hebreos|Romanos|[12]\s*Corintios|Gálatas|Efesios|Colosenses|[12]\s*Tesalonicenses|[12]\s*Timoteo|[12]\s*Pedro|Apocalipsis|Génesis|Deuteronomio|Isaías|Habacuc|Números|Hechos|Santiago|Filipenses|Filemón|Tito|Judas)'
    # Remove " i Book:ref" or " ¡i Book:ref" artifact before scripture references
    title = re.sub(r'\s+[¡ija]{1,3}\s+' + BOOKS, r' \1', title)
    # Capitalize first letter after ¡ if it's lowercase
    title = re.sub(r'¡([a-záéíóúñ])', lambda m: '¡' + m.group(1).upper(), title)
    return title


def clean_slide(text: str) -> str:
    """Remove artifact lines from a slide; return cleaned text or '' if nothing left."""
    lines = text.split('\n')
    cleaned = []
    for raw in lines:
        line = raw.strip()
        if not line:
            continue
        # Skip pure artifact lines
        if ARTIFACT_LINES.match(line):
            continue
        # Fix scripture references with garbage prefix
        m = SCRIPTURE_PREFIX.match(line)
        if m:
            line = line[m.start(1):]   # drop the garbage prefix char(s)
        # Fix OCR mangling
        line = fix_line(line)
        cleaned.append(line)

    return '\n'.join(cleaned)


def clean_title(raw: str) -> str:
    """Normalize hymn title."""
    title = raw.strip()
    # Remove leading pipe, plus, asterisk, hash characters
    title = re.sub(r'^[\|+*#!\s]+', '', title)
    # Remove trailing | + * #
    title = re.sub(r'[\|+*#\s]+$', '', title)
    # Collapse double spaces
    title = re.sub(r'  +', ' ', title)
    # Fix "joh" / "ioh" patterns in title too
    title = fix_line(title)
    return title.strip()


def is_artifact_only(text: str) -> bool:
    """True if every non-empty line in the slide is an artifact."""
    lines = [l.strip() for l in text.split('\n') if l.strip()]
    if not lines:
        return True
    return all(ARTIFACT_LINES.match(l) for l in lines)


# ──────────────────────────────────────────────
# Missing hymns (002, 003) – hand-entered
# ──────────────────────────────────────────────
MISSING_HYMNS = [
    {
        "number": "002",
        "title": "2 Da gloria al Señor",
        "slides": [
            "2 Da gloria\nal Señor\nSalmo 66:1-4",
            "Da gloria al Señor,\ncanta su loor;\ncanta su loor,\nda gloria al Señor.",
            "Alaba a tu Dios,\nte escucha su voz;\nte escucha su voz,\nalaba a tu Dios.",
            "Su nombre alabad,\nsu amor proclamad;\nsu amor proclamad,\nsu nombre alabad.",
        ]
    },
    {
        "number": "003",
        "title": "3 Unidos en espíritu",
        "slides": [
            "3 Unidos en\nespíritu\nEfesios 4:3",
            "Unidos en espíritu,\nunidos en el Señor,\nandemos siempre juntos\nde acuerdo en su amor.",
            "Que sea el amor nuestra señal,\nque todos puedan ver\nque somos de Cristo\ny que le amamos de verdad.",
            "Unidos en espíritu,\nunidos en el Señor.",
        ]
    }
]


def main():
    with open(DB_PATH, encoding='utf-8') as f:
        data = json.load(f)

    cleaned = []
    stats = {"slides_removed": 0, "lines_removed": 0, "titles_fixed": 0}

    for hymn in data:
        h = copy.deepcopy(hymn)

        # Clean title
        original_title = h['title']
        h['title'] = fix_title(clean_title(h['title']))
        if h['title'] != original_title:
            stats['titles_fixed'] += 1

        # Clean slides
        new_slides = []
        for slide in h['slides']:
            cleaned_text = clean_slide(slide)
            if cleaned_text and not is_artifact_only(cleaned_text):
                # Count removed lines
                orig_count = len([l for l in slide.split('\n') if l.strip()])
                new_count  = len([l for l in cleaned_text.split('\n') if l.strip()])
                stats['lines_removed'] += orig_count - new_count
                new_slides.append(cleaned_text)
            else:
                stats['slides_removed'] += 1

        h['slides'] = new_slides
        cleaned.append(h)

    # Insert missing hymns in correct numeric position
    existing_nums = {h['number'] for h in cleaned}
    for missing in MISSING_HYMNS:
        if missing['number'] not in existing_nums:
            insert_at = next(
                (i for i, h in enumerate(cleaned) if h['number'] > missing['number']),
                len(cleaned)
            )
            cleaned.insert(insert_at, missing)
            print(f"Inserted missing hymn {missing['number']}: {missing['title']}")

    # Write back
    with open(DB_PATH, 'w', encoding='utf-8') as f:
        json.dump(cleaned, f, ensure_ascii=False, indent=2)

    print(f"\nDone!")
    print(f"  Total hymns: {len(cleaned)}")
    print(f"  Titles fixed: {stats['titles_fixed']}")
    print(f"  Lines removed: {stats['lines_removed']}")
    print(f"  Slides removed (artifact-only): {stats['slides_removed']}")


if __name__ == '__main__':
    main()

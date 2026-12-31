#!/usr/bin/env python3
"""Make songs.json (the app's song list) from the compendium.

    python3 tools/songs_json.py ~/Documents/Choir/Songs/Index/compendium/compendium.json songs.json

Facts about each song come from the books via the compendium and are read-only here.
Possible duplicates the compendium has not decided are carried along so the app can flag them.
"""
import json, sys

src, out = sys.argv[1], sys.argv[2]
d = json.load(open(src, encoding='utf-8'))
E = d['entries']
T = {t['id']: t for t in d.get('tunes', [])}

def num(entry_id):
    e = E.get(entry_id) or {}
    return e.get('number') or ''

songs = []
for s in d['songs']:
    h1 = [num(x) for x in s['entries'] if x.startswith('H1-')]
    h2 = [num(x) for x in s['entries'] if x.startswith('H2-')]
    ch = [x for x in s['entries'] if x.startswith('S-')]
    titles = [s['title']] + [t for t in s.get('other_titles', []) if t]
    for x in s['entries']:
        t = (E.get(x) or {}).get('title')
        if t and t.lower() not in [y.lower() for y in titles]:
            titles.append(t)
    tunes = []
    for tid in s.get('tunes', []):
        t = T.get(tid)
        if t:
            tunes.append([t['name'], t.get('solfa') or ''])
    fl = (s.get('first_line') or '').strip()
    row = {'i': s['id'], 't': titles[0]}
    if titles[1:]: row['o'] = titles[1:]
    if fl and fl.lower() != titles[0].lower(): row['f'] = fl[:90]
    if h1: row['h1'] = h1
    if h2: row['h2'] = h2
    if ch: row['s'] = ch
    if s.get('chb'): row['c'] = str(s['chb'])
    if tunes: row['tu'] = tunes
    if s.get('parts'): row['p'] = s['parts']
    if s.get('seasons'): row['se'] = s['seasons']
    if s.get('meter'): row['m'] = s['meter']
    songs.append(row)

pm = [{'a': m['song_a'], 'ea': m['entry_a'], 'b': m['song_b'], 'eb': m['entry_b'], 'why': m.get('why', ''),
       'lm': m.get('lyrics_match'), 'tm': m.get('title_match')} for m in d.get('possible_matches', [])]
json.dump({'built': d.get('built'), 'songs': songs, 'possible': pm, 'merged': d.get('merged_song_ids', {})},
          open(out, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
print(len(songs), 'songs,', len(pm), 'possible duplicates ->', out)

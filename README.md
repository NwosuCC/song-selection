# Song Selection

A small web app for planning the songs a choir sings at Mass through the liturgical year: every part from the Entrance to the Recessional, with a library of the choir's settings of the Ordinaries (Kyrie, Gloria, Credo, Sanctus, Agnus Dei).

- **Runs anywhere:** open it in Chrome or Safari on a phone or computer, and use "Install app" or "Add to Home Screen" to give it its own icon. It works offline and catches up when you're back online.
- **Data:** your own Firebase project (Firestore). Anyone with the link can view; only the editor's Google account can change things (see `firestore.rules`).
- **Google Sheet:** `google-sheet/` keeps a Google Sheet in step with the app, both ways, every 15 minutes. It runs inside the sheet under the owner's Google account, so nothing needs installing.

## Files
| File | What it is |
| --- | --- |
| `index.html` | The app |
| `config.js` | Firebase web settings and the editor's Google account |
| `backend.js` | Connects the app to Firebase (data, offline cache, Google sign-in) |
| `sw.js`, `manifest.webmanifest`, `icons/` | Installable-app and offline support |
| `firestore.rules` | Who may read and write (paste into Firebase > Firestore > Rules) |
| `google-sheet/` | Apps Script for the Google Sheet sync |

## What a Sunday holds
Entrance (two songs), Kyrie, Gloria, Psalm, Alleluia, Credo, Offertory (two songs; the second may be a Consecration song), Sanctus, Agnus Dei, Communion (two songs), Recessional, and notes.
- **Fill-in links:** a link ending in `#fill=…` opens the app with songs ready for a Sunday. Review them and tap Save (signed in). Only the parts in the link change.
- The five Ordinaries are picked from the settings library (one tab each, in the app and in the sheet).
- The other parts are free text. Each line is laid out in three columns: **Title** and **Hymn no.**, with **Author** (who wrote the words; Cantor for the Psalm) below; **Tune name** and **Composer** (who wrote the tune), with **Sol-fa** below; and **Key** with **Skipped**. Every box shows its name small above the text once filled.
- **Hymn no.** always carries its book: `H1 426`, `H2 190`, `CHB 435` (a plain number is Hymnal 1). Several numbers go on one line, separated by commas; picking a song from the suggestions fills in all its numbers. Numbers saved before 31 Dec 2026 were rewritten this way once (the old values are kept on the device as `ss-mig-hn-backup`).
- Data names stay as they were (`_a` = Author, `_ta` = Composer), so nothing saved earlier moved.
- Every part also has the key used and a Skipped tick.

## The Google Sheet
- **Selections tab:** one block per Sunday, one row per part: Year, Date, Season, Sunday, Part, Hymn, Title, Key, Tune, Sol-fa, Skipped, Author, Composer, and a hidden ID that links an Ordinary to its setting. Year, Date, Season and Sunday sit on the block's first row. Columns you add yourself are kept. (Old sheets: the "Artist" column is renamed Author and "Tune Artist" Composer by the next sync, with their contents; in the settings tabs "Artist" becomes Composer.)
- **Ordinary rows:** choose the Title from the dropdown, or type a title or sol-fa. The sync finds the matching setting, or adds a new one to the library. Change a setting itself in its own tab.
- **Upcoming Sundays:** the next three come with empty rows ready to fill in.
- **Part column:** "Entrance 2", "Communion 2" and "Offertory 2" (or "2nd Offertory") name the second lines; "Consecration" uses the same line as Offertory 2. Common names work too ("Lord have mercy", "Lamb of God", "Creed", "Holy holy"…).
- **Clashes:** when the app and the sheet changed the same thing since the last sync, the app wins and the sheet's value is saved in the `_history` tab.
- **Safety stop:** a sync that would delete more than 30% of the settings or Sundays stops instead.
- **Backup:** every Monday at 3 AM the script saves everything as JSON in Drive > "Song Selection backups" (latest 12 kept). Song Selection > Back up to Drive now does it at once.

The full story of how this was built, with setup and troubleshooting, is in `guide.html` (https://nwosucc.github.io/song-selection/guide.html).

### Set up
1. Open the Google Sheet (signed in as the Firebase project owner), then **Extensions > Apps Script**.
2. Paste `Code.gs` into the editor. In **Project Settings**, tick "Show appsscript.json", then paste `appsscript.json`.
3. Reload the sheet and choose **Song Selection > Sync now**. Approve the access request, then choose **Turn on automatic sync and weekly backup**.

## Typing sol-fa
Start a sol-fa box with **Plain** to type freely: none of the aids below run, and the word Plain is hidden when the day is shown or shared.

In any sol-fa box, a space after a note or a "|" adds " : ". One backspace turns it into " | " (bar line), a second leaves just the space after the note. Typing "-" adds a dot for the next note ("-.d"); a space instead drops the dot. "| |" closes up to "||". It works the same on phone keyboards.

## Songs from the books
`songs.json` is the app's copy of the song compendium (titles, Hymnal 1 and 2 numbers, CHB, tunes, parts, seasons, and possible duplicates the compendium hasn't decided). It is made from `~/Documents/Choir/Songs/Index/compendium/compendium.json`:

    python3 tools/songs_json.py ~/Documents/Choir/Songs/Index/compendium/compendium.json songs.json

then committed. Facts about a song stay in the books; the app only reads this list.
- **Suggestions:** typing in a hymn's Title or Hymn no. box lists matching songs (by words, or numbers such as `822`, `H2 190`, `CHB 435`), plus songs entered before that aren't in the books. Picking one fills the line; what the choir used before (tune, sol-fa, key, artist) wins over the book. Filled boxes are outlined in yellow until you look at them. The list's "(x) Hide suggestions" hides it until you leave that box; typing sol-fa on a line stops it for that line; the Psalm has none (a Psalm with a hymn no. is still matched to the books).
- **Song ID:** each hymn line keeps the compendium song it is (`_i`; `none` = not in the books). The sheet holds it in a hidden Song ID column.
- **To check:** the ⚠ chip lists Sunday songs whose number and title disagree, that fit several songs, or that aren't in the books, and pairs the books may hold twice. Resolve them there, or tap Later / Noted (kept in `meta/checks`). Same-song decisions are made in `song-catalogue.xlsx`; rebuild the compendium and remake `songs.json` afterwards.

## Clear and Copy a song line
While a day is in Edit, every filled line shows small **Clear** and **Copy** buttons beside its name.
- **Clear** empties every box on that line (title, key, hymn no., author, tune, composer, sol-fa, Skipped, Song ID). **Undo clear** stays beside the line until you type in any other box, edit a box on another day, or tap Done.
- **Copy** shows **Paste here** on every empty line of the same kind: any hymn line takes any other hymn line; a Psalm only goes to a Psalm, and an Ordinary (Kyrie, Gloria…) only to the same Ordinary. Open Edit on another day to copy there. Filled lines can't be picked. **Cancel copy** (or Esc) stops. After pasting, the message has an Undo for a few seconds.
- Move = Copy, then Clear.

## Sharing a Sunday
Share builds WhatsApp text: the day and date and the Sunday with its year (in capitals), the colour (and the Advent candle), the day's Themes (a box in the Sunday form, one per line), then each part in capitals with a blank line between parts. Songs are numbered 1. and 2. only when a part has two.

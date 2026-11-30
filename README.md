# Mass Ordinaries

A small web app for managing the Ordinaries of the Mass a choir knows and sings (Kyrie, Gloria, Credo, Sanctus, Agnus Dei), and picking what to sing each Sunday of the liturgical year.

- **Runs anywhere:** open it in Chrome or Safari on a phone or computer, and use "Install app" or "Add to Home Screen" to give it its own icon. It works offline and catches up when you're back online.
- **Data:** your own Firebase project (Firestore). Anyone with the link can view; only the editor's Google account can change things (see `firestore.rules`).
- **Excel:** `mac-helper/` keeps `~/Documents/Choir/Songs/Index/library-ordinaries.xlsx` in sync. It runs at login, after the Mac wakes, every 3 hours, and when you tap **Sync Excel now**. When the app and Excel change the same field, the app's value wins and Excel's is saved in `library-ordinaries-history.json`.

## Files
| File | What it is |
| --- | --- |
| `index.html` | The app |
| `config.js` | Firebase web settings and the editor's Google account |
| `backend.js` | Connects the app to Firebase (data, offline cache, Google sign-in) |
| `sw.js`, `manifest.webmanifest`, `icons/` | Installable-app and offline support |
| `firestore.rules` | Who may read and write (paste into Firebase > Firestore > Rules) |
| `mac-helper/` | Background Excel sync for the Mac |

## Mac helper
1. Firebase console > Project settings > Service accounts > **Generate new private key**. Save the file as `service-account.json` inside `mac-helper/` on your Mac. Never commit or share it.
2. Install Node.js LTS from https://nodejs.org if `node -v` doesn't work in Terminal.
3. In Terminal: `cd mac-helper && ./install.sh`
4. Check `~/.mass-ordinaries/helper.log`. If it says "Operation not permitted", allow `node` in System Settings > Privacy & Security > Full Disk Access.

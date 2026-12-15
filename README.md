# JiksChrono for iPhone (web app)

A client & project time tracker with a punch-in timer, time sheets, planned shifts with reminders,
and reports in six formats. It installs on the iPhone Home Screen from Safari and works offline.
Everything is stored on the phone; only shift-reminder **times** go to the reminder server
(`JiksChronoPush/`, at https://push.jikschrono.workers.dev).

## What's in this folder

| File | Purpose |
|---|---|
| `index.html` | App page, iPhone Home Screen settings, security policy |
| `styles.css` | Built stylesheet (from `tools/styles.src.css`) |
| `js/core.js` | Dates, durations, earnings, the timer, shifts, the reminder schedule (no screen code) |
| `js/store.js` | Storage on the phone (IndexedDB): app data and attachment files |
| `js/app.js` | Start-up, navigation, sheets, settings, backup/restore, entry/client/project editors |
| `js/screens.js` | Overview, Projects, Time Card, Time Sheets + calendar |
| `js/shifts.js` | Shifts calendar, shift editor (repeats, reminders), log hours from a shift |
| `js/export.js` | Reports: CSV, Excel, PDF, PowerPoint, text, image |
| `js/reminders.js` | Turning on notifications and keeping the reminder server's list of times current |
| `js/config.js` | Reminder server address and its public push key; the app version |
| `sw.js` | Service worker: offline app, shows reminders |
| `vendor/` | Lucide icons, SheetJS, jsPDF, PptxGenJS (with their licences), loaded from this site only |
| `tools/` | Not published: stylesheet build, icon maker, tests, local server |

## 1. Publish on GitHub Pages (once)

1. Sign in at github.com (turn on two-factor authentication: anyone who controls the account could change the app).
2. **New repository**, e.g. `jikschrono`, **Public**, Create.
3. **Add file → Upload files**: drag in everything in this folder **except `tools/`** (keep the `js`, `vendor` and `icons` folders). Commit.
4. **Settings → Pages**: Source "Deploy from a branch", branch `main`, folder `/ (root)`, Save.
   After a minute the app is at `https://YOUR-NAME.github.io/jikschrono/`.
5. Tell the reminder server to accept that site: in `JiksChronoPush/wrangler.toml` add
   `https://YOUR-NAME.github.io` to `ALLOWED_ORIGINS` (comma-separated, no path), then run
   `npx wrangler deploy` in `JiksChronoPush`.

## 2. Install on the iPhone

1. Open the GitHub Pages address in **Safari**.
2. Tap **Share → Add to Home Screen → Add**.
3. Open JiksChrono **from the Home Screen** (data and reminders live in that copy, not in Safari).

## 3. Turn on shift reminders (iOS 16.4 or later)

1. Shifts tab → **Turn on shift reminders**.
2. Enter the reminder key. It is in `JiksChronoPush\.secrets\reminder-key-readable.txt` on your PC
   (copy it to the iPhone with Notes, AirDrop or Universal Clipboard).
3. Tap **Turn on reminders** and allow notifications.
4. **Send a test notification** to check it arrives.

Reminders arrive up to about a minute late (the server checks once a minute). If you delete the
Home Screen app, turn reminders on again after reinstalling.

## Publishing an update

1. Change the files, and if you changed classes in HTML/JS rebuild the stylesheet:
   `cd tools && npm install && npx tailwindcss -c tailwind.config.js -i styles.src.css -o ../styles.css --minify`
2. Bump `CACHE_VERSION` in `sw.js` and `version` in `js/config.js`.
3. Upload the changed files to GitHub. Phones install the update the next time the app is opened.

## Testing on this PC

```powershell
node tools/test-core.mjs
node tools/serve.mjs
```

The second command serves the app at http://localhost:8123 (the reminder server accepts that address too).

## What is not in this version (compared with the Android app)

- Location at punch-in and nearby-workplace alerts (iPhone web apps can't use location in the background)
- Photo time-stamping, app lock with Face ID, public holidays, locked periods, edit reasons
- Monthly timesheet PDF with targets and vacation balance, spreadsheet import, German/Arabic
- Ongoing notification with Pause / Punch out buttons (not possible for iPhone web apps)

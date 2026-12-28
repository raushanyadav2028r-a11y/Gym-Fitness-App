# AG24 Fitness 1.3.4

Offline Windows x64 gym register for Bodh Gaya. See [the owner guide](OWNER-GUIDE.md) for installation and daily use. Original reference files are unchanged. Browser storage is never inspected. Export AG24-local-v2 JSON in the old register to migrate.

## Development

Use Windows PowerShell with Node.js 26 and npm 11 (tested on 26.15.1 and 11.21.3). Install and packaging may require network downloads. Installed operations run locally.

```powershell
npm install
npm run dev
npm run test
npm run build
npm run review
New-Item -ItemType Directory -Force .qa | Out-Null
node workflow.cjs
npm run dist:win
```

Dev builds then opens Electron, without a separate server. Close it before running UI automation. Use npm ci for a clean lockfile-based install. Run the screenshot suite before workflow.cjs. The workflow test uses a fictional screenshot as its replacement photo. Packaged checks use the following commands.

```powershell
node review.cjs ".\release\win-unpacked\AG24 Fitness.exe"
node workflow.cjs ".\release\win-unpacked\AG24 Fitness.exe"
```

Tests use temporary user directories. Use $env:AG24_QA='1' before npm run dev for a disposable register. Clear this variable for normal use. The setup file is release/AG24 Fitness Setup.exe. It is per-user and requests Start menu and desktop shortcuts.

For the versioned installer use `npm run dist:win -- --config.directories.output=release/1.3.4`. Keep release/win-unpacked from the 1.0 build for the upgrade test.

```powershell
node upgrade.cjs "release/win-unpacked/resources/app.asar" "release/1.3.4/win-unpacked/resources/app.asar" 1.0.0
node upgrade.cjs "release/1.1.0/win-unpacked/resources/app.asar" "release/1.3.4/win-unpacked/resources/app.asar" 1.1.0
node upgrade.cjs "release/1.2.0/win-unpacked/resources/app.asar" "release/1.3.4/win-unpacked/resources/app.asar" 1.2.0
node upgrade.cjs
node removal-ui.cjs "release/1.3.4/win-unpacked/AG24 Fitness.exe"
node preview-ui.cjs "release/1.3.4/win-unpacked/AG24 Fitness.exe"
node status-ui.cjs "release/1.3.4/win-unpacked/AG24 Fitness.exe"
node daily-ui.cjs "release/1.3.4/win-unpacked/AG24 Fitness.exe"
node layouts.cjs "release/1.3.4/win-unpacked/AG24 Fitness.exe"
node owner-ui.cjs "release/1.3.4/win-unpacked/AG24 Fitness.exe"
node fees-ui.cjs "release/1.3.4/win-unpacked/AG24 Fitness.exe"
node business-ui.cjs "release/1.3.4/win-unpacked/AG24 Fitness.exe"
```

## Business dashboard

finance.cjs aggregates actual payment rows from billing.cjs in integer paise. Dashboard, Payments and monthly reports use the same ledger. Activity reads the SQLite audit log. Reminder drafts are copied to the clipboard only on explicit user action. There is no messaging service.

Version 1.3.4 retains installation identity. It reads earlier SQLite formats. Removing a payment first makes a verified safety backup and then promotes the register to user_version 5 within the same transaction as the change. Reopened periods can carry outstanding balances across renewals. Surviving instalments use issuedBalance to preserve historical receipt information. Open modified registers with 1.3.4 or later. Demo uses a separate Demo/fitness.sqlite and a distinct SQLite application_id. Legacy sample profiles remain in the original database but the live view excludes them before calculating statistics. Production starts empty for new installs. Use the versioned build command to keep previous release folders intact.

## Receipt storage and output

The period fee remains the net amount in integer paise. The optional discount is added back to show the gross plan fee. Legacy transactions have no separate discount. Reprinting uses the payment row and current gym and member details without writing to the ledger. Expiry is inclusive. The stored calendar anchor determines the next renewal. Settings can store a signatory, an optional signature and up to 450 characters of terms. These settings or a nonzero discount trigger a backup and transactional version 4 marker on older registers. Prior versions cannot safely interpret these additional fields.

The receipt renderer uses the same local HTML and print CSS for preview, A4/A5 PDF and native printing. The fees-ui suite checks the actual PDF bounds, content and count. It intercepts native print dispatch to avoid sending test print jobs to a real printer.

## Code and data

- app.tsx and style.css contain React, TypeScript, local fonts, bilingual labels and responsive styles. Vite builds local assets. No remote fonts, external renderer services or payment gateway. The UI uses native HTML dialogs, React state, CSS transitions and native form controls. SQL boundary validation uses Zod.
- main.cjs handles window state, local-only IPC, file pickers, backup scheduling, CSV, printing and PDF. preload.cjs exposes one operation bridge. Renderer sandbox and isolation are enabled. Node integration is disabled. Network requests, navigation and pop-ups are blocked.
- store.cjs uses built-in SQLite. The Windows data folder is Electron userData, normally %APPDATA%\AG24 Fitness. It contains fitness.sqlite, bounds.json, backup.json and the default Backups folder. Automatic backups run at startup and check for a date change while the app is open. Changing directories resets the last-backup indicator. Backups use VACUUM INTO followed by validation. Protect this directory and all exported copies.
- Schema v2 remains readable without rewriting old records. The first partial collection creates a safety backup and advances the SQLite user version to 3 in the same transaction as the payment. The period stores earlier installments in parts and the final receipt in its original fields. Version 3 prevents old binaries from discarding installments. Schema v2 stores member profiles and unique full phones in members, ordered plan periods with embedded payment details in memberships, portraits in photos, preferences and member sequence in settings, and operation metadata in audit_log. Schema v1 inline portraits migrate on startup. Receipt UUIDs and the displayed prefix have unique indexes. Membership writes use BEGIN IMMEDIATE, revision checks and rollback. Fees use integer paise. dates.cjs implements IST dates, month-end clamping and billing anchors.
- JSON import preserves IDs and rejects conflicts. Full restore validates and rebuilds business records inside a transaction. The device's backup location, audit trail and high-water ID counter stay local. Automatic safety backups precede restores, sample cleanup and plan corrections.
- assets.cjs regenerates seed.json from the reference's individual portraits and creates the icon. No contact-sheet image is displayed. Only fictional profiles receive sample photos.

## Design review

The original browser app had useful portrait lookup, Hindi labels, calendar billing, an undo window and backup validation. Its storage depended on the browser, its destructive action permanently removed history, and collections had no separate register. The desktop version puts billing in a ledger, keeps archived profiles recoverable, and makes renewal available from each row.

Navigation and hierarchy drew on [Linear](https://linear.app/now/how-we-redesigned-the-linear-ui), [Fluent](https://fluent2.microsoft.design/components/web/react/core/nav/usage/), [Apple HIG](https://developer.apple.com/design/human-interface-guidelines/) and [Material desktop](https://m3.material.io/foundations/desktop/components). Search, views and filters drew on [Stripe](https://docs.stripe.com/dashboard/search), [Notion](https://www.notion.com/help/views-filters-and-sorts) and [Gymdesk](https://docs.gymdesk.com/en/help/docs/member-list).

## Boundaries

- Single machine and Windows user. Database and backups are unencrypted. No automatic retention cleanup. An offline backup on a separate drive is important.
- Record the initial installment with Part payment at registration. Use Collect for later collections. Renewal requires settling the existing period. No refunds or taxes. Historical receipts render with current gym and member details. Earlier plan history is preserved. Correction of a single-payment latest period changes its receipt after confirmation. Periods with instalments are locked. Undo logs the member ID. Selected payment removal is available after confirmation and a verified safety backup.
- Member metadata and history are held in memory for local filtering. Photos load by ID. Very large registers and backups can take time. The 3,000-member fixture is a database test without photos.
- Native file, date, validation and print controls may follow Windows locale. Short windows scroll. UI testing uses emulated viewport dimensions, not a physical DPI or Windows 10 matrix.
- No code-signing certificate is included. Test the installer, backup recovery and printer on the gym PC before going live. See TASKS.md for the verification record.
# Gym-Fitness-App

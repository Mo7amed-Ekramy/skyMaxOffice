# SkyMax Office Services

Local website for buffet orders, cleaning requests, and office administration. The site supports English, Arabic, and dark mode.

## Run locally

Use Node.js 24 or newer. Open PowerShell in this folder and run `npm.cmd ci` once to install dependencies. Start the site with `npm.cmd run dev`.

```powershell
npm.cmd ci
npm.cmd run dev
```

Open the local URL printed by Next.js, usually `http://127.0.0.1:3000`.

## Sign in

Use your employee code and four-digit birth year as your starting PIN. This applies to the super admin too. You can keep that PIN or select **Profile → Change PIN** to choose your own. A PIN you choose replaces the starting PIN. Custom PINs for admins must have six digits. Temporary PINs issued for account recovery prompt you to choose a new PIN at sign-in.

## Apply birth-year PINs to existing accounts in Neon

1. Back up the production database in Neon. Keep the Excel roster outside the folder you deploy. The import reads employee code (`الكود`) and date of birth (`تاريخ الميلاد`) from the first sheet and uses only the year to make each PIN hash.
2. Run `npm.cmd ci`. From the folder linked to your Vercel project, run the preview with Vercel's production environment variables.

   ```powershell
   $rosterFile = 'C:\path\to\employee-roster.xls'
   npx.cmd vercel env run -e production -- node scripts/apply-birth-year-pins.mjs $rosterFile
   ```

3. After the dry run matches every database account, deploy to the same Vercel project with `npx.cmd vercel deploy --prod`. Then apply the reset once.

   ```powershell
   npx.cmd vercel env run -e production -- node scripts/apply-birth-year-pins.mjs $rosterFile --apply
   ```

4. Sign in as an employee and as the super admin to verify the rollout. The import signs out existing sessions. Buffet and cleaning staff who use phone alerts need to enable them again after signing in.

If Vercel does not provide `DATABASE_URL` to the script, get the connection string for your production branch from **Neon → Connect** and save it as `DATABASE_URL` in `.env.neon-import`. Replace `npx.cmd vercel env run -e production -- node` in the commands above with `node --env-file=.env.neon-import`.

The update preserves employee codes, roles, menus, settings, and request history. A second run reports that the reset was already applied. To preview against a local SQLite copy, run `node scripts/apply-birth-year-pins.mjs $rosterFile --sqlite <path-to-office.sqlite>`.

## Local data — handle with care

- `data/local-office/office.sqlite` stores this copy's accounts, menu, requests, and service settings. **Never share this file or the `data/` folder.** Back it up on a schedule instead.
- Initial PIN lists (such as a `temporary-pins.csv` export) are credentials. Give each employee only their own PIN, over a private channel, and delete the list once every PIN has been handed out and changed. Do not keep a plaintext PIN list inside the project folder.
- `.env.example` lists optional settings, including the database path override.

## Sharing the project safely

Never zip or send the raw project folder — it can contain the database, PIN lists, and secrets. Build a clean copy that excludes all local data first:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\make-clean-release.ps1
```

On macOS/Linux: `bash scripts/make-clean-release.sh`. The result is `release/Office-Clean-clean.zip` with no `data/`, no PIN lists, and no `.env` files.

## Web Push keys

Phone alerts use a Web Push (VAPID) key pair. Keep the private key in the server's environment, not in the database:

```powershell
npx web-push generate-vapid-keys
```

Set the printed values as `OFFICE_PUSH_PUBLIC_KEY` and `OFFICE_PUSH_PRIVATE_KEY` (see `.env.example`). Existing installs that already generated keys into the database keep working until they migrate.

## Demo accounts (local development only)

A fresh, empty database no longer creates demo accounts automatically. To try the app locally with demo users, set `OFFICE_DEMO_SEED=1` before the first start. Each demo account then gets a random one-time PIN, printed once in the server console, which must be changed at first sign-in. Never set this on a shared or production instance.

## Check and build

```powershell
npm.cmd run typecheck
npm.cmd run build
```

To open the production build locally, stop the development server and run `npm.cmd start`.
"# skyMaxOffice" 

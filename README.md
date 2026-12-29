# Wealthline

A full-stack budgeting app with per-user accounts: income/expense tracking, monthly budgets by category, a 1-month / 1-year / retirement-goals view, and recurring bills.

- **Backend:** Node.js + Express, Postgres (via [Neon](https://neon.tech)'s serverless driver), cookie-based session auth (bcrypt + JWT)
- **Frontend:** React + Vite, charts via Recharts

Each person who signs up gets their own private set of categories, transactions, budgets, bills, and goals — nothing is shared between accounts.

Health is an opt-in section: people log their day, score up to 36 points and can play friends in a league by invite code. League members see team names, scores and records; the team you play that week also sees your points per category, never what you logged. The point rules live in one file, `server/health/scoring.mjs`, used by both the browser and the server.

Apple Health comes in through an iPhone shortcut people build from the steps in Health settings. It posts sleep, workouts and water to `/api/health-sync` with a private key; `server/health/phoneSync.js` turns the lines into daily totals, and `applySynced` in `scoring.mjs` keeps anything typed by hand.

Food is logged by describing it. `server/health/foodAi.js` asks an AI model which foods and how many grams, through Vercel's AI Gateway. The nutrition facts are then looked up in `server/health/foods.json` (per 100 g, from USDA SR28 and chain menus) and added up in code, and the food rule turns them into points, laid out like the USDA's Healthy Eating Index. To add a food, add a row; the prompt picks it up. On Vercel it needs no key: it uses the request's own OIDC token and the team's AI Gateway credit. Elsewhere set `AI_GATEWAY_API_KEY`. `FOOD_AI_MODEL` picks another model. Each account gets 30 descriptions a day, and if the AI can't answer people can still add servings by hand.

## Local development

You need a Postgres database to run this even locally — the app has no other storage backend.

A Neon project already exists for this app (project **wealthline**, id `long-pond-82796326`, `production` branch), and `server/.env` is already populated with its connection string plus a generated `JWT_SECRET` — both gitignored, never committed. If you're setting this up somewhere new:

1. Grab the connection string from the [Neon console](https://console.neon.tech) for that project (or create a new one), and put it in `server/.env` as `DATABASE_URL` (see `server/.env.example` for the full list of variables).
2. Install Node.js 18+, then:
   ```bash
   npm run install:all
   npm run dev
   ```

This starts the API on http://localhost:4000 and the web app on http://localhost:5173 (open that one). The Vite dev server proxies `/api` requests to the backend. `server/index.js` loads `server/.env` automatically via `dotenv`.

If the Neon CLI is installed (`npm i -g neon`), you can also regenerate the connection string with:
```bash
neon-env export --project-id long-pond-82796326 --branch production
```
(or set `NEON_PROJECT_ID=long-pond-82796326` and `NEON_BRANCH=production` as env vars first, then just `neon-env export`).

## Deploying to Vercel (recommended)

This is the cheapest good option: **Vercel's free Hobby tier + Neon's free Postgres tier = $0/month** for personal or small-group use, and Vercel auto-deploys every time you push to GitHub.

1. **Push this project to a GitHub repo** (create one at github.com if you don't have one, then `git init`, `git add`, `git commit`, and push — ask if you'd like help with this).
2. **Import the repo into Vercel**: https://vercel.com/new → select your GitHub repo. Vercel will read `vercel.json` and configure the build automatically — no manual settings needed.
3. **Set environment variables** in Vercel's Project Settings → Environment Variables — copy the values straight out of your local `server/.env`:
   - `DATABASE_URL` — the Neon connection string (already set up for the `wealthline` project, `production` branch)
   - `JWT_SECRET` — the random string already generated in `server/.env`, or generate a fresh one for production with `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`
4. **Deploy.** Vercel gives you a `https://<project>.vercel.app` URL — anyone can sign up from there. Every future `git push` redeploys automatically.

You don't need to set `CORS_ORIGIN` or `PORT` — the frontend and API share the same Vercel domain.

### Monthly recap emails

Users can turn on a monthly email recap in Settings. On the 1st–3rd of each month a Vercel Cron job (see `vercel.json`) calls `/api/reports/cron/monthly`, which emails last month's recap with an Excel attachment (live charts, suggestions, every transaction) to everyone who opted in. It needs these environment variables in Vercel:

- `RESEND_API_KEY` and `RESEND_FROM`: the email provider (also used for verification and password-reset emails).
- `APP_URL`: your site's address, used for the "Open Wealthline" and unsubscribe links.
- `CRON_SECRET`: any long random string. Vercel sends it with each cron call, and the endpoint refuses calls without it.

The same report can be downloaded or sent on demand from Settings.

### Why not GitHub or Vercel alone?

- **GitHub** hosts your code and (via GitHub Pages) only static sites — it can't run the Express backend or store data, so it's your source repo, not your app host.
- **Vercel** runs the backend as stateless serverless functions with no persistent disk, so this app can't use a local SQLite/file database there — that's exactly why the data layer here is Postgres (Neon) instead. With that in place, Vercel works well.

## Alternative: self-host with Docker

If you'd rather run this on your own server or a host like Fly.io/Railway/Render instead of Vercel, a `Dockerfile` is included. It still needs the same `DATABASE_URL` (Neon or any Postgres) and `JWT_SECRET` environment variables — no persistent volume is required since all data lives in Postgres, not on local disk.

```bash
docker build -t wealthline .
docker run -p 4000:4000 -e DATABASE_URL=... -e JWT_SECRET=... -e NODE_ENV=production wealthline
```

## Project structure

```
server/     Express API + Postgres (Neon) storage + auth — the app logic
api/        Single Vercel serverless function that re-exports server/app.js
client/     React app (Vite)
vercel.json Tells Vercel how to build the client and route /api/* to the function
Dockerfile  Alternative: builds both into one self-hostable image
```

# ARC

ARC is a private, single-learner web platform for structured software-engineering study. It keeps one skill active at a time, turns lessons into
scheduled self-recall revisions, offers guided practice with an AI coach, and adds interview preparation and an independent rebuild lab. All progress is
learner-attested: ARC records what the learner confirms and never claims to verify external work.

This repository contains the application code only. The real curriculum and learning materials are kept outside it; a small synthetic sample dataset
(`sample-content/`) lets anyone build, test and run the application locally.

## Features

- **Curriculum and learning:** a registry of skills with priorities and prerequisites, Markdown lessons, one active skill, milestone-based progress and
  content updates that never revoke earlier completion.
- **Revisions and daily plan:** six revisions per completed lesson (same day, +1, +3, +7, +14, +30 days), overdue and rescheduling handling, and a derived
  daily plan. All dates use a fixed IST calendar.
- **Practice:** exercises with three progressive hints, a protected reference solution, and an AI coach that guides without writing the solution.
- **Interview preparation:** skill-adaptive AI interviews, plus written-answer learning tracks (experience and communication) evaluated against hidden
  reference answers.
- **Independent rebuild lab:** exercises built in the learner's own editor, five completion checks, written-explanation evaluation and a permanently
  unlocked reference solution after the first completed run.
- **Dashboard:** what to do now, overdue work, progress and pending content updates.
- **Security by design:** private hints, answers and solutions never leave the server before they unlock; learner text is stored before any AI call and
  retried idempotently; secrets stay server-side.

## Architecture

```
client/            React single-page app (Vite build -> client/dist)
server/            Express API (TypeScript) + MongoDB (Mongoose); serves client/dist in production
sample-content/    Synthetic content for development and tests (validated and locked like real content)
scripts/           Build-time helper for retrieving private content
.github/           CI and release workflows
```

In production a single Node process serves both the API (`/api/v1/*`) and the built single-page app on one origin. Content is read from a directory
(`CONTENT_DIR`), validated against a release lock at startup, and served only through the API according to learner state.

## Technology

TypeScript, React 19, Vite, Tailwind CSS 4, React Router 7, Node.js 22, Express 5, MongoDB with Mongoose, Zod, Vitest, Testing Library and supertest.

## Local setup

Requirements: Node.js 22 and a MongoDB database (a local instance or an Atlas cluster you control).

```bash
npm ci --prefix server
npm ci --prefix client
cp .env.example server/.env      # then fill in MONGODB_URI and two different JWT secrets
npm run dev --prefix server      # API on http://localhost:5100
npm run dev --prefix client      # app on http://localhost:5180 (proxies /api to the API)
```

With no `CONTENT_DIR` set, the development server uses real content placed next to the application directory (`../content`) when it exists and the
synthetic `sample-content/` otherwise. Create the single learner account with `npm run create-user --prefix server`.

AI features need a Groq API key in `server/.env`; without one, everything else keeps working and the AI endpoints report that they are unavailable.

## Testing and quality checks

```bash
npm run typecheck        # server and client
npm run validate:sample  # validate the sample content against its release lock
npm test                 # server (in-memory MongoDB) and client (jsdom) test suites
npm run build            # client and server production builds
```

The test suites use synthetic data only and need no external services (the first server run downloads a test MongoDB binary).

## Production build and start

```bash
npm run install:all && npm run build
NODE_ENV=production CONTENT_DIR=<private content directory> APP_ORIGIN=https://<your-origin> ... npm start
```

Production is strict: it requires `CONTENT_DIR`, never falls back to the sample content, requires https origins, at least 32-character secrets,
and refuses to start if the content release is invalid. The server trusts one reverse-proxy hop, sets `Secure` cookies and sends security headers.

## Release workflow

- Work happens on feature branches and pull requests; **CI** (typecheck, tests, builds, sample-content validation) runs on every pull request and on
  every push to `master`. CI needs no secrets.
- A release is a version tag (`vMAJOR.MINOR.PATCH`) on a commit that is part of `master`. The **Release** workflow re-validates that exact commit and then
  deploys it by its commit SHA. Automatic deploys on the hosting service stay disabled.
- Real learning content is retrieved from a separate private repository at build time with a read-only credential configured outside this repository.
  `content-ref.txt` pins the exact content commit, so every release is reproducible and content updates are part of a reviewed change.

## Repository layout notes

Private documentation, credentials and real content are intentionally not part of this repository (see `.gitignore`). `.env.example` lists every
configuration variable with placeholders only.

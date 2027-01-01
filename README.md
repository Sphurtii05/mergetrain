# MergeTrain

MergeTrain is a merge-queue simulator for JSON configuration changes. Developers submit ordered edits, preview them against the current main configuration, and watch the queue merge or reject them in a train-themed interface.

## Why the `dbUrl` example breaks

The initial seed configuration uses `dbUrl` in `database.json` and `orders.json`:

```json
{
  "database.json": {
    "connection": {
      "dbUrl": "mongodb://db.example/shop"
    }
  },
  "orders.json": {
    "port": 4001,
    "database": {
      "$ref": "database.json#/connection/dbUrl"
    }
  }
}
```

Example A renames `dbUrl` to `databaseUrl` and updates the reference in `orders.json`. Example B then adds a new reference to `database.json#/connection/dbUrl`.

When A and B are queued in that order, A merges successfully and creates a new main version. B is then checked against the merged main configuration and rejected because `dbUrl` no longer exists. Its report contains a missing-reference/`dbUrl` validation reason. This is intentional: it demonstrates how an earlier change can invalidate a later change.

## Features

- User registration and login with JWT authentication
- Draft and rejected-change editing
- JSON edits expressed as a file, JSON Pointer path, and value
- Change preview against the current main configuration
- Ordered submission to one merge queue
- Automatic queue-worker processing
- JSON clone, edit, and validation checks in Node.js worker threads
- Stale-edit detection when a change's snapshot differs from the value being changed
- Merge, reject, retest, and wait decisions
- Duplicate-worker claim protection and expired-job lease recovery
- Crash recovery between main-version creation and change-status updates
- Live train-themed signal board with merged and rejected histories
- Example A/B workflow for the `dbUrl` reference scenario

## Architecture

```text
React/Vite client
       |
       | HTTP /api/*
       v
Express server
       |
       +-- JWT auth routes
       +-- Change routes
       +-- Main-version route
       |
       v
MongoDB/Mongoose
       |
       v
Queue worker (1 second interval)
       |
       +-- creates snapshot-based check jobs
       +-- atomically claims jobs with 30-second leases
       +-- runs apply/validate in Node worker threads
       +-- applies queue decisions
       +-- creates the next main version
```

The server stores changes and main configurations as JSON strings in MongoDB. The queue worker processes only `queued` changes and coordinates work through `CheckJob` records.

### How queue decisions work

1. The worker sorts the queue by `queuePosition` and builds each change's snapshot from the current main version plus every preceding change.
2. It creates one check job per change. Job identity includes the main version, change revision, and preceding change IDs/revisions.
3. Duplicate workers use atomic MongoDB updates to claim a job. Running jobs can be reclaimed after their lease expires.
4. A worker thread applies each change to its JSON files and runs validation.
5. The worker matches each completed result to the exact main version, change revision, and preceding-ID snapshot.
6. Queue decisions are:
   - `merge`: merge the first passing change and create the next main version.
   - `eject`: reject the first failing change and remove it from the queue.
   - `retest`: mark changes behind a rejection for another check after queue state changes.
   - `wait`: stop processing until the first uncompleted result is available.

A change also fails when an edit targets a value that no longer matches the change snapshot. In that case, the result reports a stale-edit reason.

## Tech stack

**Server**

- Node.js ES modules
- Express 5
- MongoDB and Mongoose 9
- JSON Web Tokens
- bcryptjs
- dotenv
- Vitest and Supertest
- Node.js worker threads

**Client**

- React 19
- Vite 8
- Tailwind CSS 4
- Motion
- React Three Fiber
- Drei
- Three.js

## Setup

### Prerequisites

- Node.js and npm
- A MongoDB server

### 1. Configure environment variables

Copy `.env.example` to `.env` and replace the example values:

```bash
cp .env.example .env
```

The repository expects:

```text
MONGODB_URI=mongodb://localhost:27017/mergetrain
JWT_SECRET=replace-with-a-long-random-secret
PORT=3000
```

`server/src/server.js` requires both `MONGODB_URI` and `JWT_SECRET`. Use a real random JWT secret outside local development.

### 2. Install dependencies

Install root/server dependencies and client dependencies:

```bash
npm install
npm install --prefix client
```

### 3. Seed the initial main version

```bash
npm run seed
```

Seeding creates the initial JSON configuration containing the `dbUrl` reference. It does not replace an existing main version.

### 4. Start the server

```bash
npm start
```

The server listens on `PORT`, defaulting to `3000`.

### 5. Start the client

In another terminal:

```bash
npm run dev --prefix client
```

The Vite client listens on the address printed by Vite. Its `/api` proxy currently points to `http://localhost:5000`, while `.env.example` defaults the server to port `3000`. To use the example setup, either run the server on port `5000` or update `client/vite.config.js` to proxy `/api` to the server's actual port.

## API endpoints

All routes except registration and login require `Authorization: Bearer <token>`.

### Authentication

| Method | Endpoint | Purpose |
| --- | --- | --- |
| `POST` | `/api/auth/register` | Register a developer and return a JWT |
| `POST` | `/api/auth/login` | Authenticate and return a JWT |

### Main configuration

| Method | Endpoint | Purpose |
| --- | --- | --- |
| `GET` | `/api/main` | Get the current main version and JSON files |

### Changes

| Method | Endpoint | Purpose |
| --- | --- | --- |
| `POST` | `/api/changes` | Create a draft change |
| `GET` | `/api/changes` | List changes |
| `GET` | `/api/changes/:id` | Get one change |
| `PUT` | `/api/changes/:id` | Update a draft or rejected change |
| `POST` | `/api/changes/:id/preview` | Preview edits; optionally provide `baseFiles` |
| `POST` | `/api/changes/:id/submit` | Submit a draft or rejected change to the queue |

## Tests

Run the complete test suite once with:

```bash
npm test -- --run
```

Actual result:

```text
Test Files  5 passed (5)
Tests       49 passed (49)
Duration    11.00s
```

The suite passed these test files:

- `server/src/domain/queue.test.js`
- `server/src/domain/configuration.test.js`
- `server/test/queueWorker.test.js`
- `server/test/changes.test.js`
- `server/test/auth.test.js`

## Screenshots

The repository currently has no `docs/screenshots/` directory or images to embed.

docs/screenshots/preview.png
docs/screenshots/rejected.png
docs/screenshots/main.png

## Known limitations

- Changes operate only on JSON files stored as JSON strings.
- The implementation does not use real Git branches, commits, diffs, or merge commits.
- There is one global queue; branches and multiple repository queues are not supported.
- The client polls `/api/changes` and `/api/main` every 3 seconds instead of using WebSockets or server-sent events.
- The queue board uses React Three Fiber and Three.js, so the 3D bundle is large and can fall back to the 2D scene when rendering fails.
- The queue worker runs inside the server process and polls every second.
- MongoDB is a runtime dependency; the fake models used by tests are not an embedded database.
- The client API proxy mismatch is a setup issue: `.env.example` uses port `3000`, while `client/vite.config.js` proxies to port `5000`.

## CodeZero Activities


I used CodeZero to plan and implement one phase at a time. I also used a separate AI assistant for planning and review.

### 1. Queue decision logic
- Asked: a pure function to merge, reject, retest or wait, with tests.
- Helped: generated the function and tests.
- Checked: review found a late stale result could overwrite a current one.
- Changed: results are matched on revision, main version and changes ahead. The new test failed first (28 passed, 1 failed).
- Outcome: all 29 tests passed.

### 2. Authentication backend
- Asked: Express server, models, registration and login.
- Helped: generated routes, middleware and tests.
- Checked: 37 tests passed; tried registration and login in Postman.
- Changed: before approval, required developer-only sign-up and expiring tokens.
- Outcome: login works with MongoDB Atlas.

### 3. Queue worker
- Asked: leased check jobs, worker threads and safe merging.
- Helped: generated the worker and tests.
- Checked: 48 tests passed; ran the `dbUrl` example against Atlas.
- Outcome: A merged and B was rejected.

### 4. Frontend and 3D railway
- Asked: React screens, then a 3D queue scene with a 2D fallback.
- Helped: generated the pages and scene.
 - Checked: ran the `dbUrl` example in the browser; one change merged and the other was rejected with the missing reference shown.
- Changed: the dashboard crashed on a rejected change with no saved reason, so I handled that case. I also asked for a train animation, first in 2D and then in 3D.
- Outcome: the queue shows merged and rejected changes with reasons, and the client production build passes.
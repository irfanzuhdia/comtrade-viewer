# COMTRADE Viewer

A web reader for power-system disturbance recordings. Drop in the `.cfg` + `.dat` pair (or a `.zip`) that a protection relay or fault recorder exports in the IEEE C37.111 COMTRADE format. You get the voltage and current oscillogram, when the fault started and cleared, symmetrical components, and a first guess at the fault type (AG, BC, ABC, …). It replaces opening a vendor tool just to answer "what happened on this feeder?".

The interface is in Indonesian, for protection engineers in Indonesia.

![Analysis view of a synthetic phase-A-to-ground fault](docs/screenshot-analysis.png)

## What it does

- **Parses COMTRADE 1991/1999/2013**: ASCII, BINARY, BINARY32 and FLOAT32 data, the `timemult` factor, missing-value sentinels, and the `0xFFFFFFFF` "no timestamp" marker (sample times are then rebuilt from the sampling rate).
- **Maps channels** to phases A/B/C/N from the unit and phase columns (kV/kA normalised). Without a neutral channel it computes the residual 3I0.
- **Finds the event** with a one-cycle sliding RMS against a pre-fault baseline. It reports inception, clearing time and duration.
- **Extracts protection quantities**: full-cycle DFT phasors, Fortescue positive/negative/zero sequence (I1, I2, I0, V1, V2, V0), peak currents, voltage sag, trip delay from the TRIP channel.
- **Classifies the fault** with explicit rules on those quantities. This is not a trained model. The score is a fixed heuristic per rule branch, and the UI says so.
- **Keeps files in the browser.** Parsing and analysis run client-side. Nothing is uploaded unless you press *Simpan & buat tautan* (save and share), which stores a downsampled copy (≤ 4,000 points) and returns an unguessable link.
- **Optional history**: sign in with Google to see the recordings you saved. Admins manage who has admin rights.

## How it works

```
.cfg + .dat / .zip
   │  lib/client/loadFiles.ts   size limits, ZIP pairing, zip-bomb guard
   ▼
lib/comtrade/parser.ts          IEEE C37.111 → typed record (+ warnings)
   ▼
lib/features/extractor.ts       sliding RMS → event window → phasors → sequence components
   ▼
lib/ai/classifier.ts            rule-based fault type + evidence
   ▼
components/AnalysisView.tsx     canvas oscillogram, diagnosis, quantities      (all in the browser)
   │
   └─ optional ─▶ POST /api/records   validated, ≤ 2 MB → PostgreSQL (or a local JSON file in dev)
```

Design notes:

- **Parsing errors are user-facing.** A truncated `.cfg`, swapped files or an unknown format raise `ComtradeParseError` with a message the UI shows as is. Recoverable issues (skipped rows, sample-count mismatch) become `record.warnings`.
- **Large files stay responsive.** Limits on channels and samples are checked before allocating. The chart draws one min/max line per pixel column, so a 2-million-sample record renders as fast as a short one without hiding fault peaks.
- **The server trusts nothing from the client.** Record payloads are stream-read with a size cap and validated field by field, and only known fields are copied. IDs are server-generated UUIDs. The uploader's email is only returned to the owner or an admin.
- **Server code stays on the server.** Modules that touch secrets (`lib/db.ts`, `lib/session.ts`, `lib/auth.ts`, `lib/http.ts`) import `server-only`, so importing them from a client component fails the build. The only env value that reaches the browser is the public Google client ID.
- **Sign-in** uses Google's implicit flow. The server checks the access token with Google's `tokeninfo` endpoint, requires the token audience to match this app's client ID and the email to be verified, then sets an HMAC-signed, `httpOnly` session cookie. No token is kept in `localStorage`. Sign-in attempts and record creation are rate-limited per IP.

## Stack

Next.js 16.5 (App Router) · React 19.3 · TypeScript 7 · Tailwind CSS 4 · Bun (runtime, package manager, test runner) · PostgreSQL via `pg` · JSZip · lucide-react · ESLint 10

## Running it locally

Requires [Bun](https://bun.sh) 1.1+.

```bash
bun install
bun run dev            # http://localhost:3000
```

No configuration is needed to try it. Click one of the synthetic samples on the home page, or open the files in [`public/samples/`](public/samples). Without `DATABASE_URL`, saved records go to a local `disturbances_store.json`. Without a Google client ID, sign-in is disabled.

To enable everything, copy the template and fill it in:

```bash
cp .env.example .env.local
```

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | PostgreSQL connection string. Tables are created in schema `comtrade_reader` on first use. |
| `DATABASE_SSL_REJECT_UNAUTHORIZED` | `true` to require a verified TLS certificate from the database. |
| `NEXT_PUBLIC_GOOGLE_CLIENT_ID` | Google OAuth client ID (Web application). Public by design; also used server-side to check the token audience. |
| `SESSION_SECRET` | ≥ 32 characters, signs the session cookie. Required in production (`openssl rand -hex 32`). |
| `ADMIN_EMAIL` | Google account that becomes super admin. |

## Scripts

```bash
bun run typecheck      # tsc --noEmit (TypeScript 7)
bun run lint           # ESLint 10, next/core-web-vitals + typescript
bun audit              # known vulnerabilities in dependencies (0 at the time of writing)
bun test               # parser, analysis and payload validation tests
bun run build          # production build
bun run samples        # regenerate public/samples (deterministic)
```

`typescript` is aliased to `@typescript/typescript6` because typescript-eslint does not support TypeScript 7 yet. `tsc` still runs 7.0 via `@typescript/native`. This follows the TS 7.0 release notes.

## Sample data

Everything in `public/samples/` is **synthetic**. It comes from a simple 20 kV / 50 Hz feeder model with a decaying DC offset during the fault and seeded noise, in `lib/comtrade/samples.ts`. Station and device names are placeholders. No real substation recording is included in this repository.

| File | Fault | Format |
| --- | --- | --- |
| `synthetic-ag-ascii` | Phase A to ground | ASCII |
| `synthetic-bc-binary` | Phase B to phase C | BINARY |
| `synthetic-abc-ascii` | Three-phase | ASCII |
| `synthetic-normal-ascii` | No fault | ASCII |

## Limitations

- The classifier thresholds suit distribution feeders and are not calibrated on a labelled dataset. Treat the result as a starting point for an engineer, not a verdict.
- Only the first sampling rate is used when a file declares several. Times then come from the timestamps.
- Rate limiting is in-memory per server instance. Behind several instances, use a shared store.

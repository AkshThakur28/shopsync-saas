# ShopSync frontend

React and TypeScript single-page application. For setup see the [root README](../README.md#full-setup), for the design [ARCHITECTURE.md](../ARCHITECTURE.md#8-frontend).

## Commands

```bash
npm install
cp .env.example .env
npm run dev       # http://localhost:3000
npm test          # unit tests (Node test runner via tsx)
npm run lint      # type check
npm run build     # production build in dist/
```

## Environment variables

| Variable | Default | Description |
|---|---|---|
| `VITE_API_BASE_URL` | `http://localhost:8000/api/v1` | Backend URL |
| `VITE_DATA_MODE` | `sample` | `sample` uses built-in data; `api` uses the backend |

Vite reads these at startup, so restart it after a change. The sign-in page can also switch mode, but after a reload `VITE_DATA_MODE` applies again.

## Structure

| Path | Purpose |
|---|---|
| `src/services/api.ts` | Fetch wrapper: bearer token, error parsing, session expiry |
| `src/services/*.service.ts` | One module per resource. Maps API responses to UI types, and implements sample mode |
| `src/context/AuthContext.tsx` | Session, data mode, workspace switching |
| `src/utils/permissions.ts` | Mirrors the backend role rules to show or hide controls. The backend enforces them |
| `src/data/sampleData.ts` | Sample data, never mixed with API data |

## Behaviour worth knowing

- In live mode, values the API does not provide are shown as "—", not guessed.
- The access token is kept in `sessionStorage`, or `localStorage` with "Remember me". See the security limitations in [ARCHITECTURE.md](../ARCHITECTURE.md#12-limitations-and-next-steps).
- Switching workspace requests a new token, because the tenant is part of it.

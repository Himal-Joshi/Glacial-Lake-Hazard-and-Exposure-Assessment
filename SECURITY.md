# Security Policy

## Scope

This repository hosts a **static, client-only web application** (`web/`). It has:
- No backend server or database
- No authentication, user accounts, or sessions
- No API keys, tokens, or secrets in code or build artifacts
- No analytics, tracking scripts, or external font CDNs

## Third-Party Network Requests

- In **Online Maps** mode, the browser loads raster tiles directly from:
  - Esri World Imagery (`server.arcgisonline.com`)
  - OpenStreetMap / OpenTopoMap (`tile.opentopomap.org`)
  - CARTO Positron (`a.basemaps.cartocdn.com`)
- In **Offline Atlas** mode, **zero** external network requests are made; all polygons, time series, model metrics, and featured Sentinel-2 imagery are served locally.

## Dependencies

- Runtime dependencies (`echarts`, `maplibre-gl`, `react`, `react-dom`) are pinned to exact versions in `web/package.json` and locked via `web/package-lock.json`.
- GitHub Pages deployment (`deploy-pages.yml`) runs strictly on `push` to `main` or manual dispatch, with minimal permissions (`contents: read`, `pages: write`, `id-token: write`).

## Reporting a Vulnerability

If you discover a security issue (for example, a vulnerable dependency, unsafe HTML injection, leaked credential, or GitHub Actions permission issue):

1. **Do not** open a public issue containing exploit details or sensitive data.
2. Report it privately through GitHub **Security → Report a vulnerability** on this repository (or contact the maintainer directly).
3. Include affected file paths, steps to reproduce, and potential impact.

Fixes will be validated with `npm audit --omit=dev` and `npm run build` before updating `main`.

## Supported Versions

Only the latest commit on the `main` branch receives updates and security fixes.

# Contributing

Vellum is open source (AGPL-3.0). Forks and self-hosted deployments are
welcome — please credit [PKS-Randy-Magnum](https://github.com/PKS-Randy-Magnum)
and link to [the upstream repo](https://github.com/PKS-Randy-Magnum/vellum).

## Philosophy

Vellum is intentionally lightweight and publishing-forward. Contributions should preserve:

- a professional UX
- minimal dependencies
- a small, comprehensible codebase

## Development setup

```bash
cd /opt/vellum
npm ci
cp .env.example .env
node app.js
```

## Pull requests

- Keep changes small and focused
- Include a short test plan in the PR description
- Avoid introducing new dependencies unless clearly justified


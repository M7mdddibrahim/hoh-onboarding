# Hands of Hope PT: Welcome Tour

An interactive 3D onboarding tour for new hires: globe → Egypt back-office street (one building per team, in patient-journey order) → New York clinics map.

## Edit the text
All wording, departments, order and clinic addresses are in `src/content.js`. Change a department's text or move it in the list, and the street updates automatically.

## Run locally
```
npm install
npm run dev
```

## Publish
`npm run build` creates a static site in `dist/`. Copy that folder to any web server, or put it on GitHub Pages:
a repo named `hoh-onboarding` is served at `https://<user>.github.io/hoh-onboarding/`, alongside your existing `<user>.github.io` portfolio.

Note: this tour's content is public on GitHub Pages. Keep internal-only details on the company server.

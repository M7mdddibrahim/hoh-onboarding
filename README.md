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
Live at https://m7mdddibrahim.github.io/hoh-onboarding/ (GitHub Pages, served from the `gh-pages` branch, built files only).

To publish an update:
```
npm run build
cd dist
git init -b gh-pages && git add -A && git commit -m "Deploy" && git push -f https://github.com/M7mdddibrahim/hoh-onboarding.git gh-pages
```
Then delete `dist/.git`. Commit source changes to `main` as usual. The site is public: keep internal-only details out of `src/content.js`.

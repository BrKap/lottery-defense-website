# Lottery Defense calculator

Use Node.js 22 and npm. Run `npm ci` and `npm run dev`, then open the local URL shown by Vite. The calculator starts at `/euna/calculator`.

## Release checks

- `npm run test:calculator` runs the calculator regression suite.
- `npm run validate:calculator-data` checks units, recipes, jewels and wave data.
- `npm run build` creates the static site in `dist/`. Use `npm run preview` to check the build.

GitHub Pages deploys from `main` after these checks. The workflow sets `SITE_BASE` to the Pages mount and copies the built index to `404.html` for direct links.

The shared WebAssembly module is checked in so building the website does not require Rust. After Rust changes, install the Rust target `wasm32-unknown-unknown` and run `npm run build:optimizer`.

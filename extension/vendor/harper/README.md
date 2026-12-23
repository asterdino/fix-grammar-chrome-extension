# Harper

Offline English grammar checker, used for the red underlines. Unmodified files from the
[`harper.js`](https://www.npmjs.com/package/harper.js) npm package, version **3.2.0**, by Automattic.
Licensed under Apache-2.0 (see `LICENSE`).

Only the "slim" build is included, and only `background.js` loads it.

To update: run `npm pack harper.js`, unpack it, copy `dist/index.js`, `dist/BinaryModule-*.js`,
`dist/harper_wasm_slim_bg.wasm` and `LICENSE` here, then change the version above.

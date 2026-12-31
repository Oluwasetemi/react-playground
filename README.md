# React Playground

Write React and TypeScript in the browser and see the result as you type. There is no backend: code is compiled in the page, and the whole project is stored in the URL so you can share it as a link.

## Features

- **Multi-file projects** with TypeScript, JSX, CSS, JSON and image assets
- **Monaco editor** with React types, auto-imports and go to definition
- **Live preview** in a sandboxed iframe, with console output and runtime errors
- **React version picker** and a switch between development and production builds
- **SSR mode** that renders your app to HTML, shows the output and hydrates it
- **Output tabs** for the compiled JS (with source map), CSS and import map
- **Shareable links** and **ZIP export** as a Vite project

## Run it locally

You need Node.js 22.18 or later and [pnpm](https://pnpm.io/installation) 12.

```bash
git clone https://github.com/Oluwasetemi/react-playground.git
cd react-playground
pnpm install
pnpm dev
```

Then open the URL Vite prints, usually http://localhost:5173.

An internet connection is required even in development, because Babel, React and the type definitions are loaded from CDNs.

| Command | What it does |
| --- | --- |
| `pnpm dev` | Start the development server |
| `pnpm test` | Run the unit tests |
| `pnpm build` | Type-check and build to `dist/` |
| `pnpm preview` | Serve the production build locally |

## Using the playground

- **Add a file:** type a name such as `Button.tsx` in the `+ file` box and press Enter.
- **Rename a file:** double-click its tab.
- **Save manually:** turn AutoSave off, then press Ctrl+S or Cmd+S to update the preview.
- **Share:** click the share button to copy the link. Anyone with the link can read all the code in the project, so leave out secrets.

### Adding npm packages

Open `import-map.json` in the editor and map the package name to a browser-ready URL:

```json
{
  "imports": {
    "canvas-confetti": "https://esm.sh/canvas-confetti"
  }
}
```

For packages that depend on React, add `?external=react,react-dom` to the esm.sh URL so they use the playground's copy of React.

## Limitations

- The preview has no access to `localStorage`, `sessionStorage` or cookies, because its iframe is isolated from the page.
- SSR mode runs in the browser, so `window` and `document` exist. Code that works there can still fail on a real server.
- All CSS files apply globally, whether or not they are imported.
- ZIP export does not add packages from your import map to `package.json`. Install those yourself after exporting.

## How it works

1. Babel compiles each file in the browser.
2. Relative imports are rewritten, and each file becomes a blob URL inside the preview iframe.
3. An import map connects those files to React and any other packages, served by [esm.sh](https://esm.sh).

TypeScript runs in web workers to keep typing responsive.

| Path | Contents |
| --- | --- |
| `src/repl/` | Project state, compiler, import maps and URL encoding |
| `src/monaco/` | Editor setup, type loading and the TypeScript worker |
| `src/components/` | Interface, including the preview |
| `src/download/` | ZIP export and its project template |

## Credits

The starter project is adapted from Vite's [create-vite](https://github.com/vitejs/vite/tree/main/packages/create-vite) React template, which is MIT licensed.

## License

[MIT](LICENSE)

# ThreadSaver

ThreadSaver exports open AI chat threads as clean transcripts, real code files, link indexes, manifests, and browser extension archives.

Supported providers include ChatGPT, Claude, Gemini, Grok, Perplexity, Poe, and Copilot. ChatGPT, Claude, Gemini, and Grok have provider-aware message selectors.

## One-Line Install

After publishing this repo to GitHub, the install command is:

```sh
bash -c "$(curl -fsSL https://raw.githubusercontent.com/H-XX-D/threadsaver/main/scripts/install.sh)"
```

For any repo location:

```sh
THREADSAVER_REPO=https://github.com/H-XX-D/threadsaver.git bash -c "$(curl -fsSL https://raw.githubusercontent.com/H-XX-D/threadsaver/main/scripts/install.sh)"
```

The installer clones or updates ThreadSaver at `~/.local/share/threadsaver`, installs the `threadsaver` CLI into `~/.local/bin`, builds the Chrome extension package, and generates the Safari Xcode wrapper on macOS when Xcode's Safari converter is available.

Installer variables:

- `THREADSAVER_REPO`: Git repository URL.
- `THREADSAVER_HOME`: install directory.
- `THREADSAVER_BIN_DIR`: CLI symlink directory.
- `THREADSAVER_REF`: branch or tag. Defaults to `main`.
- `THREADSAVER_SKIP_CHROME=1`: skip Chrome package build.
- `THREADSAVER_SKIP_SAFARI=1`: skip Safari wrapper generation.
- `THREADSAVER_RUN_TESTS=1`: run tests during install.

After install:

```sh
threadsaver list
threadsaver pull --out ~/Desktop/thread-exports --timeout-ms 60000
```

## What It Exports

- `transcript.md`: readable Markdown transcript with messages and fenced code blocks.
- `files/*`: extracted code blocks as real files.
- `assets/links.md`: links referenced in the thread.
- `assets/images/*`: large images when optional image mode can fetch them.
- `assets/image-links.md`: image URLs that the browser or site would not allow the extension to download.
- `manifest.json`: machine-readable index of messages, extracted files, links, and image results.

Code filenames are inferred from common patterns:

- `// filename: src/app.ts`
- `# file: script.py`
- `<!-- path: index.html -->`
- nearby labels like `src/App.tsx`
- otherwise `snippet-001.js`, `snippet-002.py`, etc. based on detected language.

Unlabeled Python blocks are detected by source patterns such as `import`, `def`, `class`, `print(...)`, and `if __name__ == "__main__":`, so Python scripts are saved as `.py` files even when the chat page exposes no language metadata.

## Chrome Extension

Build the Chrome package:

```sh
npm run make:chrome
```

Outputs:

- unpacked extension: `dist/chrome-extension/`
- ZIP package: `dist/threadsaver-chrome.zip`

Load locally:

1. Open `chrome://extensions`.
2. Enable Developer mode.
3. Click Load unpacked.
4. Select `dist/chrome-extension/`.

## Safari Extension

Build the Safari wrapper:

```sh
npm run make:safari
```

The Safari wrapper project is generated at `build/ThreadSaver/`.

Then:

1. Open the generated Xcode project.
2. Run the macOS app target once.
3. Open Safari Settings, then Extensions.
4. Enable `ThreadSaver`.
5. Grant access to the sites you want it to export from.

## CLI Pull From Open Safari Tabs

ThreadSaver can pull conversations already open in Safari:

```sh
npm run list
npm run pull -- --out ~/Desktop/thread-exports
```

Useful commands:

```sh
threadsaver list
threadsaver list --all-tabs
threadsaver pull --frontmost
threadsaver pull --index 0 --out ./exports
threadsaver pull --index 0 --timeout-ms 60000
```

`pull` uses Safari automation to read the current DOM of each open chat tab. Safari must allow this:

1. Safari Settings > Advanced > enable developer features.
2. Develop > Allow JavaScript from Apple Events.
3. macOS may also ask whether Terminal can control Safari.

If a busy chat tab does not respond to Safari automation, reload that tab and retry, or increase `--timeout-ms`.

## Browser Limitation

WebExtensions cannot reliably write an arbitrary folder directly to disk from a page. The extension uses a `.zip` archive as the portable folder export format. Finder opens the ZIP as a normal folder after extraction.

Image export is best effort. Some chat sites serve images behind short-lived URLs or CORS rules; those failures are recorded in `assets/image-links.md` and `manifest.json`.

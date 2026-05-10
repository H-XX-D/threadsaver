const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");

const cli = require("../cli/threadsaver");

assert(cli.isLikelyChatTab({ url: "https://chatgpt.com/c/abc", title: "Example" }));
assert(cli.isLikelyChatTab({ url: "https://claude.ai/chat/abc", title: "Example" }));
assert(cli.isLikelyChatTab({ url: "https://gemini.google.com/app/abc", title: "Example" }));
assert(cli.isLikelyChatTab({ url: "https://grok.com/chat/abc", title: "Example" }));
assert(cli.isLikelyChatTab({ url: "https://x.com/i/grok", title: "Grok" }));
assert(!cli.isLikelyChatTab({ url: "https://example.com/docs", title: "Docs" }));

const parsed = cli.parseArgs(["pull", "--frontmost", "--out", "tmp-out"]);
assert.strictEqual(parsed.command, "pull");
assert.strictEqual(parsed.options.frontmost, true);
assert(parsed.options.outDir.endsWith("tmp-out"));

const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "threadsaver-cli-"));
try {
  const folder = cli.writeCaptureFolder(
    {
      title: "Fixture Chat",
      url: "https://chatgpt.com/c/test",
      exportedAt: "2026-01-02T03:04:05.000Z",
      messages: [
        { index: 0, role: "user", text: "Please create a script." },
        { index: 1, role: "assistant", text: "Here is the script." }
      ],
      codeBlocks: [
        {
          index: 1,
          messageIndex: 1,
          role: "assistant",
          language: "javascript",
          path: "src/index.js",
          code: "console.log('ok');"
        }
      ],
      links: [{ messageIndex: 1, role: "assistant", text: "Example", href: "https://example.com" }],
      images: [{ messageIndex: 1, role: "assistant", alt: "Preview", src: "https://example.com/image.png" }]
    },
    { browser: "Safari", windowIndex: 0, tabIndex: 0, title: "Fixture Chat", url: "https://chatgpt.com/c/test" },
    tempRoot
  );

  assert(fs.existsSync(path.join(folder, "transcript.md")));
  assert.strictEqual(fs.readFileSync(path.join(folder, "files/src/index.js"), "utf8"), "console.log('ok');");
  assert(fs.existsSync(path.join(folder, "assets/links.md")));
  assert(fs.existsSync(path.join(folder, "assets/image-links.md")));

  const manifest = JSON.parse(fs.readFileSync(path.join(folder, "manifest.json"), "utf8"));
  assert.strictEqual(manifest.counts.messages, 2);
  assert.strictEqual(manifest.counts.codeBlocks, 1);
} finally {
  fs.rmSync(tempRoot, { recursive: true, force: true });
}

console.log("cli tests passed");

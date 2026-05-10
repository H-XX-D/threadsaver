const assert = require("assert");
const childProcess = require("child_process");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const root = path.resolve(__dirname, "..");
const source = fs.readFileSync(path.join(root, "extension/src/exporter.js"), "utf8");
const TestURL = URL;
TestURL.createObjectURL = () => "blob:test";
TestURL.revokeObjectURL = () => {};

const sandbox = {
  ArrayBuffer,
  Blob,
  DataView,
  TextEncoder,
  Uint8Array,
  URL: TestURL,
  console,
  document: {
    createElement: () => ({
      click() {},
      remove() {},
      set download(_value) {},
      set href(_value) {},
      style: {}
    }),
    documentElement: {
      append() {}
    }
  },
  fetch,
  setTimeout
};

vm.createContext(sandbox);
vm.runInContext(source, sandbox);

const exporter = sandbox.ChatFolderExporter;
assert(exporter, "exporter global should be registered");

assert.strictEqual(exporter.extensionForLanguage("typescript"), "ts");
assert.strictEqual(exporter.extensionForLanguage("python"), "py");
assert.strictEqual(exporter.extensionForLanguage("py"), "py");
assert.strictEqual(exporter.sanitizeRelativePath("../src/App.tsx", "tsx", 1), "src/App.tsx");
assert.strictEqual(exporter.sanitizeRelativePath("bad:name?.js", "javascript", 1), "bad-name-.js");

const fakeNode = {
  getAttribute: () => null,
  parentElement: null,
  previousElementSibling: null
};
const inferred = exporter.inferFileName(
  fakeNode,
  fakeNode,
  "// filename: src/index.ts\nconsole.log('ok');\n",
  "typescript",
  1
);
assert.strictEqual(inferred.path, "src/index.ts");
assert.strictEqual(inferred.code, "console.log('ok');");

assert.strictEqual(exporter.detectLanguageFromCode("import os\n\n\ndef main():\n    print('ok')\n"), "python");
assert.strictEqual(exporter.detectLanguageFromCode("print('ok')\n"), "python");

const inferredPython = exporter.inferFileName(
  fakeNode,
  fakeNode,
  "import pathlib\n\nprint(pathlib.Path.cwd())\n",
  exporter.detectLanguageFromCode("import pathlib\n\nprint(pathlib.Path.cwd())\n"),
  2
);
assert.strictEqual(inferredPython.path, "snippet-002.py");

(async () => {
  const zip = await exporter.createZip(
    [
      { path: "chat/files/a.txt", data: "hello" },
      { path: "chat/files/b.bin", data: new Uint8Array([0, 1, 2, 3]) }
    ],
    new Date("2024-01-02T03:04:05Z")
  );

  assert.strictEqual(zip[0], 0x50);
  assert.strictEqual(zip[1], 0x4b);
  assert.strictEqual(zip[2], 0x03);
  assert.strictEqual(zip[3], 0x04);

  const tmpDir = path.join(root, ".tmp");
  fs.mkdirSync(tmpDir, { recursive: true });
  const zipPath = path.join(tmpDir, "exporter-test.zip");
  fs.writeFileSync(zipPath, zip);

  try {
    const text = childProcess.execFileSync("unzip", ["-p", zipPath, "chat/files/a.txt"], {
      encoding: "utf8"
    });
    assert.strictEqual(text, "hello");
  } catch (error) {
    if (error.code === "ENOENT") {
      console.warn("unzip not available; ZIP signature checks passed");
    } else {
      throw error;
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  console.log("exporter tests passed");
})().catch((error) => {
  console.error(error);
  process.exit(1);
});

#!/usr/bin/env node
const childProcess = require("child_process");
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const BRIDGE_PATH = path.join(__dirname, "safari-bridge.jxa");
const COLLECTOR_PATH = path.join(__dirname, "browser-collector.js");
const DEFAULT_OUT_DIR = path.join(process.cwd(), "thread-exports");

const CHAT_HOSTS = [
  /(^|\.)chatgpt\.com$/i,
  /(^|\.)claude\.ai$/i,
  /(^|\.)bard\.google\.com$/i,
  /(^|\.)gemini\.google\.com$/i,
  /(^|\.)aistudio\.google\.com$/i,
  /(^|\.)perplexity\.ai$/i,
  /(^|\.)poe\.com$/i,
  /(^|\.)copilot\.microsoft\.com$/i,
  /(^|\.)grok\.com$/i,
  /(^|\.)grok\.x\.ai$/i
];

const CHAT_PATHS = [
  /\/c\/[a-z0-9-]+/i,
  /\/i\/grok/i,
  /\/chat/i,
  /conversation/i
];

async function main(argv = process.argv.slice(2)) {
  const { command, options } = parseArgs(argv);

  if (command === "help" || options.help) {
    printHelp();
    return;
  }

  if (command === "list") {
    await listCommand(options);
    return;
  }

  if (command === "pull") {
    await pullCommand(options);
    return;
  }

  throw new Error(`Unknown command: ${command}`);
}

async function listCommand(options) {
  const tabs = await safariListTabs(options);
  const rows = filterTabsForDisplay(tabs, options);

  if (options.json) {
    process.stdout.write(`${JSON.stringify(rows, null, 2)}\n`);
    return;
  }

  if (!rows.length) {
    console.log("No matching open Safari chat tabs found.");
    console.log("Use --all-tabs to show every open tab.");
    return;
  }

  rows.forEach((tab, selectionIndex) => {
    const marker = tab.active ? " active" : "";
    const likely = tab.likelyChat ? "chat" : "tab";
    console.log(`[${selectionIndex}] ${likely}${marker} window=${tab.windowIndex + 1} tab=${tab.tabIndex + 1}`);
    console.log(`    ${tab.title || "(untitled)"}`);
    console.log(`    ${tab.url || "(no url)"}`);
  });
}

async function pullCommand(options) {
  const tabs = await safariListTabs(options);
  const selectedTabs = selectTabsForPull(tabs, options);

  if (!selectedTabs.length) {
    throw new Error("No matching open Safari chat tabs found. Use `list --all-tabs`, then `pull --index N --all-tabs` for a non-detected tab.");
  }

  fs.mkdirSync(options.outDir, { recursive: true });

  const exported = [];
  for (const tab of selectedTabs) {
    const capture = await safariExtractTab(tab, options);
    const folder = writeCaptureFolder(capture, tab, options.outDir);
    exported.push(folder);
    console.log(`Exported ${tab.title || tab.url || "tab"} -> ${path.relative(process.cwd(), folder)}`);
  }

  if (options.json) {
    process.stdout.write(`${JSON.stringify({ exported }, null, 2)}\n`);
  }
}

function parseArgs(argv) {
  const args = [...argv];
  const command = args[0] && !args[0].startsWith("-") ? args.shift() : "help";
  const options = {
    allTabs: false,
    frontmost: false,
    help: false,
    index: null,
    json: false,
    outDir: DEFAULT_OUT_DIR,
    timeoutMs: 20000
  };

  while (args.length) {
    const arg = args.shift();
    if (arg === "--all-tabs" || arg === "--include-non-chat") {
      options.allTabs = true;
    } else if (arg === "--frontmost") {
      options.frontmost = true;
    } else if (arg === "--help" || arg === "-h") {
      options.help = true;
    } else if (arg === "--index") {
      const value = args.shift();
      if (value == null || Number.isNaN(Number(value))) {
        throw new Error("--index requires a numeric value.");
      }
      options.index = Number(value);
    } else if (arg === "--json") {
      options.json = true;
    } else if (arg === "--out" || arg === "-o") {
      const value = args.shift();
      if (!value) {
        throw new Error(`${arg} requires a path.`);
      }
      options.outDir = path.resolve(value);
    } else if (arg === "--timeout-ms") {
      const value = Number(args.shift());
      if (!Number.isFinite(value) || value < 1000) {
        throw new Error("--timeout-ms requires a value of at least 1000.");
      }
      options.timeoutMs = value;
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }

  return { command, options };
}

async function safariListTabs(options = {}) {
  const stdout = await osascript(["list"], options);
  const rows = JSON.parse(stdout || "[]");
  return rows.map((tab) => ({
    ...tab,
    likelyChat: isLikelyChatTab(tab)
  }));
}

async function safariExtractTab(tab, options = {}) {
  try {
    const stdout = await osascript(["extract", String(tab.windowIndex), String(tab.tabIndex), COLLECTOR_PATH], options);
    const capture = JSON.parse(stdout);
    return normalizeCapture(capture);
  } catch (error) {
    const detail = String(error.message || error);
    if (/JavaScript/i.test(detail) || /not allowed|not authorized|event/i.test(detail)) {
      throw new Error(`${detail}\nSafari must allow JavaScript from Apple Events. In Safari, enable Develop menu, then Develop > Allow JavaScript from Apple Events.`);
    }
    throw error;
  }
}

function osascript(args, options = {}) {
  return new Promise((resolve, reject) => {
    childProcess.execFile("osascript", ["-l", "JavaScript", BRIDGE_PATH, ...args], {
      cwd: ROOT,
      maxBuffer: 64 * 1024 * 1024,
      timeout: options.timeoutMs || 20000
    }, (error, stdout, stderr) => {
      if (error) {
        if (error.killed || error.signal === "SIGTERM") {
          reject(new Error(`Safari automation timed out after ${options.timeoutMs || 20000} ms. Try reloading the tab, selecting a smaller tab with --index, or increasing --timeout-ms.`));
          return;
        }
        const message = stderr.trim() || stdout.trim() || error.message;
        reject(new Error(message));
      } else {
        resolve(stdout.trim());
      }
    });
  });
}

function filterTabsForDisplay(tabs, options) {
  const rows = options.allTabs ? tabs : tabs.filter((tab) => tab.likelyChat);
  return rows.map((tab, selectionIndex) => ({ ...tab, selectionIndex }));
}

function selectTabsForPull(tabs, options) {
  const rows = filterTabsForDisplay(tabs, options);

  if (options.index != null) {
    const selected = rows[options.index];
    return selected ? [selected] : [];
  }

  if (options.frontmost) {
    const active = tabs.find((tab) => tab.active);
    if (!active) {
      return [];
    }
    if (!options.allTabs && !active.likelyChat) {
      return [];
    }
    return [active];
  }

  return dedupeTabs(rows);
}

function dedupeTabs(tabs) {
  const seen = new Set();
  const output = [];
  for (const tab of tabs) {
    const key = tab.url || `${tab.windowIndex}:${tab.tabIndex}`;
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    output.push(tab);
  }
  return output;
}

function isLikelyChatTab(tab) {
  const url = tab.url || "";
  const title = tab.title || "";

  try {
    const parsed = new URL(url);
    if (CHAT_HOSTS.some((pattern) => pattern.test(parsed.hostname))) {
      return true;
    }
    if (CHAT_PATHS.some((pattern) => pattern.test(parsed.pathname))) {
      return true;
    }
  } catch (_error) {
    // Fall through to title heuristics.
  }

  return /\b(chatgpt|claude|gemini|perplexity|copilot|grok|conversation|chat)\b/i.test(title);
}

function normalizeCapture(capture) {
  return {
    title: capture.title || "Thread export",
    url: capture.url || "",
    provider: capture.provider || "generic",
    exportedAt: capture.exportedAt || new Date().toISOString(),
    messages: Array.isArray(capture.messages) ? capture.messages : [],
    codeBlocks: Array.isArray(capture.codeBlocks) ? capture.codeBlocks : [],
    links: Array.isArray(capture.links) ? capture.links : [],
    images: Array.isArray(capture.images) ? capture.images : []
  };
}

function writeCaptureFolder(capture, tab, outDir) {
  const folderName = makeFolderName(capture.title || tab.title || "chat-export");
  const folder = uniquePath(path.join(outDir, folderName));
  const filesDir = path.join(folder, "files");
  const assetsDir = path.join(folder, "assets");

  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(folder, "transcript.md"), renderMarkdown(capture), "utf8");

  if (capture.codeBlocks.length) {
    for (const block of capture.codeBlocks) {
      const relativePath = safeRelativePath(block.path || `snippet-${String(block.index || 1).padStart(3, "0")}.txt`);
      const target = path.join(filesDir, relativePath);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, block.code || "", "utf8");
    }
  }

  if (capture.links.length) {
    fs.mkdirSync(assetsDir, { recursive: true });
    fs.writeFileSync(path.join(assetsDir, "links.md"), renderLinks(capture.links), "utf8");
  }

  if (capture.images.length) {
    fs.mkdirSync(assetsDir, { recursive: true });
    fs.writeFileSync(path.join(assetsDir, "image-links.md"), renderImageLinks(capture.images), "utf8");
  }

  fs.writeFileSync(path.join(folder, "manifest.json"), `${JSON.stringify(renderManifest(capture, tab), null, 2)}\n`, "utf8");
  return folder;
}

function renderMarkdown(capture) {
  const lines = [
    `# ${capture.title}`,
    "",
    `Source: ${capture.url || "unknown"}`,
    `Exported: ${capture.exportedAt}`,
    "",
    "## Messages"
  ];

  for (const message of capture.messages) {
    lines.push("", `### ${titleCase(message.role)} ${Number(message.index || 0) + 1}`, "");
    if (message.text) {
      lines.push(message.text, "");
    }

    const blocks = capture.codeBlocks.filter((block) => block.messageIndex === message.index);
    for (const block of blocks) {
      lines.push(`File: \`${block.path}\``, "");
      lines.push(`\`\`\`${block.language || ""}`, block.code || "", "```", "");
    }
  }

  const unassigned = capture.codeBlocks.filter((block) => block.messageIndex == null);
  if (unassigned.length) {
    lines.push("", "## Unassigned Code Blocks", "");
    for (const block of unassigned) {
      lines.push(`### ${block.path}`, "", `\`\`\`${block.language || ""}`, block.code || "", "```", "");
    }
  }

  return `${lines.join("\n").replace(/\n{4,}/g, "\n\n\n").trim()}\n`;
}

function renderLinks(links) {
  const lines = ["# Links", ""];
  for (const link of links) {
    const label = link.text || link.href;
    lines.push(`- [${escapeMarkdown(label)}](${link.href})`);
  }
  return `${lines.join("\n")}\n`;
}

function renderImageLinks(images) {
  const lines = ["# Image Links", ""];
  for (const image of images) {
    const label = image.alt || `message ${Number(image.messageIndex || 0) + 1}`;
    lines.push(`- ${escapeMarkdown(label)}: ${image.src}`);
  }
  return `${lines.join("\n")}\n`;
}

function renderManifest(capture, tab) {
  return {
    exporter: "ThreadSaver CLI 0.1.0",
    sourceTab: {
      browser: tab.browser || "Safari",
      windowIndex: tab.windowIndex,
      tabIndex: tab.tabIndex,
      title: tab.title,
      url: tab.url
    },
    title: capture.title,
    url: capture.url,
    provider: capture.provider,
    exportedAt: capture.exportedAt,
    counts: {
      messages: capture.messages.length,
      codeBlocks: capture.codeBlocks.length,
      links: capture.links.length,
      images: capture.images.length
    },
    codeBlocks: capture.codeBlocks.map((block) => ({
      index: block.index,
      messageIndex: block.messageIndex,
      role: block.role,
      language: block.language,
      path: block.path
    })),
    links: capture.links,
    images: capture.images
  };
}

function makeFolderName(title) {
  const cleanTitle = normalizeText(title)
    .replace(/\.[a-z]{2,5}$/i, "")
    .replace(/\b(chatgpt|claude|gemini|perplexity)\b/gi, "")
    .trim();
  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
  const slug = slugify(cleanTitle || "chat-export");
  return `${slug}-${stamp}`;
}

function slugify(value) {
  return String(value || "chat-export")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60) || "chat-export";
}

function safeRelativePath(input) {
  const segments = String(input || "")
    .replace(/\\/g, "/")
    .split("/")
    .map((segment) => segment.trim())
    .filter((segment) => segment && segment !== "." && segment !== "..")
    .map((segment) => segment.replace(/[\u0000-\u001f<>:"|?*]/g, "-"));
  return segments.join("/") || "snippet.txt";
}

function uniquePath(inputPath) {
  if (!fs.existsSync(inputPath)) {
    return inputPath;
  }

  let count = 2;
  while (true) {
    const candidate = `${inputPath}-${count}`;
    if (!fs.existsSync(candidate)) {
      return candidate;
    }
    count += 1;
  }
}

function normalizeText(value) {
  return String(value || "").replace(/\u00a0/g, " ").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

function titleCase(value) {
  const text = String(value || "message");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function escapeMarkdown(value) {
  return String(value || "").replace(/([\\[\]()`*_{}#+.!-])/g, "\\$1");
}

function printHelp() {
  console.log(`ThreadSaver CLI

Usage:
  threadsaver list [--all-tabs] [--json]
  threadsaver pull [--out DIR] [--frontmost] [--index N] [--all-tabs] [--timeout-ms N] [--json]

Commands:
  list       Show open Safari tabs detected as chat conversations.
  pull       Export detected open Safari chat conversations as folders.

Options:
  --frontmost          Pull only Safari's active tab.
  --index N           Pull one tab by the index shown by list.
  --all-tabs          Include non-chat tabs in list/pull selection.
  --out DIR, -o DIR   Export root directory. Defaults to ./thread-exports.
  --timeout-ms N      Safari automation timeout. Defaults to 20000.
  --json              Print machine-readable JSON.

Safari setup for pull:
  Enable Safari > Settings > Advanced > Show features for web developers.
  Then enable Develop > Allow JavaScript from Apple Events.
`);
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error.message || String(error));
    process.exit(1);
  });
}

module.exports = {
  isLikelyChatTab,
  makeFolderName,
  parseArgs,
  renderMarkdown,
  safeRelativePath,
  writeCaptureFolder
};

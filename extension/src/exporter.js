(() => {
  if (globalThis.ChatFolderExporter) {
    return;
  }

  const VERSION = "0.1.0";
  const DEFAULT_OPTIONS = {
    includeTranscript: true,
    includeCodeFiles: true,
    includeLinks: true,
    includeImages: false,
    includeManifest: true,
    exportMode: "auto",
    maxImages: 25
  };

  const LANGUAGE_EXTENSIONS = new Map([
    ["bash", "sh"],
    ["c", "c"],
    ["c++", "cpp"],
    ["cpp", "cpp"],
    ["csharp", "cs"],
    ["css", "css"],
    ["csv", "csv"],
    ["diff", "diff"],
    ["dockerfile", "dockerfile"],
    ["go", "go"],
    ["graphql", "graphql"],
    ["html", "html"],
    ["ini", "ini"],
    ["java", "java"],
    ["javascript", "js"],
    ["js", "js"],
    ["json", "json"],
    ["jsx", "jsx"],
    ["kotlin", "kt"],
    ["latex", "tex"],
    ["lua", "lua"],
    ["markdown", "md"],
    ["md", "md"],
    ["objective-c", "m"],
    ["perl", "pl"],
    ["php", "php"],
    ["plaintext", "txt"],
    ["powershell", "ps1"],
    ["py", "py"],
    ["python", "py"],
    ["r", "r"],
    ["ruby", "rb"],
    ["rust", "rs"],
    ["scala", "scala"],
    ["scss", "scss"],
    ["shell", "sh"],
    ["sql", "sql"],
    ["swift", "swift"],
    ["text", "txt"],
    ["toml", "toml"],
    ["ts", "ts"],
    ["tsx", "tsx"],
    ["typescript", "ts"],
    ["xml", "xml"],
    ["yaml", "yml"],
    ["yml", "yml"],
    ["zsh", "zsh"]
  ]);

  const SPECIAL_FILENAMES = new Set([
    ".env",
    ".gitignore",
    "Dockerfile",
    "Makefile",
    "Procfile",
    "README"
  ]);

  async function exportCurrentChat(options = {}) {
    const settings = { ...DEFAULT_OPTIONS, ...options };
    const capture = await collectChatArtifacts(document, settings);
    const { folderName, files, artifactTypeCount } = await buildExportFiles(capture, settings);

    if (!files.length) {
      throw new Error("No exportable chat content was found on this page.");
    }

    const zipNeeded = settings.exportMode === "zip" || files.length > 1 || artifactTypeCount > 1;
    const downloadName = zipNeeded ? `${folderName}.zip` : lastPathSegment(files[0].path);

    if (zipNeeded) {
      const zipBytes = await createZip(files);
      downloadBlob(new Blob([zipBytes], { type: "application/zip" }), downloadName);
    } else {
      downloadBlob(new Blob([await toUint8Array(files[0].data)], { type: files[0].mime || "application/octet-stream" }), downloadName);
    }

    return {
      filename: downloadName,
      zipped: zipNeeded,
      fileCount: files.length,
      messageCount: capture.messages.length,
      codeBlockCount: capture.codeBlocks.length,
      imageCount: capture.downloadedImages.length,
      failedImageCount: capture.failedImages.length
    };
  }

  async function collectChatArtifacts(doc, settings = DEFAULT_OPTIONS) {
    const provider = getProvider(doc);
    const root = getChatRoot(doc);
    const messageElements = findMessageElements(root, provider);
    const messages = messageElements.map((element, index) => extractMessage(element, index));
    const fallbackMessages = messages.length ? messages : [extractMessage(root, 0)];
    const codeBlocks = collectCodeBlocks(root, fallbackMessages);
    const links = settings.includeLinks ? collectLinks(fallbackMessages) : [];
    const images = settings.includeImages ? collectImages(fallbackMessages) : [];

    return {
      title: doc.title || "Thread export",
      url: doc.location ? doc.location.href : globalThis.location?.href || "",
      provider,
      exportedAt: new Date().toISOString(),
      messages: fallbackMessages,
      codeBlocks,
      links,
      images,
      downloadedImages: [],
      failedImages: [],
      root
    };
  }

  async function buildExportFiles(capture, settings) {
    const folderName = makeFolderName(capture.title);
    const files = [];
    const usedPaths = new Set();
    const artifactTypes = new Set();

    if (settings.includeTranscript) {
      addFile(files, usedPaths, {
        path: `${folderName}/transcript.md`,
        data: renderMarkdown(capture),
        mime: "text/markdown"
      });
      artifactTypes.add("transcript");
    }

    if (settings.includeCodeFiles) {
      for (const block of capture.codeBlocks) {
        addFile(files, usedPaths, {
          path: `${folderName}/files/${block.path}`,
          data: block.code,
          mime: mimeForPath(block.path)
        });
      }
      if (capture.codeBlocks.length) {
        artifactTypes.add("code");
      }
    }

    if (settings.includeLinks && capture.links.length) {
      addFile(files, usedPaths, {
        path: `${folderName}/assets/links.md`,
        data: renderLinks(capture.links),
        mime: "text/markdown"
      });
      artifactTypes.add("links");
    }

    if (settings.includeImages && capture.images.length) {
      await addImages(files, usedPaths, capture, folderName, settings.maxImages);
      if (capture.downloadedImages.length || capture.failedImages.length) {
        artifactTypes.add("images");
      }
    }

    if (settings.includeManifest) {
      addFile(files, usedPaths, {
        path: `${folderName}/manifest.json`,
        data: renderManifest(capture, files),
        mime: "application/json"
      });
      artifactTypes.add("manifest");
    }

    return { folderName, files, artifactTypeCount: artifactTypes.size };
  }

  function getChatRoot(doc) {
    return (
      doc.querySelector("main") ||
      doc.querySelector("[role='main']") ||
      doc.querySelector("[data-testid*='conversation']") ||
      doc.body ||
      doc.documentElement
    );
  }

  function getProvider(doc) {
    const location = doc.location || globalThis.location;
    const hostname = String(location?.hostname || "").toLowerCase();
    const pathname = String(location?.pathname || "").toLowerCase();

    if (/(^|\.)chatgpt\.com$/.test(hostname)) return "chatgpt";
    if (/(^|\.)claude\.ai$/.test(hostname)) return "claude";
    if (/(^|\.)(gemini|bard)\.google\.com$/.test(hostname)) return "gemini";
    if (/(^|\.)grok\.com$/.test(hostname) || /(^|\.)grok\.x\.ai$/.test(hostname) || (/(^|\.)x\.com$/.test(hostname) && pathname.includes("/i/grok"))) return "grok";
    return "generic";
  }

  function findMessageElements(root, provider = "generic") {
    const selectorGroups = [
      ...providerMessageSelectors(provider),
      "[data-message-author-role]",
      "[data-testid^='conversation-turn-']",
      "[data-testid*='conversation-turn']",
      "[data-testid*='message']",
      "[data-test-id*='message']",
      "[role='article']",
      "article",
      "[class*='message']"
    ];

    for (const selector of selectorGroups) {
      const elements = pruneElements([...root.querySelectorAll(selector)].filter(hasUsefulContent));
      if (elements.length) {
        return elements;
      }
    }

    return hasUsefulContent(root) ? [root] : [];
  }

  function providerMessageSelectors(provider) {
    const selectors = {
      claude: [
        "[data-testid='user-message']",
        "[data-testid='assistant-message']",
        "[data-testid*='conversation']",
        "[data-testid*='message']",
        "[class*='font-claude-message']"
      ],
      gemini: [
        "user-query",
        "model-response",
        "[data-test-id='user-query']",
        "[data-test-id='model-response']",
        "[data-testid='user-query']",
        "[data-testid='model-response']",
        "[data-test-id*='conversation']",
        "[data-testid*='conversation']",
        "[class*='query-text']",
        "[class*='response-container']"
      ],
      grok: [
        "[data-testid*='chat-message']",
        "[data-testid*='message']",
        "[data-testid*='conversation-turn']",
        "[data-test-id*='message']",
        "[class*='message']"
      ],
      chatgpt: []
    };

    return selectors[provider] || [];
  }

  function pruneElements(elements) {
    const output = [];
    for (const element of elements) {
      if (output.some((existing) => existing.contains(element))) {
        continue;
      }
      output.push(element);
    }
    return output;
  }

  function hasUsefulContent(element) {
    const text = normalizeText(element.innerText || element.textContent || "");
    return text.length > 20 || Boolean(element.querySelector("pre, img, a[href]"));
  }

  function extractMessage(element, index) {
    return {
      index,
      role: detectRole(element, index),
      text: textWithoutLargeBlocks(element),
      codeBlocks: [],
      element
    };
  }

  function detectRole(element, index) {
    const label = roleDescriptor(element);

    if (/\b(assistant|chatgpt|answer|model|response|bot)\b/.test(label) || label.includes("model-response") || label.includes("font-claude-message")) {
      return "assistant";
    }
    if (/\b(user|you|human|prompt|query)\b/.test(label) || label.includes("user-query")) {
      return "user";
    }
    return index % 2 === 0 ? "user" : "assistant";
  }

  function roleDescriptor(element) {
    const attrNames = [
      "data-message-author-role",
      "data-testid",
      "data-test-id",
      "data-author",
      "data-role",
      "aria-label",
      "class"
    ];
    const nodes = [
      element,
      element.closest("[data-message-author-role]"),
      element.closest("[data-testid]"),
      element.closest("[data-test-id]"),
      element.closest("[data-author]"),
      element.closest("[data-role]")
    ].filter(Boolean);
    const values = [];

    for (const node of nodes) {
      for (const name of attrNames) {
        values.push(node.getAttribute(name) || "");
      }
    }
    return values.join(" ").toLowerCase();
  }

  function textWithoutLargeBlocks(element) {
    const clone = element.cloneNode(true);
    clone.querySelectorAll("pre, script, style, button, svg, nav").forEach((node) => node.remove());
    return normalizeText(clone.innerText || clone.textContent || "");
  }

  function collectCodeBlocks(root, messages) {
    const blocks = [];
    const usedPaths = new Set();
    const seenPre = new Set();
    const nodes = [...root.querySelectorAll("pre, pre code")];

    nodes.forEach((node) => {
      const pre = node.tagName && node.tagName.toLowerCase() === "pre" ? node : node.closest("pre");
      if (!pre || seenPre.has(pre)) {
        return;
      }
      seenPre.add(pre);

      const codeElement = pre.querySelector("code") || pre;
      const rawCode = codeElement.textContent || "";
      const code = trimCode(rawCode);
      if (!code) {
        return;
      }

      const owner = findOwnerMessage(pre, messages);
      const language = detectLanguage(pre, codeElement, code);
      const fileInfo = inferFileName(pre, codeElement, code, language, blocks.length + 1);
      const uniquePath = uniqueRelativePath(fileInfo.path, usedPaths);
      const block = {
        index: blocks.length + 1,
        messageIndex: owner ? owner.index : null,
        role: owner ? owner.role : "unknown",
        language,
        path: uniquePath,
        code: fileInfo.code
      };

      blocks.push(block);
      if (owner) {
        owner.codeBlocks.push(block);
      }
    });

    return blocks;
  }

  function findOwnerMessage(node, messages) {
    let owner = null;
    for (const message of messages) {
      if (!message.element.contains(node)) {
        continue;
      }
      if (!owner || owner.element.contains(message.element)) {
        owner = message;
      }
    }
    return owner;
  }

  function detectLanguage(pre, codeElement, code) {
    const candidates = [
      codeElement.getAttribute("data-language"),
      codeElement.getAttribute("aria-label"),
      pre.getAttribute("data-language"),
      pre.getAttribute("aria-label"),
      codeElement.className,
      pre.className,
      pre.previousElementSibling?.textContent,
      pre.parentElement?.previousElementSibling?.textContent,
      pre.parentElement?.parentElement?.previousElementSibling?.textContent
    ].filter(Boolean);

    for (const candidate of candidates) {
      const text = String(candidate).toLowerCase();
      const classMatch = text.match(/(?:lang|language)-([a-z0-9#+.-]+)/);
      if (classMatch) {
        return normalizeLanguage(classMatch[1]);
      }

      const words = text.split(/[^a-z0-9#+.-]+/).filter(Boolean);
      const known = words.find((word) => LANGUAGE_EXTENSIONS.has(normalizeLanguage(word)));
      if (known) {
        return normalizeLanguage(known);
      }
    }

    return detectLanguageFromCode(code);
  }

  function detectLanguageFromCode(code) {
    const trimmed = String(code || "").trim();
    const firstLine = trimmed.split(/\r?\n/, 1)[0] || "";
    if (/^#!.*\b(?:bash|sh|zsh)\b/.test(firstLine)) {
      return "bash";
    }
    if (/^#!.*\bpython[0-9.]*\b/.test(firstLine)) {
      return "python";
    }
    if (/^\s*</.test(trimmed)) {
      return "html";
    }
    if (/^\s*[{[]/.test(trimmed)) {
      return "json";
    }
    if (looksLikePython(trimmed)) {
      return "python";
    }
    return "text";
  }

  function looksLikePython(code) {
    const lines = code.split(/\r?\n/).map((line) => line.trimEnd());
    const text = lines.join("\n");
    let score = 0;

    if (/^\s*(from\s+[\w.]+\s+import\s+|import\s+[\w.,\s]+)$/m.test(text)) score += 2;
    if (/^\s*(async\s+)?def\s+[A-Za-z_]\w*\s*\(/m.test(text)) score += 2;
    if (/^\s*class\s+[A-Za-z_]\w*(?:\([^)]*\))?\s*:/m.test(text)) score += 2;
    if (/^\s*if\s+__name__\s*==\s*["']__main__["']\s*:/m.test(text)) score += 2;
    if (/^\s*(for|while|with|try|except|elif|else|finally)\b.*:\s*$/m.test(text)) score += 1;
    if (/^\s*@[\w.]+(?:\([^)]*\))?\s*$/m.test(text)) score += 1;
    if (/^\s*(print|open|range|len|enumerate|zip|list|dict|set|Path)\s*\(/m.test(text)) score += 1;
    if (/^\s*[A-Za-z_]\w*\s*=\s*(?:None|True|False|["'\d[{(])/m.test(text)) score += 1;
    if (/\bf["']/.test(text)) score += 1;

    if (/\b(function|const|let|var)\b|=>/.test(text)) score -= 2;
    if (/[{};]/.test(text) && !/:\s*$/.test(text)) score -= 1;

    return score >= 2 || (score >= 1 && lines.length <= 4 && !/[{};]/.test(text));
  }

  function normalizeLanguage(language) {
    return String(language || "text").toLowerCase().replace(/^language-/, "").trim();
  }

  function inferFileName(pre, codeElement, code, language, index) {
    const directive = findFileDirective(code);
    if (directive) {
      return {
        path: sanitizeRelativePath(directive.filename, language, index),
        code: directive.cleanedCode
      };
    }

    const nearbyText = [
      codeElement.getAttribute("data-filename"),
      pre.getAttribute("data-filename"),
      pre.previousElementSibling?.textContent,
      pre.parentElement?.querySelector("[data-filename]")?.getAttribute("data-filename")
    ].filter(Boolean).join("\n");
    const nearbyFile = pickFilenameFromText(nearbyText);
    if (nearbyFile) {
      return { path: sanitizeRelativePath(nearbyFile, language, index), code };
    }

    const ext = extensionForLanguage(language);
    const padded = String(index).padStart(3, "0");
    const fallback = ext === "dockerfile" ? `Dockerfile-${padded}` : `snippet-${padded}.${ext}`;
    return { path: sanitizeRelativePath(fallback, language, index), code };
  }

  function findFileDirective(code) {
    const lines = code.split(/\r?\n/);
    const maxLines = Math.min(lines.length, 5);
    for (let i = 0; i < maxLines; i += 1) {
      const line = lines[i];
      const match = line.match(/^\s*(?:(?:\/\/|#|--|;|\/\*+|<!--)\s*)?(?:file(?:name)?|path)\s*[:=]\s*([^\s*<>][^<>]*?)(?:\s*\*\/|\s*-->)?\s*$/i);
      if (!match) {
        continue;
      }
      const filename = match[1].trim().replace(/^["'`]|["'`]$/g, "");
      if (!filename) {
        continue;
      }
      const cleanedLines = [...lines.slice(0, i), ...lines.slice(i + 1)];
      return { filename, cleanedCode: trimCode(cleanedLines.join("\n")) };
    }
    return null;
  }

  function pickFilenameFromText(text) {
    const cleanText = normalizeText(text).replace(/\bcopy code\b/gi, " ");
    const special = [...SPECIAL_FILENAMES].find((name) => new RegExp(`(^|\\s|\`|["'])${escapeRegExp(name)}($|\\s|\`|["'])`, "i").test(cleanText));
    if (special) {
      return special;
    }

    const match = cleanText.match(/(?:^|[\s"`'])(\.?[\w@.-]+(?:\/[\w@.-]+)*\/?[\w@.-]+\.[a-z0-9]{1,10})(?=$|[\s"`':),])/i);
    if (match && !/^https?:\/\//i.test(match[1]) && !match[1].includes("@")) {
      return match[1];
    }
    return null;
  }

  function collectLinks(messages) {
    const links = [];
    const seen = new Set();
    for (const message of messages) {
      message.element.querySelectorAll("a[href]").forEach((anchor) => {
        const href = anchor.href;
        if (!href || seen.has(href) || /^(javascript:|data:|#)/i.test(href)) {
          return;
        }
        seen.add(href);
        links.push({
          messageIndex: message.index,
          role: message.role,
          text: normalizeText(anchor.innerText || anchor.textContent || href).slice(0, 200),
          href
        });
      });
    }
    return links;
  }

  function collectImages(messages) {
    const images = [];
    const seen = new Set();
    for (const message of messages) {
      message.element.querySelectorAll("img[src], picture img[src]").forEach((img) => {
        const src = img.currentSrc || img.src;
        if (!src || seen.has(src)) {
          return;
        }
        const width = img.naturalWidth || img.width || Number(img.getAttribute("width")) || 0;
        const height = img.naturalHeight || img.height || Number(img.getAttribute("height")) || 0;
        if (width && height && width < 64 && height < 64) {
          return;
        }
        seen.add(src);
        images.push({
          messageIndex: message.index,
          role: message.role,
          alt: normalizeText(img.alt || ""),
          src,
          width,
          height
        });
      });
    }
    return images;
  }

  async function addImages(files, usedPaths, capture, folderName, maxImages) {
    const imageLinks = [];
    const limit = Math.max(0, maxImages || DEFAULT_OPTIONS.maxImages);
    const images = capture.images.slice(0, limit);

    for (let index = 0; index < images.length; index += 1) {
      const image = images[index];
      try {
        const fetched = await fetchImage(image.src);
        const ext = extensionFromMime(fetched.mime) || extensionFromUrl(image.src) || "bin";
        const path = `${folderName}/assets/images/image-${String(index + 1).padStart(3, "0")}.${ext}`;
        addFile(files, usedPaths, {
          path,
          data: fetched.bytes,
          mime: fetched.mime || "application/octet-stream"
        });
        capture.downloadedImages.push({ ...image, path: path.replace(`${folderName}/`, ""), mime: fetched.mime });
      } catch (error) {
        const failed = { ...image, error: error.message || String(error) };
        capture.failedImages.push(failed);
        imageLinks.push(failed);
      }
    }

    if (imageLinks.length) {
      addFile(files, usedPaths, {
        path: `${folderName}/assets/image-links.md`,
        data: renderImageLinks(imageLinks),
        mime: "text/markdown"
      });
    }
  }

  async function fetchImage(src) {
    if (/^data:/i.test(src)) {
      const response = await fetch(src);
      return {
        bytes: new Uint8Array(await response.arrayBuffer()),
        mime: response.headers.get("content-type") || mimeFromDataUrl(src)
      };
    }

    const response = await fetch(src, { credentials: "include" });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    return {
      bytes: new Uint8Array(await response.arrayBuffer()),
      mime: response.headers.get("content-type") || ""
    };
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
      lines.push("", `### ${titleCase(message.role)} ${message.index + 1}`, "");
      if (message.text) {
        lines.push(message.text, "");
      }
      for (const block of message.codeBlocks) {
        lines.push(`File: \`${block.path}\``, "");
        lines.push(`\`\`\`${block.language || ""}`, block.code, "```", "");
      }
    }

    if (capture.codeBlocks.some((block) => block.messageIndex === null)) {
      lines.push("", "## Unassigned Code Blocks", "");
      for (const block of capture.codeBlocks.filter((item) => item.messageIndex === null)) {
        lines.push(`### ${block.path}`, "", `\`\`\`${block.language || ""}`, block.code, "```", "");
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
    const lines = ["# Images Not Downloaded", ""];
    for (const image of images) {
      const label = image.alt || `message ${image.messageIndex + 1}`;
      lines.push(`- ${escapeMarkdown(label)}: ${image.src}`);
    }
    return `${lines.join("\n")}\n`;
  }

  function renderManifest(capture, files) {
    const manifest = {
      exporter: `ThreadSaver ${VERSION}`,
      title: capture.title,
      url: capture.url,
      provider: capture.provider,
      exportedAt: capture.exportedAt,
      counts: {
        messages: capture.messages.length,
        codeBlocks: capture.codeBlocks.length,
        links: capture.links.length,
        imagesFound: capture.images.length,
        imagesDownloaded: capture.downloadedImages.length,
        imagesFailed: capture.failedImages.length,
        files: files.length + 1
      },
      files: files.map((file) => ({
        path: file.path,
        mime: file.mime || mimeForPath(file.path)
      })),
      codeBlocks: capture.codeBlocks.map((block) => ({
        index: block.index,
        messageIndex: block.messageIndex,
        role: block.role,
        language: block.language,
        path: block.path
      })),
      links: capture.links,
      images: {
        downloaded: capture.downloadedImages,
        failed: capture.failedImages
      }
    };
    return `${JSON.stringify(manifest, null, 2)}\n`;
  }

  function addFile(files, usedPaths, file) {
    const uniquePath = uniqueRelativePath(file.path, usedPaths);
    files.push({ ...file, path: uniquePath });
  }

  function uniqueRelativePath(path, usedPaths) {
    let candidate = path;
    let count = 2;
    while (usedPaths.has(candidate)) {
      candidate = appendSuffix(path, count);
      count += 1;
    }
    usedPaths.add(candidate);
    return candidate;
  }

  function appendSuffix(path, count) {
    const slash = path.lastIndexOf("/");
    const folder = slash >= 0 ? path.slice(0, slash + 1) : "";
    const file = slash >= 0 ? path.slice(slash + 1) : path;
    const dot = file.lastIndexOf(".");
    if (dot > 0) {
      return `${folder}${file.slice(0, dot)}-${count}${file.slice(dot)}`;
    }
    return `${folder}${file}-${count}`;
  }

  function sanitizeRelativePath(input, language = "text", index = 1) {
    const ext = extensionForLanguage(language);
    const raw = String(input || "").trim().replace(/^["'`]|["'`]$/g, "").replace(/\\/g, "/");
    const segments = raw
      .replace(/^\.\/+/, "")
      .split("/")
      .map((segment) => sanitizePathSegment(segment))
      .filter((segment) => segment && segment !== "." && segment !== "..");

    let path = segments.join("/");
    if (!path) {
      path = `snippet-${String(index).padStart(3, "0")}.${ext}`;
    }

    const base = lastPathSegment(path);
    if (!SPECIAL_FILENAMES.has(base) && !/\.[a-z0-9]{1,12}$/i.test(base)) {
      path = `${path}.${ext}`;
    }
    return path;
  }

  function sanitizePathSegment(segment) {
    return String(segment || "")
      .trim()
      .replace(/[\u0000-\u001f<>:"|?*]/g, "-")
      .replace(/\s+/g, "-")
      .replace(/-+/g, "-")
      .replace(/^\.+$/, "")
      .slice(0, 96);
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

  function extensionForLanguage(language) {
    return LANGUAGE_EXTENSIONS.get(normalizeLanguage(language)) || "txt";
  }

  function trimCode(code) {
    return String(code || "").replace(/^\n+|\s+$/g, "");
  }

  function normalizeText(value) {
    return String(value || "").replace(/\u00a0/g, " ").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  }

  function lastPathSegment(path) {
    return String(path).split("/").filter(Boolean).pop() || "download";
  }

  function titleCase(value) {
    const text = String(value || "message");
    return text.charAt(0).toUpperCase() + text.slice(1);
  }

  function escapeMarkdown(value) {
    return String(value || "").replace(/([\\[\]()`*_{}#+.!-])/g, "\\$1");
  }

  function escapeRegExp(value) {
    return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  function extensionFromMime(mime) {
    const clean = String(mime || "").split(";")[0].trim().toLowerCase();
    const map = {
      "image/avif": "avif",
      "image/gif": "gif",
      "image/jpeg": "jpg",
      "image/png": "png",
      "image/svg+xml": "svg",
      "image/webp": "webp"
    };
    return map[clean] || "";
  }

  function extensionFromUrl(url) {
    try {
      const pathname = new URL(url, globalThis.location?.href || "https://example.invalid").pathname;
      const match = pathname.match(/\.([a-z0-9]{2,8})$/i);
      return match ? match[1].toLowerCase() : "";
    } catch {
      return "";
    }
  }

  function mimeFromDataUrl(src) {
    const match = String(src).match(/^data:([^;,]+)/i);
    return match ? match[1] : "";
  }

  function mimeForPath(path) {
    const ext = (String(path).match(/\.([a-z0-9]+)$/i) || [])[1]?.toLowerCase();
    const map = {
      css: "text/css",
      csv: "text/csv",
      gif: "image/gif",
      html: "text/html",
      jpeg: "image/jpeg",
      jpg: "image/jpeg",
      js: "text/javascript",
      json: "application/json",
      md: "text/markdown",
      png: "image/png",
      svg: "image/svg+xml",
      txt: "text/plain",
      webp: "image/webp",
      xml: "application/xml",
      yml: "application/yaml"
    };
    return map[ext] || "text/plain";
  }

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    anchor.style.display = "none";
    document.documentElement.append(anchor);
    anchor.click();
    setTimeout(() => {
      URL.revokeObjectURL(url);
      anchor.remove();
    }, 1500);
  }

  async function createZip(files, now = new Date()) {
    const localParts = [];
    const centralParts = [];
    let offset = 0;
    const { dosTime, dosDate } = toDosDateTime(now);

    for (const file of files) {
      const data = await toUint8Array(file.data);
      const nameBytes = new TextEncoder().encode(file.path);
      const crc = crc32(data);
      const localHeader = makeLocalHeader(nameBytes, crc, data.length, dosTime, dosDate);
      const centralHeader = makeCentralHeader(nameBytes, crc, data.length, dosTime, dosDate, offset);

      localParts.push(localHeader, data);
      centralParts.push(centralHeader);
      offset += localHeader.length + data.length;
    }

    const centralSize = centralParts.reduce((total, part) => total + part.length, 0);
    const end = makeEndOfCentralDirectory(files.length, centralSize, offset);
    return concatUint8Arrays([...localParts, ...centralParts, end]);
  }

  async function toUint8Array(data) {
    if (data instanceof Uint8Array) {
      return data;
    }
    if (data instanceof ArrayBuffer) {
      return new Uint8Array(data);
    }
    if (data instanceof Blob) {
      return new Uint8Array(await data.arrayBuffer());
    }
    return new TextEncoder().encode(String(data ?? ""));
  }

  function makeLocalHeader(nameBytes, crc, size, dosTime, dosDate) {
    const header = new Uint8Array(30 + nameBytes.length);
    const view = new DataView(header.buffer);
    view.setUint32(0, 0x04034b50, true);
    view.setUint16(4, 20, true);
    view.setUint16(6, 0x0800, true);
    view.setUint16(8, 0, true);
    view.setUint16(10, dosTime, true);
    view.setUint16(12, dosDate, true);
    view.setUint32(14, crc, true);
    view.setUint32(18, size, true);
    view.setUint32(22, size, true);
    view.setUint16(26, nameBytes.length, true);
    view.setUint16(28, 0, true);
    header.set(nameBytes, 30);
    return header;
  }

  function makeCentralHeader(nameBytes, crc, size, dosTime, dosDate, offset) {
    const header = new Uint8Array(46 + nameBytes.length);
    const view = new DataView(header.buffer);
    view.setUint32(0, 0x02014b50, true);
    view.setUint16(4, 20, true);
    view.setUint16(6, 20, true);
    view.setUint16(8, 0x0800, true);
    view.setUint16(10, 0, true);
    view.setUint16(12, dosTime, true);
    view.setUint16(14, dosDate, true);
    view.setUint32(16, crc, true);
    view.setUint32(20, size, true);
    view.setUint32(24, size, true);
    view.setUint16(28, nameBytes.length, true);
    view.setUint16(30, 0, true);
    view.setUint16(32, 0, true);
    view.setUint16(34, 0, true);
    view.setUint16(36, 0, true);
    view.setUint32(38, 0, true);
    view.setUint32(42, offset, true);
    header.set(nameBytes, 46);
    return header;
  }

  function makeEndOfCentralDirectory(fileCount, centralSize, centralOffset) {
    const header = new Uint8Array(22);
    const view = new DataView(header.buffer);
    view.setUint32(0, 0x06054b50, true);
    view.setUint16(4, 0, true);
    view.setUint16(6, 0, true);
    view.setUint16(8, fileCount, true);
    view.setUint16(10, fileCount, true);
    view.setUint32(12, centralSize, true);
    view.setUint32(16, centralOffset, true);
    view.setUint16(20, 0, true);
    return header;
  }

  function toDosDateTime(date) {
    const year = Math.max(1980, date.getFullYear());
    return {
      dosTime: (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2),
      dosDate: ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate()
    };
  }

  function concatUint8Arrays(parts) {
    const totalLength = parts.reduce((total, part) => total + part.length, 0);
    const output = new Uint8Array(totalLength);
    let offset = 0;
    for (const part of parts) {
      output.set(part, offset);
      offset += part.length;
    }
    return output;
  }

  let crcTable = null;

  function crc32(bytes) {
    if (!crcTable) {
      crcTable = makeCrcTable();
    }
    let crc = 0xffffffff;
    for (let index = 0; index < bytes.length; index += 1) {
      crc = (crc >>> 8) ^ crcTable[(crc ^ bytes[index]) & 0xff];
    }
    return (crc ^ 0xffffffff) >>> 0;
  }

  function makeCrcTable() {
    const table = new Uint32Array(256);
    for (let i = 0; i < 256; i += 1) {
      let c = i;
      for (let j = 0; j < 8; j += 1) {
        c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      }
      table[i] = c >>> 0;
    }
    return table;
  }

  globalThis.ChatFolderExporter = {
    version: VERSION,
    collectChatArtifacts,
    createZip,
    detectLanguage,
    detectLanguageFromCode,
    exportCurrentChat,
    extensionForLanguage,
    inferFileName,
    sanitizeRelativePath
  };
})();

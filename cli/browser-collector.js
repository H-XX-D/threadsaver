(() => {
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

  const provider = getProvider(document);
  const root = getChatRoot(document);
  const messageElements = findMessageElements(root, provider);
  const messages = (messageElements.length ? messageElements : [root]).map((element, index) => extractMessage(element, index));
  const codeBlocks = collectCodeBlocks(root, messages);
  const links = collectLinks(messages);
  const images = collectImages(messages);

  return JSON.stringify({
    title: document.title || "Thread export",
    url: location.href,
    provider,
    exportedAt: new Date().toISOString(),
    messages: messages.map(({ element, ...message }) => message),
    codeBlocks,
    links,
    images
  });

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

  function findMessageElements(rootElement, provider = "generic") {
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
      const elements = pruneElements([...rootElement.querySelectorAll(selector)].filter(hasUsefulContent));
      if (elements.length) {
        return elements;
      }
    }

    return hasUsefulContent(rootElement) ? [rootElement] : [];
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
      codeBlockPaths: [],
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

  function collectCodeBlocks(rootElement, messages) {
    const blocks = [];
    const usedPaths = new Set();
    const seenPre = new Set();
    const nodes = [...rootElement.querySelectorAll("pre, pre code")];

    nodes.forEach((node) => {
      const pre = node.tagName && node.tagName.toLowerCase() === "pre" ? node : node.closest("pre");
      if (!pre || seenPre.has(pre)) {
        return;
      }
      seenPre.add(pre);

      const codeElement = pre.querySelector("code") || pre;
      const code = trimCode(codeElement.textContent || "");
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
        owner.codeBlockPaths.push(uniquePath);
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

  function normalizeLanguage(language) {
    return String(language || "text").toLowerCase().replace(/^language-/, "").trim();
  }

  function extensionForLanguage(language) {
    return LANGUAGE_EXTENSIONS.get(normalizeLanguage(language)) || "txt";
  }

  function sanitizeRelativePath(input, language = "text", index = 1) {
    const ext = extensionForLanguage(language);
    const raw = String(input || "").trim().replace(/^["'`]|["'`]$/g, "").replace(/\\/g, "/");
    const segments = raw
      .replace(/^\.\/+/, "")
      .split("/")
      .map((segment) => sanitizePathSegment(segment))
      .filter((segment) => segment && segment !== "." && segment !== "..");

    let filePath = segments.join("/");
    if (!filePath) {
      filePath = `snippet-${String(index).padStart(3, "0")}.${ext}`;
    }

    const base = lastPathSegment(filePath);
    if (!SPECIAL_FILENAMES.has(base) && !/\.[a-z0-9]{1,12}$/i.test(base)) {
      filePath = `${filePath}.${ext}`;
    }
    return filePath;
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

  function uniqueRelativePath(filePath, usedPaths) {
    let candidate = filePath;
    let count = 2;
    while (usedPaths.has(candidate)) {
      candidate = appendSuffix(filePath, count);
      count += 1;
    }
    usedPaths.add(candidate);
    return candidate;
  }

  function appendSuffix(filePath, count) {
    const slash = filePath.lastIndexOf("/");
    const folder = slash >= 0 ? filePath.slice(0, slash + 1) : "";
    const file = slash >= 0 ? filePath.slice(slash + 1) : filePath;
    const dot = file.lastIndexOf(".");
    if (dot > 0) {
      return `${folder}${file.slice(0, dot)}-${count}${file.slice(dot)}`;
    }
    return `${folder}${file}-${count}`;
  }

  function trimCode(code) {
    return String(code || "").replace(/^\n+|\s+$/g, "");
  }

  function normalizeText(value) {
    return String(value || "").replace(/\u00a0/g, " ").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  }

  function lastPathSegment(filePath) {
    return String(filePath).split("/").filter(Boolean).pop() || "download";
  }

  function escapeRegExp(value) {
    return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }
})();

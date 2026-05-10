(() => {
  const extensionApi = globalThis.browser || globalThis.chrome;
  const exportButton = document.getElementById("exportButton");
  const status = document.getElementById("status");
  const scope = document.getElementById("scope");

  if (!extensionApi) {
    setStatus("Extension API is not available in this browser.");
    exportButton.disabled = true;
    return;
  }

  init();

  async function init() {
    try {
      const [tab] = await tabsQuery({ active: true, currentWindow: true });
      scope.textContent = tab?.title || tab?.url || "Current tab";
    } catch {
      scope.textContent = "Current tab";
    }

    exportButton.addEventListener("click", handleExport);
  }

  async function handleExport() {
    exportButton.disabled = true;
    setStatus("Collecting chat content...");

    try {
      const [tab] = await tabsQuery({ active: true, currentWindow: true });
      if (!tab?.id) {
        throw new Error("No active tab found.");
      }

      let response = await sendExportMessage(tab.id);
      if (!response?.ok) {
        await injectContentScripts(tab.id);
        response = await sendExportMessage(tab.id);
      }

      if (!response?.ok) {
        throw new Error(response?.error || "The page did not respond.");
      }

      const result = response.result;
      setStatus(`Saved ${result.filename}. ${result.fileCount} file${result.fileCount === 1 ? "" : "s"}, ${result.codeBlockCount} code block${result.codeBlockCount === 1 ? "" : "s"}.`);
    } catch (error) {
      setStatus(error.message || String(error));
    } finally {
      exportButton.disabled = false;
    }
  }

  function readOptions() {
    return {
      includeTranscript: document.getElementById("includeTranscript").checked,
      includeCodeFiles: document.getElementById("includeCodeFiles").checked,
      includeLinks: document.getElementById("includeLinks").checked,
      includeImages: document.getElementById("includeImages").checked,
      includeManifest: document.getElementById("includeManifest").checked,
      exportMode: document.getElementById("exportMode").value
    };
  }

  async function sendExportMessage(tabId) {
    return tabsSendMessage(tabId, {
      type: "CHAT_FOLDER_EXPORTER_EXPORT",
      options: readOptions()
    });
  }

  async function injectContentScripts(tabId) {
    if (!extensionApi.scripting?.executeScript) {
      throw new Error("Content script is not available on this page. Enable site access for the extension in Safari settings.");
    }

    await executeScript({
      target: { tabId },
      files: ["src/exporter.js", "src/content.js"]
    });
  }

  function tabsQuery(query) {
    try {
      const result = extensionApi.tabs.query(query);
      if (result?.then) {
        return result;
      }
    } catch {
      // Chrome-style callback path below.
    }

    return new Promise((resolve, reject) => {
      extensionApi.tabs.query(query, (tabs) => {
        const error = extensionApi.runtime?.lastError;
        if (error) {
          reject(new Error(error.message));
        } else {
          resolve(tabs);
        }
      });
    });
  }

  function tabsSendMessage(tabId, message) {
    try {
      const result = extensionApi.tabs.sendMessage(tabId, message);
      if (result?.then) {
        return result;
      }
    } catch {
      // Chrome-style callback path below.
    }

    return new Promise((resolve) => {
      extensionApi.tabs.sendMessage(tabId, message, (response) => {
        const error = extensionApi.runtime?.lastError;
        if (error) {
          resolve({ ok: false, error: error.message });
        } else {
          resolve(response);
        }
      });
    });
  }

  function executeScript(details) {
    try {
      const result = extensionApi.scripting.executeScript(details);
      if (result?.then) {
        return result;
      }
    } catch {
      // Chrome-style callback path below.
    }

    return new Promise((resolve, reject) => {
      extensionApi.scripting.executeScript(details, (result) => {
        const error = extensionApi.runtime?.lastError;
        if (error) {
          reject(new Error(error.message));
        } else {
          resolve(result);
        }
      });
    });
  }

  function setStatus(text) {
    status.textContent = text;
  }
})();

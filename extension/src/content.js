(() => {
  if (globalThis.__chatFolderExporterContentLoaded) {
    return;
  }
  globalThis.__chatFolderExporterContentLoaded = true;

  const extensionApi = globalThis.browser || globalThis.chrome;

  if (!extensionApi?.runtime?.onMessage) {
    return;
  }

  extensionApi.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (!message || message.type !== "CHAT_FOLDER_EXPORTER_EXPORT") {
      return false;
    }

    (async () => {
      if (!globalThis.ChatFolderExporter) {
        throw new Error("Exporter script is not loaded.");
      }
      const result = await globalThis.ChatFolderExporter.exportCurrentChat(message.options || {});
      sendResponse({ ok: true, result });
    })().catch((error) => {
      sendResponse({
        ok: false,
        error: error?.message || String(error)
      });
    });

    return true;
  });
})();

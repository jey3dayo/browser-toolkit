export function createMenuItem(
  options: chrome.contextMenus.CreateProperties
): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    chrome.contextMenus.create(options, () => {
      const err = chrome.runtime.lastError;
      if (err) {
        reject(new Error(err.message ?? "Failed to create context menu item"));
        return;
      }
      resolve();
    });
  });
}

export function updateMenuItem(
  id: string | number,
  options: chrome.contextMenus.CreateProperties
): Promise<void> {
  const { id: _id, parentId: _parentId, ...updateProperties } = options;
  return new Promise<void>((resolve, reject) => {
    chrome.contextMenus.update(id, updateProperties, () => {
      const err = chrome.runtime.lastError;
      if (err) {
        reject(new Error(err.message ?? "Failed to update context menu item"));
        return;
      }
      resolve();
    });
  });
}

export function removeMenuItem(id: string | number): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    chrome.contextMenus.remove(id, () => {
      const err = chrome.runtime.lastError;
      if (err) {
        reject(new Error(err.message ?? "Failed to remove context menu item"));
        return;
      }
      resolve();
    });
  });
}

export function removeAllMenus(): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    chrome.contextMenus.removeAll(() => {
      const err = chrome.runtime.lastError;
      if (err) {
        reject(new Error(err.message ?? "Failed to remove context menus"));
        return;
      }
      resolve();
    });
  });
}

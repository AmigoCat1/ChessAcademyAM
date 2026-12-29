// Existing localStorage entries stay readable until the corresponding entry is edited.
const values = new Map();
let database;

export function loadChapters() {
  return new Promise(resolve => {
    const request = indexedDB.open("chess-academy-chapters", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("entries");
    request.onerror = () => resolve();
    request.onsuccess = () => {
      database = request.result;
      const transaction = database.transaction("entries");
      const cursor = transaction.objectStore("entries").openCursor();
      cursor.onsuccess = () => {
        const entry = cursor.result;
        if (entry) {
          values.set(entry.key, entry.value);
          entry.continue();
        }
      };
      transaction.oncomplete = transaction.onabort = () => resolve();
    };
  });
}

export function chapterValue(key) {
  if (values.has(key)) return values.get(key);
  try { return localStorage.getItem(key); } catch { return null; }
}

export async function saveChapterValue(key, value) {
  if (!database) {
    localStorage.setItem(key, value);
    return;
  }
  await new Promise((resolve, reject) => {
    const tx = database.transaction("entries", "readwrite");
    tx.objectStore("entries").put(value, key);
    tx.oncomplete = resolve;
    tx.onabort = () => reject(tx.error);
  });
  values.set(key, value);
}

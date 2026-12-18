// Structured cloning preserves File objects, including their order.
export async function draftStore<T>(user: string, op: 'read' | 'write' | 'clear', value?: T) {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open('damage-report-drafts', 1)
    req.onupgradeneeded = () => req.result.createObjectStore('reports')
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
  try {
    return await new Promise<T | undefined>((resolve, reject) => {
      const tx = db.transaction('reports', 'readwrite'),
        store = tx.objectStore('reports')
      const read = store.get(user)
      if (op === 'write') store.put(value, user)
      if (op === 'clear') store.delete(user)
      tx.oncomplete = () => resolve(read.result)
      tx.onabort = () => reject(tx.error)
    })
  } finally {
    db.close()
  }
}

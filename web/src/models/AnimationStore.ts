const NAME = "cubetimer", STORE = "backgrounds";

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/** Giữ file ảnh động gốc của nền. localStorage chỉ chứa được vài MB nên phải để ở IndexedDB. */
export class AnimationStore {
  /** Trả về mã của file, để ghi vào giao diện. */
  async save(file: Blob): Promise<string> {
    const id = Date.now().toString(36);
    await this.run("readwrite", (store) => store.put(file, id));
    return id;
  }
  /** null: file không còn trên máy này, chẳng hạn vừa khôi phục bản sao lưu từ máy khác. */
  async load(id: string): Promise<Blob | null> {
    try {
      const file = await this.run("readonly", (store) => store.get(id));
      return file instanceof Blob ? file : null;
    } catch { return null; }
  }
  /** Xoá mọi file trừ file đang dùng. */
  async keepOnly(id: string): Promise<void> {
    try {
      const all = await this.run("readonly", (store) => store.getAllKeys());
      for (const old of all) if (old !== id) await this.run("readwrite", (store) => store.delete(old));
    } catch { /* lần chỉnh giao diện sau sẽ dọn lại */ }
  }

  private async run<T>(mode: IDBTransactionMode, ask: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
    const db = await open();
    try {
      return await new Promise<T>((resolve, reject) => {
        const work = db.transaction(STORE, mode), request = ask(work.objectStore(STORE));
        // Hết chỗ chỉ lộ ra lúc ghi xong, nên phải đợi cả giao dịch.
        work.oncomplete = () => resolve(request.result);
        work.onabort = work.onerror = () => reject(work.error ?? request.error);
      });
    } finally { db.close(); }
  }
}

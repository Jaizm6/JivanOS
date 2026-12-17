export interface MockIndexedDbControls {
  uninstall: () => void;
  setHangOpen: (hang: boolean) => void;
  clear: () => void;
}

export function installMockIndexedDb(): MockIndexedDbControls {
  const original = (globalThis as any).indexedDB;
  const databases = new Map<string, Map<string, Map<any, any>>>();
  let hangOpen = false;

  const makeRequest = () => {
    const req: any = {
      result: undefined,
      error: null,
      onsuccess: null,
      onerror: null,
      onupgradeneeded: null,
    };
    return req;
  };

  const mockIdb = {
    open(name: string) {
      const req = makeRequest();
      if (hangOpen) {
        return req;
      }

      queueMicrotask(() => {
        let stores = databases.get(name);
        const needsUpgrade = !stores;
        if (!stores) {
          stores = new Map();
          databases.set(name, stores);
        }

        const db: any = {
          objectStoreNames: {
            contains: (storeName: string) => stores!.has(storeName),
          },
          createObjectStore: (storeName: string) => {
            if (!stores!.has(storeName)) {
              stores!.set(storeName, new Map());
            }
          },
          close: () => {},
          transaction: (storeName: string) => {
            const storeMap = stores!.get(storeName) || new Map<any, any>();
            stores!.set(storeName, storeMap);
            const tx: any = {
              oncomplete: null,
              onerror: null,
              onabort: null,
              error: null,
              objectStore: () => ({
                put(value: any, explicitKey?: any) {
                  const key = explicitKey !== undefined ? explicitKey : value?.filename ?? value?.slot;
                  storeMap.set(key, value);
                  const putReq = makeRequest();
                  queueMicrotask(() => {
                    putReq.result = key;
                    putReq.onsuccess?.();
                  });
                  return putReq;
                },
                get(key: any) {
                  const getReq = makeRequest();
                  queueMicrotask(() => {
                    getReq.result = storeMap.get(key);
                    getReq.onsuccess?.();
                  });
                  return getReq;
                },
                getAll() {
                  const allReq = makeRequest();
                  queueMicrotask(() => {
                    allReq.result = Array.from(storeMap.values());
                    allReq.onsuccess?.();
                  });
                  return allReq;
                },
                delete(key: any) {
                  storeMap.delete(key);
                  const delReq = makeRequest();
                  queueMicrotask(() => {
                    delReq.onsuccess?.();
                  });
                  return delReq;
                },
              }),
            };
            queueMicrotask(() => {
              tx.oncomplete?.();
            });
            return tx;
          },
        };

        req.result = db;
        if (needsUpgrade) {
          req.onupgradeneeded?.();
        }
        req.onsuccess?.();
      });

      return req;
    },
  };

  Object.defineProperty(globalThis, 'indexedDB', {
    configurable: true,
    writable: true,
    value: mockIdb,
  });

  return {
    uninstall() {
      Object.defineProperty(globalThis, 'indexedDB', {
        configurable: true,
        writable: true,
        value: original,
      });
    },
    setHangOpen(hang: boolean) {
      hangOpen = hang;
    },
    clear() {
      databases.clear();
    },
  };
}

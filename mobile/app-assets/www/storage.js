// Guarda no telemóvel uma cópia do último ficheiro aberto (IndexedDB), para a app abrir já com os dados.
(function (root) {
    'use strict';
    const DB_NAME = 'stocktracker-mobile', STORE = 'files', KEY = 'stocktracker.db';

    function open() {
        return new Promise((resolve, reject) => {
            const req = indexedDB.open(DB_NAME, 1);
            req.onupgradeneeded = () => req.result.createObjectStore(STORE);
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => reject(req.error);
        });
    }
    async function run(mode, fn) {
        const db = await open();
        try {
            return await new Promise((resolve, reject) => {
                const tx = db.transaction(STORE, mode);
                const req = fn(tx.objectStore(STORE));
                tx.oncomplete = () => resolve(req && req.result);
                tx.onerror = () => reject(tx.error);
                tx.onabort = () => reject(tx.error);
            });
        } finally {
            db.close();
        }
    }
    root.Storage = {
        save: bytes => run('readwrite', s => s.put(bytes, KEY)),
        load: () => run('readonly', s => s.get(KEY)).then(v => (v ? new Uint8Array(v) : null)),
    };
})(window);

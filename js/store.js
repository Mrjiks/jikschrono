/* JiksChrono storage: IndexedDB on the phone. Shared by the app and the service worker.
 *   kv     app state ("state"), the reminder texts ("reminderPlan") and which were shown ("shown")
 *   files  attachment files, by attachment id */
(function (root) {
  'use strict';

  var DB_NAME = 'jikschrono';
  var dbPromise = null;

  function open() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise(function (resolve, reject) {
      var req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = function () {
        var db = req.result;
        if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
        if (!db.objectStoreNames.contains('files')) db.createObjectStore('files');
      };
      req.onsuccess = function () {
        var db = req.result;
        db.onversionchange = function () { db.close(); dbPromise = null; };
        resolve(db);
      };
      req.onerror = function () { dbPromise = null; reject(req.error); };
    });
    return dbPromise;
  }

  function run(store, mode, fn) {
    return open().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(store, mode);
        var result;
        var req = fn(tx.objectStore(store));
        if (req) req.onsuccess = function () { result = req.result; };
        tx.oncomplete = function () { resolve(result); };
        tx.onerror = function () { reject(tx.error); };
        tx.onabort = function () { reject(tx.error || new Error('Storage write was cancelled')); };
      });
    });
  }

  root.JStore = {
    get: function (store, key) { return run(store, 'readonly', function (s) { return s.get(key); }); },
    put: function (store, key, value) { return run(store, 'readwrite', function (s) { return s.put(value, key); }); },
    del: function (store, key) { return run(store, 'readwrite', function (s) { return s.delete(key); }); },
    keys: function (store) { return run(store, 'readonly', function (s) { return s.getAllKeys(); }); },
    clear: function (store) { return run(store, 'readwrite', function (s) { return s.clear(); }); },
  };
})(typeof self !== 'undefined' ? self : globalThis);

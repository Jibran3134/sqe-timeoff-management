'use strict';

// The legacy Sequelize 3 SQLite store uses findOrCreate transactions for session
// saves. Serialize its request writes; propagate each operation's error to its
// caller while allowing subsequent sessions to continue after a failed write.
module.exports = function serializeStoreWrites(store) {
  let tail = Promise.resolve();
  for (const method of ['set', 'touch', 'destroy']) {
    if (typeof store[method] !== 'function') continue;
    const original = store[method].bind(store);
    store[method] = function () {
      const args = Array.from(arguments);
      const callback = typeof args[args.length - 1] === 'function' ? args.pop() : null;
      const result = tail.then(() => new Promise((resolve, reject) => {
        original.apply(null, args.concat((error, value) => error ? reject(error) : resolve(value)));
      }));
      tail = result.then(() => undefined, () => undefined);
      if (!callback) return result;
      return result.then(value => {callback(null, value); return value;}, error => {callback(error);});
    };
  }
  return store;
};

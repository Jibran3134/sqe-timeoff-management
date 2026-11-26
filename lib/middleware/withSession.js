
const session = require('express-session');
const crypto = require('node:crypto');
const developmentSecret = crypto.randomBytes(48).toString('base64');
const SequelizeStore = require('connect-session-sequelize')(session.Store);

const redis = require('redis');
const connectRedis = require('connect-redis');

const {sessionStore: sessionStoreConfig} = require(__dirname + '/../../config/app.json') || {};

const createSessionMiddleware = ({
  sequelizeDb,
}) => {
  const production = process.env.NODE_ENV === 'production';
  const configuredSecret = process.env.SESSION_SECRET;
  if (production && !configuredSecret) {
    throw new Error('SESSION_SECRET is required in production');
  }
  const secrets = [configuredSecret || developmentSecret];
  if (process.env.SESSION_PREVIOUS_SECRETS) secrets.push(...process.env.SESSION_PREVIOUS_SECRETS.split(','));
  if (secrets.some(secret => Buffer.byteLength(secret, 'utf8') < 32)) {
    throw new Error('Every session signing secret must contain at least 32 bytes');
  }
  let store;

  if (sessionStoreConfig && sessionStoreConfig.useRedis) {
    const RedisStore = connectRedis(session);
    const {redisConnectionConfiguration = {}} = sessionStoreConfig;
    const {host, port} = redisConnectionConfiguration;
    if (!(host && port)) {
      throw new Error('Missing configuration for Redis to use with Sessions');
    }
    const redisClient = redis.createClient({ host, port });

    redisClient.on('error', function (err) {
      throw new Error(`Failed to connect to Redis: ${err}`);
    });
    redisClient.on('connect', function (err) {
        console.log('Connected to redis successfully');
    });

    store = new RedisStore({ client: redisClient });
  } else {
    if (!sequelizeDb) {
      throw new Error('Database connection was not provided into Session store manager!');
    }
    store = new SequelizeStore({ db: sequelizeDb });
    if (sequelizeDb.getDialect() === 'sqlite') {
      store = require('./serialize_store_writes')(store);
    }
  }

  return session({
    store,
    secret: secrets,
    cookie: {httpOnly: true, sameSite: 'lax', secure: production, maxAge: 8 * 60 * 60 * 1000},
    resave: false,
    saveUninitialized: false,
  });
};

module.exports = createSessionMiddleware;

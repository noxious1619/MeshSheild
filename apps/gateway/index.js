const fastify = require('fastify')({ logger: false });
const Redis = require('ioredis');
const fs = require('fs');
const path = require('path');
const { MODES, CHANNELS } = require('@meshshield/shared');

// Connect to Redis
const redis = new Redis(); 
const sub = new Redis();

// Phase 2: Local metrics tracking
let metrics = {
  allowed: 0,
  blocked: 0
};

// Local State (How the Gateway behaves right now)
let config = {
  mode: MODES.TOKEN_BUCKET,
  dropRatio: 0,
  rpsLimit: 2
};

// Listen for the "Manual" switch commands via Redis
sub.subscribe(CHANNELS.CONFIG_UPDATE);
sub.on('message', (channel, message) => {
  const newConfig = JSON.parse(message);
  config = { ...config, ...newConfig };
  console.log(`[MeshShield] Mode Switched: ${config.mode} | Limit/Ratio: ${config.mode === 'TOKEN_BUCKET' ? config.rpsLimit : config.dropRatio}`);
});

/**
 * ATOMIC TOKEN BUCKET (Lua Script)
 * This ensures the 'Check' and 'Increment' happen as one single operation.
 */
const runTokenBucket = async (key, limit) => {
  return await redis.eval(`
    local key = KEYS[1]
    local limit = tonumber(ARGV[1])
    local current = tonumber(redis.call('get', key) or "0")

    if current + 1 > limit then
      return 0 -- REJECT
    else
      redis.call('INCR', key)
      if current == 0 then
        redis.call('EXPIRE', key, 1) -- Reset window after 1 second
      end
      return 1 -- ALLOW
    end
  `, 1, key, limit);
};

// --- THE ENFORCEMENT MIDDLEWARE ---
fastify.addHook('onRequest', async (request, reply) => {
  if (config.mode === MODES.TOKEN_BUCKET) {
    // SYSTEM 1: Strict Token Bucket
    const allowed = await runTokenBucket('global_bucket', config.rpsLimit);
    
    if (allowed === 0) {
      metrics.blocked++;
      return reply.code(429).send({ error: 'Rate limit exceeded (Strict Mode)' });
    }
  } else {
    // SYSTEM 2: Probabilistic Drop (GRL Style)
    if (Math.random() < config.dropRatio) {
      metrics.blocked++;
      return reply.code(429).send({ error: 'Traffic Squeezed (Probabilistic Mode)' });
    }
  }
  metrics.allowed++;
});

fastify.get('/test', async () => ({ 
  status: 'Allowed', 
  active_mode: config.mode 
}));

// Phase 2: The Heartbeat (Reports to Redis every 1 second)
setInterval(async () => {
  const gatewayId = process.env.GATEWAY_ID || 'gw-local';
  
  const payload = JSON.stringify({
    id: gatewayId,
    allowed: metrics.allowed,
    blocked: metrics.blocked,
    timestamp: Date.now()
  });

  // HSET stores multiple gateways in one "folder" in Redis
  await redis.hset(CHANNELS.METRICS, gatewayId, payload);
  
  // Reset local counters for the next second
  metrics.allowed = 0;
  metrics.blocked = 0;
  
  // Log it so we can see it working
  if (JSON.parse(payload).allowed > 0 || JSON.parse(payload).blocked > 0) {
    console.log(`[Telemetry] Sent to Brain: ${payload}`);
  }
}, 1000);

const PORT = process.env.PORT || 3000;

fastify.listen({ port: parseInt(PORT), host: '0.0.0.0' }, (err) => {
  if (err) {
    console.error(err);
    process.exit(1);
  }
  console.log(`🚀 Gateway ${process.env.GATEWAY_ID || 'local'} is running on port ${PORT}`);
});
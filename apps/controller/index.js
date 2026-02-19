const Redis = require('ioredis');
const { CHANNELS, MODES } = require('@meshshield/shared');

const redis = new Redis();
const pub = new Redis();

const GLOBAL_LIMIT = 22000; // Total RPS the whole system should allow

console.log("🧠 MeshShield Brain: Adaptive Control Active.");

setInterval(async () => {
  // 1. Pull metrics from all Gateways
  const allMetrics = await redis.hgetall(CHANNELS.METRICS);
  
  let totalAllowed = 0;
  let totalBlocked = 0;

  Object.values(allMetrics).forEach(data => {
    const stats = JSON.parse(data);
    totalAllowed += stats.allowed;
    totalBlocked += stats.blocked;
  });

  const totalActualRPS = totalAllowed + totalBlocked;

  // 2. THE DYNAMIC SQUEEZE CALCULATION
  let newDropRatio = 0;
  let activeMode = MODES.TOKEN_BUCKET;

  if (totalActualRPS > GLOBAL_LIMIT) {
    // We are over capacity! Switch to GRL and calculate the drop percentage
    activeMode = MODES.DROP_RATIO;
    newDropRatio = (totalActualRPS - GLOBAL_LIMIT) / totalActualRPS;
  }

  // 3. BROADCAST the new intelligence
  const configUpdate = {
    mode: activeMode,
    dropRatio: parseFloat(newDropRatio.toFixed(2)), // e.g., 0.65
    rpsLimit: GLOBAL_LIMIT
  };

  pub.publish(CHANNELS.CONFIG_UPDATE, JSON.stringify(configUpdate));

  // 4. LOGGING (So you can see the brain thinking)
  if (totalActualRPS > 0) {
    const status = activeMode === MODES.DROP_RATIO ? '⚠️ SQUEEZING' : '✅ HEALTHY';
    console.log(`[Brain] ${status} | Traffic: ${totalActualRPS} RPS | Limit: ${GLOBAL_LIMIT} | Drop: ${(newDropRatio * 100).toFixed(0)}%`);
  }
}, 1000); // Check every 1 second for faster response
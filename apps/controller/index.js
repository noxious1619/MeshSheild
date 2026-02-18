const Redis = require('ioredis');
const { CHANNELS, MODES } = require('@meshshield/shared');

const redis = new Redis(); // To read metrics
const pub = new Redis();   // To publish updates (The Megaphone)

const GLOBAL_LIMIT = 50; // Total RPS allowed for the whole system

console.log("[Brain] Controller is online. Monitoring traffic...");

setInterval(async () => {
  // 1. Pull all metrics from the 'meshshield_metrics' hash
  const allMetrics = await redis.hgetall(CHANNELS.METRICS);
  
  let totalAllowed = 0;
  let totalBlocked = 0;

  // 2. Sum up the traffic from all active Gateways
  Object.values(allMetrics).forEach(data => {
    const stats = JSON.parse(data);
    totalAllowed += stats.allowed;
    totalBlocked += stats.blocked;
  });

  const totalActualRPS = totalAllowed + totalBlocked;

  // 3. Calculate the "Squeeze" (Drop Ratio)
  // Formula: (Actual - Limit) / Actual
  let newDropRatio = 0;
  if (totalActualRPS > GLOBAL_LIMIT) {
    newDropRatio = (totalActualRPS - GLOBAL_LIMIT) / totalActualRPS;
  }

  // 4. Broadcast the decision to the Muscles
  const configUpdate = {
    mode: MODES.DROP_RATIO, // Switch to adaptive mode
    dropRatio: parseFloat(newDropRatio.toFixed(2)),
    limit: GLOBAL_LIMIT
  };

  pub.publish(CHANNELS.CONFIG_UPDATE, JSON.stringify(configUpdate));

  if (totalActualRPS > 0) {
    console.log(`[Brain] Traffic: ${totalActualRPS} RPS | Target: ${GLOBAL_LIMIT} | Squeezing: ${(newDropRatio * 100).toFixed(0)}%`);
  }
}, 2000); // Recalculate every 2 seconds
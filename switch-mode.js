const Redis = require('ioredis');
const redis = new Redis(); // Connects to your running redis-server.exe

// Change these values to test different modes
const testConfig = { 
  mode: 'DROP_RATIO', 
  dropRatio: 0.5, 
  rpsLimit: 10 
};

// const testConfig = { 
//   mode: 'TOKEN_BUCKET', 
//   rpsLimit: 2 
// };

redis.publish('meshshield_config', JSON.stringify(testConfig))
  .then(() => {
    console.log("📡 Mode update sent to Gateway!");
    process.exit();
  })
  .catch(err => {
    console.error("❌ Failed to connect to Redis. Is redis-server.exe running?", err);
  });
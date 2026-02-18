local key = KEYS[1]
local limit = tonumber(ARGV[1])
local current = tonumber(redis.call('get', key) or "0")

if current + 1 > limit then
  return 0 -- Reject
else
  redis.call('INCR', key)
  redis.call('EXPIRE', key, 1) -- Reset the window every second
  return 1 -- Allow
end
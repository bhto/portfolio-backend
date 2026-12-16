import type { Context, Next } from 'hono'
import { Ratelimit } from '@upstash/ratelimit'
import { Redis } from '@upstash/redis'
import { getClientIp } from '../lib/client-info.js'

// 60 events / 5 min / IP to avoid noise while keeping normal browsing usable
const analyticsRatelimit = new Ratelimit({
    redis: Redis.fromEnv(),
    limiter: Ratelimit.slidingWindow(60, '5 m'),
    analytics: false,
    prefix: 'portfolio:analytics-ratelimit',
    timeout: 2000
})

export const analyticsRateLimiter = async (c: Context, next: Next) => {
    const ip = getClientIp(c) ?? '127.0.0.1'
    const { success } = await analyticsRatelimit.limit(ip)

    if (!success) {
        return c.json({ message: "Too Many Requests", success: false }, 429)
    }

    await next()
}

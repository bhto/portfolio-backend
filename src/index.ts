import { Hono } from 'hono'
import { cors } from 'hono/cors'
import { ErrorController } from './controllers/Error.controller.js'
import { Mail } from './services/Mail.service.js'
import { emailValidator } from './validators/email-validator.js'
import { analyticsEventValidator } from './validators/analytics-validator.js'
import { rateLimiter } from './middlewares/rate-limiter.js'
import { visitRateLimiter } from './middlewares/visit-rate-limiter.js'
import { analyticsRateLimiter } from './middlewares/analytics-rate-limiter.js'
import type { ContextWithPrisma } from './types.js'
import withPrisma from './lib/prisma.js'
import { visitorValidator } from './validators/visit-validator.js'
import { getAgent, getGeo } from './lib/client-info.js'

const app = new Hono<ContextWithPrisma>()

app.use(
    '*',
    cors({
        origin: process.env.CLIENT_ADDRESS,
        allowMethods: ['POST', 'GET', 'OPTIONS'],
        allowHeaders: [
            'Content-Type',
            'Authorization',
            'X-Custom-Header',
            'Upgrade-Insecure-Requests'
        ],
        exposeHeaders: ['Content-Length', 'X-Kuma-Revision'],
        maxAge: 600,
        credentials: true
    })
)

app.get('/', (c) => {
    return c.redirect((process.env.CLIENT_ADDRESS) as string)
})

app.get("/visit/:id", visitRateLimiter, withPrisma, async (c) => {
    const id = c.req.param("id")

    if (id && id.startsWith("visitor-")) {
        const providerId = id.slice("visitor-".length)
        const clientId = visitorValidator.safeParse(providerId).data

        if (clientId) {
            const prisma = c.get("prisma")

            await prisma.visitor.create({
                data: {
                    clientId,
                    ...getGeo(c),
                    ...getAgent(c)
                }
            })
        }
    }

    return c.json({
        message: "Ok",
        success: true
    })
})

app.post("/analytics", analyticsRateLimiter, withPrisma, async (c) => {
    const body = await c.req.json().catch(() => null)
    const parsed = analyticsEventValidator.safeParse(body)

    // Silently accept invalid payloads to avoid breaking the frontend / noisy retries.
    if (!parsed.success) {
        return c.json({ message: "Ignored", success: true }, 202)
    }

    const { name, props } = parsed.data
    const prisma = c.get("prisma")
    const geo = getGeo(c)
    const agent = getAgent(c)
    const id = crypto.randomUUID()

    try {
        await prisma.$executeRaw`
            INSERT INTO "AnalyticsEvent" (
                "id", "name", "source", "referrer", "landingPage",
                "utmSource", "utmMedium", "utmCampaign", "utmContent", "utmTerm",
                "target", "reason", "country", "city",
                "browser", "browserVersion", "os", "osVersion", "device", "createdAt"
            ) VALUES (
                ${id}, ${name}, ${props.source ?? null}, ${props.referrer ?? null}, ${props.landing_page ?? null},
                ${props.utm_source ?? null}, ${props.utm_medium ?? null}, ${props.utm_campaign ?? null}, ${props.utm_content ?? null}, ${props.utm_term ?? null},
                ${props.target ?? null}, ${props.reason ?? null}, ${geo.country}, ${geo.city},
                ${agent.browser}, ${agent.browserVersion}, ${agent.os}, ${agent.osVersion}, ${agent.device}, ${new Date().toISOString()}
            )
        `
        return c.json({ message: "Ok", success: true }, 201)
    } catch (error) {
        console.error("[analytics] insert failed:", error)
        // Do not break the frontend if DB/migration is not ready.
        return c.json({ message: "Ignored", success: true }, 202)
    }
})

app.post("/send-mail", rateLimiter, async (c) => {
    const body = await c.req.json()
    const data = emailValidator.parse(body)

    const mail = new Mail()
    await mail.sendMail(data)

    return c.json({
        message: "Ok",
        success: true
    })
})

app.notFound(ErrorController.notFound)
app.onError(ErrorController.onError)

export default app
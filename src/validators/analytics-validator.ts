import z from "zod"

const eventName = z.enum([
    "page_view",
    "cta_contact_click",
    "cta_booking_click",
    "cta_whatsapp_click",
    "cta_email_click",
    "cta_social_click",
    "cta_project_click",
    "contact_form_submit",
    "contact_form_success",
    "contact_form_error",
])

const optionalShort = z.string().trim().max(300).optional()
const optionalMedium = z.string().trim().max(1000).optional()

export const analyticsEventValidator = z.object({
    name: eventName,
    props: z.object({
        source: optionalShort,
        referrer: optionalMedium,
        landing_page: optionalMedium,
        utm_source: optionalShort,
        utm_medium: optionalShort,
        utm_campaign: optionalShort,
        utm_content: optionalShort,
        utm_term: optionalShort,
        target: optionalMedium,
        reason: optionalShort,
        timestamp: z.string().optional(),
    }).optional().default({}),
})

export type AnalyticsEventInput = z.infer<typeof analyticsEventValidator>

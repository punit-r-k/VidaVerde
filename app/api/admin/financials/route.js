import { secureAdminRoute } from "@/lib/apiSecurity";
import { getRouteRateLimitConfig } from "@/lib/rateLimit";
import { readBoundedJsonBody } from "@/lib/requestBody";
import { createFinancialService, financialQuerySchema, financialReportSchema } from "@/lib/serviceFinancials";

export const runtime = "nodejs";
export const maxDuration = 60;
const service = createFinancialService();
const roles = ["admin", "ops_admin"];
const readLimit = getRouteRateLimitConfig("ADMIN_FINANCIALS_GET", { windowMs: 60_000, ipMax: 90, userMax: 60 });
const reportLimit = getRouteRateLimitConfig("ADMIN_FINANCIALS_POST", { windowMs: 60_000, ipMax: 12, userMax: 8 });
const privateHeaders = { "Cache-Control": "private, no-store" };

export async function GET(request) {
  const security = await secureAdminRoute(request, { scope: "admin:financials:get", requiredRoles: roles, rateLimit: readLimit });
  if (!security.ok) return security.response;
  const { respond } = security;
  const params = Object.fromEntries(new URL(request.url).searchParams);
  const parsed = financialQuerySchema.safeParse({ view: "summary", ...params });
  if (!parsed.success) return respond.json({ error: "Use a valid financial view and dates spanning at most 31 days." }, { status: 400, headers: privateHeaders });
  try {
    const data = parsed.data.view === "summary" ? await service.summary() : parsed.data.view === "stripe" ?
      await service.stripePage(parsed.data) : await service.easyPostPage(parsed.data);
    return respond.json({ ok: true, ...data }, { headers: privateHeaders });
  } catch {
    return respond.json({ error: "Financial data could not be read. Retry; check billing permissions or use a shorter report range. Previously imported data is retained." }, { status: 502, headers: privateHeaders });
  }
}

export async function POST(request) {
  const security = await secureAdminRoute(request, { scope: "admin:financials:report", requiredRoles: roles, rateLimit: reportLimit });
  if (!security.ok) return security.response;
  const { respond } = security;
  const body = await readBoundedJsonBody(request, { maxBytes: 1024 });
  if (!body.ok) return respond.json({ error: "Invalid financial report request." }, { status: body.status, headers: privateHeaders });
  const parsed = financialReportSchema.safeParse(body.data);
  if (!parsed.success) return respond.json({ error: "Choose valid start/end dates spanning at most 31 days." }, { status: 400, headers: privateHeaders });
  try {
    return respond.json({ ok: true, report: await service.requestReport(parsed.data) }, { headers: privateHeaders });
  } catch {
    return respond.json({ error: "EasyPost could not prepare the payment log. Check production billing access, then retry." }, { status: 502, headers: privateHeaders });
  }
}

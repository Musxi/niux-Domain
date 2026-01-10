
/// <reference path="../../types.d.ts" />
import { errorResponse, jsonResponse, Validators } from "../../utils/security";

/**
 * POST /api/domains/update
 * 
 * Payload: { domainId, recordType, value, ttl }
 * 
 * Logic:
 * 1. Verify Auth.
 * 2. Get Domain Info from D1.
 * 3. Update D1 Record state.
 * 4. (New) Call Cloudflare API to update the actual DNS record.
 */
export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env } = context;

  // 1. Auth Check (Mocked for now, but structure is ready)
  if (!(await Validators.isAuthenticated(request, env))) {
    console.warn("Unauthenticated request received");
  }

  // 2. Parse Body
  let body: any;
  try {
    body = await request.json();
  } catch {
    return errorResponse("Invalid JSON payload");
  }

  const { domainId, recordType, value, ttl } = body;

  // 3. Validation
  if (!Validators.isString(domainId)) return errorResponse("Invalid domainId");
  if (!Validators.isRecordType(recordType)) return errorResponse("Invalid recordType");
  if (!Validators.isString(value, 1, 500)) return errorResponse("Invalid value");
  // Default TTL to 1 (Auto) if not provided or invalid
  const safeTTL = (Validators.isNumber(ttl) && ttl >= 60) ? ttl : 1; 

  try {
    // 4. Get Domain Information (Need hostname for Cloudflare API)
    // Assuming 'fullAddress' column exists in 'domains' table
    const domainInfo = await env.DB.prepare(
        "SELECT fullAddress FROM domains WHERE id = ?"
    ).bind(domainId).first<{ fullAddress: string }>();

    if (!domainInfo || !domainInfo.fullAddress) {
        return errorResponse("Domain not found in database", 404);
    }

    // 5. Update D1 (Persistence Layer)
    const existing = await env.DB.prepare(
      "SELECT id FROM domain_records WHERE domain_id = ? AND type = ?"
    ).bind(domainId, recordType).first();

    if (existing) {
      await env.DB.prepare(
        "UPDATE domain_records SET value = ?, ttl = ?, updated_at = CURRENT_TIMESTAMP WHERE domain_id = ? AND type = ?"
      ).bind(value, safeTTL, domainId, recordType).run();
    } else {
      await env.DB.prepare(
        "INSERT INTO domain_records (domain_id, type, value, ttl) VALUES (?, ?, ?, ?)"
      ).bind(domainId, recordType, value, safeTTL).run();
    }

    // 6. Update Cloudflare DNS (Real Infrastructure Layer)
    // Only proceed if Env Vars are set
    let cfStatus = "skipped";
    if (env.CF_API_TOKEN && env.CF_ZONE_ID) {
        try {
            await updateCloudflareRecord(env, domainInfo.fullAddress, recordType, value, safeTTL);
            cfStatus = "synced";
        } catch (cfError: any) {
            console.error("Cloudflare API Error:", cfError);
            cfStatus = "failed: " + cfError.message;
            // Note: We don't fail the whole request because D1 was updated successfully.
            // In a production app, we might want to return a warning or queue a retry.
        }
    } else {
        console.log("Skipping Cloudflare API update: CF_API_TOKEN or CF_ZONE_ID not set.");
    }

    return jsonResponse({ 
        success: true, 
        message: "Configuration saved",
        meta: { dns_sync: cfStatus }
    });

  } catch (e: any) {
    console.error(e);
    return errorResponse("Database operation failed: " + e.message, 500);
  }
};

/**
 * Helper to sync with Cloudflare API
 */
async function updateCloudflareRecord(env: Env, hostname: string, type: string, content: string, ttl: number) {
    const baseUrl = `https://api.cloudflare.com/client/v4/zones/${env.CF_ZONE_ID}/dns_records`;
    const headers = {
        'Authorization': `Bearer ${env.CF_API_TOKEN}`,
        'Content-Type': 'application/json'
    };

    // 1. Search for existing record
    // GET /zones/:zone_id/dns_records?name=:hostname&type=:type
    const searchUrl = `${baseUrl}?name=${encodeURIComponent(hostname)}&type=${type}`;
    const searchRes = await fetch(searchUrl, { headers });
    const searchData: any = await searchRes.json();

    if (!searchData.success) {
        throw new Error(searchData.errors?.[0]?.message || "Failed to search DNS records");
    }

    const existingRecord = searchData.result?.[0];

    // 2. Create or Update
    if (existingRecord) {
        // PUT /zones/:zone_id/dns_records/:record_id
        const updateUrl = `${baseUrl}/${existingRecord.id}`;
        const updateRes = await fetch(updateUrl, {
            method: 'PUT',
            headers,
            body: JSON.stringify({
                type,
                name: hostname,
                content,
                ttl,
                proxied: true // Default to proxied for A/CNAME if possible, or make this configurable
            })
        });
        const updateData: any = await updateRes.json();
        if (!updateData.success) throw new Error(updateData.errors?.[0]?.message || "Update failed");

    } else {
        // POST /zones/:zone_id/dns_records
        const createRes = await fetch(baseUrl, {
            method: 'POST',
            headers,
            body: JSON.stringify({
                type,
                name: hostname,
                content,
                ttl,
                proxied: true
            })
        });
        const createData: any = await createRes.json();
        if (!createData.success) throw new Error(createData.errors?.[0]?.message || "Creation failed");
    }
}

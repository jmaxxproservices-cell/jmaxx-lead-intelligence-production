export interface Env {
  DB: D1Database;
  APP_ENV: string;
}

const headers = {
  "Content-Type": "application/json; charset=utf-8",
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PATCH, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

function response(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers });
}

function validStatus(v: unknown) {
  return ["new", "contacted", "quoted", "won", "lost"].includes(String(v));
}
function validPriority(v: unknown) {
  return ["low", "medium", "high", "urgent"].includes(String(v));
}
function validClassification(v: unknown) {
  return ["low", "medium", "high", "hot"].includes(String(v));
}
function classify(score: number) {
  return score >= 80 ? "hot" : score >= 60 ? "high" : score >= 35 ? "medium" : "low";
}
function parseJson(value: unknown, fallback: unknown) {
  if (typeof value !== "string") return value ?? fallback;
  try { return JSON.parse(value); } catch { return fallback; }
}
function mapLead(row: Record<string, unknown> | null) {
  if (!row) return null;
  const created = row.created_at ? Date.parse(String(row.created_at)) : NaN;
  const closed = row.closed_at ? Date.parse(String(row.closed_at)) : NaN;
  const days = Number.isFinite(created) && Number.isFinite(closed)
    ? Math.max(0, (closed - created) / 86400000)
    : null;

  return {
    ...row,
    external_url: row.external_url ?? null,
    urgency_detected: Boolean(row.urgency_detected),
    intent_signals: parseJson(row.intent_signals, []),
    score_breakdown: parseJson(row.score_breakdown, null),
    last_scored_at: row.last_scored_at ?? null,
    time_to_close_days: days,
  };
}
async function activity(
  db: D1Database, leadId: string, type: string, title: string,
  description: string | null = null
) {
  await db.prepare(
    "INSERT INTO activities (id, lead_id, type, title, description, metadata) VALUES (?, ?, ?, ?, ?, ?)"
  ).bind(crypto.randomUUID(), leadId, type, title, description, "{}").run();
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, "");

    try {
      if (path === "/api/health" && request.method === "GET") {
        return response({ application: "JMAXX Visibility API", status: "ok", environment: env.APP_ENV });
      }

      if (path === "/api/leads" && request.method === "GET") {
        const limit = Math.min(Math.max(Number(url.searchParams.get("limit")) || 50, 1), 100);
        const offset = Math.max(Number(url.searchParams.get("offset")) || 0, 0);
        const conditions: string[] = [];
        const values: unknown[] = [];
        for (const field of ["status", "source", "priority"] as const) {
          const value = url.searchParams.get(field);
          if (value) { conditions.push(`${field} = ?`); values.push(value); }
        }
        const search = url.searchParams.get("search")?.trim();
        if (search) {
          conditions.push("(title LIKE ? OR contact_name LIKE ? OR city LIKE ?)");
          values.push(`%${search}%`, `%${search}%`, `%${search}%`);
        }
        const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
        const countRow = await env.DB.prepare(
          `SELECT COUNT(*) AS total FROM leads ${where}`
        ).bind(...values).first<{ total: number }>();
        const result = await env.DB.prepare(
          `SELECT * FROM leads ${where} ORDER BY created_at DESC LIMIT ? OFFSET ?`
        ).bind(...values, limit, offset).all<Record<string, unknown>>();
        return response({
          success: true,
          data: (result.results ?? []).map(mapLead),
          count: countRow?.total ?? 0,
        });
      }

      if (path === "/api/leads/stats" && request.method === "GET") {
        const row = await env.DB.prepare(`
          SELECT COUNT(*) AS total,
          SUM(status='new') AS new, SUM(status='contacted') AS contacted,
          SUM(status='quoted') AS quoted, SUM(status='won') AS won,
          SUM(status='lost') AS lost, SUM(classification='hot') AS hot,
          SUM(classification='high') AS high, SUM(classification='medium') AS medium,
          SUM(classification='low') AS low FROM leads
        `).first<Record<string, number>>();
        return response({ success: true, stats: row });
      }

      if (path === "/api/leads" && request.method === "POST") {
        const body = await request.json() as Record<string, unknown>;
        if (typeof body.title !== "string" || !body.title.trim()) {
          return response({ success: false, error: "El título es obligatorio." }, 400);
        }
        const score = Number(body.score ?? 50);
        const priority = body.priority ?? "medium";
        const status = body.status ?? "new";
        if (!Number.isInteger(score) || score < 0 || score > 100 ||
            !validPriority(priority) || !validStatus(status)) {
          return response({ success: false, error: "Estado, prioridad o puntuación no válidos." }, 400);
        }
        const id = crypto.randomUUID();
        await env.DB.prepare(`
          INSERT INTO leads (
            id, source, title, description, city, canton, service_type,
            priority, score, status, classification, contact_name, phone,
            email, notes, external_id, external_url, urgency_detected, intent_signals
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).bind(
          id, body.source ?? "manual", body.title.trim(),
          body.description ?? null, body.city ?? null, body.canton ?? "Neuchâtel",
          body.service_type ?? null, priority, score, status, classify(score),
          body.contact_name ?? null, body.phone ?? null, body.email ?? null,
          body.notes ?? null, body.external_id ?? null,
          body.external_url ?? body.url ?? null,
          body.urgency_detected ? 1 : 0,
          JSON.stringify(body.intent_signals ?? [])
        ).run();
        await activity(env.DB, id, "created", "Oportunidad creada");
        const row = await env.DB.prepare("SELECT * FROM leads WHERE id = ?").bind(id).first<Record<string, unknown>>();
        return response({ success: true, lead: mapLead(row) }, 201);
      }

      const activitiesMatch = path.match(/^\/api\/leads\/([a-f0-9-]+)\/activities$/i);
      if (activitiesMatch && request.method === "GET") {
        const exists = await env.DB.prepare("SELECT id FROM leads WHERE id = ?").bind(activitiesMatch[1]).first();
        if (!exists) return response({ success: false, error: "Oportunidad no encontrada." }, 404);
        const result = await env.DB.prepare(
          "SELECT * FROM activities WHERE lead_id = ? ORDER BY created_at DESC"
        ).bind(activitiesMatch[1]).all<Record<string, unknown>>();
        return response({
          success: true,
          activities: (result.results ?? []).map(a => ({
            ...a, metadata: parseJson(a.metadata, {}),
          })),
        });
      }

      if (activitiesMatch && request.method === "POST") {
        const body = await request.json() as Record<string, unknown>;
        if (typeof body.note !== "string" || !body.note.trim()) {
          return response({ success: false, error: "La nota está vacía." }, 400);
        }
        const exists = await env.DB.prepare("SELECT id FROM leads WHERE id = ?").bind(activitiesMatch[1]).first();
        if (!exists) return response({ success: false, error: "Oportunidad no encontrada." }, 404);
        await activity(env.DB, activitiesMatch[1], "note_added", "Nueva nota", body.note.trim());
        return response({ success: true });
      }

      const actionMatch = path.match(/^\/api\/leads\/([a-f0-9-]+)\/(hot|recalculate)$/i);
      if (actionMatch && request.method === "POST") {
        const id = actionMatch[1];
        const row = await env.DB.prepare("SELECT * FROM leads WHERE id = ?").bind(id).first<Record<string, unknown>>();
        if (!row) return response({ success: false, error: "Oportunidad no encontrada." }, 404);

        if (actionMatch[2] === "hot") {
          await env.DB.prepare(
            "UPDATE leads SET classification = 'hot', priority = 'urgent', updated_at = datetime('now') WHERE id = ?"
          ).bind(id).run();
          await activity(env.DB, id, "marked_hot", "Oportunidad marcada como HOT", `Score conservado: ${row.score}`);
          return response({ success: true, score: row.score });
        }

        const score = Number(row.score) || 0;
        await env.DB.prepare(
          "UPDATE leads SET classification = ?, last_scored_at = datetime('now'), updated_at = datetime('now') WHERE id = ?"
        ).bind(classify(score), id).run();
        await activity(env.DB, id, "score_calculated", "Clasificación actualizada", `Score existente: ${score}`);
        return response({ success: true, score });
      }

      const historyMatch = path.match(/^\/api\/leads\/([a-f0-9-]+)\/revenue-history$/i);
      if (historyMatch && request.method === "GET") {
        const result = await env.DB.prepare(
          "SELECT * FROM revenue_history WHERE lead_id = ? ORDER BY created_at DESC"
        ).bind(historyMatch[1]).all<Record<string, unknown>>();
        return response({ success: true, history: result.results ?? [] });
      }

      const revenueMatch = path.match(/^\/api\/leads\/([a-f0-9-]+)\/revenue$/i);
      if (revenueMatch && request.method === "POST") {
        const id = revenueMatch[1];
        const body = await request.json() as Record<string, unknown>;
        const revenue = body.revenue;
        const currency = typeof body.currency === "string"
          ? body.currency.trim().toUpperCase()
          : "CHF";
        if (!/^[A-Z]{3}$/.test(currency)) {
          return response({ success: false, error: "Moneda no válida." }, 400);
        }
        if (revenue !== null && (typeof revenue !== "number" || !Number.isFinite(revenue) || revenue < 0)) {
          return response({ success: false, error: "Importe no válido." }, 400);
        }
        const old = await env.DB.prepare("SELECT revenue, status FROM leads WHERE id = ?")
          .bind(id).first<Record<string, unknown>>();
        if (!old) return response({ success: false, error: "Oportunidad no encontrada." }, 404);

        await env.DB.prepare(
          "UPDATE leads SET revenue = ?, revenue_currency = ?, updated_at = datetime('now') WHERE id = ?"
        ).bind(revenue, currency, id).run();

        await env.DB.prepare(
          "INSERT INTO revenue_history (id, lead_id, old_revenue, new_revenue, old_status, new_status, changed_by) VALUES (?, ?, ?, ?, ?, ?, ?)"
        ).bind(crypto.randomUUID(), id, old.revenue ?? null, revenue, old.status, old.status, "manual").run();

        await activity(env.DB, id, "revenue_updated", "Revenue actualizado", `Nuevo importe: ${revenue ?? "sin importe"} ${currency}`);
        return response({ success: true });
      }

      const closeMatch = path.match(/^\/api\/leads\/([a-f0-9-]+)\/close$/i);
      if (closeMatch && request.method === "POST") {
        const id = closeMatch[1];
        const body = await request.json() as Record<string, unknown>;
        const outcome = body.outcome;
        const revenue = body.revenue;
        const reason = typeof body.reason === "string" ? body.reason.trim() : "";

        if (outcome !== "won" && outcome !== "lost") {
          return response({ success: false, error: "Resultado de cierre no válido." }, 400);
        }
        if (outcome === "won" && (typeof revenue !== "number" || !Number.isFinite(revenue) || revenue <= 0)) {
          return response({ success: false, error: "El importe del cierre debe ser mayor que cero." }, 400);
        }

        const lead = await env.DB.prepare("SELECT * FROM leads WHERE id = ?")
          .bind(id).first<Record<string, unknown>>();
        if (!lead) return response({ success: false, error: "Oportunidad no encontrada." }, 404);
        if (lead.status === "won" || lead.status === "lost") {
          return response({ success: false, error: "La oportunidad ya está cerrada. Reábrela antes de cambiar el resultado." }, 409);
        }

        const score = Number(lead.score) || 0;
        const classification = String(lead.classification || classify(score));
        const accurate = outcome === "won" ? score >= 60 : score < 70;
        const closedAt = new Date().toISOString();
        const finalRevenue = outcome === "won" ? revenue as number : null;

        await env.DB.prepare(
          "UPDATE leads SET status = ?, revenue = ?, revenue_currency = 'CHF', closed_at = ?, updated_at = datetime('now') WHERE id = ?"
        ).bind(outcome, finalRevenue, closedAt, id).run();

        await env.DB.prepare(
          "INSERT INTO revenue_history (id, lead_id, old_revenue, new_revenue, old_status, new_status, changed_by) VALUES (?, ?, ?, ?, ?, ?, ?)"
        ).bind(crypto.randomUUID(), id, lead.revenue ?? null, finalRevenue, lead.status, outcome, "manual").run();

        await env.DB.prepare(
          "INSERT INTO scoring_feedback (id, lead_id, initial_score, initial_classification, outcome, revenue, is_accurate, notes) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"
        ).bind(crypto.randomUUID(), id, score, classification, outcome, finalRevenue, accurate ? 1 : 0, reason || null).run();

        await activity(env.DB, id, outcome === "won" ? "lead_won" : "lead_lost",
          outcome === "won" ? "Oportunidad ganada" : "Oportunidad perdida",
          outcome === "won" ? `Revenue: ${finalRevenue} CHF` : (reason || null));

        const updated = await env.DB.prepare("SELECT * FROM leads WHERE id = ?")
          .bind(id).first<Record<string, unknown>>();
        return response({ success: true, lead: mapLead(updated) });
      }

      const reopenMatch = path.match(/^\/api\/leads\/([a-f0-9-]+)\/reopen$/i);
      if (reopenMatch && request.method === "POST") {
        const id = reopenMatch[1];
        const body = await request.json() as Record<string, unknown>;
        const newStatus = body.status ?? "contacted";
        if (!["new", "contacted", "quoted"].includes(String(newStatus))) {
          return response({ success: false, error: "Estado no válido para reabrir." }, 400);
        }
        const lead = await env.DB.prepare("SELECT * FROM leads WHERE id = ?")
          .bind(id).first<Record<string, unknown>>();
        if (!lead) return response({ success: false, error: "Oportunidad no encontrada." }, 404);
        if (lead.status !== "won" && lead.status !== "lost") {
          return response({ success: false, error: "La oportunidad no está cerrada." }, 409);
        }

        await env.DB.prepare(
          "UPDATE leads SET status = ?, closed_at = NULL, updated_at = datetime('now') WHERE id = ?"
        ).bind(newStatus, id).run();

        await env.DB.prepare(
          "INSERT INTO revenue_history (id, lead_id, old_revenue, new_revenue, old_status, new_status, changed_by) VALUES (?, ?, ?, ?, ?, ?, ?)"
        ).bind(crypto.randomUUID(), id, lead.revenue ?? null, lead.revenue ?? null, lead.status, newStatus, "manual").run();

        await activity(env.DB, id, "status_changed", "Oportunidad reabierta", `De ${lead.status} a ${newStatus}`);
        return response({ success: true });
      }

      if (path === "/api/analytics/data" && request.method === "GET") {
        const leadsResult = await env.DB.prepare(
          "SELECT * FROM leads ORDER BY created_at DESC"
        ).all<Record<string, unknown>>();

        const feedbackResult = await env.DB.prepare(
          "SELECT * FROM scoring_feedback ORDER BY created_at DESC"
        ).all<Record<string, unknown>>();

        const feedback = (feedbackResult.results ?? []).map(row => {
          const classification = String(row.initial_classification ?? "");
          const outcome = String(row.outcome ?? "");

          return {
            id: row.id,
            lead_id: row.lead_id,
            initial_score: Number(row.initial_score ?? 0),
            initial_classification: classification,
            outcome,
            revenue: row.revenue == null ? null : Number(row.revenue),
            is_accurate: row.is_accurate == null
              ? null
              : Boolean(Number(row.is_accurate)),
            false_positive: outcome === "lost" &&
              ["high", "hot"].includes(classification),
            false_negative: outcome === "won" &&
              ["low", "medium"].includes(classification),
            feedback_notes: row.notes ?? null,
            created_at: row.created_at,
          };
        });

        return response({
          success: true,
          leads: (leadsResult.results ?? []).map(mapLead),
          feedback,
        });
      }

      const match = path.match(/^\/api\/leads\/([a-f0-9-]+)$/i);
      if (match && request.method === "GET") {
        const row = await env.DB.prepare("SELECT * FROM leads WHERE id = ?")
          .bind(match[1]).first<Record<string, unknown>>();
        if (!row) return response({ success: false, error: "Oportunidad no encontrada." }, 404);
        return response({ success: true, lead: mapLead(row) });
      }

      if (match && request.method === "PATCH") {
        const id = match[1];
        const body = await request.json() as Record<string, unknown>;
        const old = await env.DB.prepare("SELECT * FROM leads WHERE id = ?")
          .bind(id).first<Record<string, unknown>>();
        if (!old) return response({ success: false, error: "Oportunidad no encontrada." }, 404);

        const aliases: Record<string, string> = {};
        const allowed = [
          "title", "description", "city", "canton", "service_type", "priority",
          "score", "status", "classification", "contact_name", "phone", "email",
          "notes", "external_url", "revenue", "urgency_detected",
          "intent_signals", "external_id",
        ];
        const entries = Object.entries(body).filter(([key]) => allowed.includes(key));
        if (!entries.length) return response({ success: false, error: "No hay campos válidos para actualizar." }, 400);
        if (body.status !== undefined && !validStatus(body.status)) return response({ success: false, error: "Estado no válido." }, 400);
        if (body.priority !== undefined && !validPriority(body.priority)) return response({ success: false, error: "Prioridad no válida." }, 400);
        if (body.classification !== undefined && !validClassification(body.classification)) return response({ success: false, error: "Clasificación no válida." }, 400);
        if (body.score !== undefined && (!Number.isInteger(body.score) || Number(body.score) < 0 || Number(body.score) > 100)) {
          return response({ success: false, error: "Puntuación no válida." }, 400);
        }

        const normalized = new Map<string, unknown>();
        for (const [key, value] of entries) {
          const column = aliases[key] ?? key;
          normalized.set(column, key === "intent_signals" ? JSON.stringify(value) :
            key === "urgency_detected" ? (value ? 1 : 0) : value ?? null);
        }
        if (body.score !== undefined && body.classification === undefined) {
          normalized.set("classification", classify(Number(body.score)));
        }
        const columns = [...normalized.keys()];
        await env.DB.prepare(
          `UPDATE leads SET ${columns.map(c => `${c} = ?`).join(", ")}, updated_at = datetime('now') WHERE id = ?`
        ).bind(...columns.map(c => normalized.get(c)), id).run();

        if (body.status !== undefined && old.status !== body.status) {
          await activity(env.DB, id, "status_changed", `Estado cambiado a ${body.status}`, `De ${old.status} a ${body.status}`);
        }
        if (body.priority !== undefined && old.priority !== body.priority) {
          await activity(env.DB, id, "priority_changed", `Prioridad cambiada a ${body.priority}`);
        }
        if (body.score !== undefined && old.score !== body.score) {
          await activity(env.DB, id, "score_updated", `Score actualizado a ${body.score}`);
        }
        const updated = await env.DB.prepare("SELECT * FROM leads WHERE id = ?").bind(id).first<Record<string, unknown>>();
        return response({ success: true, lead: mapLead(updated) });
      }

      if (match && request.method === "DELETE") {
        const result = await env.DB.prepare("DELETE FROM leads WHERE id = ?").bind(match[1]).run();
        if (!result.meta.changes) return response({ success: false, error: "Oportunidad no encontrada." }, 404);
        return response({ success: true });
      }

      return response({ success: false, error: "Ruta no encontrada." }, 404);
    } catch (error) {
      console.error("JMAXX API error:", error);
      return response({ success: false, error: "Error interno de la API." }, 500);
    }
  },
};

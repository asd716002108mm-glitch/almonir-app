export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const corsHeaders = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Admin-Key, X-Tenant-Id",
    };

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders });
    }

    const json = (data, status = 200) =>
      new Response(JSON.stringify(data), {
        status,
        headers: { "Content-Type": "application/json; charset=utf-8", ...corsHeaders },
      });

    try {
      if (url.pathname === "/api/health") {
        let dbOk = false;
        if (env.DB) {
          await env.DB.prepare("SELECT 1").first();
          dbOk = true;
        }
        return json({
          ok: true,
          service: "almonir-api",
          db_bound: dbOk,
          admin_key_configured: Boolean(env.ADMIN_KEY),
        });
      }

      if (!env.DB) {
        return json({ ok: false, error: "D1 binding DB is not configured" }, 500);
      }

      await env.DB.batch([
        env.DB.prepare(`
          CREATE TABLE IF NOT EXISTS tenants (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            created_at TEXT DEFAULT CURRENT_TIMESTAMP
          )
        `),
        env.DB.prepare(`
          CREATE TABLE IF NOT EXISTS products (
            id TEXT PRIMARY KEY,
            tenant_id TEXT NOT NULL,
            name TEXT NOT NULL,
            sku TEXT,
            price REAL NOT NULL DEFAULT 0,
            stock INTEGER NOT NULL DEFAULT 0,
            updated_at TEXT DEFAULT CURRENT_TIMESTAMP
          )
        `),
        env.DB.prepare(`
          CREATE TABLE IF NOT EXISTS orders (
            id TEXT PRIMARY KEY,
            tenant_id TEXT NOT NULL,
            total REAL NOT NULL DEFAULT 0,
            status TEXT NOT NULL DEFAULT 'completed',
            created_at TEXT DEFAULT CURRENT_TIMESTAMP
          )
        `),
      ]);

      const isAdmin = () => {
        if (!env.ADMIN_KEY) return false;
        const headerKey = request.headers.get("X-Admin-Key");
        const auth = request.headers.get("Authorization");
        const bearer = auth && auth.startsWith("Bearer ") ? auth.slice(7) : null;
        return headerKey === env.ADMIN_KEY || bearer === env.ADMIN_KEY;
      };

      const tenantId =
        request.headers.get("X-Tenant-Id") || url.searchParams.get("tenant_id") || "default";

      if (url.pathname === "/api/tenants") {
        if (!isAdmin()) {
          return json({ ok: false, error: "Unauthorized" }, 401);
        }
        if (request.method === "GET") {
          const rows = await env.DB.prepare("SELECT * FROM tenants ORDER BY created_at DESC").all();
          return json({ ok: true, tenants: rows.results || [] });
        }
        if (request.method === "POST") {
          const body = await request.json().catch(() => ({}));
          const id = (body.id || crypto.randomUUID()).trim();
          const name = (body.name || "").trim();
          if (!name) return json({ ok: false, error: "Tenant name is required" }, 400);
          await env.DB.prepare("INSERT INTO tenants (id, name) VALUES (?1, ?2)")
            .bind(id, name)
            .run();
          return json({ ok: true, tenant: { id, name } }, 201);
        }
      }

      if (url.pathname === "/api/products") {
        if (request.method === "GET") {
          const rows = await env.DB.prepare(
            "SELECT * FROM products WHERE tenant_id = ?1 ORDER BY updated_at DESC"
          )
            .bind(tenantId)
            .all();
          return json({ ok: true, products: rows.results || [] });
        }
        if (request.method === "POST") {
          const body = await request.json().catch(() => ({}));
          const id = (body.id || crypto.randomUUID()).trim();
          const name = (body.name || "").trim();
          const sku = (body.sku || "").trim();
          const price = Number(body.price ?? 0);
          const stock = Number(body.stock ?? 0);
          if (!name) return json({ ok: false, error: "Product name is required" }, 400);
          if (!Number.isFinite(price) || price < 0) {
            return json({ ok: false, error: "Price must be a positive number" }, 400);
          }
          if (!Number.isInteger(stock) || stock < 0) {
            return json({ ok: false, error: "Stock must be a positive whole number" }, 400);
          }
          await env.DB.prepare(
            `INSERT INTO products (id, tenant_id, name, sku, price, stock)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)`
          )
            .bind(id, tenantId, name, sku, price, stock)
            .run();
          return json({ ok: true, product: { id, tenant_id: tenantId, name, sku, price, stock } }, 201);
        }
      }

      if (url.pathname === "/api/orders") {
        if (request.method === "GET") {
          const rows = await env.DB.prepare(
            "SELECT * FROM orders WHERE tenant_id = ?1 ORDER BY created_at DESC"
          )
            .bind(tenantId)
            .all();
          return json({ ok: true, orders: rows.results || [] });
        }
        if (request.method === "POST") {
          const body = await request.json().catch(() => ({}));
          const id = (body.id || crypto.randomUUID()).trim();
          const total = Number(body.total ?? 0);
          const status = (body.status || "completed").trim();
          if (!Number.isFinite(total) || total < 0) {
            return json({ ok: false, error: "Total must be a positive number" }, 400);
          }
          if (!["completed", "pending", "cancelled"].includes(status)) {
            return json({ ok: false, error: "Invalid order status" }, 400);
          }
          await env.DB.prepare(
            "INSERT INTO orders (id, tenant_id, total, status) VALUES (?1, ?2, ?3, ?4)"
          )
            .bind(id, tenantId, total, status)
            .run();
          return json({ ok: true, order: { id, tenant_id: tenantId, total, status } }, 201);
        }
      }

      if (url.pathname.startsWith("/api/")) {
        return json({ ok: false, error: "Not found" }, 404);
      }
      if (env.ASSETS) {
        return env.ASSETS.fetch(request);
      }
      return new Response("Static assets are not configured", { status: 404 });
    } catch (err) {
      return json({ ok: false, error: err?.message || "Internal server error" }, 500);
    }
  },
};

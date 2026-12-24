import type { RequestHandler } from "express";
import { pool, poolLimit } from "../config/database.js";

const traffic = { total: 0, success: 0, failed: 0 };
let elapsed = 0;
export const measure: RequestHandler = (req, res, next) => {
  if (req.method === "OPTIONS" || req.path === "/api/v1/admin/monitor") {
    next();
    return;
  }
  const start = performance.now();
  res.once("finish", () => {
    traffic.total++;
    if (res.statusCode >= 400) traffic.failed++;
    else traffic.success++;
    elapsed += performance.now() - start;
  });
  next();
};

let previous = process.cpuUsage(),
  since = performance.now(),
  cpu = 0;
const sample = setInterval(() => {
  const now = performance.now(),
    usage = process.cpuUsage();
  cpu = Math.round(
    (usage.user + usage.system - previous.user - previous.system) /
      (now - since) /
      10,
  );
  previous = usage;
  since = now;
}, 5000);
sample.unref();
let size: { bytes: number; at: number } | undefined;
async function database() {
  const start = performance.now();
  const refresh = !size || Date.now() - size.at >= 300000;
  const query = {
    query_timeout: 8000,
    text: `
 SELECT count(*)::int AS sessions,
 count(*) FILTER (WHERE state='active')::int AS active,
 count(*) FILTER (WHERE state='idle')::int AS idle,
 current_setting('max_connections')::int AS capacity,
 CASE WHEN $1::boolean THEN pg_database_size(current_database())::float8 END AS bytes
 FROM pg_stat_activity WHERE datname=current_database() AND backend_type='client backend'
 `,
    values: [refresh],
  };
  const result = await pool.query(query);
  const { bytes, ...stats } = result.rows[0];
  if (bytes != null) size = { bytes, at: Date.now() };
  return {
    ...stats,
    bytes: size?.bytes,
    ms: Math.round(performance.now() - start),
  };
}
export const monitor: RequestHandler = async (_req, res) => {
  const connections = {
    open: pool.totalCount,
    idle: pool.idleCount,
    waiting: pool.waitingCount,
    limit: poolLimit,
  };
  const db = await database().catch(() => null);
  const media = db
    ? await pool
        .query(
          'SELECT COALESCE(sum("fileSize"),0)::float8 AS bytes, count(*)::int AS count FROM portfolio.media_assets',
        )
        .then((r) => r.rows[0])
        .catch(() => null)
    : null;
  res.json({
    media,
    db,
    connections,
    cpu,
    uptime: Math.floor(process.uptime()),
    memory: process.memoryUsage().rss,
    traffic: {
      ...traffic,
      mean: traffic.total ? Math.round(elapsed / traffic.total) : null,
    },
  });
};

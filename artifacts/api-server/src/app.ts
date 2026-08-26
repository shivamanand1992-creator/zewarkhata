import express, { type Express } from "express";
import cors from "cors";
import pinoHttp from "pino-http";
import path from "path";
import fs from "fs";
import router from "./routes";
import { logger } from "./lib/logger";

const app: Express = express();
const basePath = (process.env.BASE_PATH ?? "").replace(/\/$/, "");

// Deployed behind Railway's reverse proxy, which sets X-Forwarded-For on
// every request. Without this, express-rate-limit's default key generator
// throws ERR_ERL_UNEXPECTED_X_FORWARDED_FOR on every request that hits the
// auth routes' rate limiter (see routes/auth.ts). "1" trusts exactly one
// hop (the Railway edge proxy) so req.ip resolves to the real client IP.
app.set("trust proxy", 1);

app.use(pinoHttp({
  logger,
  serializers: {
    req(req) { return { id: req.id, method: req.method, url: req.url?.split("?")[0] }; },
    res(res) { return { statusCode: res.statusCode }; },
  },
}));

// `credentials: true, origin: true` (reflect any origin) was a Clerk
// leftover from when auth rode on cross-origin cookies. Auth is now a
// Bearer JWT attached manually by the frontend (see requireAuth.ts /
// lib/auth.ts) — never sent automatically by the browser — so credentialed
// CORS buys nothing and reflecting any origin only widens the attack
// surface for no benefit. In dev, Vite proxies /api to this server
// (jewellers/vite.config.ts); in production, this server serves the built
// frontend itself (below) — so all real traffic is same-origin and no CORS
// grant is required. Only set ALLOWED_ORIGIN if a separate origin (e.g. a
// marketing site) legitimately needs to call the API directly.
if (process.env.ALLOWED_ORIGIN) {
  app.use(cors({ origin: process.env.ALLOWED_ORIGIN }));
}
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.use("/api", router);

if (process.env.NODE_ENV === "production") {
  const frontendDist = path.join(process.cwd(), "artifacts/jewellers/dist/public");
  if (fs.existsSync(frontendDist)) {
    app.use(basePath, express.static(frontendDist));
    app.get(new RegExp(`^${basePath}(/.*)?$`), (_req, res) => {
      res.sendFile(path.join(frontendDist, "index.html"));
    });
  }
}

export default app;

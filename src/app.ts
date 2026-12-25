import express from "express";
import cors from "cors";
import helmet from "helmet";
import { rateLimit } from "express-rate-limit";
import { env } from "./config/env.js";
import routes from "./routes/index.js";

import {measure} from "./controllers/monitor.js";
const app = express();
app.use(measure);

app.use(helmet());

app.use(
  cors({
    origin: new URL(env.CLIENT_URL).origin,
    credentials: true
  })
);

app.use(express.json({ limit: "1mb" }));

app.use(
  rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 300,
    standardHeaders: true,
    legacyHeaders: false
  })
);

app.use(routes);

app.use((_req, res) => {
  res.status(404).json({
    success: false,
    message: "Route not found"
  });
});

export default app;
import cors from "cors";
import express, { type ErrorRequestHandler } from "express";
import rateLimit from "express-rate-limit";
import helmet from "helmet";

import { config } from "./config";
import { pool } from "./db";
import adminGssRoutes from "./routes/admin-gss";
import adminGrnRoutes from "./routes/admin-grn";
import adminRoutes from "./routes/admin";
import adminControlRoutes from "./routes/admin-controls";
import authRoutes from "./routes/auth";
import managerRoutes from "./routes/manager";
import managerLotRoutes from "./routes/manager-lots";
import managerGssRoutes from "./routes/manager-gss";
import managerGrnRoutes from "./routes/manager-grn";
import managerTransportRoutes from "./routes/manager-transport";

const app = express();

app.set("trust proxy", 1);
app.disable("x-powered-by");
app.use(helmet());

const allowedOrigins: true | string[] =
  config.corsOrigin === "*"
    ? true
    : config.corsOrigin
        .split(",")
        .map((origin) => origin.trim())
        .filter(Boolean);

app.use(
  cors({
    origin: allowedOrigins,
    methods: ["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization", "x-admin-manage-password"],
  }),
);
app.use(express.json({ limit: "100kb" }));

app.get("/health", async (_req, res) => {
  try {
    await pool.query("SELECT 1");
    res.json({ status: "ok", database: "connected" });
  } catch {
    res.status(503).json({ status: "unavailable", database: "disconnected" });
  }
});

app.use(
  rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 400,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: "Too many requests. Please try again later." },
  }),
);

app.use("/auth", authRoutes);
app.use("/admin", adminControlRoutes);
app.use("/admin", adminRoutes);
app.use("/admin/grn", adminGrnRoutes);
app.use("/admin/gss", adminGssRoutes);
app.use("/manager", managerRoutes);
app.use("/manager", managerLotRoutes);
app.use("/manager/transport", managerTransportRoutes);
app.use("/manager/grn", managerGrnRoutes);
app.use("/manager/gss", managerGssRoutes);

app.use((_req, res) => {
  res.status(404).json({ error: "Route not found." });
});

// Express error handler. SQL details and stack traces never reach the app.
const errorHandler: ErrorRequestHandler = (error, req, res, next) => {
  if (res.headersSent) {
    next(error);
    return;
  }

  if (error?.type === "entity.parse.failed") {
    res.status(400).json({ error: "Invalid request body." });
    return;
  }

  console.error(`[${req.method} ${req.originalUrl}]`, error);
  res.status(500).json({ error: "Something went wrong. Please try again." });
};

app.use(errorHandler);

export default app;

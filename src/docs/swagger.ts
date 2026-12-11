import { Router } from "express";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { join } from "node:path";

export function createSwaggerRouter() {

  const router = Router();
  const require = createRequire(import.meta.url);

  const assets: string =
    require("swagger-ui-dist").getAbsoluteFSPath();

  const specification = JSON.parse(
    readFileSync(
      new URL("../../docs/openapi.json", import.meta.url),
      "utf8"
    )
  );

  const css = readFileSync(
    join(assets, "swagger-ui.css")
  );

  const bundle = readFileSync(
    join(assets, "swagger-ui-bundle.js")
  );

  router.use((req, res, next) => {

    const localAddress = [
      "127.0.0.1",
      "::1",
      "::ffff:127.0.0.1"
    ].includes(req.socket.remoteAddress ?? "");

    const localHost =
      /^(localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?$/i
        .test(req.headers.host ?? "");

    res.setHeader("Cache-Control", "no-store");

    if (!localAddress || !localHost) {
      res.status(404).json({
        success: false,
        message: "Route not found"
      });
      return;
    }

    next();
  });

  router.use((_req, res, next) => {

    res.setHeader(
      "Content-Security-Policy",
      [
        "default-src 'none'",
        "script-src 'self'",
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' data:",
        "font-src 'self' data:",
        "connect-src 'self'",
        "frame-ancestors 'none'",
        "base-uri 'none'",
        "form-action 'none'"
      ].join("; ")
    );

    next();
  });

  router.get("/", (_req, res) => {

    res.type("html").send(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Approo API Documentation</title>
  <link rel="stylesheet" href="/docs/swagger-ui.css">
</head>
<body>
  <div id="swagger-ui"></div>
  <script src="/docs/swagger-ui-bundle.js"></script>
  <script src="/docs/initializer.js"></script>
</body>
</html>`);
  });

  router.get("/openapi.json", (_req, res) => {
    res.json(specification);
  });

  router.get("/swagger-ui.css", (_req, res) => {
    res.type("text/css").send(css);
  });

  router.get("/swagger-ui-bundle.js", (_req, res) => {
    res.type("application/javascript").send(bundle);
  });

  router.get("/initializer.js", (_req, res) => {

    res.type("application/javascript").send(`
window.addEventListener("load", function () {
  window.ui = SwaggerUIBundle({
    url: "/docs/openapi.json",
    dom_id: "#swagger-ui",
    deepLinking: true,
    filter: true,
    displayRequestDuration: true,
    persistAuthorization: false,
    queryConfigEnabled: false,
    validatorUrl: null,
    docExpansion: "none",
    supportedSubmitMethods: [
      "get", "post", "patch", "delete"
    ],
    presets: [SwaggerUIBundle.presets.apis]
  });
});
`);
  });

  return router;
}
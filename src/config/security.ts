import helmet from "helmet";
import type { EnvironmentConfig } from "./env.js";

export function createSecurityHeaders(
  environment: EnvironmentConfig["NODE_ENV"]
) {
  return helmet({
    contentSecurityPolicy: {
      useDefaults: false,
      directives: {
        "default-src": ["'none'"],
        "frame-ancestors": ["'none'"],
        "base-uri": ["'none'"],
        "form-action": ["'none'"]
      }
    },

    xFrameOptions: {
      action: "deny"
    },

    xContentTypeOptions: true,

    referrerPolicy: {
      policy: "no-referrer"
    },

    crossOriginResourcePolicy: {
      policy: "same-origin"
    },

    strictTransportSecurity:
      environment === "production"
        ? {
            maxAge: 31536000,
            includeSubDomains: false
          }
        : false
  });
}
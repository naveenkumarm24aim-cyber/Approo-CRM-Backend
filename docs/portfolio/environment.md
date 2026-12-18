# Environment configuration

| Variable | Required | Purpose |
|---|---|---|
| `NODE_ENV` | Yes | `development`, `test`, or `production` |
| `PORT` | Yes | TCP listen port from 1 to 65535 |
| `DATABASE_URL` | Yes unless file form used | PostgreSQL connection URL |
| `DATABASE_URL_FILE` | Alternative | Path to a UTF-8 file containing the URL |
| `JWT_SECRET` | Yes unless file form used | JWT signing value, minimum 32 UTF-8 bytes |
| `JWT_SECRET_FILE` | Alternative | Path to a UTF-8 file containing signing value |
| `CORS_ALLOWED_ORIGINS` | Optional | Comma-separated exact origins; production requires HTTPS |

Set exactly one of each direct/file pair. Files are limited to 16 KiB; empty, unreadable, non-regular, invalid UTF-8, NUL, and multiline content is rejected. One terminal LF or CRLF is accepted. Errors identify configuration keys but do not echo values or paths.

Use different random secrets per environment. Keep secret files outside the repository and container build context. Restrict host ACLs to the service operator and verify that the container's non-root UID can read them. File-based Compose secrets reduce accidental environment/config metadata exposure; they are not encrypted at rest and are not equivalent to a managed vault. Rotation should be separately planned because JWT key rotation invalidates tokens signed with the previous key.

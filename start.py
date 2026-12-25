"""Entrypoint launching Botfather Mafia HQ (FastAPI + React 3D SPA) on Cloud Run or localhost."""

import os

import uvicorn


def main() -> None:
    port = int(os.environ.get("PORT", "8080"))
    host = "0.0.0.0" if os.environ.get("K_SERVICE") else "127.0.0.1"
    if not os.environ.get("K_SERVICE"):
        print(f"Starting Botfather Mafia HQ at http://localhost:{port}", flush=True)
    uvicorn.run("api:app", host=host, port=port, proxy_headers=True, forwarded_allow_ips="*")


if __name__ == "__main__":
    main()

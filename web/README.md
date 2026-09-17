## Install front-end dependencies

   ```bash
   npm install
   ```

## Launch front-end

   ```bash
   npm run dev
   ```

   _The following output confirms a successful launch of the system:_

   ![](https://github.com/user-attachments/assets/0daf462c-a24d-4496-a66f-92533534e187)

### Example dataset API

A dataset's **Files** page exposes **Test dataset API** under the **Add file** menu. It calls the repository's echo server through the Vite development proxy. Start the server from the repository root:

```bash
uv run --with fastapi python test.py
```

The server listens on `http://127.0.0.1:8000` by default and exposes `POST /`. It accepts a raw request body, returns that body as a JSON string, requires no authentication, and does not enable CORS. The frontend proxy avoids a cross-origin browser request and deliberately strips the RAGFlow authorization header and session cookies.

Set a different server address before starting Vite when needed:

```bash
CUSTOM_DATASET_API_URL=http://127.0.0.1:8000 npm run dev
```

For a production deployment, configure the web server to proxy `/example-dataset-api` to the same upstream `POST /` endpoint, and clear both the `Authorization` and `Cookie` request headers before forwarding it.

The bundled Docker Nginx configuration already provides that proxy. Set `CUSTOM_DATASET_API_URL` in `docker/.env`; when the API server runs on the Docker host, use:

```bash
CUSTOM_DATASET_API_URL=http://host.docker.internal:8000
```

If the variable is omitted, Docker uses the value above by default. Rebuild and recreate the RAGFlow container after changing the frontend or Nginx configuration.

### Auto Ingest API

The **Auto Ingest** action on a dataset Files page proxies requests to the external
ingest service. Configure its upstream before starting Vite or Docker:

```bash
AUTO_INGEST_API_URL=http://127.0.0.1:8010 npm run dev
```

For Docker, set `AUTO_INGEST_API_URL` in `docker/.env`; a service running on the
Docker host is normally `http://host.docker.internal:8010`. The proxy deliberately
removes RAGFlow `Authorization` and `Cookie` headers. Do not use this route for an
ingest service that relies on RAGFlow browser credentials.

## Login to RAGFlow web UI

   Open your browser and navigate to:

   ```bash
   http://localhost:9222 or http://[YOUR_MACHINE_IP]:9222
   ```

   _Replace `[YOUR_MACHINE_IP]` with your actual machine IP address (e.g., `http://192.168.1.49:9222`)._


## Login to RAGFlow web admin UI

   Open your browser and navigate to:

   ```bash
   http://localhost:9222/admin or http://[YOUR_MACHINE_IP]:9222/admin
   ```

   _Replace `[YOUR_MACHINE_IP]` with your actual machine IP address (e.g., `http://192.168.1.49:9222/admin`)._


## Shutdown front-end

   Ctrl + C or

   ```bash
   kill -f "umi dev"
   ```

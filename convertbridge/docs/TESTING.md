# Testing

## Event Proxy (local)

```bash
cd event-proxy
copy .env.example .env      # Windows
npm install
npm run dev
```

### PowerShell commands

Health:
```powershell
Invoke-RestMethod http://localhost:8080/health
```

Send event:
```powershell
Invoke-RestMethod -Method Post -Uri http://localhost:8080/api/events -ContentType "application/json" -Headers @{"x-api-key"="test-key-123"} -Body '{"event_name":"page_view","client_id":"u1"}'
```

Auth rejection (should error):
```powershell
Invoke-RestMethod -Method Post -Uri http://localhost:8080/api/events -ContentType "application/json" -Body '{"event_name":"page_view"}'
```

### Automated tests

```bash
npm test
```

Runs hash tests + API integration tests via Vitest.

### Bash smoke tests (Mac/Linux/WSL)

```bash
chmod +x test.sh
./test.sh
```

## sGTM Templates

1. Open tagmanager.google.com → any Server container
2. Templates → New Client Template
3. Paste `sgtm-client-template/template.js` in Code tab
4. If it compiles with no errors, the template is valid

The template can't be fully tested without a deployed server container. The Template Editor validates syntax and API usage, which is the important part.

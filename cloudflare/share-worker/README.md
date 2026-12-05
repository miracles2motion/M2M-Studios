# M2M Studio — Free Cloudflare Short-Link & Media CORS Worker

Runs 100% on **Cloudflare's permanent Free Tier** (`$0/month`, no credit card required for Workers + KV):
- **100,000 requests/day**
- **1 GB Workers KV** (~30,000+ shared M2M JSON projects, 90-day TTL)
- **CORS Media Proxy** (`/proxy?url=...`) for loading external images/videos into MP4 export

## Deploy in 3 Commands

```bash
cd cloudflare/share-worker
npx wrangler login
npx wrangler kv namespace create M2M_SHARES
```

Copy the `id` printed by `wrangler kv namespace create` into `wrangler.toml`, then deploy:

```bash
npx wrangler deploy
```

Wrangler will print your Worker URL (e.g. `https://m2m-share-worker.<subdomain>.workers.dev`).

## Connect to M2M Studio

Set `VITE_SHARE_API_URL=https://m2m-share-worker.<subdomain>.workers.dev` in your `.env` (or Vercel environment variables), or save it in browser `localStorage.setItem('m2m_share_api_url', 'https://...')`.

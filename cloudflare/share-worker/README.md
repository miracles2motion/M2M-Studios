# M2M Studio — Free Cloudflare Short-Link & Media Proxy Setup Guide

This runs 100% on **Cloudflare's permanent Free Tier** (`$0/month`, no credit card required for Workers + KV):
- **Short project links** (`/watch/s-aB3x9Kq2`) stored in Cloudflare Workers KV (**100,000 requests/day**, **1 GB storage** = ~30,000+ M2M project JSONs).
- **CORS media proxy** (`/proxy?url=...`) so external image/video URLs can be exported to MP4 without canvas errors.

You can set this up **either 100% on the Cloudflare website** (no terminal commands needed) **or** using the terminal (`wrangler`). Choose whichever is easier for you.

---

## Option A: 100% on the Cloudflare Website (No Terminal Needed)

### Step 1 — Sign in to Cloudflare
1. Go to [https://dash.cloudflare.com](https://dash.cloudflare.com) and log in to your free account.

### Step 2 — Create the Free KV Storage (`M2M_SHARES`)
1. In the left sidebar, click **Storage & Databases** -> **Workers KV** (or **Workers & Pages** -> **KV**).
2. Click **Create a namespace**.
3. Name it `M2M_SHARES` and click **Add**.

### Step 3 — Create & Paste the Worker Code
1. In the left sidebar, click **Workers & Pages** -> **Create** (or **Create application**).
2. Click **Create Worker** (or **Start with Hello World!**).
3. Give it a name like `m2m-share-worker` and click **Deploy**.
4. After it deploys, click **Edit code** (top right).
5. **Delete** all the default code in `worker.js` and **copy-paste the entire contents** of [`cloudflare/share-worker/worker.js`](./worker.js) into the editor.
6. Click **Deploy** (top right) to save.

### Step 4 — Connect (`Bind`) the KV Storage to Your Worker
1. Go back to your Worker's page (`m2m-share-worker`) and click the **Settings** tab -> **Bindings** (or **Variables and Secrets** -> **KV Namespace Bindings**).
2. Click **Add binding** -> choose **KV Namespace**.
3. Set:
   - **Variable name:** `M2M_SHARES` *(must be exact, all caps!)*
   - **KV namespace:** select `M2M_SHARES` (the one you created in Step 2).
4. Click **Save / Deploy**.

### Step 5 — Copy Your Worker URL
1. At the top of your Worker's **Overview** tab, copy your live Worker URL — it looks like:
   ```
   https://m2m-share-worker.your-name.workers.dev
   ```
2. Visit that URL in your browser. If you see `{"ok":true,"service":"m2m-share-worker"}`, it is live!

---

## Option B: Using the Terminal (`wrangler` CLI)

If you prefer deploying from your computer terminal inside the `M2M-Studios` repo:

1. Open PowerShell / Terminal in `M2M-Studios/cloudflare/share-worker`:
   ```bash
   cd cloudflare/share-worker
   npx wrangler login
   ```
   *(This opens your browser once to authorize Cloudflare.)*
2. Create the KV namespace:
   ```bash
   npx wrangler kv namespace create M2M_SHARES
   ```
3. Terminal will print an `id = "..."` string. Open `wrangler.toml`, replace `REPLACE_WITH_YOUR_KV_NAMESPACE_ID` with that ID, and save.
4. Deploy:
   ```bash
   npx wrangler deploy
   ```
   Wrangler will print your live `https://m2m-share-worker.<subdomain>.workers.dev` URL.

---

## Step 6 — Connect the Worker URL to M2M Studio

Choose **one** of these ways depending on how you run M2M Studio:

1. **If you host M2M Studio on Vercel / Netlify / Cloudflare Pages:**
   - Open your hosting project's **Settings -> Environment Variables**.
   - Add:
     - **Name:** `VITE_SHARE_API_URL`
     - **Value:** `https://m2m-share-worker.your-name.workers.dev` *(no trailing slash)*
   - Trigger a **Redeploy**.

2. **If you run M2M Studio locally (`npm run dev`):**
   - Create or edit `M2M-Studios/.env.local` and add:
     ```env
     VITE_SHARE_API_URL=https://m2m-share-worker.your-name.workers.dev
     ```
   - Restart `npm run dev`.

3. **Quick Test Without Rebuilding (Any Browser):**
   - Open M2M Studio in your browser, press `F12` -> **Console**, and run:
     ```js
     localStorage.setItem('m2m_share_api_url', 'https://m2m-share-worker.your-name.workers.dev')
     ```
   - Refresh the page, then click the **Share** button on any project in ProjectsHub!

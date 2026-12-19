# Zero-Cost Production Deployment Guide

Deploy the entire **Enterprise RFP & Solution Architect Copilot** stack for **\$0/month** using managed cloud-native services:

| Layer | Platform | Free Tier Spec |
| :--- | :--- | :--- |
| **Backend API (FastAPI + Docker)** | Hugging Face Spaces (Docker SDK) | `CPU Basic`: 2 vCPU, **16 GB RAM**, Free |
| **Frontend UI (Next.js Static)** | Cloudflare Pages | Unlimited bandwidth, Global CDN, Free |
| **Auth & Database (Optional)** | Supabase | Auth + 500 MB PostgreSQL + RLS, Free |

---

## Step 1: Deploy Backend Container on Hugging Face Spaces (Free)

1. Go to [huggingface.co/new-space](https://huggingface.co/new-space).
2. Enter Space name (e.g., `enterprise-rfp-architect-api`), select **SDK: Docker (Blank)**, and Hardware: **`CPU Basic` (Free)**.
3. Push this repository to your Hugging Face Space remote (or sync via GitHub):
   ```powershell
   git remote add hf https://huggingface.co/spaces/<YOUR_HF_USERNAME>/enterprise-rfp-architect-api
   git push hf main
   ```
   *(Hugging Face Spaces automatically detects the root `Dockerfile`, builds as non-root UID 1000, and exposes port `7860`.)*
4. Inside your Space **Settings → Variables and secrets**, configure:
   - Variable `APP_DEFAULT_MODE` = `demo`
   - Variable `CORS_ORIGINS` = `*` *(or your exact Cloudflare Pages URL once created, e.g., `https://enterprise-rfp-architect.pages.dev`)*
   - *(Optional Secret)* `GEMINI_API_KEY` or `OPENAI_API_KEY` if you want server-side Live Mode enabled.
5. Verify the live backend URL:
   `https://<YOUR_HF_USERNAME>-enterprise-rfp-architect-api.hf.space/health`

---

## Step 2: Deploy Next.js Frontend on Cloudflare Pages (Free)

1. Go to **Cloudflare Dashboard → Workers & Pages → Create → Pages → Connect to Git**.
2. Select `KillerGenX/enterprise-rfp-architect`.
3. Configure Build Settings:
   - **Root directory:** `frontend`
   - **Build command:** `npm run build`
   - **Build output directory:** `out`
4. Add Environment Variables under **Settings → Environment variables**:
   - `NEXT_PUBLIC_API_URL` = `https://<YOUR_HF_USERNAME>-enterprise-rfp-architect-api.hf.space`
   - *(Optional for Supabase Auth)* `NEXT_PUBLIC_SUPABASE_URL`
   - *(Optional for Supabase Auth)* `NEXT_PUBLIC_SUPABASE_ANON_KEY`
5. Click **Save and Deploy**. Every future `git push` to `main` automatically deploys your frontend globally!

---

## Step 3 (Optional): Enable Supabase Auth & RLS Persistence

1. Create a free project at [supabase.com](https://supabase.com).
2. Open **SQL Editor**, paste the contents of [docs/supabase_schema.sql](supabase_schema.sql), and click **Run**.
3. Copy **Project URL** and **anon public key** from **Settings → API** into Cloudflare Pages (`NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY`), then trigger a redeploy.
4. Once enabled, authenticated architects can sign in and persist private blueprints securely isolated by PostgreSQL Row Level Security (`auth.uid() = user_id`), while public visitors continue to experience Zero-Cost Demo Mode.

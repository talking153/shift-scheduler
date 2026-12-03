# Free hosting tiers: compute specs (input for the E01 ADR)

All pages were read on 2026-12-03. Figures are quoted from each provider's own docs or pricing page. "Not stated" means the page read does not give the figure; it is not a guess.

| Provider | Free CPU / RAM | Sleep / cold start | Other limits | Source |
|---|---|---|---|---|
| Render free web service | **0.1 CPU / 512 MB** | Spins down after 15 min idle; "about one minute" to spin up | 750 instance h/month; "might restart a Free web service at any time" | https://render.com/docs/free, https://render.com/pricing |
| Koyeb free instance | **0.1 vCPU / 512 MB**, 2 GB SSD | Scales to zero after 1 h without traffic | One free instance per org; Frankfurt or Washington only | https://www.koyeb.com/docs/reference/instances (updated 2026-05-27) |
| Fly.io Free plan | shared-cpu-1x: CPU share not stated; 256 MB–1 GB presets | Not stated | $1 credit with no card; $5 usage/month after adding a card; up to 3 Machines | https://docs.fly.io/about/pricing, https://docs.fly.io/machines/guides-examples/machine-sizing |
| Hugging Face Spaces CPU Basic | **2 vCPU / 16 GB** | Sleeps when unused (period not stated) | Gradio/Docker Spaces "require a paid plan to create" (PRO); static Spaces are free | https://huggingface.co/docs/hub/spaces-overview, https://huggingface.co/pricing |
| Vercel Hobby functions | **1 vCPU / 2 GB** (fixed) | Not stated | Max duration 300 s; Python runtime supported; 500 MB Python bundle | https://vercel.com/docs/functions/configuring-functions/memory (2026-07-15), https://vercel.com/docs/functions/limitations (2026-08-24) |
| Netlify Functions | 1024 MB (memory config is Pro only); CPU not stated | Not stated | Synchronous 60 s; Python not stated | https://docs.netlify.com/build/functions/usage-and-billing/, https://docs.netlify.com/build/functions/configuration/ |
| Cloudflare Workers Free | 128 MB per isolate | Not stated | **10 ms CPU per HTTP request**; 100k requests/day | https://developers.cloudflare.com/workers/platform/limits/ (2026-11-25) |
| Google Cloud Run | **not extracted** (page fetch truncated) | — | — | https://cloud.google.com/run/pricing (to read manually) |
| Oracle Cloud Always Free (A1) | **2 OCPU / 12 GB** (1,500 OCPU-h + 9,000 GB-h per month) | Idle instances "may be reclaimed" | Always-on VM: you run the ops yourself | https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm |
| GitHub Pages (static) | n/a (runs in the visitor's browser) | none | 1 GB site, 100 GB/month soft bandwidth; "not intended ... to run your online business" | https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits |
| Cloudflare Pages (static) | n/a | none | **25 MiB per asset** (a 4 MB .wasm is fine); 20,000 files | https://developers.cloudflare.com/pages/platform/limits/ (2026-11-28) |

## What this means for the solver candidates

- **Always-on free servers with real CPU** (HF Spaces at 2 vCPU, Oracle at 2 OCPU) need either a paid plan (HF Docker/Gradio) or self-managed ops (Oracle).
- **Free servers that sleep** (Render, Koyeb) give **0.1 CPU** and take about 1 min to wake up on Render. Both hurt a server-side solver, through the cold start and through the CPU-bound solve.
- **Serverless** (Vercel Hobby, 1 vCPU / 2 GB / 300 s) can run Python. Bundle size matters: ortools plus its dependencies come to about 100 MB, which is under the 500 MB limit.
- **Static hosting** costs nothing for compute, because the solve runs on the visitor's device. That is why the in-browser HiGHS configuration is benchmarked.

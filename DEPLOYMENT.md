# Deployment

This repo is set up for a Render backend and a Vercel frontend.

## Render backend

1. Create a new Render Blueprint from this GitHub repo.
2. Render will read `render.yaml` and create:
   - `rant-backend` Docker web service
   - `rant-postgres` managed Postgres database
   - a persistent `/app/data` disk for Kuzu and Chroma data
3. During the Blueprint setup, fill the `sync: false` variables:
   - `FRONTEND_ORIGINS`: your Vercel URL, for example `https://your-app.vercel.app`
   - `GOOGLE_CLIENT_ID`: your Google OAuth web client ID
   - optional provider keys: `GEMINI_API_KEY`, `GROQ_API_KEY`, `OPENAI_API_KEY`
4. After Render deploys, note the backend URL:
   - `https://rant-backend.onrender.com/api`

## Vercel frontend

1. Import the same GitHub repo in Vercel.
2. Set the Vercel project root directory to `frontend`.
3. Add environment variables:
   - `NEXT_PUBLIC_API_URL=https://your-render-backend.onrender.com/api`
   - `NEXT_PUBLIC_GOOGLE_CLIENT_ID=your-google-web-client-id.apps.googleusercontent.com`
4. Deploy.

## Google OAuth

In Google Cloud Console, add these Authorized JavaScript origins:

- local: `http://localhost:3001`
- production frontend: `https://your-app.vercel.app`

If you use custom domains, add those exact HTTPS origins too.

## Security checklist

- Keep `.env` untracked.
- Rotate any key that was pasted into chat, screenshots, or committed history.
- Use a new long `JWT_SECRET` in production or let Render generate one.
- Set `FRONTEND_ORIGINS` to your real frontend origin, not `*`.

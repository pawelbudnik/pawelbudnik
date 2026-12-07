# Adventures: setup

`/adventures` is the public travel journal. `/admin` is where you write it.
Data and media live in Supabase; the site runs on Vercel.

## 1. Supabase (free tier)

1. Create a project at <https://supabase.com>.
2. **SQL Editor** → paste all of [`schema.sql`](./schema.sql) → **Run**. This creates the tables, the access rules and the public `adventures` storage bucket.
3. **Authentication → Users → Add user**: create your login (email + password, tick "Auto confirm").
4. **Authentication → Sign In / Providers**: turn **off** "Allow new users to sign up".
5. Make yourself the admin. In the SQL Editor, using the email from step 3:
   ```sql
   insert into public.admins (user_id)
   select id from auth.users where email = 'you@example.com';
   ```
6. **Project Settings → API**: copy the *Project URL* and the *anon public* key.

## 2. Local development

Create `.env.local` (git-ignored):

```
NEXT_PUBLIC_SUPABASE_URL=https://xxxx.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=eyJ...
```

Then `yarn dev` and open <http://localhost:3000/admin>.

## 3. Deploy on Vercel

1. <https://vercel.com> → **Add New Project** → import this GitHub repo (framework: Next.js, no changes needed).
2. **Environment Variables**: add `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`,
   and the contact form keys from the old GitHub secrets (`NEXT_PUBLIC_SERVICE_ID`, `NEXT_PUBLIC_TEMPLATE_ID`, `NEXT_PUBLIC_KEY`).
3. **Settings → Domains**: add `pawelbudnik.com` (and `www`), then update the DNS records at your registrar as Vercel shows.
4. In GitHub → **Settings → Pages**, unpublish the old GitHub Pages site once Vercel serves the domain.

## Daily use

1. Open `/admin`. It opens on today; use the arrows or date picker for other days.
2. **Timeline**: on your phone, Google Maps → *Settings → Location → Timeline → Export* and send the file to your computer. Click **Import Timeline.json**.
   Visits are stored in that browser only, so you can pick any date afterwards. Re-import a newer export when you need recent days.
   Tick the places you want to show and click **Share locations**. Home/work visits are never preselected.
3. **Photos/videos**: drop them on the day (photos are pinned by their GPS; a new place is created when nothing is nearby) or on a specific place.
   Photos are resized to 2400px and their EXIF (incl. GPS) is stripped from the published file.
   Videos are uploaded as-is (50 MB limit on Supabase's free plan); they keep their own metadata.
4. Add a title and story for the day, and an optional story per place. Text saves when you click outside the field.
5. Untick **Visible on /adventures** to keep a day as a draft.

The public page updates within ~30 seconds (CDN cache).

## Free-tier limits worth knowing

- Storage: 1 GB total; 50 MB per file. Daily photos (~0.5 MB each after resizing) fit for a long time; videos fill it fastest.
- Supabase pauses free projects after a week without activity. If that happens, restore it from the Supabase dashboard.

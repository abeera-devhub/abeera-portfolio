# Setting up the message database and admin dashboard

The contact form sends every message two ways at the same time:

1. **Email** through Web3Forms (as before).
2. **Database**: saved in Supabase through the Vercel function `api/contact.js`, so you can read and manage it at `/admin/`.

Either one working is enough for the visitor to see "Message sent!". If both fail, the visitor keeps their message in the form and gets your email address plus a "Copy message" button.

You only need to do the steps below once. They take about 15 minutes.

---

## 1. Create the Supabase project

1. Sign up at <https://supabase.com> (free plan is enough) and click **New project**.
2. Pick a name (e.g. `portfolio`), a strong database password (save it in your password manager; the website never uses it), and a region close to you (e.g. *Mumbai* or *Singapore*).

## 2. Create the tables and security rules

1. In the project, open **SQL Editor → New query**.
2. Paste the whole of [`schema.sql`](schema.sql) and press **Run**. It should say *Success. No rows returned*.

This creates the `leads` table (the messages), the `admins` table (who may open the dashboard) and the Row Level Security rules. Running it again later is safe.

## 3. Turn off public sign-ups

**Authentication → Sign In / Providers**: switch **Allow new users to sign up** off and save.
Now nobody can create an account; only you, from the Supabase dashboard.

## 4. Create your admin login

1. **Authentication → Users → Add user → Create new user**.
2. Enter your email and a long, unique password, tick **Auto Confirm User**, and create it.
3. Click the new user and copy its **User UID**.
4. Back in **SQL Editor**, run (with your UID):

   ```sql
   insert into public.admins (user_id) values ('PASTE-YOUR-USER-UID-HERE');
   ```

Only accounts listed in `admins` can see messages, and only after the authenticator step.

## 5. Authenticator app (MFA)

Authenticator-app MFA (TOTP) is on by default in Supabase (**Authentication → Multi-Factor**; leave *TOTP* enabled).
You set it up the first time you sign in to `/admin/`: scan the QR code with Google Authenticator, Microsoft Authenticator, 1Password or similar, then type the 6-digit code. After that, every sign-in asks for a code.

## 6. Copy the keys

**Project Settings → API Keys** (and **Project Settings → Data API** for the URL):

| Vercel variable | Where to find it | Secret? |
|---|---|---|
| `SUPABASE_URL` | Project URL, like `https://abcdefgh.supabase.co` | No |
| `SUPABASE_ANON_KEY` | **Publishable key** (`sb_publishable_…`), or the legacy `anon` key | No: designed to be public, RLS protects the data |
| `SUPABASE_SERVICE_ROLE_KEY` | **Secret key** (`sb_secret_…`), or the legacy `service_role` key | **Yes: never put it in any file in this repository** |
| `IP_HASH_SALT` | Make one up: any long random text, e.g. run `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` | Yes |

## 7. Add them to Vercel (when you are ready to deploy)

**Vercel → your project → Settings → Environment Variables**: add the four variables above for **Production** and **Preview**, and tick **Sensitive** for `SUPABASE_SERVICE_ROLE_KEY` and `IP_HASH_SALT`. Redeploy afterwards so the functions pick them up.

Without these variables the website still works exactly as before: messages are emailed by Web3Forms, and `/admin/` shows "Dashboard not set up".

Tip: deploy to a **Preview** first (push a branch, not `main`), send a test message, check it appears in `/admin/` with "Accepted by Web3Forms", then merge.

---

## Trying it on your computer first

Offline (no Supabase account needed, fake data, nothing is sent anywhere):

```powershell
cd dev
npm install
npm start
```

Open <http://localhost:8000> and <http://localhost:8000/admin/>. The test logins are in `dev/mock-seed.json`. The QR code is a placeholder there; type the key shown into your authenticator app, or get the current code with `npm run totp -- THE-KEY`.

With your real Supabase project: create a file `.env.local` in the project folder (it is git-ignored) by copying [`.env.example`](../.env.example) and filling in the four values, then:

```powershell
cd dev
npm run start:real
```

Note: the local server sends the real Web3Forms request too, so a test message from your computer is emailed to you.

## Everyday notes

- **Statuses**: New → Read (automatic when you open a message) → Replied / Archived. Archived messages are hidden from the default view; pick *Archived* or *All messages* in the filter to see them.
- **Email column**: *Accepted by Web3Forms* means Web3Forms took the email. It does not guarantee it reached your inbox (spam filters). *Email failed* means the message is only in the dashboard. *Unknown* means the visitor's browser closed before it could report back.
- **Free plan pause**: Supabase pauses free projects after about a week without activity. While paused, messages are still emailed by Web3Forms but are not saved. Open the Supabase dashboard and click **Restore** to wake it up. Signing in to `/admin/` regularly also counts as activity.
- **Limits**: one visitor can send 5 messages per 10 minutes, and the site accepts 100 messages per hour in total (spam protection). Change them in `submit_lead` in `schema.sql` if needed.
- **Lost your phone / authenticator?** In Supabase: **Authentication → Users → your user**, remove the MFA factor. The next sign-in sets up a new authenticator.
- **Sign-out**: closing the browser tab signs you out, and so do 30 minutes without activity.

# Wanderer Caravan — Booking Site Setup Guide

This turns your caravan site into a real booking system: visitors see live
availability, pick dates, pay a deposit by card, and the dates are locked in
immediately — two people can never book the same dates by accident.

You don't need to know how to code. Just follow the steps in order. It takes
about 30–45 minutes the first time.

You'll be creating four free accounts:
1. **Stripe** — takes the deposit payment
2. **Supabase** — stores your bookings
3. **GitHub** — holds the website files (just a file drop-box, no coding)
4. **Render** — runs the actual website

---

## Step 1 — Set up Stripe (takes payments)

1. Go to https://stripe.com and click **Sign up**. Use your business/personal
   email.
2. You'll land in the Stripe Dashboard. In the top-right, make sure you're in
   **Test mode** (there's a toggle) — we'll test everything before going live.
3. In the left sidebar, go to **Developers → API keys**.
4. Copy the **Secret key** (starts with `sk_test_...`). Paste it somewhere
   safe for now — you'll need it in Step 4.
5. Leave this tab open — we'll come back for the webhook in Step 5.

---

## Step 2 — Set up Supabase (stores your bookings)

1. Go to https://supabase.com and click **Start your project**. Sign up
   (you can use your GitHub or Google account).
2. Click **New project**. Give it any name, e.g. "caravan-booking". Set a
   database password — click **Generate a password** and **copy it
   somewhere safe**.
3. Choose the region closest to you (e.g. "West EU") and click
   **Create new project**. Wait a minute or two while it sets up.
4. Once it's ready, go to **Project Settings** (gear icon, bottom left) →
   **Database**.
5. Find **Connection string**, choose the **URI** tab, and copy it. It looks
   like:
   `postgresql://postgres:[YOUR-PASSWORD]@db.xxxx.supabase.co:5432/postgres`
6. Replace `[YOUR-PASSWORD]` in that string with the database password you
   copied in step 2. Save this full string — it's your `DATABASE_URL` for
   Step 4.

---

## Step 3 — Put the project on GitHub (no coding needed)

1. Go to https://github.com and click **Sign up**.
2. Once logged in, click the **+** icon (top right) → **New repository**.
3. Name it `caravan-booking`, keep it **Private**, and click
   **Create repository**.
4. On the next page, click **uploading an existing file**.
5. Open the `caravan-booking` folder you downloaded from this chat on your
   computer, select **all the files and folders inside it** (including the
   `public` folder), and drag them into the GitHub upload box.
6. Scroll down and click **Commit changes**. Your files are now on GitHub.

---

## Step 4 — Deploy to Render (makes it live)

1. Go to https://render.com and click **Get Started** — sign up using your
   GitHub account (this makes the next step easier).
2. Click **New +** (top right) → **Web Service**.
3. Choose **Build and deploy from a Git repository**, then find and select
   your `caravan-booking` repo. Click **Connect**.
4. Fill in:
   - **Name**: anything, e.g. `caravan-booking`
   - **Region**: closest to you
   - **Instance Type**: **Free**
5. Scroll to **Environment Variables** and click **Add Environment Variable**
   for each of these (copy the names exactly):

   | Key | Value |
   |---|---|
   | `DATABASE_URL` | the Supabase connection string from Step 2 |
   | `STRIPE_SECRET_KEY` | the Stripe secret key from Step 1 |
   | `STRIPE_WEBHOOK_SECRET` | *(leave blank for now — Step 5)* |
   | `SITE_URL` | *(leave blank for now — you'll get this after deploying)* |
   | `OWNER_EMAIL` | your email address |
   | `DEPOSIT_AMOUNT_GBP` | `50` (or whatever deposit you want, in whole pounds) |
   | `ADMIN_PASSWORD` | a password you choose, for viewing bookings |

6. Click **Create Web Service**. Render will build and launch your site —
   this takes a few minutes. When it's done, you'll see a URL at the top like
   `https://caravan-booking-xxxx.onrender.com` — that's your live site.
7. Go back into your service's **Environment** tab, edit `SITE_URL`, and set
   it to that exact URL (no trailing slash). Save changes — the site will
   redeploy automatically.

**Note:** the free Render tier "sleeps" after 15 minutes of no visitors and
takes ~30 seconds to wake up on the next visit. That's fine for a small
booking site — if you outgrow it later, Render's paid tier ($7/mo) keeps it
always-on.

---

## Step 5 — Connect the Stripe webhook (confirms payments)

This is the step that tells your site "the payment went through, confirm the
booking."

1. Back in Stripe, go to **Developers → Webhooks → Add endpoint**.
2. For **Endpoint URL**, enter your Render URL plus `/api/webhook`, e.g.
   `https://caravan-booking-xxxx.onrender.com/api/webhook`
3. Under **Select events**, add:
   - `checkout.session.completed`
   - `checkout.session.expired`
4. Click **Add endpoint**.
5. On the endpoint's page, find **Signing secret**, click **Reveal**, and
   copy it (starts with `whsec_...`).
6. Back in Render, go to **Environment**, edit `STRIPE_WEBHOOK_SECRET`, and
   paste this value in. Save — it'll redeploy.

---

## Step 6 — Test it

Stripe's test mode lets you "pay" without real money.

1. Visit your live site and try booking some dates.
2. On the Stripe payment page, use test card `4242 4242 4242 4242`, any
   future expiry date, any 3-digit CVC, and any postcode.
3. You should land on the "You're booked!" page.
4. Visit `https://your-site.onrender.com/admin` (username `admin`, password
   whatever you set as `ADMIN_PASSWORD`) to see the booking listed as
   `confirmed`.
5. Try booking the *same* dates again in a second browser tab before paying
   — you'll see it correctly refuse once the first is confirmed.

---

## Step 7 — Go live (real payments)

1. In Stripe, toggle from **Test mode** to **Live mode** (top right).
2. Go to **Developers → API keys** again — copy the **live** secret key
   (starts with `sk_live_...`).
3. Repeat Step 5 (webhook) in live mode — Stripe keeps test and live
   webhooks separate, so you need a new one here too, giving you a new
   `whsec_...` value.
4. In Render, update `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET` with the
   live values.
5. Stripe will ask you to finish verifying your business details before it
   pays out real deposits to your bank — follow their prompts under
   **Settings → Business details**.

---

## Editing site content (price, contact details, description)

Open `public/index.html` in the GitHub file editor (click the file, then the
pencil icon) and update:
- The `£XX` price and `Sleeps`/`Night min.` numbers
- The footer email and phone number
- The description text under "The caravan"

Commit the change on GitHub and Render will redeploy automatically within a
minute or two.

## Viewing and managing bookings

Visit `/admin` on your live site any time (e.g.
`https://your-site.onrender.com/admin`) and log in with username `admin` and
your `ADMIN_PASSWORD`. You'll see every booking, its dates, contact details,
and status.

## If something's not working

- **Site won't load / shows an error**: check the **Logs** tab on your
  Render service — it usually shows exactly what went wrong (often a
  missing or mistyped environment variable).
- **Payments succeed but booking stays "pending_payment"**: double check the
  webhook URL and signing secret in Step 5 match exactly.
- **"Those dates were just taken" appears unexpectedly**: this means the
  conflict protection is working correctly — someone else has those dates
  pending or confirmed.

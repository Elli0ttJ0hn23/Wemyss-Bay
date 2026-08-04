require("dotenv").config();
const express = require("express");
const path = require("path");
const basicAuth = require("express-basic-auth");
const Stripe = require("stripe");
const { pool, init } = require("./db");

const app = express();
const stripe = Stripe(process.env.STRIPE_SECRET_KEY);

const PORT = process.env.PORT || 3000;
const DEPOSIT_AMOUNT_PENCE = Math.round(parseFloat(process.env.DEPOSIT_AMOUNT_GBP || "50") * 100);
const SITE_URL = process.env.SITE_URL || `http://localhost:${PORT}`;
const OWNER_EMAIL = process.env.OWNER_EMAIL || "";
// How long an unpaid booking holds the dates before it's released automatically.
const PENDING_HOLD_MINUTES = 20;

// --- Stripe webhook needs the RAW body, so it must be registered
//     BEFORE express.json() middleware runs on everything else. ---
app.post("/api/webhook", express.raw({ type: "application/json" }), async (req, res) => {
  let event;
  try {
    const sig = req.headers["stripe-signature"];
    event = stripe.webhooks.constructEvent(req.body, sig, process.env.STRIPE_WEBHOOK_SECRET);
  } catch (err) {
    console.error("Webhook signature check failed:", err.message);
    return res.status(400).send(`Webhook Error: ${err.message}`);
  }

  if (event.type === "checkout.session.completed") {
    const session = event.data.object;
    const bookingId = session.metadata && session.metadata.booking_id;
    if (bookingId) {
      await pool.query(
        `UPDATE bookings SET status = 'confirmed' WHERE id = $1 AND status = 'pending_payment'`,
        [bookingId]
      );
      console.log(`Booking ${bookingId} confirmed by Stripe webhook.`);
    }
  }

  if (event.type === "checkout.session.expired") {
    const session = event.data.object;
    const bookingId = session.metadata && session.metadata.booking_id;
    if (bookingId) {
      await pool.query(
        `UPDATE bookings SET status = 'expired' WHERE id = $1 AND status = 'pending_payment'`,
        [bookingId]
      );
    }
  }

  res.json({ received: true });
});

app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));

// Release any unpaid holds older than PENDING_HOLD_MINUTES so the dates
// become available again. Called before every availability check / booking
// attempt instead of relying on a separate cron job.
async function releaseStaleHolds() {
  await pool.query(
    `UPDATE bookings
     SET status = 'expired'
     WHERE status = 'pending_payment'
       AND created_at < now() - ($1 || ' minutes')::interval`,
    [PENDING_HOLD_MINUTES]
  );
}

// GET /api/availability -> list of blocked date ranges (booked or currently held)
app.get("/api/availability", async (req, res) => {
  try {
    await releaseStaleHolds();
    const result = await pool.query(
      `SELECT lower(stay) AS start, upper(stay) AS "end", status
       FROM bookings
       WHERE status IN ('pending_payment', 'confirmed')
       ORDER BY stay`
    );
    res.json(result.rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Could not load availability." });
  }
});

// POST /api/book -> attempt to hold the dates, then create a Stripe Checkout session for the deposit
app.post("/api/book", async (req, res) => {
  const { start, end, name, email, phone, message } = req.body;

  if (!start || !end || !name || !email) {
    return res.status(400).json({ error: "Missing required fields." });
  }
  if (new Date(end) <= new Date(start)) {
    return res.status(400).json({ error: "Check-out must be after check-in." });
  }
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  if (new Date(start) < today) {
    return res.status(400).json({ error: "Check-in date is in the past." });
  }

  const client = await pool.connect();
  try {
    await releaseStaleHolds();
    await client.query("BEGIN");

    const insertResult = await client.query(
      `INSERT INTO bookings (stay, name, email, phone, message, deposit_amount_pence)
       VALUES (daterange($1, $2, '[)'), $3, $4, $5, $6, $7)
       RETURNING id`,
      [start, end, name, email, phone || null, message || null, DEPOSIT_AMOUNT_PENCE]
    );
    const bookingId = insertResult.rows[0].id;

    const session = await stripe.checkout.sessions.create({
      mode: "payment",
      payment_method_types: ["card"],
      customer_email: email,
      line_items: [
        {
          price_data: {
            currency: "gbp",
            unit_amount: DEPOSIT_AMOUNT_PENCE,
            product_data: {
              name: `Caravan booking deposit (${start} to ${end})`,
              description: "Deposit to secure your dates. Balance due on arrival."
            }
          },
          quantity: 1
        }
      ],
      metadata: { booking_id: String(bookingId) },
      success_url: `${SITE_URL}/success.html?booking=${bookingId}`,
      cancel_url: `${SITE_URL}/cancel.html?booking=${bookingId}`,
      expires_at: Math.floor(Date.now() / 1000) + PENDING_HOLD_MINUTES * 60
    });

    await client.query(`UPDATE bookings SET stripe_session_id = $1 WHERE id = $2`, [session.id, bookingId]);
    await client.query("COMMIT");

    res.json({ checkoutUrl: session.url });
  } catch (err) {
    await client.query("ROLLBACK");
    // 23P01 = exclusion_violation -> someone else already holds/has these dates
    if (err.code === "23P01") {
      return res.status(409).json({ error: "Sorry, those dates were just taken. Please pick different dates." });
    }
    console.error(err);
    res.status(500).json({ error: "Something went wrong creating your booking. Please try again." });
  } finally {
    client.release();
  }
});

// Simple password-protected admin view so the owner can see requests.
app.use(
  "/admin",
  basicAuth({
    users: { admin: process.env.ADMIN_PASSWORD || "changeme" },
    challenge: true
  })
);

app.get("/admin", async (req, res) => {
  await releaseStaleHolds();
  const result = await pool.query(
    `SELECT id, lower(stay) AS start, upper(stay) AS "end", name, email, phone, message, status, deposit_amount_pence, created_at
     FROM bookings ORDER BY created_at DESC LIMIT 200`
  );
  const rows = result.rows
    .map(
      (b) => `
      <tr>
        <td>${b.id}</td>
        <td>${b.start.toISOString().slice(0, 10)} &rarr; ${b.end.toISOString().slice(0, 10)}</td>
        <td>${escapeHtml(b.name)}</td>
        <td>${escapeHtml(b.email)}</td>
        <td>${escapeHtml(b.phone || "")}</td>
        <td>${escapeHtml(b.message || "")}</td>
        <td><b>${b.status}</b></td>
        <td>£${(b.deposit_amount_pence / 100).toFixed(2)}</td>
        <td>${b.created_at.toISOString().slice(0, 16).replace("T", " ")}</td>
      </tr>`
    )
    .join("");

  res.send(`
    <html><head><title>Bookings</title>
    <style>
      body{font-family:sans-serif; padding:24px; background:#F2E8D3;}
      table{border-collapse:collapse; width:100%; background:white;}
      td,th{border:1px solid #211C16; padding:8px 10px; font-size:0.85rem; text-align:left;}
      th{background:#1B4B43; color:white;}
    </style>
    </head><body>
      <h1>Bookings</h1>
      <table>
        <tr><th>ID</th><th>Dates</th><th>Name</th><th>Email</th><th>Phone</th><th>Message</th><th>Status</th><th>Deposit</th><th>Created</th></tr>
        ${rows}
      </table>
    </body></html>
  `);
});

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

init()
  .then(() => {
    app.listen(PORT, () => console.log(`Caravan booking server running on port ${PORT}`));
  })
  .catch((err) => {
    console.error("Failed to initialise database:", err);
    process.exit(1);
  });

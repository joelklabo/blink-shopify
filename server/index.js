const express = require("express");
const crypto = require("crypto");
const path = require("path");
const { BlinkClient } = require("./blink");
const { ShopifyClient } = require("./shopify");
const { Store } = require("./store");

const app = express();
const store = new Store();

// Parse JSON bodies for webhooks, URL-encoded for forms
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, "..", "public")));

const {
  SHOPIFY_API_KEY,
  SHOPIFY_API_SECRET,
  APP_URL,
  PORT = 3000,
} = process.env;

// --- Shopify OAuth ---

app.get("/auth", (req, res) => {
  const { shop } = req.query;
  if (!shop) return res.status(400).send("Missing shop parameter");

  const nonce = crypto.randomBytes(16).toString("hex");
  const scopes = "read_orders,write_orders,read_customers";
  const redirectUri = `${APP_URL}/auth/callback`;
  const authUrl = `https://${shop}/admin/oauth/authorize?client_id=${SHOPIFY_API_KEY}&scope=${scopes}&redirect_uri=${encodeURIComponent(redirectUri)}&state=${nonce}`;

  // Store nonce for verification (in production, use session/cookie)
  res.cookie("shopify_nonce", nonce, { httpOnly: true, secure: true });
  res.redirect(authUrl);
});

app.get("/auth/callback", async (req, res) => {
  const { code, shop, hmac } = req.query;
  if (!code || !shop) return res.status(400).send("Missing parameters");

  // Verify HMAC
  const params = { ...req.query };
  delete params.hmac;
  delete params.signature;
  const sortedParams = Object.keys(params)
    .sort()
    .map((k) => `${k}=${params[k]}`)
    .join("&");
  const computedHmac = crypto
    .createHmac("sha256", SHOPIFY_API_SECRET)
    .update(sortedParams)
    .digest("hex");
  if (computedHmac !== hmac) {
    return res.status(401).send("HMAC verification failed");
  }

  // Exchange code for access token
  try {
    const tokenRes = await fetch(
      `https://${shop}/admin/oauth/access_token`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          client_id: SHOPIFY_API_KEY,
          client_secret: SHOPIFY_API_SECRET,
          code,
        }),
      }
    );
    const tokenData = await tokenRes.json();
    if (!tokenData.access_token) {
      throw new Error("No access token in response");
    }

    store.saveMerchant(shop, tokenData.access_token);
    res.redirect(`/settings?shop=${shop}`);
  } catch (err) {
    console.error("OAuth error:", err);
    res.status(500).send("Authentication failed");
  }
});

// --- Merchant Settings ---

app.get("/settings", (req, res) => {
  const { shop } = req.query;
  const merchant = shop ? store.getMerchant(shop) : null;

  res.send(`<!DOCTYPE html>
<html>
<head>
  <title>Blink Bitcoin Payments - Settings</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background: #f6f6f7; padding: 24px; }
    .card { background: white; border-radius: 12px; padding: 24px; max-width: 600px; margin: 0 auto; box-shadow: 0 1px 3px rgba(0,0,0,0.1); }
    h1 { font-size: 24px; margin-bottom: 8px; }
    p.subtitle { color: #666; margin-bottom: 24px; }
    label { display: block; font-weight: 600; margin-bottom: 4px; font-size: 14px; }
    input, select { width: 100%; padding: 10px 12px; border: 1px solid #ccc; border-radius: 8px; font-size: 14px; margin-bottom: 16px; }
    button { background: #f7931a; color: white; border: none; padding: 12px 24px; border-radius: 8px; font-size: 16px; font-weight: 600; cursor: pointer; }
    button:hover { background: #e8850f; }
    .status { padding: 12px; border-radius: 8px; margin-bottom: 16px; }
    .status.connected { background: #e6f9e6; color: #1a7a1a; }
    .status.disconnected { background: #fff3e0; color: #a65d00; }
    .help { font-size: 13px; color: #888; margin-top: -12px; margin-bottom: 16px; }
  </style>
</head>
<body>
  <div class="card">
    <h1>Blink Bitcoin Payments</h1>
    <p class="subtitle">Accept Bitcoin and Lightning payments via your Blink account.</p>

    ${merchant?.blink_api_key
      ? '<div class="status connected">Connected to Blink</div>'
      : '<div class="status disconnected">Not connected. Enter your Blink API key below.</div>'
    }

    <form method="POST" action="/settings">
      <input type="hidden" name="shop" value="${shop || ""}">

      <label for="blink_api_key">Blink API Key</label>
      <input type="password" id="blink_api_key" name="blink_api_key"
        value="${merchant?.blink_api_key || ""}"
        placeholder="blink_xxx..." required>
      <p class="help">Get your API key from <a href="https://dashboard.blink.sv" target="_blank">dashboard.blink.sv</a>. Needs "receive" and "read" scopes.</p>

      <label for="wallet_currency">Receive payments in</label>
      <select id="wallet_currency" name="wallet_currency">
        <option value="BTC" ${merchant?.wallet_currency === "BTC" ? "selected" : ""}>Bitcoin (BTC)</option>
        <option value="USD" ${merchant?.wallet_currency === "USD" ? "selected" : ""}>Stablesats (USD)</option>
      </select>
      <p class="help">Stablesats keeps your balance pegged to USD. Bitcoin receives in sats.</p>

      <button type="submit">Save Settings</button>
    </form>
  </div>
</body>
</html>`);
});

app.post("/settings", async (req, res) => {
  const { shop, blink_api_key, wallet_currency } = req.body;
  if (!shop || !blink_api_key) {
    return res.status(400).send("Missing required fields");
  }

  // Verify the API key works by fetching wallets
  try {
    const blink = new BlinkClient(blink_api_key);
    const wallets = await blink.getWallets();

    const targetCurrency = wallet_currency || "BTC";
    const wallet = wallets.find((w) => w.walletCurrency === targetCurrency);
    if (!wallet) {
      return res.status(400).send(`No ${targetCurrency} wallet found in your Blink account`);
    }

    store.updateMerchantBlink(shop, blink_api_key, wallet.id, targetCurrency);
    res.redirect(`/settings?shop=${shop}`);
  } catch (err) {
    console.error("Blink verification error:", err);
    res.status(400).send(`Invalid API key: ${err.message}`);
  }
});

// --- Checkout / Payment Flow ---

// Called by the checkout UI extension when customer clicks "Pay with Bitcoin"
app.get("/checkout", async (req, res) => {
  const { order_id, token, shop: shopParam } = req.query;
  if (!order_id) return res.status(400).send("Missing order_id");

  // Determine shop from order_id or query param
  // In production, validate the token matches the order
  const shop = shopParam;
  if (!shop) return res.status(400).send("Missing shop");

  const merchant = store.getMerchant(shop);
  if (!merchant?.blink_api_key) {
    return res.status(500).send("Merchant not configured. Please set up Blink payments.");
  }

  try {
    const shopifyClient = new ShopifyClient(shop, merchant.access_token);
    const order = await shopifyClient.getOrder(order_id);

    if (!order) return res.status(404).send("Order not found");

    // Check if we already have a payment record
    const existingPayment = store.getPaymentByOrder(shop, order_id);
    if (existingPayment?.status === "paid") {
      return res.send(renderPaymentPage({ status: "paid", orderName: order.name }));
    }

    // Create Blink invoice
    const blink = new BlinkClient(merchant.blink_api_key);
    const amount = order.totalPriceSet.shopMoney.amount;
    const currency = order.totalPriceSet.shopMoney.currencyCode;
    let invoice;

    if (merchant.wallet_currency === "USD") {
      // Convert to cents
      const cents = Math.round(parseFloat(amount) * 100);
      invoice = await blink.createUsdInvoice(
        merchant.blink_wallet_id,
        cents,
        `Shopify Order ${order.name}`
      );
    } else {
      // Convert USD to sats using Blink price
      const btcPrice = await blink.getBtcPrice();
      if (!btcPrice) throw new Error("Could not fetch BTC price");
      const sats = Math.round((parseFloat(amount) / btcPrice) * 100_000_000);
      invoice = await blink.createBtcInvoice(
        merchant.blink_wallet_id,
        sats,
        `Shopify Order ${order.name}`
      );
    }

    // Store payment record
    store.createPayment(
      shop,
      order_id,
      order.name,
      currency,
      amount,
      invoice.paymentHash,
      invoice.paymentRequest
    );

    // Store payment hash on the Shopify order as metafield
    await shopifyClient.setOrderMetafield(
      order_id,
      "payment_hash",
      invoice.paymentHash
    );

    res.send(
      renderPaymentPage({
        status: "pending",
        orderName: order.name,
        paymentRequest: invoice.paymentRequest,
        paymentHash: invoice.paymentHash,
        amountSats: invoice.satoshis,
        amountFiat: `${currency} ${amount}`,
        shop,
      })
    );
  } catch (err) {
    console.error("Checkout error:", err);
    res.status(500).send(`Payment creation failed: ${err.message}`);
  }
});

// API endpoint to check payment status (polled by the payment page)
app.get("/api/payment-status", async (req, res) => {
  const { payment_hash, shop } = req.query;
  if (!payment_hash || !shop) {
    return res.status(400).json({ error: "Missing parameters" });
  }

  const merchant = store.getMerchant(shop);
  if (!merchant?.blink_api_key) {
    return res.status(500).json({ error: "Merchant not configured" });
  }

  try {
    const blink = new BlinkClient(merchant.blink_api_key);
    const status = await blink.checkPaymentStatus(payment_hash);

    if (status.status === "PAID") {
      // Mark payment as paid in our DB
      store.updatePaymentStatus(payment_hash, "paid");

      // Capture the Shopify order
      const payment = store.getPaymentByHash(payment_hash);
      if (payment) {
        const shopifyClient = new ShopifyClient(shop, merchant.access_token);
        const order = await shopifyClient.getOrder(payment.order_id);
        const tx = shopifyClient.findCapturableTransaction(order);
        if (tx) {
          await shopifyClient.captureTransaction(
            payment.order_id,
            tx.id,
            order.totalPriceSet.shopMoney.amount,
            order.totalPriceSet.shopMoney.currencyCode
          );
        }
      }
    }

    res.json({ status: status.status });
  } catch (err) {
    console.error("Status check error:", err);
    res.status(500).json({ error: err.message });
  }
});

// Blink webhook endpoint (for payment notifications)
app.post("/webhooks/blink", async (req, res) => {
  const { eventType, transaction } = req.body;

  if (eventType === "receive.lightning") {
    const paymentHash = transaction?.initiationVia?.paymentHash;
    if (paymentHash) {
      const payment = store.getPaymentByHash(paymentHash);
      if (payment && payment.status !== "paid") {
        store.updatePaymentStatus(paymentHash, "paid");

        // Capture the Shopify order
        const merchant = store.getMerchant(payment.shop);
        if (merchant) {
          try {
            const shopifyClient = new ShopifyClient(payment.shop, merchant.access_token);
            const order = await shopifyClient.getOrder(payment.order_id);
            const tx = shopifyClient.findCapturableTransaction(order);
            if (tx) {
              await shopifyClient.captureTransaction(
                payment.order_id,
                tx.id,
                order.totalPriceSet.shopMoney.amount,
                order.totalPriceSet.shopMoney.currencyCode
              );
            }
          } catch (err) {
            console.error("Order capture error:", err);
          }
        }
      }
    }
  }

  res.status(200).send("OK");
});

// --- Payment Page Renderer ---

function renderPaymentPage({ status, orderName, paymentRequest, paymentHash, amountSats, amountFiat, shop }) {
  if (status === "paid") {
    return `<!DOCTYPE html>
<html><head><title>Payment Complete</title>
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { font-family: -apple-system, BlinkMacSystemFont, sans-serif; background: #f6f6f7; display: flex; align-items: center; justify-content: center; min-height: 100vh; }
  .card { background: white; border-radius: 16px; padding: 32px; max-width: 480px; text-align: center; box-shadow: 0 2px 8px rgba(0,0,0,0.1); }
  h1 { color: #1a7a1a; margin-bottom: 8px; }
  p { color: #666; }
</style></head><body>
<div class="card">
  <h1>Payment Complete</h1>
  <p>Order ${orderName || ""} has been paid. Thank you!</p>
</div></body></html>`;
  }

  return `<!DOCTYPE html>
<html><head><title>Pay with Bitcoin - ${orderName || "Order"}</title>
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { font-family: -apple-system, BlinkMacSystemFont, sans-serif; background: #f6f6f7; display: flex; align-items: center; justify-content: center; min-height: 100vh; }
  .card { background: white; border-radius: 16px; padding: 32px; max-width: 480px; text-align: center; box-shadow: 0 2px 8px rgba(0,0,0,0.1); }
  h1 { font-size: 24px; margin-bottom: 4px; }
  .order-name { color: #888; margin-bottom: 16px; }
  .amount { font-size: 32px; font-weight: 700; color: #f7931a; margin-bottom: 4px; }
  .amount-fiat { color: #666; margin-bottom: 24px; }
  .qr-container { background: white; padding: 16px; border-radius: 12px; display: inline-block; margin-bottom: 16px; border: 2px solid #eee; }
  .qr-container canvas { display: block; }
  .invoice-text { word-break: break-all; font-size: 11px; color: #aaa; max-width: 400px; margin: 0 auto 16px; cursor: pointer; padding: 8px; border: 1px solid #eee; border-radius: 8px; }
  .invoice-text:hover { background: #f0f0f0; }
  .actions { display: flex; gap: 8px; justify-content: center; margin-bottom: 16px; }
  button { padding: 12px 24px; border-radius: 8px; font-size: 14px; font-weight: 600; cursor: pointer; border: none; }
  .btn-primary { background: #f7931a; color: white; }
  .btn-primary:hover { background: #e8850f; }
  .btn-secondary { background: #eee; color: #333; }
  .btn-secondary:hover { background: #ddd; }
  .status-badge { display: inline-block; padding: 6px 16px; border-radius: 20px; font-weight: 600; font-size: 14px; }
  .status-pending { background: #fff3e0; color: #a65d00; }
  .status-paid { background: #e6f9e6; color: #1a7a1a; }
  .spinner { display: inline-block; width: 16px; height: 16px; border: 2px solid #a65d00; border-top-color: transparent; border-radius: 50%; animation: spin 0.8s linear infinite; margin-right: 6px; vertical-align: middle; }
  @keyframes spin { to { transform: rotate(360deg); } }
</style>
<script src="https://cdn.jsdelivr.net/npm/qrcode@1.5.3/build/qrcode.min.js"></script>
</head><body>
<div class="card">
  <h1>Pay with Bitcoin</h1>
  <p class="order-name">${orderName || "Order"}</p>

  <p class="amount">${amountSats ? amountSats.toLocaleString() + " sats" : ""}</p>
  <p class="amount-fiat">${amountFiat || ""}</p>

  <div class="qr-container">
    <canvas id="qr"></canvas>
  </div>

  <div class="invoice-text" onclick="copyInvoice()" title="Click to copy">${paymentRequest || ""}</div>

  <div class="actions">
    <button class="btn-primary" onclick="openWallet()">Open Wallet</button>
    <button class="btn-secondary" onclick="copyInvoice()">Copy Invoice</button>
  </div>

  <div id="status">
    <span class="status-badge status-pending"><span class="spinner"></span>Waiting for payment...</span>
  </div>
</div>

<script>
  const invoice = "${paymentRequest || ""}";
  const paymentHash = "${paymentHash || ""}";
  const shop = "${shop || ""}";

  // Generate QR code
  if (invoice) {
    QRCode.toCanvas(document.getElementById("qr"), "lightning:" + invoice, {
      width: 280,
      margin: 0,
      color: { dark: "#000", light: "#fff" }
    });
  }

  function copyInvoice() {
    navigator.clipboard.writeText(invoice);
    const el = document.querySelector(".invoice-text");
    el.textContent = "Copied!";
    setTimeout(() => { el.textContent = invoice; }, 2000);
  }

  function openWallet() {
    window.location.href = "lightning:" + invoice;
  }

  // Poll for payment status
  let polling = true;
  async function checkStatus() {
    if (!polling) return;
    try {
      const res = await fetch("/api/payment-status?payment_hash=" + paymentHash + "&shop=" + shop);
      const data = await res.json();
      if (data.status === "PAID") {
        polling = false;
        document.getElementById("status").innerHTML =
          '<span class="status-badge status-paid">Payment received!</span>';
        setTimeout(() => { window.history.back(); }, 3000);
        return;
      }
    } catch (e) {
      console.error("Status check failed:", e);
    }
    setTimeout(checkStatus, 3000);
  }
  checkStatus();
</script>
</body></html>`;
}

// --- Health Check ---
app.get("/health", (req, res) => {
  res.json({ status: "ok", version: "1.0.0" });
});

// --- Start Server ---
const port = PORT;
app.listen(port, () => {
  console.log(`Blink Shopify server running on port ${port}`);
  console.log(`App URL: ${APP_URL || `http://localhost:${port}`}`);
});

module.exports = app;

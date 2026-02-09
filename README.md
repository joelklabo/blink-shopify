# Blink Bitcoin Payments for Shopify

Accept Bitcoin and Lightning Network payments on your Shopify store using [Blink](https://www.blink.sv/).

Payments go directly to your Blink wallet. Receive in BTC (sats) or Stablesats (USD-pegged).

## How It Works

1. Merchant adds a manual payment method named "Bitcoin" (or "Lightning", "Blink") in Shopify settings
2. Customer selects this payment method at checkout
3. After placing the order, the thank-you page shows a "Pay with Bitcoin" button
4. Customer scans the Lightning invoice QR code or opens their wallet
5. Payment is detected automatically and the order is marked as paid

This uses Shopify's checkout UI extension system — no Payments Partner approval required.

## Architecture

```
Customer → Shopify Checkout → Manual Payment → Thank-You Page
                                                     │
                                            Checkout UI Extension
                                            "Pay with Bitcoin" button
                                                     │
                                              App Backend Server
                                                     │
                                    ┌────────────────┼────────────────┐
                                    │                │                │
                              Blink API       Shopify Admin API    SQLite
                           (create invoice)  (capture order)     (track payments)
                                    │
                              Lightning Network
                                    │
                              Customer pays
                                    │
                              Webhook / Poll
                                    │
                           Order marked as paid
```

## Prerequisites

- A [Blink](https://www.blink.sv/) account with an API key ([dashboard.blink.sv](https://dashboard.blink.sv))
- A [Shopify Partner](https://partners.shopify.com) account
- Node.js 20+
- A server with a public URL (for webhooks and the payment page)

## Quick Start

### 1. Clone and install

```bash
git clone https://github.com/joelklabo/blink-shopify.git
cd blink-shopify
npm install
```

### 2. Configure environment

```bash
cp .env.example .env
```

Edit `.env`:

```
SHOPIFY_API_KEY=your_shopify_app_client_id
SHOPIFY_API_SECRET=your_shopify_app_secret
APP_URL=https://your-server.example.com
PORT=3000
```

### 3. Create Shopify app

In your [Shopify Partner Dashboard](https://partners.shopify.com):

1. Create a new app (choose "Create app manually")
2. Set the App URL to your `APP_URL`
3. Set the allowed redirection URL to `APP_URL/auth/callback`
4. Copy the Client ID and Secret to your `.env`

### 4. Create a development store

In your Partner Dashboard, create a development store for testing.

### 5. Start the server

```bash
npm start
```

### 6. Install on your store

Visit: `APP_URL/auth?shop=your-store.myshopify.com`

This will redirect you through Shopify OAuth to install the app.

### 7. Configure Blink

After installation, you'll be redirected to the settings page. Enter:

- **Blink API Key** — Get from [dashboard.blink.sv](https://dashboard.blink.sv). Needs `receive` and `read` scopes.
- **Receive in** — BTC (sats) or Stablesats (USD-pegged)

### 8. Add manual payment method in Shopify

In your Shopify admin:

1. Go to **Settings** > **Payments**
2. Scroll to **Manual payment methods**
3. Click **Add manual payment method**
4. Enter a name containing "Bitcoin", "BTC", "Lightning", or "Blink"
5. Optionally add payment instructions

### 9. Deploy the checkout extension

```bash
npm install -g @shopify/cli
shopify app deploy
```

This deploys the "Blink Bitcoin Checkout" extension to your store's thank-you page.

### 10. Enable the extension

In your Shopify admin:

1. Go to **Settings** > **Checkout**
2. Under the thank-you page customization, add the "Blink Bitcoin Checkout" app block

## Blink Webhooks (Optional)

For instant payment detection, configure a webhook in [Blink Dashboard](https://dashboard.blink.sv):

- **URL**: `APP_URL/webhooks/blink`
- **Event**: `receive.lightning`

Without webhooks, the payment page polls every 3 seconds until payment is confirmed.

## BTC or Stablesats?

| Option | What the merchant receives | Price volatility |
|--------|---------------------------|-----------------|
| **BTC** | Satoshis at current exchange rate | Yes — BTC price fluctuates |
| **Stablesats** | USD-pegged balance in Blink | No — stays at USD value |

Choose Stablesats if you want to avoid BTC price volatility. Choose BTC if you want to accumulate sats.

## Development

```bash
npm run dev          # Start with file watching
npm test             # Run tests
```

### Project structure

```
blink-shopify/
├── server/
│   ├── index.js        # Express server (OAuth, checkout, webhooks)
│   ├── blink.js        # Blink GraphQL API client
│   ├── shopify.js      # Shopify Admin API client
│   ├── store.js        # SQLite database
│   ├── blink.test.js   # Blink client tests
│   └── store.test.js   # Store tests
├── extensions/
│   └── blink-checkout/
│       ├── shopify.extension.toml
│       └── src/
│           └── Checkout.jsx   # Thank-you page UI extension
├── shopify.app.toml
├── package.json
└── README.md
```

## Bounty

This project was built for the [2.5M sats Blink Plugin for Shopify](https://github.com/GaloyMoney/blink/discussions/3683) bounty.

## License

MIT

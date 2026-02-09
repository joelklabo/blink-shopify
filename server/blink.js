// Blink GraphQL API client
// Handles invoice creation, payment status, and wallet queries

const BLINK_API_URL = "https://api.blink.sv/graphql";

class BlinkClient {
  constructor(apiKey) {
    this.apiKey = apiKey;
  }

  async query(queryStr, variables = {}) {
    const res = await fetch(BLINK_API_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-API-KEY": this.apiKey,
      },
      body: JSON.stringify({ query: queryStr, variables }),
    });
    if (!res.ok) {
      throw new Error(`Blink API error: ${res.status} ${res.statusText}`);
    }
    const data = await res.json();
    if (data.errors?.length) {
      throw new Error(`Blink GraphQL error: ${data.errors[0].message}`);
    }
    return data.data;
  }

  // Get account wallets (BTC + USD)
  async getWallets() {
    const data = await this.query(`
      query me {
        me {
          defaultAccount {
            wallets {
              id
              walletCurrency
              balance
            }
          }
        }
      }
    `);
    return data.me.defaultAccount.wallets;
  }

  // Create a BTC Lightning invoice (amount in sats)
  async createBtcInvoice(walletId, amountSats, memo) {
    const data = await this.query(
      `
      mutation LnInvoiceCreate($input: LnInvoiceCreateInput!) {
        lnInvoiceCreate(input: $input) {
          invoice {
            paymentRequest
            paymentHash
            paymentSecret
            satoshis
          }
          errors {
            message
          }
        }
      }
    `,
      {
        input: {
          walletId,
          amount: amountSats,
          memo: memo || "Shopify order payment",
        },
      }
    );

    const result = data.lnInvoiceCreate;
    if (result.errors?.length) {
      throw new Error(`Invoice creation failed: ${result.errors[0].message}`);
    }
    return result.invoice;
  }

  // Create a USD Lightning invoice (amount in cents)
  async createUsdInvoice(walletId, amountCents, memo) {
    const data = await this.query(
      `
      mutation LnUsdInvoiceCreate($input: LnUsdInvoiceCreateInput!) {
        lnUsdInvoiceCreate(input: $input) {
          invoice {
            paymentRequest
            paymentHash
            paymentSecret
            satoshis
          }
          errors {
            message
          }
        }
      }
    `,
      {
        input: {
          walletId,
          amount: amountCents,
          memo: memo || "Shopify order payment",
        },
      }
    );

    const result = data.lnUsdInvoiceCreate;
    if (result.errors?.length) {
      throw new Error(`Invoice creation failed: ${result.errors[0].message}`);
    }
    return result.invoice;
  }

  // Check payment status by payment hash
  async checkPaymentStatus(paymentHash) {
    const data = await this.query(
      `
      query lnInvoicePaymentStatusByHash($input: LnInvoicePaymentStatusByHashInput!) {
        lnInvoicePaymentStatusByHash(input: $input) {
          status
          paymentHash
        }
      }
    `,
      {
        input: { paymentHash },
      }
    );
    return data.lnInvoicePaymentStatusByHash;
  }

  // Get BTC price in USD
  async getBtcPrice() {
    const data = await this.query(`
      query btcPriceList {
        btcPriceList(range: ONE_DAY) {
          timestamp
          price {
            base
            offset
            currencyUnit
          }
        }
      }
    `);
    const prices = data.btcPriceList;
    if (!prices?.length) return null;
    const latest = prices[prices.length - 1];
    // Price is base * 10^(-offset) in the currency unit
    return latest.price.base * Math.pow(10, -latest.price.offset);
  }
}

module.exports = { BlinkClient };

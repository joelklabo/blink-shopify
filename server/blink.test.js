const { describe, it, mock, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const { BlinkClient } = require("./blink");

describe("BlinkClient", () => {
  let client;

  beforeEach(() => {
    client = new BlinkClient("blink_test_key");
  });

  describe("constructor", () => {
    it("stores the API key", () => {
      assert.equal(client.apiKey, "blink_test_key");
    });
  });

  describe("query", () => {
    it("sends correct headers and body", async () => {
      const mockFetch = mock.fn(() =>
        Promise.resolve({
          ok: true,
          json: () => Promise.resolve({ data: { result: "ok" } }),
        })
      );
      global.fetch = mockFetch;

      await client.query("query { me { id } }", { foo: "bar" });

      assert.equal(mockFetch.mock.calls.length, 1);
      const [url, opts] = mockFetch.mock.calls[0].arguments;
      assert.equal(url, "https://api.blink.sv/graphql");
      assert.equal(opts.method, "POST");
      assert.equal(opts.headers["Content-Type"], "application/json");
      assert.equal(opts.headers["X-API-KEY"], "blink_test_key");

      const body = JSON.parse(opts.body);
      assert.equal(body.query, "query { me { id } }");
      assert.deepEqual(body.variables, { foo: "bar" });
    });

    it("throws on HTTP error", async () => {
      global.fetch = mock.fn(() =>
        Promise.resolve({
          ok: false,
          status: 401,
          statusText: "Unauthorized",
        })
      );

      await assert.rejects(
        () => client.query("query { me { id } }"),
        { message: "Blink API error: 401 Unauthorized" }
      );
    });

    it("throws on GraphQL errors", async () => {
      global.fetch = mock.fn(() =>
        Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve({
              errors: [{ message: "Invalid API key" }],
            }),
        })
      );

      await assert.rejects(
        () => client.query("query { me { id } }"),
        { message: "Blink GraphQL error: Invalid API key" }
      );
    });
  });

  describe("getWallets", () => {
    it("returns wallet list", async () => {
      const wallets = [
        { id: "w1", walletCurrency: "BTC", balance: 100000 },
        { id: "w2", walletCurrency: "USD", balance: 5000 },
      ];

      global.fetch = mock.fn(() =>
        Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve({
              data: {
                me: { defaultAccount: { wallets } },
              },
            }),
        })
      );

      const result = await client.getWallets();
      assert.deepEqual(result, wallets);
    });
  });

  describe("createBtcInvoice", () => {
    it("creates invoice with correct variables", async () => {
      const invoice = {
        paymentRequest: "lnbc10n...",
        paymentHash: "abc123",
        paymentSecret: "secret",
        satoshis: 1000,
      };

      global.fetch = mock.fn(() =>
        Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve({
              data: {
                lnInvoiceCreate: { invoice, errors: [] },
              },
            }),
        })
      );

      const result = await client.createBtcInvoice("w1", 1000, "Test payment");
      assert.deepEqual(result, invoice);

      const body = JSON.parse(global.fetch.mock.calls[0].arguments[1].body);
      assert.equal(body.variables.input.walletId, "w1");
      assert.equal(body.variables.input.amount, 1000);
      assert.equal(body.variables.input.memo, "Test payment");
    });

    it("throws on invoice creation error", async () => {
      global.fetch = mock.fn(() =>
        Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve({
              data: {
                lnInvoiceCreate: {
                  invoice: null,
                  errors: [{ message: "Insufficient balance" }],
                },
              },
            }),
        })
      );

      await assert.rejects(
        () => client.createBtcInvoice("w1", 1000, "Test"),
        { message: "Invoice creation failed: Insufficient balance" }
      );
    });
  });

  describe("createUsdInvoice", () => {
    it("creates USD invoice", async () => {
      const invoice = {
        paymentRequest: "lnbc...",
        paymentHash: "def456",
        paymentSecret: "secret2",
        satoshis: 500,
      };

      global.fetch = mock.fn(() =>
        Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve({
              data: {
                lnUsdInvoiceCreate: { invoice, errors: [] },
              },
            }),
        })
      );

      const result = await client.createUsdInvoice("w2", 500, "USD test");
      assert.deepEqual(result, invoice);
    });
  });

  describe("checkPaymentStatus", () => {
    it("returns payment status", async () => {
      global.fetch = mock.fn(() =>
        Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve({
              data: {
                lnInvoicePaymentStatusByHash: {
                  status: "PAID",
                  paymentHash: "abc123",
                },
              },
            }),
        })
      );

      const result = await client.checkPaymentStatus("abc123");
      assert.equal(result.status, "PAID");
      assert.equal(result.paymentHash, "abc123");
    });
  });

  describe("getBtcPrice", () => {
    it("calculates price from base and offset", async () => {
      global.fetch = mock.fn(() =>
        Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve({
              data: {
                btcPriceList: [
                  {
                    timestamp: 1707000000,
                    price: { base: 9800000, offset: 2, currencyUnit: "USDCENT" },
                  },
                ],
              },
            }),
        })
      );

      const price = await client.getBtcPrice();
      // 9800000 * 10^(-2) = 98000
      assert.equal(price, 98000);
    });

    it("returns null when no prices", async () => {
      global.fetch = mock.fn(() =>
        Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve({ data: { btcPriceList: [] } }),
        })
      );

      const price = await client.getBtcPrice();
      assert.equal(price, null);
    });
  });
});

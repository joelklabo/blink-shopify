const { describe, it, beforeEach, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const { Store } = require("./store");
const path = require("path");
const fs = require("fs");

describe("Store", () => {
  let store;
  const testDbPath = path.join(__dirname, "..", "data", "test.db");

  beforeEach(() => {
    const dir = path.dirname(testDbPath);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    // Remove test DB if it exists
    if (fs.existsSync(testDbPath)) fs.unlinkSync(testDbPath);
    if (fs.existsSync(testDbPath + "-wal")) fs.unlinkSync(testDbPath + "-wal");
    if (fs.existsSync(testDbPath + "-shm")) fs.unlinkSync(testDbPath + "-shm");
    store = new Store(testDbPath);
  });

  afterEach(() => {
    store.close();
    if (fs.existsSync(testDbPath)) fs.unlinkSync(testDbPath);
    if (fs.existsSync(testDbPath + "-wal")) fs.unlinkSync(testDbPath + "-wal");
    if (fs.existsSync(testDbPath + "-shm")) fs.unlinkSync(testDbPath + "-shm");
  });

  describe("merchants", () => {
    it("saves and retrieves a merchant", () => {
      store.saveMerchant("test.myshopify.com", "token123");
      const m = store.getMerchant("test.myshopify.com");
      assert.equal(m.shop, "test.myshopify.com");
      assert.equal(m.access_token, "token123");
    });

    it("upserts merchant on conflict", () => {
      store.saveMerchant("test.myshopify.com", "token1");
      store.saveMerchant("test.myshopify.com", "token2");
      const m = store.getMerchant("test.myshopify.com");
      assert.equal(m.access_token, "token2");
    });

    it("returns undefined for unknown merchant", () => {
      const m = store.getMerchant("unknown.myshopify.com");
      assert.equal(m, undefined);
    });

    it("updates Blink settings", () => {
      store.saveMerchant("test.myshopify.com", "token123");
      store.updateMerchantBlink("test.myshopify.com", "blink_key", "wallet1", "BTC");
      const m = store.getMerchant("test.myshopify.com");
      assert.equal(m.blink_api_key, "blink_key");
      assert.equal(m.blink_wallet_id, "wallet1");
      assert.equal(m.wallet_currency, "BTC");
    });

    it("defaults wallet currency to BTC", () => {
      store.saveMerchant("test.myshopify.com", "token123");
      store.updateMerchantBlink("test.myshopify.com", "key", "w1", null);
      const m = store.getMerchant("test.myshopify.com");
      assert.equal(m.wallet_currency, "BTC");
    });
  });

  describe("payments", () => {
    it("creates and retrieves by hash", () => {
      store.createPayment(
        "test.myshopify.com",
        "gid://shopify/Order/123",
        "#1001",
        "USD",
        "99.99",
        "hash123",
        "lnbc..."
      );
      const p = store.getPaymentByHash("hash123");
      assert.equal(p.shop, "test.myshopify.com");
      assert.equal(p.order_id, "gid://shopify/Order/123");
      assert.equal(p.order_name, "#1001");
      assert.equal(p.amount_currency, "USD");
      assert.equal(p.amount_value, "99.99");
      assert.equal(p.payment_hash, "hash123");
      assert.equal(p.payment_request, "lnbc...");
      assert.equal(p.status, "pending");
    });

    it("retrieves by order", () => {
      store.createPayment("shop.com", "order1", "#1", "USD", "10", "h1", "ln1");
      const p = store.getPaymentByOrder("shop.com", "order1");
      assert.equal(p.payment_hash, "h1");
    });

    it("updates status", () => {
      store.createPayment("shop.com", "order1", "#1", "USD", "10", "h1", "ln1");
      store.updatePaymentStatus("h1", "paid");
      const p = store.getPaymentByHash("h1");
      assert.equal(p.status, "paid");
    });

    it("gets pending payments", () => {
      store.createPayment("shop.com", "o1", "#1", "USD", "10", "h1", "ln1");
      store.createPayment("shop.com", "o2", "#2", "USD", "20", "h2", "ln2");
      store.updatePaymentStatus("h1", "paid");
      const pending = store.getPendingPayments();
      assert.equal(pending.length, 1);
      assert.equal(pending[0].payment_hash, "h2");
    });

    it("upserts payment on order conflict", () => {
      store.createPayment("shop.com", "o1", "#1", "USD", "10", "h1", "ln1");
      store.createPayment("shop.com", "o1", "#1", "USD", "10", "h2", "ln2");
      const p = store.getPaymentByOrder("shop.com", "o1");
      assert.equal(p.payment_hash, "h2");
      assert.equal(p.status, "pending");
    });
  });
});

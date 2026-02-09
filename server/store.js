// Simple SQLite store for merchant data and payment records
// Uses better-sqlite3 for synchronous, simple operations

const Database = require("better-sqlite3");
const path = require("path");

class Store {
  constructor(dbPath) {
    this.db = new Database(dbPath || path.join(__dirname, "..", "data", "blink-shopify.db"));
    this.db.pragma("journal_mode = WAL");
    this.migrate();
  }

  migrate() {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS merchants (
        shop TEXT PRIMARY KEY,
        access_token TEXT NOT NULL,
        blink_api_key TEXT,
        blink_wallet_id TEXT,
        wallet_currency TEXT DEFAULT 'BTC',
        installed_at TEXT DEFAULT (datetime('now')),
        updated_at TEXT DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS payments (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        shop TEXT NOT NULL,
        order_id TEXT NOT NULL,
        order_name TEXT,
        amount_currency TEXT,
        amount_value TEXT,
        payment_hash TEXT,
        payment_request TEXT,
        status TEXT DEFAULT 'pending',
        created_at TEXT DEFAULT (datetime('now')),
        updated_at TEXT DEFAULT (datetime('now')),
        UNIQUE(shop, order_id)
      );

      CREATE INDEX IF NOT EXISTS idx_payments_hash ON payments(payment_hash);
      CREATE INDEX IF NOT EXISTS idx_payments_status ON payments(status);
    `);
  }

  // Merchant operations
  saveMerchant(shop, accessToken) {
    this.db
      .prepare(
        `INSERT INTO merchants (shop, access_token) VALUES (?, ?)
         ON CONFLICT(shop) DO UPDATE SET access_token = excluded.access_token, updated_at = datetime('now')`
      )
      .run(shop, accessToken);
  }

  getMerchant(shop) {
    return this.db
      .prepare("SELECT * FROM merchants WHERE shop = ?")
      .get(shop);
  }

  updateMerchantBlink(shop, blinkApiKey, blinkWalletId, walletCurrency) {
    this.db
      .prepare(
        `UPDATE merchants SET blink_api_key = ?, blink_wallet_id = ?, wallet_currency = ?, updated_at = datetime('now')
         WHERE shop = ?`
      )
      .run(blinkApiKey, blinkWalletId, walletCurrency || "BTC", shop);
  }

  // Payment operations
  createPayment(shop, orderId, orderName, amountCurrency, amountValue, paymentHash, paymentRequest) {
    this.db
      .prepare(
        `INSERT INTO payments (shop, order_id, order_name, amount_currency, amount_value, payment_hash, payment_request)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(shop, order_id) DO UPDATE SET
           payment_hash = excluded.payment_hash,
           payment_request = excluded.payment_request,
           status = 'pending',
           updated_at = datetime('now')`
      )
      .run(shop, orderId, orderName, amountCurrency, amountValue, paymentHash, paymentRequest);
  }

  getPaymentByHash(paymentHash) {
    return this.db
      .prepare("SELECT * FROM payments WHERE payment_hash = ?")
      .get(paymentHash);
  }

  getPaymentByOrder(shop, orderId) {
    return this.db
      .prepare("SELECT * FROM payments WHERE shop = ? AND order_id = ?")
      .get(shop, orderId);
  }

  updatePaymentStatus(paymentHash, status) {
    this.db
      .prepare(
        "UPDATE payments SET status = ?, updated_at = datetime('now') WHERE payment_hash = ?"
      )
      .run(status, paymentHash);
  }

  getPendingPayments() {
    return this.db
      .prepare("SELECT * FROM payments WHERE status = 'pending'")
      .all();
  }

  close() {
    this.db.close();
  }
}

module.exports = { Store };

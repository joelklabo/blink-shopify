// Shopify Admin GraphQL API client
// Handles order queries, captures, and cancellations

class ShopifyClient {
  constructor(shop, accessToken) {
    this.shop = shop;
    this.accessToken = accessToken;
    this.apiVersion = "2025-07";
  }

  get endpoint() {
    return `https://${this.shop}/admin/api/${this.apiVersion}/graphql.json`;
  }

  async query(queryStr, variables = {}) {
    const res = await fetch(this.endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Shopify-Access-Token": this.accessToken,
      },
      body: JSON.stringify({ query: queryStr, variables }),
    });
    if (!res.ok) {
      throw new Error(`Shopify API error: ${res.status} ${res.statusText}`);
    }
    const data = await res.json();
    if (data.errors?.length) {
      throw new Error(`Shopify GraphQL error: ${data.errors[0].message}`);
    }
    return data.data;
  }

  // Get order details by ID (GID format)
  async getOrder(orderId) {
    const data = await this.query(
      `
      query getOrder($id: ID!) {
        order(id: $id) {
          id
          name
          confirmationNumber
          totalPriceSet {
            shopMoney {
              amount
              currencyCode
            }
          }
          displayFinancialStatus
          transactions(first: 10) {
            id
            kind
            status
            gateway
            amountSet {
              shopMoney {
                amount
                currencyCode
              }
            }
            manuallyCapturable
          }
          metafields(namespace: "blink_payments", first: 10) {
            edges {
              node {
                key
                value
              }
            }
          }
        }
      }
    `,
      { id: orderId }
    );
    return data.order;
  }

  // Find PENDING SALE transaction that is manually capturable
  findCapturableTransaction(order) {
    if (!order?.transactions) return null;
    return order.transactions.find(
      (tx) =>
        tx.kind === "SALE" &&
        tx.status === "PENDING" &&
        tx.manuallyCapturable === true
    );
  }

  // Capture a pending transaction (mark order as paid)
  async captureTransaction(orderId, parentTransactionId, amount, currency) {
    const data = await this.query(
      `
      mutation orderCapture($input: OrderCaptureInput!) {
        orderCapture(input: $input) {
          transaction {
            id
            kind
            status
          }
          userErrors {
            field
            message
          }
        }
      }
    `,
      {
        input: {
          id: orderId,
          parentTransactionId,
          amount: amount.toString(),
          currency,
        },
      }
    );

    const result = data.orderCapture;
    if (result.userErrors?.length) {
      throw new Error(
        `Capture failed: ${result.userErrors[0].message}`
      );
    }
    return result.transaction;
  }

  // Cancel an order (for expired/failed payments)
  async cancelOrder(orderId, reason) {
    const data = await this.query(
      `
      mutation orderCancel($orderId: ID!, $reason: OrderCancelReason!) {
        orderCancel(orderId: $orderId, reason: $reason, notifyCustomer: true) {
          orderCancelUserErrors {
            field
            message
          }
        }
      }
    `,
      {
        orderId,
        reason: reason || "OTHER",
      }
    );

    const errors = data.orderCancel.orderCancelUserErrors;
    if (errors?.length) {
      throw new Error(`Cancel failed: ${errors[0].message}`);
    }
    return true;
  }

  // Set metafield on order (store payment hash, invoice, etc.)
  async setOrderMetafield(orderId, key, value) {
    const data = await this.query(
      `
      mutation metafieldsSet($metafields: [MetafieldsSetInput!]!) {
        metafieldsSet(metafields: $metafields) {
          metafields {
            key
            value
          }
          userErrors {
            field
            message
          }
        }
      }
    `,
      {
        metafields: [
          {
            ownerId: orderId,
            namespace: "blink_payments",
            key,
            value: typeof value === "string" ? value : JSON.stringify(value),
            type: "single_line_text_field",
          },
        ],
      }
    );

    const errors = data.metafieldsSet.userErrors;
    if (errors?.length) {
      throw new Error(`Metafield set failed: ${errors[0].message}`);
    }
    return data.metafieldsSet.metafields;
  }
}

module.exports = { ShopifyClient };

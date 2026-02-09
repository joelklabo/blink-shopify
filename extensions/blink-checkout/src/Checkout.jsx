import {
  reactExtension,
  useOrder,
  useSelectedPaymentOptions,
  Banner,
  Button,
  BlockStack,
  Text,
  Image,
  InlineStack,
} from "@shopify/ui-extensions-react/checkout";

const BLINK_KEYWORDS = ["bitcoin", "btc", "blink", "lightning", "sats"];

function isBlinkPayment(gateway) {
  if (!gateway) return false;
  const lower = gateway.toLowerCase();
  return BLINK_KEYWORDS.some((kw) => lower.includes(kw));
}

export default reactExtension("purchase.thank-you.block.render", () => (
  <BlinkCheckout />
));

function BlinkCheckout() {
  const order = useOrder();
  const paymentOptions = useSelectedPaymentOptions();

  const hasManualPayment = paymentOptions?.some(
    (option) =>
      option.type?.toLowerCase() === "manualpayment" &&
      isBlinkPayment(option.handle || option.name || "")
  );

  if (!hasManualPayment) return null;

  const orderId = order?.id;
  const checkoutToken = order?.confirmationNumber;

  const appUrl = "APP_URL";
  const paymentUrl = `${appUrl}/checkout?order_id=${encodeURIComponent(orderId)}&token=${encodeURIComponent(checkoutToken)}`;

  return (
    <BlockStack spacing="base">
      <Banner status="warning" title="Complete your Bitcoin payment">
        <BlockStack spacing="tight">
          <Text>
            Your order has been placed. Please complete your payment using
            Bitcoin or Lightning Network.
          </Text>
          <InlineStack spacing="tight" blockAlignment="center">
            <Button
              kind="primary"
              onPress={() => {
                // Navigate to payment page
                window.open(paymentUrl, "_self");
              }}
            >
              Pay with Bitcoin
            </Button>
          </InlineStack>
        </BlockStack>
      </Banner>
    </BlockStack>
  );
}

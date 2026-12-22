/**
 * The real merchant requests the assistant must answer with the right tool inside the 15-tool cap: ONE source for ebda-foundation's own
 * coverage test (select-tools.coverage.test.ts, against a snapshot) and for the Store's drift guard (tests/unit/assistant-tool-selection-coverage.test.ts,
 * against the live registry, importing this file from the vendored copy). Add a row here and both tests run it.
 */
// [what the merchant types, the tool that does the job]
export const SELECT_TOOLS_REQUESTS: Array<[string, string]> = [
  // cancel an order
  ['cancel order 1042', 'order_cancel'],
  ['الغي الاوردر ده', 'order_cancel'],
  ['العميل عايز يلغي الطلب', 'order_cancel'],
  // raise or set stock (row 760: Amelia, "21k gold ring")
  ['raise stock by 1 for 21k gold ring', 'inventory_adjust'],
  ['زوّد مخزون خاتم دهب 21 بواحد', 'inventory_adjust'],
  ['set the stock of 21k gold ring — QA test to 11', 'inventory_adjust'],
  ['add 1 to the stock of the 21k gold ring', 'inventory_adjust'],
  ['how many left? change the stock of silver bracelet to 8', 'inventory_adjust'],
  // refund
  ['refund this order to the customer', 'order_refund'],
  ['رجّع فلوس الاوردر ده للعميل', 'order_refund'],
  // change a price / edit a product
  ["change the price of the 21k gold ring to 4500", 'product_update_fields'],
  ['غير سعر المنتج ده', 'product_update_fields'],
  // add a product
  ['add a new product', 'product_create'],
  ['عايز اضيف منتج بسعر 250 جنيه', 'product_create'],
  // shipping rate
  ['set free shipping over 1000 EGP', 'shipping_rate_set'],
  ['غيّر سعر الشحن للقاهرة', 'shipping_rate_set'],
  // coupon
  ['create a 10% coupon', 'coupon_create'],
  ['اعمل كوبون خصم 10%', 'coupon_create'],
  // order status
  ['mark the order as shipped', 'order_set_status'],
  ['اشحن الاوردر', 'order_set_status'],
  // hide a product
  ['hide this product from the store', 'product_set_status'],
  ['اخفي المنتج ده', 'product_set_status'],
  // read: delivery rates, recent orders
  ['what are my delivery rates', 'delivery_rates'],
  ['show my recent orders', 'list_orders'],
  // returns
  ['approve the return', 'return_approve'],
  ['اقبل المرتجع', 'return_approve'],
  // many prices at once: the bulk edit's title says products, not prices
  ['زود الاسعار 10%', 'products_bulk_update'],
];

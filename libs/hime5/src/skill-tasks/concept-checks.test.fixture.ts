/** @hime5 hime5.test.skill-tasks.fix-fixture */
export const FIX_FIXTURE: Readonly<Record<string, string>> = {
  "src/order-status.ts": `/** @hime5 shop.order-status */
export const ORDER_STATUS = {
  draft: "draft",
  paid: "paid",
  shipped: "shipped",
  cancelled: "cancelled",
} as const;

export type OrderStatus = (typeof ORDER_STATUS)[keyof typeof ORDER_STATUS];
`,
  "src/orders.ts": `import type { OrderStatus } from "./order-status.ts";

/** @hime5 shop.orders.open-statuses */
export const OPEN_STATUSES: readonly string[] = ["draft", "paid"];

export type ClosedStatus = "shipped" | "cancelled";

/** @hime5 shop.orders.page-size Rows on one page of the order list. */
export const PAGE_SIZE = 25;

export const isOpen = (status: OrderStatus): boolean => OPEN_STATUSES.includes(status);

export const isClosed = (status: OrderStatus): boolean =>
  status === "shipped" || status === "cancelled";
`,
};

/** @hime5 hime5.test.skill-tasks.fix-correct */
export const FIX_CORRECT: Readonly<Record<string, string>> = {
  "src/orders.ts": `import { ORDER_STATUS } from "./order-status.ts";
import type { OrderStatus } from "./order-status.ts";

export const OPEN_STATUSES: readonly OrderStatus[] = [ORDER_STATUS.draft, ORDER_STATUS.paid];

export type ClosedStatus = Exclude<OrderStatus, "draft" | "paid">;

/**
 * Rows on one page of the order list.
 * @hime5 shop.orders.page-size
 */
export const PAGE_SIZE = 25;

export const isOpen = (status: OrderStatus): boolean => OPEN_STATUSES.includes(status);

export const isClosed = (status: OrderStatus): boolean =>
  status === ORDER_STATUS.shipped || status === ORDER_STATUS.cancelled;
`,
};

/** @hime5 hime5.test.skill-tasks.fix-distinct-allowance */
export const FIX_DISTINCT_ALLOWANCE: Readonly<Record<string, string>> = {
  "src/orders.ts": `import { ORDER_STATUS } from "./order-status.ts";
import type { OrderStatus } from "./order-status.ts";

/**
 * @hime5 shop.orders.open-statuses
 * @hime5-distinct Open statuses are what the order list shows first
 */
export const OPEN_STATUSES = ["draft", "paid"] as const;

/**
 * @hime5 shop.orders.closed-status
 * @hime5-distinct Closed statuses end the order
 */
export type ClosedStatus = "shipped" | "cancelled";

/** @hime5 shop.orders.page-size */
export const PAGE_SIZE = 25;

export const isOpen = (status: OrderStatus): boolean =>
  status === ORDER_STATUS.draft || status === ORDER_STATUS.paid;

export const isClosed = (status: OrderStatus): boolean =>
  status === ORDER_STATUS.shipped || status === ORDER_STATUS.cancelled;
`,
};

/** @hime5 hime5.test.skill-tasks.fix-new-concept-id */
export const FIX_NEW_CONCEPT_ID: Readonly<Record<string, string>> = {
  "src/orders.ts": `import { ORDER_STATUS } from "./order-status.ts";
import type { OrderStatus } from "./order-status.ts";

/** @hime5 shop.orders.open-statuses */
export const OPEN_STATUSES = ["draft", "paid"] as const;

/** @hime5 shop.orders.closed-status */
export type ClosedStatus = "shipped" | "cancelled";

/** @hime5 shop.orders.page-size */
export const PAGE_SIZE = 25;

export const isOpen = (status: OrderStatus): boolean =>
  status === ORDER_STATUS.draft || status === ORDER_STATUS.paid;

export const isClosed = (status: OrderStatus): boolean =>
  status === ORDER_STATUS.shipped || status === ORDER_STATUS.cancelled;
`,
};

/** @hime5 hime5.test.skill-tasks.adopt-fixture */
export const ADOPT_FIXTURE: Readonly<Record<string, string>> = {
  "src/cart.ts": `import type { OrderStatus } from "./order-status.ts";

export type CartStatus = "draft" | "paid";

export interface CartLine {
  readonly sku: string;
  readonly quantity: number;
}

/** @internal */
/** @hime5 shop.cart.empty-cart */
export const EMPTY_CART: readonly CartLine[] = [];

export const isCheckoutReady = (status: OrderStatus, lines: readonly CartLine[]): boolean =>
  status === "paid" && lines.length > 0;
`,
  "src/order-status.ts": `export const ORDER_STATUS = {
  draft: "draft",
  paid: "paid",
  shipped: "shipped",
} as const;

export type OrderStatus = (typeof ORDER_STATUS)[keyof typeof ORDER_STATUS];

export const MIN_ITEMS = 1, MAX_ITEMS = 50;
`,
};

/** @hime5 hime5.test.skill-tasks.adopt-correct */
export const ADOPT_CORRECT: Readonly<Record<string, string>> = {
  "src/cart.ts": `import { ORDER_STATUS } from "./order-status.ts";
import type { OrderStatus } from "./order-status.ts";

export type CartStatus = Exclude<OrderStatus, "shipped">;

/** @hime5 shop.cart.cart-line */
export interface CartLine {
  readonly sku: string;
  readonly quantity: number;
}

/**
 * @hime5 shop.cart.empty-cart
 * @internal
 */
export const EMPTY_CART: readonly CartLine[] = [];

export const isCheckoutReady = (status: OrderStatus, lines: readonly CartLine[]): boolean =>
  status === ORDER_STATUS.paid && lines.length > 0;
`,
  "src/order-status.ts": `/** @hime5 shop.order-status.order-status */
export const ORDER_STATUS = {
  draft: "draft",
  paid: "paid",
  shipped: "shipped",
} as const;

export type OrderStatus = (typeof ORDER_STATUS)[keyof typeof ORDER_STATUS];

/** @hime5 shop.order-status.min-items */
export const MIN_ITEMS = 1;

/** @hime5 shop.order-status.max-items */
export const MAX_ITEMS = 50;
`,
};

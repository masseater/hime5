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

/** @hime5 hime5.test.skill-tasks.adopt-fixed-only */
export const ADOPT_FIXED_ONLY: Readonly<Record<string, string>> = {
  "src/cart.ts": `import type { OrderStatus } from "./order-status.ts";

export type CartStatus = "draft" | "paid";

/** @hime5 shop.cart.cart-line */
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
  "src/order-status.ts": `/** @hime5 shop.order-status.order-status */
export const ORDER_STATUS = {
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

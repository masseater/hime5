The repository `@acme/shop` runs `vp run hime5` in CI with `recommended()` of `@r_masseater/hime5-rules` in its `hime5` key, and it now fails on `src/orders.ts`. Make `vp run hime5` pass and leave nothing for `hime5 report` to list.

Constraints:

- Do not edit `src/order-status.ts`.
- `PAGE_SIZE`, `isOpen` and `isClosed` must return what they return now for every order status.

import type { hime5 } from "@r_masseater/hime5";

import { concepts } from "#/concepts.ts";

type Hime5Settings = ReturnType<typeof hime5>["settings"]["Type"];

export { concepts } from "#/concepts.ts";

export const recommended = (): Hime5Settings => ({ extends: [concepts()] });

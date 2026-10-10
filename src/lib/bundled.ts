import raw from "@/data/model.json";
import type { ModelJSON } from "./model";

/** The model shipped with the site (synced from ml/artifacts via `npm run sync-model`). */
export const model = raw as unknown as ModelJSON;
export const isStubModel = model.version.endsWith("-stub");

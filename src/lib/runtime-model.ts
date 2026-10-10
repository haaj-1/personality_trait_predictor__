import raw from "@/data/model.runtime.json";
import type { RuntimeModel } from "./model";

/** The slim model used on /test (order, statements, per-k error). See scripts/make-runtime-model.mjs. */
export const runtimeModel = raw as unknown as RuntimeModel;

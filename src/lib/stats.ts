import { LENGTHS } from "@/data/content";
import type { LengthOption } from "@/components/LengthPicker";
import { meanR2, meanRmse, type RuntimeModel } from "./model";

export function lengthOptions(model: Pick<RuntimeModel, "stages" | "norms">): LengthOption[] {
  return LENGTHS.map((l) => ({
    id: l.id,
    k: l.k,
    name: l.name,
    minutes: l.minutes,
    rmse: meanRmse(model, l.k),
    r2: l.k >= model.stages.length ? 1 : meanR2(model, l.k),
  }));
}

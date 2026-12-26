import { DigitalCloze } from "@/features/exercises/reading/DigitalCloze";
import { DigitalMatching } from "@/features/exercises/reading/DigitalMatching";
import { DigitalNotices, DigitalComprehension } from "@/features/exercises/reading/DigitalChoiceParts";
import type { DigitalPartProps } from "@/features/exercises/reading/digital-part-props";
import type { ReadingPartModel } from "@/features/exercises/reading/types";

export function DigitalReadingParts({ part, ...props }: DigitalPartProps<ReadingPartModel>) {
  switch (part.role) {
    case "notices":
      return <DigitalNotices part={part} {...props} />;
    case "comprehension":
      return <DigitalComprehension part={part} {...props} />;
    case "matching_people":
    case "missing_sentences":
      return <DigitalMatching part={part} {...props} />;
    case "mc_cloze":
    case "open_cloze":
      return <DigitalCloze part={part} {...props} />;
  }
}

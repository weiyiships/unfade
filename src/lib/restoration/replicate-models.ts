import type {
  RestorationStep,
  StepKind,
} from "@/lib/domain/restoration-options";

export type ReplicateModel = {
  /** `owner/name:<64-char version id>`, pinned so results don't drift. */
  version: string;
  buildInput(imageUrl: string, step: RestorationStep): Record<string, unknown>;
};

/**
 * One Replicate model per pipeline step (CLAUDE.md decision 6). The only place
 * model choices live, so the #7 evaluation can swap them.
 *
 * Versions were read from each model's /versions page on 2026-12-07, except
 * Real-ESRGAN, whose page returned 403. Input parameter names are NOT yet
 * verified against each model's openapi_schema: see
 * docs/plans/10-replicate-provider.md, "Follow-ups for the user".
 */
export const REPLICATE_MODELS: Record<StepKind, ReplicateModel> = {
  restore: {
    version:
      "microsoft/bringing-old-photos-back-to-life:c75db81db6cbd809d93cc3b7e7a088a351a3349c9fa02b6d393e35e0d51ba799",
    buildInput: (image) => ({ image, HR: false, with_scratch: true }),
  },
  // GFPGAN, not CodeFormer: CodeFormer's Replicate page forbids commercial use.
  faces: {
    version:
      "tencentarc/gfpgan:0fbacf7afc6c144e5be9767cff80f25aff23e52b0708f17e20f9879b2f21516c",
    buildInput: (img) => ({ img, version: "v1.4", scale: 1 }),
  },
  colorize: {
    version:
      "piddnad/ddcolor:ca494ba129e44e45f661d6ece83c4c98a9a7c774309beca01429b58fce8aa695",
    buildInput: (image) => ({ image }),
  },
  upscale: {
    // UNVERIFIED version id: the /versions page returned 403.
    version:
      "nightmareai/real-esrgan:f121d640bd286e1fdc67f9799164c1d5be36ff74576ee11c803ae5b665dd46aa",
    buildInput: (image, step) => ({
      image,
      scale: step.kind === "upscale" ? step.factor : 2,
      face_enhance: false,
    }),
  },
};

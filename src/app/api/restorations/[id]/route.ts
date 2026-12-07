import { getRestoration } from "@/lib/restoration-jobs/restoration-routes";

/** Poll a restoration; moves it forward under the per-job lease (#11). */
export const GET = getRestoration;

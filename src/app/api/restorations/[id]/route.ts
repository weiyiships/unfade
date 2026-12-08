import {
  deleteRestorationRoute,
  getRestoration,
} from "@/lib/restoration-jobs/restoration-routes";

/** Poll a restoration; moves it forward under the per-job lease (#11). */
export const GET = getRestoration;

/** Delete a restoration and its stored images (#17). */
export const DELETE = deleteRestorationRoute;

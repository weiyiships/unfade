import { imageRouteHandler } from "@/lib/images/image-route";

/** The original photo, served only to its owner (#9). */
export const GET = imageRouteHandler("photo");

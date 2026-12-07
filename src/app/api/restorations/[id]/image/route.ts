import { imageRouteHandler } from "@/lib/images/image-route";

/** The restored image, served only to the photo's owner (#9). */
export const GET = imageRouteHandler("restoration");

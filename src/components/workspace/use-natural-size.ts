"use client";

import { useEffect, useState } from "react";
import type { ImageSize } from "@/lib/domain/image-dimensions";

/**
 * The pixel size an image decodes to in the browser, or null until it has
 * loaded (#71). The workspace uses it to show a result's measured size; the
 * browser's cache serves the copy the canvas already loads.
 */
export function useNaturalSize(src: string | null): ImageSize | null {
  const [loaded, setLoaded] = useState<{ src: string; size: ImageSize } | null>(
    null,
  );

  useEffect(() => {
    if (!src) return;
    let live = true;
    const img = new Image();
    img.onload = () => {
      const { naturalWidth: width, naturalHeight: height } = img;
      if (live && width > 0 && height > 0) {
        setLoaded({ src, size: { width, height } });
      }
    };
    img.src = src;
    return () => {
      live = false;
      img.onload = null;
    };
  }, [src]);

  return loaded && loaded.src === src ? loaded.size : null;
}

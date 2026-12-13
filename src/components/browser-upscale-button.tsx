"use client";

import { DownloadIcon, SparklesIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { upscaledFileName } from "@/lib/upscale/tiles";

type Upscale = (options: {
  src: string;
  modelUrl: string;
  onProgress?: (fraction: number) => void;
}) => Promise<Blob>;

const defaultUpscale: Upscale = async (options) => {
  // onnxruntime-web is large: load it only when someone asks for it.
  const { upscaleInBrowser } = await import("@/lib/upscale/run-upscale");
  return upscaleInBrowser(options);
};

type State =
  | { kind: "idle" }
  | { kind: "running"; progress: number }
  | { kind: "done"; url: string }
  | { kind: "error"; message: string };

/**
 * Free 2x upscaling that runs on this device (Real-ESRGAN in
 * onnxruntime-web). The result is downloaded straight from the browser and is
 * not saved to the account. Hidden unless NEXT_PUBLIC_UPSCALE_MODEL_URL is set.
 */
export function BrowserUpscaleButton({
  src,
  fileName = "restored-photo.png",
  modelUrl = process.env.NEXT_PUBLIC_UPSCALE_MODEL_URL,
  upscale = defaultUpscale,
}: {
  src: string;
  fileName?: string;
  modelUrl?: string;
  upscale?: Upscale;
}) {
  const [state, setState] = useState<State>({ kind: "idle" });

  // Free the result's memory when it is replaced or the button unmounts.
  // Callers key this component by `src`, so a new photo starts over.
  useEffect(() => {
    if (state.kind !== "done") return;
    return () => URL.revokeObjectURL(state.url);
  }, [state]);

  if (!modelUrl) return null;

  async function run(model: string) {
    setState({ kind: "running", progress: 0 });
    try {
      const blob = await upscale({
        src,
        modelUrl: model,
        onProgress: (fraction) =>
          setState({ kind: "running", progress: Math.round(fraction * 100) }),
      });
      setState({ kind: "done", url: URL.createObjectURL(blob) });
    } catch (error) {
      setState({
        kind: "error",
        message:
          error instanceof Error && error.name === "UpscaleTooLargeError"
            ? error.message
            : "Upscaling on this device failed. Try again, or use a computer with a newer browser.",
      });
    }
  }

  return (
    <div className="flex flex-col gap-2">
      {state.kind === "done" ? (
        <Button asChild variant="outline">
          <a href={state.url} download={upscaledFileName(fileName)}>
            <DownloadIcon aria-hidden="true" />
            Download 2x upscaled PNG
          </a>
        </Button>
      ) : (
        <Button
          variant="outline"
          disabled={state.kind === "running"}
          onClick={() => void run(modelUrl)}
        >
          <SparklesIcon aria-hidden="true" />
          {state.kind === "running"
            ? "Upscaling on your device…"
            : "Upscale 2x on this device (free)"}
        </Button>
      )}
      {state.kind === "running" && (
        <Progress value={state.progress} aria-label="Upscaling progress" />
      )}
      <p className="text-muted-foreground text-sm">
        Runs in your browser: the first time downloads a 67 MB model. The
        upscaled copy isn&apos;t saved to your account.
      </p>
      {state.kind === "error" && (
        <Alert variant="destructive">
          <AlertDescription>{state.message}</AlertDescription>
        </Alert>
      )}
    </div>
  );
}

import { PhotoUploader } from "@/components/photo-uploader";

/** Upload an old photo to restore it (#8, US-1). No account needed. */
export default function Home() {
  return (
    <main className="mx-auto flex w-full max-w-xl flex-col gap-6 p-4 sm:p-8">
      <div className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold">Bring an old photo back</h1>
        <p className="text-foreground/80 text-base">
          Upload a faded, blurry, or scratched photo and restore it in your
          browser. No account needed.
        </p>
      </div>
      <PhotoUploader />
    </main>
  );
}

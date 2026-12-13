import { FeatureShowcase } from "@/components/feature-showcase";
import { HomeFaq } from "@/components/home/home-faq";
import { HowItWorks } from "@/components/home/how-it-works";
import { TrustRow } from "@/components/home/trust-row";
import { PhotoUploader } from "@/components/photo-uploader";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

/** The homepage's one content width, shared with the header and footer. */
const CONTAINER = "mx-auto w-full max-w-[1200px] px-4";

/** Upload an old photo to restore it (#8, US-1). No account needed. */
export default function Home() {
  return (
    <main className="flex flex-col pb-16 md:pb-24">
      <section
        aria-labelledby="hero-heading"
        className={`${CONTAINER} flex flex-col items-center gap-4 pt-12 pb-10 text-center md:pt-20 md:pb-14`}
      >
        <h1
          id="hero-heading"
          className="max-w-3xl text-4xl font-semibold tracking-tight text-balance md:text-5xl lg:text-[3.5rem] lg:leading-[1.05]"
        >
          Bring an old photo back
        </h1>
        <p className="text-muted-foreground max-w-xl text-base text-balance md:text-lg">
          Upload a faded, blurry, or scratched photo and restore it with AI. No
          account needed.
        </p>
      </section>

      {/* From lg the examples sit on the left and the upload card on the
          right, stretched to the grid's full height. Below lg the card comes
          first, so the upload stays near the top on phones. */}
      <div
        className={`${CONTAINER} grid gap-6 lg:grid-cols-[minmax(0,1fr)_30rem]`}
      >
        <Card className="lg:col-start-2 lg:row-start-1">
          <CardHeader>
            <CardTitle className="text-base">Upload a photo</CardTitle>
            <CardDescription>
              You&apos;ll choose what to fix on the next screen.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-1 flex-col">
            <PhotoUploader className="flex-1" />
          </CardContent>
        </Card>
        <div className="lg:col-start-1 lg:row-start-1">
          <FeatureShowcase />
        </div>
      </div>

      <div className={`${CONTAINER} mt-12 md:mt-16`}>
        <TrustRow />
      </div>
      <div className={`${CONTAINER} mt-16 md:mt-24`}>
        <HowItWorks />
      </div>
      <div className={`${CONTAINER} mt-16 md:mt-24`}>
        <HomeFaq />
      </div>
    </main>
  );
}

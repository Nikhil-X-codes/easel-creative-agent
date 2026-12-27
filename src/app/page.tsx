import { Suspense } from "react";
import { Studio } from "@/components/Studio";
import { getMode } from "@/lib/fal";

// Read the mode when the page is requested, not when the app is built.
export const dynamic = "force-dynamic";

export default function Page() {
  return (
    <Suspense>
      <Studio mode={getMode()} />
    </Suspense>
  );
}

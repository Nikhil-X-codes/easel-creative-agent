import { demoFiles } from "@/lib/demo-fal";

/** Serves files attached in demo mode, where nothing is uploaded to fal. */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const file = demoFiles.get((await params).id);
  return file
    ? new Response(file, { headers: { "content-type": file.type } })
    : new Response("Not found", { status: 404 });
}

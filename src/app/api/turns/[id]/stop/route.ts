import { stopTurn } from "@/lib/agent";
import { getOrCreateVisitor, respond } from "@/lib/http";

export async function POST(_: Request, { params }: { params: Promise<{ id: string }> }) {
  return respond(async () => stopTurn(await getOrCreateVisitor(), (await params).id));
}

import { openChat } from "@/lib/agent";
import { getOrCreateVisitor, respond } from "@/lib/http";

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  return respond(async () => openChat(await getOrCreateVisitor(), (await params).id));
}

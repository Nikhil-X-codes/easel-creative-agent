import { sendMessage } from "@/lib/agent";
import { getOrCreateVisitor, respond } from "@/lib/http";

export async function POST(request: Request) {
  return respond(async () => sendMessage(await getOrCreateVisitor(), await request.json()));
}

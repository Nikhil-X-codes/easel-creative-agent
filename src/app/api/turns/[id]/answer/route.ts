import { answerTurn } from "@/lib/agent";
import { getOrCreateVisitor, respond } from "@/lib/http";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return respond(async () => {
    const { requestId, answer } = await request.json();
    return answerTurn(await getOrCreateVisitor(), (await params).id, requestId, answer);
  });
}

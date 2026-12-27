import { getVisitor, respond } from "@/lib/http";
import { listChats } from "@/lib/store";

export async function GET() {
  return respond(async () => {
    const visitor = await getVisitor();
    return visitor ? listChats(visitor) : [];
  });
}

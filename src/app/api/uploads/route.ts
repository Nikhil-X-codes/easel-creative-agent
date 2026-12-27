import { demoFiles } from "@/lib/demo-fal";
import { UserError } from "@/lib/errors";
import { getFal, getMode } from "@/lib/fal";
import { getOrCreateVisitor, respond } from "@/lib/http";
import { MAX_UPLOAD_MB, UPLOAD_TYPES } from "@/lib/uploads";
import type { Attachment } from "@/lib/types";

/** Put the user's file somewhere fal can read it, and return its link. */
export async function POST(request: Request) {
  return respond(async (): Promise<Attachment> => {
    await getOrCreateVisitor();
    const file = (await request.formData()).get("file");
    if (!(file instanceof File)) throw new UserError(400, "Choose a file to attach.");
    if (!UPLOAD_TYPES.includes(file.type)) {
      throw new UserError(415, `${file.name} isn't a supported type. Use JPG, PNG, WebP, GIF, MP4, MOV or WebM.`);
    }
    if (file.size > MAX_UPLOAD_MB * 1024 * 1024) {
      throw new UserError(413, `${file.name} is over ${MAX_UPLOAD_MB} MB. Choose a smaller file.`);
    }
    return {
      type: file.type.startsWith("video/") ? "video" : "image",
      url: getMode() === "demo" ? keepForDemo(file, request) : await getFal().storage.upload(file),
      name: file.name,
      mime: file.type,
    };
  });
}

function keepForDemo(file: File, request: Request): string {
  const id = crypto.randomUUID();
  demoFiles.set(id, file);
  return new URL(`/api/demo-files/${id}`, request.url).href;
}

import type { Attachment } from "./types";

export const MAX_UPLOAD_MB = 50;
export const UPLOAD_TYPES = [
  "image/jpeg", "image/png", "image/webp", "image/gif",
  "video/mp4", "video/quicktime", "video/webm",
];

/** Recognise a pasted link that points straight at an image or video. */
export function linkToAttachment(text: string): Attachment | null {
  if (/\s/.test(text.trim())) return null;
  let url: URL;
  let name: string;
  try {
    url = new URL(text.trim());
    name = decodeURIComponent(url.pathname.split("/").at(-1)!);
  } catch {
    return null;
  }
  if (!/^https?:$/.test(url.protocol)) return null;
  const extension = url.pathname.match(/\.(jpe?g|png|webp|gif|mp4|mov|webm)$/i)?.[1].toLowerCase();
  if (!extension) return null;
  const video = ["mp4", "mov", "webm"].includes(extension);
  return {
    type: video ? "video" : "image",
    url: url.href,
    name,
    mime: video ? (extension === "mov" ? "video/quicktime" : `video/${extension}`) : undefined,
  };
}

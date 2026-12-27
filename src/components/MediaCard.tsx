import { useState } from "react";
import type { Media } from "@/lib/types";
import { Icon } from "./Icon";

export function MediaCard({ media, canBuildOn, onBuildOn }: {
  media: Media;
  canBuildOn: boolean;
  onBuildOn: (media: Media, text: string) => void;
}) {
  const [broken, setBroken] = useState(false);
  const onError = () => setBroken(true);

  return (
    <figure className="media">
      {broken ? (
        <p className="missing">This file didn&apos;t load. Reload the page to fetch a fresh link.</p>
      ) : media.kind === "image" ? (
        <a href={media.url} target="_blank" rel="noreferrer" aria-label="Open full size">
          <img src={media.url} alt="Generated result" onError={onError} />
        </a>
      ) : media.kind === "video" ? (
        <video src={media.url} controls playsInline loop preload="metadata" onError={onError} />
      ) : media.kind === "audio" ? (
        <audio src={media.url} controls onError={onError} />
      ) : (
        <p className="missing">This file can&apos;t be previewed here. Download it to open it.</p>
      )}
      <figcaption>
        {(media.kind === "image" || media.kind === "video") && (
          <button disabled={!canBuildOn} onClick={() => onBuildOn(media, "")}><Icon name="edit" /> Edit</button>
        )}
        {media.kind === "image" && (
          <button disabled={!canBuildOn} onClick={() => onBuildOn(media, "Animate this image into a short video: ")}>
            <Icon name="play" /> Animate
          </button>
        )}
        <button onClick={() => download(media)}><Icon name="download" /> Download</button>
      </figcaption>
    </figure>
  );
}

/** Browsers ignore `download` on links to other sites, so fetch the file and save it ourselves. */
async function download(media: Media) {
  try {
    const response = await fetch(media.url);
    if (!response.ok) throw new Error();
    const link = document.createElement("a");
    link.href = URL.createObjectURL(await response.blob());
    link.download = `easel-${media.id}.${media.mime.split("/")[1]?.replace("jpeg", "jpg").replace(/\+.*/, "") ?? "bin"}`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
  } catch {
    window.open(media.url, "_blank", "noreferrer");
  }
}

"use client";

import { Play } from "lucide-react";
import { useState } from "react";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** Nothing is asked of the video site before the visitor presses play. Without JavaScript it is a plain link. */
export function Video({ url, id }: { url: string; id: string | null }) {
  const [playing, setPlaying] = useState(false);
  if (playing && id)
    return (
      <iframe
        src={`https://www.youtube-nocookie.com/embed/${id}?autoplay=1`}
        title="Align in two minutes"
        allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
        allowFullScreen
        className="aspect-video w-full rounded-lg border"
      />
    );
  return (
    <div className="grid aspect-video w-full place-items-center rounded-lg border bg-muted/50">
      <a
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        onClick={(e) => {
          if (!id || e.metaKey || e.ctrlKey || e.shiftKey) return;
          e.preventDefault();
          setPlaying(true);
        }}
        className={cn(buttonVariants({ variant: "outline", size: "lg" }))}
      >
        <Play aria-hidden /> Play the video (2 minutes)
      </a>
    </div>
  );
}

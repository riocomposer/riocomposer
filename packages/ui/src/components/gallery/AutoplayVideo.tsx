import { useEffect, useRef } from "react";
import { cn } from "../../styling/cn";

export type AutoplayVideoProps = {
  src: string;
  loop?: boolean;
  className?: string;
  onError?: () => void;
};

/** A muted video that plays only while it is on screen, so a grid of them stays cheap. */
export const AutoplayVideo = ({
  src,
  loop,
  className,
  onError,
}: AutoplayVideoProps) => {
  const ref = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry?.isIntersecting) void video.play().catch(() => {});
      else video.pause();
    });
    observer.observe(video);
    return () => observer.disconnect();
  }, []);

  return (
    // biome-ignore lint/a11y/useMediaCaption: a muted preview has nothing to caption
    <video
      ref={ref}
      src={src}
      muted
      loop={loop}
      playsInline
      preload="metadata"
      className={cn("size-full object-cover", className)}
      onError={onError}
    />
  );
};

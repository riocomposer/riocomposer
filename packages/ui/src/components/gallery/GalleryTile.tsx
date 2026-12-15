import type React from "react";

export type GalleryTileProps = {
  label: string;
  /** The tile's picture: an image, a video, or an icon. */
  children: React.ReactNode;
};

/** Fills a `Gallery` tile with content and a caption along the bottom. */
export const GalleryTile = ({ label, children }: GalleryTileProps) => (
  <div className="absolute inset-0 flex items-center justify-center">
    {children}
    <div className="absolute inset-x-0 bottom-0 truncate bg-gradient-to-t from-black/70 to-transparent px-2 pt-4 pb-1 text-left text-white text-xs">
      {label}
    </div>
  </div>
);

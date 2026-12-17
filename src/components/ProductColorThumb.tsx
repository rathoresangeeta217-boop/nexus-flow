import React from 'react';

interface ProductColorThumbProps {
  uploadedImg?: string;
  baseProductImg?: string;
  colorLabel: string;
  swatchStyle: { background?: string; backgroundColor?: string };
}

/**
 * Renders the clean product image inside each Colour variant card with no
 * color wash or white overlay layer on top of the photo.
 * - Shows the real uploaded variant photo when available.
 * - Otherwise displays the clean original product image untouched.
 * - Falls back to the finish swatch only when no product image exists at all.
 */
export const ProductColorThumb: React.FC<ProductColorThumbProps> = ({
  uploadedImg,
  baseProductImg,
  colorLabel,
  swatchStyle,
}) => {
  const imageSrc = uploadedImg || baseProductImg;

  if (imageSrc) {
    return (
      <img
        src={imageSrc}
        alt={colorLabel}
        referrerPolicy="no-referrer"
        className="w-full h-full object-contain rounded"
      />
    );
  }

  return (
    <div
      className="w-full h-full rounded-lg border border-slate-200/80 shadow-inner"
      style={swatchStyle}
    />
  );
};

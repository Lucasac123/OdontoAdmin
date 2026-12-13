export interface FittedStageDimensions {
  width: number;
  height: number;
}

/**
 * Computes exact display dimensions for a radiograph canvas/image inside its
 * viewport container while preserving natural aspect ratio and preventing
 * zero-width collapse or horizontal/vertical overflow on mobile and desktop.
 */
export function computeRadiographStageSize(
  containerWidth: number,
  containerHeight: number,
  imageWidth: number,
  imageHeight: number,
  paddingPx = 16
): FittedStageDimensions | null {
  if (
    !Number.isFinite(containerWidth) ||
    !Number.isFinite(containerHeight) ||
    containerWidth <= 0 ||
    containerHeight <= 0
  ) {
    return null;
  }

  const safeImgW =
    Number.isFinite(imageWidth) && imageWidth > 0 ? imageWidth : 1000;
  const safeImgH =
    Number.isFinite(imageHeight) && imageHeight > 0 ? imageHeight : 500;

  const pad = Math.max(0, Number.isFinite(paddingPx) ? paddingPx : 0);
  const availW = Math.max(1, containerWidth - pad * 2);
  const availH = Math.max(1, containerHeight - pad * 2);

  const aspect = safeImgW / safeImgH;

  let width = availW;
  let height = width / aspect;

  if (height > availH) {
    height = availH;
    width = height * aspect;
  }

  return {
    width: Math.max(1, Math.round(width)),
    height: Math.max(1, Math.round(height)),
  };
}

/**
 * Image quality scoring: blur (variance of Laplacian), brightness (mean), contrast (stddev).
 */
import {
  OpenCV,
  ObjectType,
  DataTypes,
  BorderTypes,
} from 'react-native-fast-opencv';
import type { Mat } from 'react-native-fast-opencv';
import { type QualityScore, QUALITY_THRESHOLDS } from './preprocessTypes';

/**
 * Assess grayscale image quality. Caller must `OpenCV.clearBuffers()` when done with Mats.
 */
export function assessQuality(grayMat: Mat): QualityScore {
  const issues: string[] = [];

  const laplacianMat = OpenCV.createObject(ObjectType.Mat, 0, 0, DataTypes.CV_64F);
  OpenCV.invoke(
    'Laplacian',
    grayMat,
    laplacianMat,
    DataTypes.CV_64F,
    3,
    1,
    0,
    BorderTypes.BORDER_REFLECT_101
  );

  const lapMean = OpenCV.createObject(ObjectType.Mat, 0, 0, DataTypes.CV_64F);
  const lapStd = OpenCV.createObject(ObjectType.Mat, 0, 0, DataTypes.CV_64F);
  OpenCV.invoke('meanStdDev', laplacianMat, lapMean, lapStd);
  const lapStdVal = OpenCV.invoke('minMaxLoc', lapStd).minVal;
  const blurScore = lapStdVal * lapStdVal;

  if (blurScore < QUALITY_THRESHOLDS.BLUR_MIN) {
    issues.push('Image is too blurry — hold the camera steady');
  }

  const meanMat = OpenCV.createObject(ObjectType.Mat, 0, 0, DataTypes.CV_64F);
  const stdMat = OpenCV.createObject(ObjectType.Mat, 0, 0, DataTypes.CV_64F);
  OpenCV.invoke('meanStdDev', grayMat, meanMat, stdMat);
  const brightness = OpenCV.invoke('minMaxLoc', meanMat).minVal;
  const contrast = OpenCV.invoke('minMaxLoc', stdMat).minVal;

  if (brightness < QUALITY_THRESHOLDS.BRIGHTNESS_MIN) {
    issues.push('Image is too dark — move to better lighting');
  } else if (brightness > QUALITY_THRESHOLDS.BRIGHTNESS_MAX) {
    issues.push('Image is overexposed — reduce glare');
  }

  if (contrast < QUALITY_THRESHOLDS.CONTRAST_MIN) {
    issues.push('Low contrast — text may be hard to read');
  }

  return {
    blur: Math.round(blurScore * 100) / 100,
    brightness: Math.round(brightness * 100) / 100,
    contrast: Math.round(contrast * 100) / 100,
    isAcceptable: issues.length === 0,
    issues,
  };
}

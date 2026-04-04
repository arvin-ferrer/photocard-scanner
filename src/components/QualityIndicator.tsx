import { StyleSheet, Text, View } from 'react-native';
import {
  QUALITY_THRESHOLDS,
  type QualityScore,
} from '../utils/preprocessTypes';

type Props = {
  quality: QualityScore | null;
  compact?: boolean;
};

function tier(quality: QualityScore): 'good' | 'fair' | 'poor' {
  if (quality.isAcceptable) return 'good';
  const severe =
    quality.blur < QUALITY_THRESHOLDS.BLUR_MIN * 0.5 ||
    quality.brightness < QUALITY_THRESHOLDS.BRIGHTNESS_MIN * 0.7 ||
    quality.contrast < QUALITY_THRESHOLDS.CONTRAST_MIN * 0.7;
  return severe ? 'poor' : 'fair';
}

export function QualityIndicator({ quality, compact }: Props) {
  if (!quality) {
    return (
      <View style={[styles.wrap, styles.neutral]}>
        <View style={[styles.dot, { backgroundColor: '#5a5a7a' }]} />
        {!compact && <Text style={styles.labelMuted}>—</Text>}
      </View>
    );
  }

  const t = tier(quality);
  const color =
    t === 'good' ? '#4ade80' : t === 'fair' ? '#fbbf24' : '#f87171';
  const title =
    t === 'good' ? 'Good' : t === 'fair' ? 'Fair' : 'Poor — retake suggested';

  return (
    <View style={[styles.wrap, compact && styles.wrapCompact]}>
      <View style={[styles.dot, { backgroundColor: color }]} />
      {!compact && (
        <View style={styles.textCol}>
          <Text style={[styles.label, { color }]}>{title}</Text>
          <Text style={styles.metrics}>
            Blur {quality.blur.toFixed(0)} · Brightness{' '}
            {quality.brightness.toFixed(0)} · Contrast{' '}
            {quality.contrast.toFixed(0)}
          </Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: 'rgba(15, 15, 26, 0.92)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
    maxWidth: 280,
  },
  wrapCompact: {
    paddingHorizontal: 8,
    paddingVertical: 6,
  },
  neutral: {
    alignSelf: 'flex-start',
  },
  dot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  textCol: {
    flexShrink: 1,
  },
  label: {
    fontSize: 12,
    fontWeight: '700',
  },
  labelMuted: {
    fontSize: 12,
    color: '#9090b0',
  },
  metrics: {
    fontSize: 10,
    color: '#a0a0c0',
    marginTop: 2,
  },
});

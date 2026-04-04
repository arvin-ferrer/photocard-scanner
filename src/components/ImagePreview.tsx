import { Image } from 'expo-image';
import { StyleSheet, View } from 'react-native';
import type { QualityScore } from '../utils/preprocessTypes';
import { QualityIndicator } from './QualityIndicator';

type Props = {
  /** `data:image/...;base64,...` or null for placeholder */
  imageUri: string | null;
  qualityScore: QualityScore | null;
};

export function ImagePreview({ imageUri, qualityScore }: Props) {
  return (
    <View style={styles.card}>
      {imageUri ? (
        <Image
          source={{ uri: imageUri }}
          style={styles.image}
          contentFit="contain"
          transition={200}
        />
      ) : (
        <View style={styles.placeholder}>
          <View />
        </View>
      )}
      <View style={styles.badge}>
        <QualityIndicator quality={qualityScore} compact />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    width: '100%',
    minHeight: 220,
    maxHeight: 380,
    backgroundColor: '#151524',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#2a2a44',
    overflow: 'hidden',
  },
  image: {
    width: '100%',
    minHeight: 220,
    maxHeight: 380,
  },
  placeholder: {
    minHeight: 200,
    backgroundColor: '#151524',
  },
  badge: {
    position: 'absolute',
    top: 10,
    right: 10,
  },
});

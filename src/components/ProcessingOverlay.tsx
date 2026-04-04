import { ActivityIndicator, Modal, StyleSheet, Text, View } from 'react-native';

type Props = {
  visible: boolean;
  title?: string;
  /** Current pipeline step label */
  currentStep: string | null;
  /** Recent steps (most recent last) */
  recentSteps: string[];
};

export function ProcessingOverlay({
  visible,
  title = 'Preprocessing…',
  currentStep,
  recentSteps,
}: Props) {
  const tail = recentSteps.slice(-5);

  return (
    <Modal visible={visible} transparent animationType="fade">
      <View style={styles.backdrop}>
        <View style={styles.card}>
          <ActivityIndicator size="large" color="#7c6fff" />
          <Text style={styles.title}>{title}</Text>
          {currentStep ? (
            <Text style={styles.current}>{currentStep}</Text>
          ) : (
            <Text style={styles.muted}>Starting…</Text>
          )}
          {tail.length > 0 && (
            <View style={styles.list}>
              {tail.map((s, i) => (
                <Text key={`${s}-${i}`} style={styles.stepLine}>
                  {i === tail.length - 1 ? '→ ' : '✓ '}
                  {s}
                </Text>
              ))}
            </View>
          )}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(8, 8, 16, 0.78)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  card: {
    width: '100%',
    maxWidth: 340,
    backgroundColor: '#1a1a2e',
    borderRadius: 20,
    padding: 24,
    borderWidth: 1,
    borderColor: '#2e2e48',
    alignItems: 'center',
    gap: 12,
  },
  title: {
    fontSize: 18,
    fontWeight: '700',
    color: '#fff',
    marginTop: 8,
  },
  current: {
    fontSize: 14,
    fontWeight: '600',
    color: '#7c6fff',
    textAlign: 'center',
  },
  muted: {
    fontSize: 13,
    color: '#6a6a8a',
  },
  list: {
    alignSelf: 'stretch',
    marginTop: 8,
    gap: 4,
  },
  stepLine: {
    fontSize: 11,
    color: '#9090b0',
    lineHeight: 16,
  },
});

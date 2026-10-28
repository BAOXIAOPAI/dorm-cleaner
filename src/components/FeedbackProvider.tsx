import React, { createContext, useCallback, useContext, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';

interface Dialog {
  title: string;
  message: string;
  confirmText: string;
  destructive?: boolean;
  resolve?: (confirmed: boolean) => void;
}
interface Feedback {
  notify: (title: string, message: string) => void;
  confirm: (title: string, message: string, confirmText?: string, destructive?: boolean) => Promise<boolean>;
}
const FeedbackContext = createContext<Feedback | null>(null);

// 同一套确认框在安卓和浏览器中均可操作，避免 RN Web 的 Alert 静默失效。
export const FeedbackProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [queue, setQueue] = useState<Dialog[]>([]);
  const notify = useCallback((title: string, message: string) => {
    setQueue((items) => [...items, { title, message, confirmText: '知道了' }]);
  }, []);
  const confirm = useCallback((title: string, message: string, confirmText = '确认', destructive = false) => {
    return new Promise<boolean>((resolve) => {
      setQueue((items) => [...items, { title, message, confirmText, destructive, resolve }]);
    });
  }, []);
  const dialog = queue[0];
  const close = (confirmed: boolean) => {
    dialog?.resolve?.(confirmed);
    setQueue((items) => items.slice(1));
  };
  return <FeedbackContext.Provider value={{ notify, confirm }}>
    {children}
    <Modal visible={Boolean(dialog)} transparent animationType="fade" onRequestClose={() => close(false)}>
      <View style={styles.backdrop}>
        <View style={styles.card} accessibilityViewIsModal>
          <Text style={styles.title} accessibilityRole="header">{dialog?.title}</Text>
          <Text style={styles.message}>{dialog?.message}</Text>
          <View style={styles.actions}>
            {dialog?.resolve && <Pressable accessibilityRole="button" style={styles.cancel} onPress={() => close(false)}>
              <Text style={styles.cancelText}>取消</Text>
            </Pressable>}
            <Pressable accessibilityRole="button" style={[styles.confirm, dialog?.destructive && styles.destructive]} onPress={() => close(true)}>
              <Text style={styles.confirmText}>{dialog?.confirmText}</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  </FeedbackContext.Provider>;
};

export function useFeedback(): Feedback {
  const feedback = useContext(FeedbackContext);
  if (!feedback) throw new Error('FeedbackProvider is missing');
  return feedback;
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(15,23,42,0.45)', justifyContent: 'center', alignItems: 'center', padding: 24 },
  card: { width: '100%', maxWidth: 400, padding: 24, backgroundColor: '#FFF', borderRadius: 20 },
  title: { fontSize: 19, fontWeight: '700', color: '#0F172A' },
  message: { marginTop: 14, fontSize: 15, lineHeight: 24, color: '#475569' },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 12, marginTop: 24 },
  cancel: { paddingHorizontal: 18, paddingVertical: 12, borderRadius: 10, backgroundColor: '#F1F5F9' },
  cancelText: { color: '#475569', fontWeight: '600' },
  confirm: { paddingHorizontal: 18, paddingVertical: 12, borderRadius: 10, backgroundColor: '#2563EB' },
  destructive: { backgroundColor: '#DC2626' },
  confirmText: { color: '#FFF', fontWeight: '600' },
});

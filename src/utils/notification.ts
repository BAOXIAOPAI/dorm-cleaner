import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';

if (Platform.OS !== 'web') {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({ shouldShowAlert: true, shouldPlaySound: true, shouldSetBadge: false }),
  });
}

export async function setupNotificationChannels(): Promise<void> {
  if (Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync('dorm_cleaning_alerts', {
    name: '宿舍清洁提醒',
    importance: Notifications.AndroidImportance.HIGH,
    vibrationPattern: [0, 300, 200, 300],
    sound: 'default',
    enableVibrate: true,
  });
}

export async function requestNotificationPermission(): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  try {
    await setupNotificationChannels();
    const existing = await Notifications.getPermissionsAsync();
    if (existing.status === 'granted') return true;
    return (await Notifications.requestPermissionsAsync()).status === 'granted';
  } catch { return false; }
}

// 在应用收到任务变化后提醒当前当班人；并非服务端远程推送。
export async function sendLocalCleaningNotification(params: {
  taskTitle: string;
  targetMemberName: string;
  isCurrentUser: boolean;
}): Promise<void> {
  if (Platform.OS === 'web' || !params.isCurrentUser) return;
  try {
    if ((await Notifications.getPermissionsAsync()).status !== 'granted') return;
    await setupNotificationChannels();
    await Notifications.scheduleNotificationAsync({
      content: {
        title: '轮到你打扫了',
        body: `「${params.taskTitle}」已通过清洁评议，请尽快打扫。`,
        sound: 'default',
        data: { taskTitle: params.taskTitle, type: 'CLEANING_ALERT' },
      },
      trigger: Platform.OS === 'android' ? { channelId: 'dorm_cleaning_alerts' } : null,
    });
  } catch (err) { console.warn('本地通知发送失败', err); }
}

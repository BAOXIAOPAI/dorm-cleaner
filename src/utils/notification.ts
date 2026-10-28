// ==============================================================================
// 宿舍清洁管理系统 (DormCleaner) - 强提醒通知引擎 (Expo Notifications + Webhook)
// ==============================================================================

import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

// 配置通知默认前台行为：弹窗横幅 + 播放提示音 + 设置角标
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: true,
    shouldSetBadge: true,
  }),
});

/**
 * 初始化 Android 通知渠道（高优先级 + 震动 + 提示音）
 */
export async function setupNotificationChannels(): Promise<void> {
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('dorm_cleaning_alerts', {
      name: '宿舍清洁紧急呼叫',
      importance: Notifications.AndroidImportance.MAX, // 最高优先级，弹出悬浮横幅 (Heads-up)
      vibrationPattern: [0, 300, 200, 300, 200, 500], // 强提醒节奏震动
      lightColor: '#EF4444',
      sound: 'default',
      enableVibrate: true,
      showBadge: true,
    });
  }
}

/**
 * 申请通知权限
 */
export async function requestNotificationPermission(): Promise<boolean> {
  try {
    const { status: existingStatus } = await Notifications.getPermissionsAsync();
    let finalStatus = existingStatus;
    if (existingStatus !== 'granted') {
      const { status } = await Notifications.requestPermissionsAsync();
      finalStatus = status;
    }
    return finalStatus === 'granted';
  } catch (error) {
    console.warn('通知权限申请失败:', error);
    return false;
  }
}

/**
 * 触发本地打扫强提醒
 */
export async function sendLocalCleaningNotification(params: {
  taskTitle: string;
  targetMemberName: string;
  isCurrentUser: boolean;
}): Promise<void> {
  try {
    await setupNotificationChannels();

    if (params.isCurrentUser) {
      // 命中自己打扫，触发极高强度的催办提醒
      await Notifications.scheduleNotificationAsync({
        content: {
          title: '🚨【宿管紧急呼叫】轮到你打扫了！',
          body: `室友已投票判定「${params.taskTitle}」处于脏污状态，请抽空尽快清理恢复！`,
          sound: 'default',
          data: { taskTitle: params.taskTitle, type: 'CLEANING_ALERT' },
        },
        trigger: {
          channelId: 'dorm_cleaning_alerts',
        },
      });
    } else {
      // 提示其他室友：已催促对应当班人
      await Notifications.scheduleNotificationAsync({
        content: {
          title: '🔔 宿舍清洁动向',
          body: `「${params.taskTitle}」投票已通过，系统已自动向 ${params.targetMemberName} 下发打扫令。`,
          sound: 'default',
        },
        trigger: {
          channelId: 'dorm_cleaning_alerts',
        },
      });
    }
  } catch (err) {
    console.log('通知发送跳过 (非真机或权限未开):', err);
  }
}

/**
 * 外部群机器人推送 (可选：企微 / 钉钉 / 飞书 Webhook)
 */
export async function sendGroupWebhookNotice(
  webhookUrl: string | undefined,
  params: {
    taskTitle: string;
    targetMemberName: string;
    agreeCount: number;
    totalMembers: number;
  }
): Promise<void> {
  if (!webhookUrl || !webhookUrl.startsWith('http')) {
    return;
  }

  try {
    const content = `【宿舍清洁令】\n项目：${params.taskTitle}\n评议：${params.agreeCount}/${params.totalMembers} 人认为脏了\n当前排班责任人：@${params.targetMemberName} 请尽快前往打扫！`;
    await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        msgtype: 'text',
        text: { content },
      }),
    });
  } catch (error) {
    console.warn('Webhook 推送失败:', error);
  }
}

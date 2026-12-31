# 前端会议生命周期状态机设计

## 设计目标

前端状态机的核心职责是**区分正常结束和异常断线**，确保用户在会议自动结束时看到正确的反馈，而不是错误提示。

**不做**：
- ❌ 不显示实时倒计时
- ❌ 不提示"主持人已离开"
- ❌ 不提示"5 分钟后自动结束"

**只做**：
- ✅ 监听会议结束事件（LiveKit room_finished、janitor 强制结束）
- ✅ 判断结束原因：正常结束（empty_timeout、预定时间到）vs 异常断线（网络故障）
- ✅ 正常结束时：平滑跳转到"会议已结束"页面
- ✅ 异常断线时：显示"连接断开，正在重连..."

## 1. 状态定义

```typescript
enum MeetingType {
  SCHEDULED = 'scheduled',  // 预定会议
  QUICK = 'quick'           // 快速会议
}

enum MeetingLifecycleState {
  ACTIVE = 'active',                   // 会议进行中
  NORMAL_ENDED = 'normal_ended',      // 正常结束（empty_timeout、预定时间到）
  ABNORMAL_DISCONNECT = 'abnormal_disconnect'  // 异常断线
}

interface MeetingLifecycleContext {
  meetingType: MeetingType;
  scheduledEndTime?: Date;             // 预定结束时间
  emptyTimeout: number;                // 空房间超时（秒）
  roomCreatedAt: Date;                 // 房间创建时间
  expectedEndReason?: 'empty_timeout' | 'scheduled_end' | 'manual_end';  // 预期结束原因
}
```

## 2. 核心逻辑

```typescript
class MeetingLifecycleStateMachine {
  private state: MeetingLifecycleState = MeetingLifecycleState.ACTIVE;
  private context: MeetingLifecycleContext;
  private scheduledEndTimer?: NodeJS.Timeout;

  constructor(context: MeetingLifecycleContext) {
    this.context = context;
    this.startScheduledEndTimer();
  }

  // 启动预定会议结束计时器（仅用于标记预期结束原因）
  private startScheduledEndTimer() {
    if (this.context.meetingType !== MeetingType.SCHEDULED ||
        !this.context.scheduledEndTime) {
      return;
    }

    const now = new Date();
    const msUntilEnd = this.context.scheduledEndTime.getTime() - now.getTime();

    if (msUntilEnd > 0) {
      this.scheduledEndTimer = setTimeout(() => {
        this.context.expectedEndReason = 'scheduled_end';
      }, msUntilEnd);
    }
  }

  // 事件：房间断开
  onRoomDisconnected(reason?: string) {
    // 判断是正常结束还是异常断线
    if (this.context.expectedEndReason) {
      // 预期的结束（empty_timeout 或预定时间到）
      this.transition(MeetingLifecycleState.NORMAL_ENDED);
    } else if (reason === 'server_shutdown' || reason === 'participant_removed') {
      // 明确的服务端主动结束
      this.transition(MeetingLifecycleState.NORMAL_ENDED);
    } else {
      // 意外断线（网络故障、浏览器崩溃等）
      this.transition(MeetingLifecycleState.ABNORMAL_DISCONNECT);
    }
  }

  // 事件：所有参与者离开（房间变空）
  onRoomEmpty() {
    // 标记预期结束原因为 empty_timeout
    this.context.expectedEndReason = 'empty_timeout';
  }

  // 事件：用户手动点击"结束会议"
  onManualEnd() {
    this.context.expectedEndReason = 'manual_end';
  }

  private transition(newState: MeetingLifecycleState) {
    if (this.state === newState) return;
    
    const oldState = this.state;
    this.state = newState;
    
    console.log(`Meeting lifecycle: ${oldState} → ${newState}`);
    this.onStateChange(newState);
  }

  // 状态变化回调
  private onStateChange(newState: MeetingLifecycleState) {
    switch (newState) {
      case MeetingLifecycleState.NORMAL_ENDED:
        // 跳转到"会议已结束"页面
        this.navigateToMeetingEnded();
        break;
      case MeetingLifecycleState.ABNORMAL_DISCONNECT:
        // 显示"连接断开，正在重连..."
        this.showReconnectingUI();
        break;
    }
  }

  private navigateToMeetingEnded() {
    // 实现跳转逻辑
  }

  private showReconnectingUI() {
    // 实现重连 UI 逻辑
  }

  public cleanup() {
    if (this.scheduledEndTimer) {
      clearTimeout(this.scheduledEndTimer);
    }
  }
}
```

## 3. LiveKit 事件监听

```typescript
// MeetingRoom.tsx
import { Room, RoomEvent, DisconnectReason } from 'livekit-client';

function MeetingRoom() {
  const stateMachine = useRef<MeetingLifecycleStateMachine | null>(null);

  useEffect(() => {
    const context: MeetingLifecycleContext = {
      meetingType: meetingInfo.kind === 'scheduled' ? MeetingType.SCHEDULED : MeetingType.QUICK,
      scheduledEndTime: meetingInfo.endTime ? new Date(meetingInfo.endTime) : undefined,
      emptyTimeout: meetingInfo.kind === 'quick' ? 300 : 1800,
      roomCreatedAt: new Date(),
    };

    stateMachine.current = new MeetingLifecycleStateMachine(context);

    return () => {
      stateMachine.current?.cleanup();
    };
  }, []);

  useEffect(() => {
    if (!room) return;

    // 监听房间断开
    const onDisconnected = (reason?: DisconnectReason) => {
      stateMachine.current?.onRoomDisconnected(reason);
    };

    // 监听参与者数量变化
    const onParticipantDisconnected = () => {
      const participantCount = room.participants.size + 1; // +1 for local participant
      if (participantCount === 0) {
        stateMachine.current?.onRoomEmpty();
      }
    };

    room.on(RoomEvent.Disconnected, onDisconnected);
    room.on(RoomEvent.ParticipantDisconnected, onParticipantDisconnected);

    return () => {
      room.off(RoomEvent.Disconnected, onDisconnected);
      room.off(RoomEvent.ParticipantDisconnected, onParticipantDisconnected);
    };
  }, [room]);

  return (
    <div>
      {/* 会议 UI，不显示倒计时和实时状态提示 */}
    </div>
  );
}
```

## 4. UI 状态映射（简化版）

| 状态 | UI 行为 |
|------|---------|
| `ACTIVE` | 正常显示会议界面 |
| `NORMAL_ENDED` | 跳转到"会议已结束"页面 |
| `ABNORMAL_DISCONNECT` | 显示"连接断开，正在重连..." |

## 5. 实现位置

- **状态机核心**：`upstream/plugnmeet-client/src/store/slices/meetingLifecycleSlice.ts`
- **React Hook**：`upstream/plugnmeet-client/src/hooks/useMeetingLifecycle.ts`
- **事件监听集成**：`upstream/plugnmeet-client/src/components/meeting/MeetingRoom.tsx`

## 6. 验证点

- [ ] 预定会议时间到达，LiveKit 触发 room_finished，前端判断为正常结束并跳转
- [ ] 快速会议所有人离开 5 分钟后，LiveKit 触发 room_finished，前端判断为正常结束
- [ ] 网络突然断开（拔网线），前端判断为异常断线并显示重连提示
- [ ] 用户主动点击"结束会议"，标记为正常结束并跳转

## 7. 与架构文档对照

本设计完全遵循 `docs/architecture/meeting-platform-architecture.md` 第 8 节会议结束完整对比表的 7 种场景，核心职责是**区分正常结束和异常断线**，不实现实时状态提示。

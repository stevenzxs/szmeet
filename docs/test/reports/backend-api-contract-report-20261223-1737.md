# Backend API Contract Regression Report - 2026-12-23 17:37:14

## 1. Summary

- Project: plugNmeet
- Base URL: http://localhost:18080
- Total: 11
- Passed: 11
- Failed: 0

## 2. Detailed Results

| Case ID | API | Name | Method | Path | Expected | Actual | Status | Error |
|---|---|---|---|---|---:|---:|---|---|
| TC-AUTH-001 | AUTH_LOGIN | 管理员登录成功 | POST | /api/v1/auth/login | 200 | 200 | PASS |  |
| TC-AUTH-002 | AUTH_LOGIN | 密码错误登录失败 | POST | /api/v1/auth/login | 401 | 401 | PASS |  |
| TC-AUTH-003 | AUTH_ME | 获取当前登录用户信息 | GET | /api/v1/auth/me | 200 | 200 | PASS |  |
| TC-AUTH-004 | AUTH_ME | 无效 token 访问当前用户失败 | GET | /api/v1/auth/me | 401 | 401 | PASS |  |
| TC-SETTINGS-001 | ADMIN_SETTINGS_GET | 获取系统设置成功 | GET | /api/v1/admin/system-settings | 200 | 200 | PASS |  |
| TC-SETTINGS-002 | ADMIN_SETTINGS_GET | 未授权访问系统设置失败 | GET | /api/v1/admin/system-settings | 401 | 401 | PASS |  |
| TC-SETTINGS-003 | ADMIN_SETTINGS_THEME_PUT | 更新主题成功 | PUT | /api/v1/admin/system-settings/theme | 200 | 200 | PASS |  |
| TC-SETTINGS-004 | ADMIN_SETTINGS_THEME_PUT | 非法主题参数失败 | PUT | /api/v1/admin/system-settings/theme | 400 | 400 | PASS |  |
| TC-SETTINGS-005 | ADMIN_SETTINGS_SMTP_PUT | SMTP 配置参数非法失败 | PUT | /api/v1/admin/system-settings/smtp | 400 | 400 | PASS |  |
| TC-SETTINGS-006 | ADMIN_SETTINGS_MEETING_NOTES_PUT | 更新会议纪要配置失败时非法 provider | PUT | /api/v1/admin/system-settings/meeting-notes | 400 | 400 | PASS |  |
| TC-SETTINGS-007 | ADMIN_SETTINGS_ROOM_NOTES_DELETE | 删除旧房间纪要配置成功 | DELETE | /api/v1/admin/system-settings/migration/room-notes | 200 | 200 | PASS |  |


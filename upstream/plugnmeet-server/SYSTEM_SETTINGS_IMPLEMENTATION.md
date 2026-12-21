# System Settings Backend API Implementation

## Overview
Implemented 6 system settings management endpoints for theme, SMTP, and meeting notes global configuration in the plugnmeet-server Go project.

## Implementation Details

### 1. Database Model
**File:** `pkg/dbmodels/system_settings.go`
- Created `SystemSettings` table with fields:
  - `id` (primary key, auto-increment)
  - `theme` (varchar, default 'light')
  - `smtp_config` (text, stores JSON)
  - `meeting_notes_config` (text, stores JSON)
  - `updated_at` (timestamp)
  - `updated_by` (uint64, admin user ID)

### 2. Business Model
**File:** `pkg/models/product_admin_system_settings.go`
- Implemented `ProductAdminSystemSettingsModel` with methods:
  - `GetSettings()` - Retrieves settings with sanitized secrets
  - `UpdateTheme()` - Updates global theme
  - `UpdateSMTP()` - Updates SMTP config with connection test
  - `SendTestEmail()` - Sends test email using saved config
  - `UpdateMeetingNotes()` - Updates meeting notes configuration
  - `DeleteRoomNotesSettings()` - Migration endpoint (stub)

**Key Features:**
- **Encryption:** Uses AES-256-GCM for encrypting passwords and API keys
- **Secret Sanitization:** Returns `"***已配置***"` instead of actual secrets
- **SMTP Connection Testing:** 3-second timeout for config updates
- **SMTP Email Sending:** 10-second timeout for test emails
- **Secret Preservation:** When updating configs, empty secrets preserve existing values
- **Encryption/Decryption:** Uses `Client.Secret` from app config as encryption key

### 3. Controller
**File:** `pkg/controllers/product_admin_system_settings.go`
- Implemented `ProductAdminSystemSettingsController` with handlers:
  - `HandleGetSettings()` - GET /api/v1/admin/system-settings
  - `HandleUpdateTheme()` - PUT /api/v1/admin/system-settings/theme
  - `HandleUpdateSMTP()` - PUT /api/v1/admin/system-settings/smtp
  - `HandleSendTestEmail()` - POST /api/v1/admin/system-settings/smtp/test
  - `HandleUpdateMeetingNotes()` - PUT /api/v1/admin/system-settings/meeting-notes
  - `HandleDeleteRoomNotesSettings()` - DELETE /api/v1/admin/system-settings/migration/room-notes

**Error Handling:**
- Returns appropriate HTTP status codes (400, 500)
- Provides structured error responses with error codes and messages

### 4. Routes Registration
**File:** `pkg/controllers/product_routes.go`
- Added 6 routes under `/api/v1/admin` group
- All routes require admin authentication via `authCtrl.RequireAdmin`

### 5. Dependency Injection
**Files Modified:**
- `pkg/app/fx_app.go` - Added model and controller to fx providers
- `pkg/app/application.go` - Added controller to `ApplicationControllers` struct
- `pkg/app/router.go` - Passed controller to route registration

### 6. Database Migration
**File:** `pkg/services/db/db_service.go`
- Added `SystemSettings` to AutoMigrate list
- Added table to collation alignment for MySQL/MariaDB

## API Endpoints Implemented

1. **GET /api/v1/admin/system-settings**
   - Returns current system settings with sanitized secrets

2. **PUT /api/v1/admin/system-settings/theme**
   - Updates global theme (light/dark)

3. **PUT /api/v1/admin/system-settings/smtp**
   - Updates SMTP configuration
   - Tests connection before saving
   - Encrypts password

4. **POST /api/v1/admin/system-settings/smtp/test**
   - Sends test email using saved SMTP configuration

5. **PUT /api/v1/admin/system-settings/meeting-notes**
   - Updates meeting notes configuration
   - Supports "bailian" and "management-platform" providers
   - Encrypts API keys

6. **DELETE /api/v1/admin/system-settings/migration/room-notes**
   - Migration endpoint to remove old room-level configuration

## Security Features

- **Admin-only access:** All endpoints protected by RequireAdmin middleware
- **Secret encryption:** AES-256-GCM encryption for passwords and API keys
- **Secret sanitization:** Secrets never returned in GET responses
- **Audit logging:** All changes logged with actor ID and action type
- **Connection validation:** SMTP config tested before saving

## Files Created

1. `pkg/dbmodels/system_settings.go` (20 lines)
2. `pkg/models/product_admin_system_settings.go` (564 lines)
3. `pkg/controllers/product_admin_system_settings.go` (219 lines)

## Files Modified

1. `pkg/controllers/product_routes.go` - Added 6 route registrations
2. `pkg/app/fx_app.go` - Added model and controller providers
3. `pkg/app/application.go` - Added controller to struct
4. `pkg/app/router.go` - Passed controller to route registration
5. `pkg/services/db/db_service.go` - Added table migration and collation

## Notes

- The implementation follows existing project patterns (fx dependency injection, GORM, Fiber v3)
- Encryption key is derived from `appConfig.Client.Secret`
- Database table uses singleton pattern (ID always = 1)
- Meeting notes migration endpoint is stubbed (requires room metadata access)
- SMTP implementation reuses patterns from existing `pkg/services/mailer/mailer.go`

## Testing Recommendations

1. Test SMTP configuration with various encryption types (NONE, STARTTLS, SSL/TLS)
2. Test secret preservation when updating configs without providing passwords
3. Test encryption/decryption with various key lengths
4. Test theme updates and verify immediate effect
5. Test meeting notes provider switching
6. Test error responses for invalid inputs

## Build Status

Code implementation is complete. Manual syntax verification performed. 
Requires `go build` to verify compilation (Go compiler not available in current environment).
